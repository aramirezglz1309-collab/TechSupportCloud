// Ejecutar desde backend con node --test checks/mysql.js.
// Una conexión exclusiva y tablas temporales sin registros operativos.
const {test,before,after} = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const express = require('express');
const jwt = require('jsonwebtoken');
const pool = require('../config/db');
const prefix = 'fixture_' + crypto.randomBytes(10).toString('hex') + '_';
const tables = ['users','roles','categories','tickets','priorities','ticket_status','ticket_history','comments'];
const pattern = new RegExp('\\b(' + tables.join('|') + ')\\b','g');
let connection, server, base, failAudit = false;
const roles = ['','Administrador','Tecnico','Usuario','Usuario','Tecnico','Usuario','Usuario'];
process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');

function query(sql, args) {
    if (failAudit && sql.startsWith('INSERT INTO ticket_history')) throw Error('Fallo simulado');
    const statement = sql.replace(pattern, prefix+'$1');
    assert.ok(statement.includes(prefix));
    if (!/^\s*SELECT/i.test(statement)) {
        assert.ok(statement.trim().startsWith('INSERT INTO '+prefix) ||
            statement.trim().startsWith('UPDATE '+prefix));
    }
    return connection.query(statement,args);
}

before(async () => {
    connection = await pool.getConnection();
    for (const name of tables) {
        await connection.query('CREATE TEMPORARY TABLE '+prefix+name+' LIKE '+name);
    }
    const mock = {
        query, getConnection:async () => mock, release() {},
        beginTransaction:() => connection.beginTransaction(),
        commit:() => connection.commit(), rollback:() => connection.rollback(),
        destroy:() => connection.destroy()
    };
    require.cache[require.resolve('../config/db')].exports = mock;
    const app = express();
    app.use(express.json());
    for (const name of ['users','categories','tickets']) {
        app.use('/api/'+name, require('../routes/'+name+'.routes'));
    }
    for (const [i,name] of roles.entries()) {
        if (!i) continue;
        const role = roles.indexOf(name)+10;
        if (role === i+10) await query('INSERT INTO roles(id,name) VALUES(?,?)',[role,name]);
        await query('INSERT INTO users(id,role_id,full_name,email,password_hash) VALUES(?,?,?,?,?)',
            [i,role,'Fixture '+i,i+'@example.invalid','-']);
    }
    for (const [table,names] of Object.entries({
        priorities:['Baja','Media','Alta','Crítica'],
        ticket_status:['Nuevo','Asignado','En proceso','Resuelto','Cerrado','Reabierto']
    })) {
        for (const [n,name] of names.entries()) {
            await query('INSERT INTO '+table+'(id,name) VALUES(?,?)',[21+n,name]);
        }
    }
    await new Promise(resolve => { server = app.listen(0,'127.0.0.1',resolve); });
    base = 'http://127.0.0.1:'+server.address().port+'/api/';
});

async function createTicket() {
    const {id:category_id} = await call(1,'categories',201,{name:crypto.randomUUID()},'POST');
    const body = {category_id,title:'Incidencia',description:'Prueba de acceso'};
    const {id} = await call(3,'tickets',201,body,'POST');
    return {path:'tickets/'+id,body,id};
}

test('Propiedad, búsqueda, categorías inactivas y campos protegidos',async () => {
    const {path,body,id} = await createTicket();
    for (const extra of [{user_id:4},{priority_id:21},{title:' '},{category_id:'1'}]) {
        await call(3,'tickets',400,{...body,...extra},'POST');
    }
    const {ticket} = await call(1,path);
    assert.equal(ticket.status,'Nuevo');
    assert.equal(ticket.priority,'Media');
    assert.equal(ticket.user_id,3);
    await call(4,path,404);
    await call(2,path,404);
    assert.equal((await call(4,'tickets')).pagination.total,0);
    assert.ok((await call(3,'tickets?search=acceso&status_id=21&view=mine')).tickets.some(t => t.id===id));
    await call(1,'categories/'+body.category_id+'/status',200,{is_active:0});
    await call(3,'tickets',400,body,'POST');
    await call(3,path);
    assert.ok(!(await call(3,'tickets/catalogs')).categories.some(c => c.id===body.category_id));
});

test('Asignaciones, permisos, prioridades, transición y reapertura',async () => {
    const {path,id} = await createTicket();
    const assign = path+'/assignment';
    const status = path+'/status';
    const reopen = path+'/reopen';
    await call(3,assign,403,{assigned_to:2});
    await call(1,assign,400,{assigned_to:1});
    await call(1,'users/5/status',200,{is_active:0});
    await call(1,assign,400,{assigned_to:5});
    await call(1,'users/5/status',200,{is_active:1});
    await call(1,assign,200,{assigned_to:2});
    assert.ok((await call(2,'tickets?view=assigned')).tickets.some(t => t.id===id));
    await call(2,path+'/priority',403,{priority_id:23});
    await call(1,path+'/priority',200,{priority_id:23});
    await call(1,status,403,{status:'En proceso'});
    await call(2,status,409,{status:'Cerrado'});
    await call(2,status,200,{status:'En proceso'});
    await call(2,status,200,{status:'Resuelto'});
    await call(3,reopen,200,{action:'request'});
    await call(3,reopen,409,{action:'request'});
    await call(3,reopen,403,{action:'approve'});
    await call(2,status,409,{status:'Cerrado'});
    await call(1,reopen,200,{action:'reject'});
    await call(2,status,200,{status:'Cerrado'});
    await call(3,reopen,200,{action:'request'});
    await call(1,reopen,200,{action:'approve'});
    assert.equal((await call(3,path)).ticket.status,'Reabierto');
    await call(2,status,200,{status:'En proceso'});
    await call(1,assign,200,{assigned_to:5});
    await call(2,path,404);
    assert.equal((await call(1,path)).ticket.status,'En proceso');
    const [[last]] = await query('SELECT changed_by FROM ticket_history WHERE ticket_id=? ORDER BY id DESC LIMIT 1',[id]);
    assert.equal(last.changed_by,1);
});

test('Comentarios persistentes por autor, acceso, orden y reasignación',async () => {
    const {path,id} = await createTicket();
    const url = path+'/comments';
    assert.deepEqual((await call(3,url)).comments,[]);
    await call(4,url,404);
    await call(2,url,404,{message:'Ajeno'},'POST');
    for (const body of [{message:' '},{message:'x',user_id:4},{message:'x'.repeat(16001)}]) {
        await call(3,url,400,body,'POST');
    }
    await call(3,url,201,{message:' <b>texto</b> '},'POST');
    await call(1,path+'/assignment',200,{assigned_to:2});
    await call(2,url,201,{message:'Respuesta'},'POST');
    const {comments} = await call(1,url);
    assert.deepEqual(comments.map(c => c.user_id),[3,2]);
    assert.equal(comments[0].message,'<b>texto</b>');
    const [[row]] = await query('SELECT COUNT(*) AS n FROM comments WHERE ticket_id=?',[id]);
    assert.equal(row.n,2);
    await call(1,path+'/assignment',200,{assigned_to:5});
    await call(2,url,404);
    await call(2,url,404,{message:'Ya sin acceso'},'POST');
    await call(3,url);
});

test('Un fallo de auditoría revierte el cambio de prioridad',async () => {
    const {path} = await createTicket();
    failAudit = true;
    try {
        await call(1,path+'/priority',500,{priority_id:23});
    } finally {
        failAudit = false;
    }
    assert.equal((await call(1,path)).ticket.priority,'Media');
});

after(async () => {
    server?.close();
    connection?.destroy();
    await pool.end();
});

async function call(actor, path, status=200, body, method=body?'PATCH':'GET') {
    const token = jwt.sign({id:actor,role:roles[actor],token_version:1},process.env.JWT_SECRET,{expiresIn:'5m'});
    const r = await fetch(base+path,{method,headers:{Authorization:'Bearer '+token,
        'Content-Type':'application/json'},body:JSON.stringify(body)});
    const data = await r.json();
    assert.equal(r.status,status,path+' '+r.status+' '+(data.message||''));
    assert.doesNotMatch(JSON.stringify(data),/password_hash|token_version/);
    return data;
}

test('Detalle, filtros, revocación y protección del último administrador',async () => {
    await call(3,'users/1',403);
    await call(1,'users/0',400);
    await call(1,'users/999',404);
    assert.equal((await call(1,'users/2')).user.role,'Tecnico');
    await call(1,'users/1/status',409,{is_active:0});
    await call(1,'users/1/role',409,{role_id:13});
    await call(1,'users/6/status',200,{is_active:0});
    await call(6,'tickets',403);
    await call(1,'users/6/status',200,{is_active:1});
    await call(6,'tickets',401);
    assert.equal((await call(1,'users?role_id=12&is_active=1&search=Fixture&page=1&limit=1')).pagination.total,2);
    await call(1,'users/7/role',200,{role_id:12});
    await call(7,'tickets',401);
});

test('Categorías, validación y duplicados',async () => {
    await call(3,'categories',403);
    await call(2,'categories',403,{name:'A'},'POST');
    await call(1,'categories',400,{name:' '},'POST');
    const {id} = await call(1,'categories',201,{name:'A'},'POST');
    await call(1,'categories',409,{name:' a '},'POST');
    await call(1,'categories/'+id,200,{name:'B',description:'Prueba'});
    await call(1,'categories/'+id+'/status',400,{is_active:true});
    await call(1,'categories/'+id+'/status',200,{is_active:0});
    assert.equal((await call(1,'categories')).categories.find(c => c.id === id).is_active,0);
});
