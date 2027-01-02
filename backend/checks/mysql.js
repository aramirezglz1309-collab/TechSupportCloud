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

    if (failAudit && sql.startsWith('INSERT INTO ticket_history')) {
        throw Error('Fallo simulado');
    }

    // Sustituir nombres por tablas temporales de prueba
    let statement = sql.replace(pattern, prefix+'$1');

    // Permitir la consulta de estados anteriores y nuevos
    // utilizando dos tablas temporales independientes
    statement = statement.replace(
        new RegExp(
            '\\b' + prefix + 'ticket_status\\s+ns\\b',
            'i'
        ),
        prefix + 'ticket_status_new ns'
    );

    assert.ok(statement.includes(prefix));

    if (!/^\s*SELECT/i.test(statement)) {
        assert.ok(
            statement.trim().startsWith('INSERT INTO '+prefix) ||
            statement.trim().startsWith('UPDATE '+prefix)
        );
    }

    return connection.query(statement,args);
}

before(async () => {

    // Obtener conexión exclusiva
    connection = await pool.getConnection();

    // Crear tablas temporales
    for (const name of tables) {
        await connection.query(
            'CREATE TEMPORARY TABLE '+prefix+name+' LIKE '+name
        );
    }

    // Configurar conexión de prueba
    const mock = {
        query,
        getConnection:async () => mock,
        release() {},
        beginTransaction:() => connection.beginTransaction(),
        commit:() => connection.commit(),
        rollback:() => connection.rollback(),
        destroy:() => connection.destroy()
    };

    require.cache[require.resolve('../config/db')].exports = mock;

    // Inicializar Express
    const app = express();
    app.use(express.json());

    // Registrar rutas
    for (const name of ['users','categories','tickets','dashboard']) {
        app.use('/api/'+name, require('../routes/'+name+'.routes'));
    }

    // Crear roles y usuarios de prueba
    for (const [i,name] of roles.entries()) {
        if (!i) continue;

        const role = roles.indexOf(name)+10;

        if (role === i+10) {
            await query(
                'INSERT INTO roles(id,name) VALUES(?,?)',
                [role,name]
            );
        }

        await query(
            'INSERT INTO users(id,role_id,full_name,email,password_hash) VALUES(?,?,?,?,?)',
            [i,role,'Fixture '+i,i+'@example.invalid','-']
        );
    }

    // Crear prioridades y estados de prueba
    for (const [table,names] of Object.entries({
        priorities:['Baja','Media','Alta','Crítica'],
        ticket_status:['Nuevo','Asignado','En proceso','Resuelto','Cerrado','Reabierto']
    })) {   
        for (const [n,name] of names.entries()) {
            await query(
                'INSERT INTO '+table+'(id,name) VALUES(?,?)',
                [21+n,name]
            );
        }
    }

    // Crear una segunda copia temporal del catálogo de estados
    // para las consultas del historial de tickets
    await connection.query(
        'CREATE TEMPORARY TABLE ' +
        prefix + 'ticket_status_new ' +
        'LIKE ' + prefix + 'ticket_status'
    );

    // Copiar exclusivamente los estados de prueba
    await connection.query(
        'INSERT INTO ' + prefix + 'ticket_status_new ' +
        'SELECT * FROM ' + prefix + 'ticket_status'
    );

    // Iniciar servidor temporal
    await new Promise(resolve => {
        server = app.listen(0,'127.0.0.1',resolve);
    });

    base = 'http://127.0.0.1:'+server.address().port+'/api/';
});

async function createTicket() {
    const {id:category_id} = await call(1,'categories',201,{name:crypto.randomUUID()},'POST');
    const body = {category_id,title:'Incidencia',description:'Prueba de acceso'};
    const {id} = await call(3,'tickets',201,body,'POST');
    return {path:'tickets/'+id,body,id};
}

test('Resumen sin datos, filtros, prioridad crítica y visibilidad por rol', async () => {
    const url = 'dashboard/summary';
    assert.equal((await fetch(base+url)).status,401);
    await call(3,url+'?user_id=1',400);
    const empty = await call(4,url);
    assert.equal(empty.total,0);
    assert.equal(empty.statuses.length,6);
    assert.ok(empty.statuses.every(row => row.count === 0));
    const {path} = await createTicket();
    await call(1,path+'/assignment',200,{assigned_to:2});
    await call(1,path+'/priority',200,{priority_id:24});
    for (const actor of [1,2,3,4]) {
        const summary = await call(actor,url);
        const expected = actor === 4 ? 0 : 1;
        assert.equal(summary.total,expected);
        assert.equal(summary.critical.count,expected);
        assert.equal(summary.statuses.find(s => s.name==='Asignado').count,expected);
        assert.equal((await call(actor,'tickets?priority_id='+summary.critical.id)).pagination.total,expected);
    }
    await call(1,path+'/assignment',200,{assigned_to:5});
    assert.equal((await call(2,url)).total,0);
    assert.equal((await call(5,url)).total,1);
});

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

// HISTORIAL: creación y datos del movimiento
test('Historial: creación y datos del movimiento', async () => {

    const {path, id} = await createTicket();
    const url = path + '/history';

    // El administrador puede consultar el historial
    const admin = await call(1, url);

    assert.equal(admin.success, true);
    assert.ok(Array.isArray(admin.history));
    assert.equal(admin.history.length, 1);

    const movimiento = admin.history[0];

    // Comprobar los datos del movimiento inicial
    assert.ok(Number.isInteger(movimiento.id));
    assert.equal(movimiento.ticket_id, id);
    assert.equal(movimiento.changed_by, 3);
    assert.equal(movimiento.changed_by_name, 'Fixture 3');
    assert.equal(movimiento.old_status_id, null);
    assert.equal(movimiento.old_status, null);
    assert.equal(movimiento.new_status, 'Nuevo');
    assert.equal(movimiento.description, 'Ticket creado');

    assert.ok(movimiento.created_at);
    assert.ok(!Number.isNaN(Date.parse(movimiento.created_at)));

    // El creador puede consultar el mismo historial
    const propietario = await call(3, url);

    assert.deepEqual(propietario.history, admin.history);
});

// HISTORIAL: permisos de acceso y reasignación
test('Historial: permisos, propiedad y reasignación', async () => {

    const {path} = await createTicket();

    const url = path + '/history';
    const assignment = path + '/assignment';

    // Usuario ajeno al ticket
    await call(4, url, 404);

    // Técnico sin asignación
    await call(2, url, 404);

    // Asignar al técnico 2
    await call(1, assignment, 200, {
        assigned_to: 2
    });

    // El técnico asignado obtiene acceso
    const tecnico = await call(2, url);

    assert.equal(tecnico.history.length, 2);
    assert.equal(tecnico.history[1].changed_by, 1);
    assert.equal(tecnico.history[1].old_status, 'Nuevo');
    assert.equal(tecnico.history[1].new_status, 'Asignado');

    // Reasignar al técnico 5
    await call(1, assignment, 200, {
        assigned_to: 5
    });

    // El técnico anterior pierde el acceso
    await call(2, url, 404);

    // El creador conserva el acceso
    await call(3, url);

    // El administrador conserva el acceso
    await call(1, url);
});

// HISTORIAL: orden cronológico y transiciones
test('Historial: orden cronológico y cambios de estado', async () => {

    const {path, id} = await createTicket();

    const url = path + '/history';

    // Asignar ticket
    await call(1, path + '/assignment', 200, {
        assigned_to: 2
    });

    // Iniciar atención
    await call(2, path + '/status', 200, {
        status: 'En proceso'
    });

    // Resolver ticket
    await call(2, path + '/status', 200, {
        status: 'Resuelto'
    });

    // Consultar historial
    const {history} = await call(3, url);

    assert.equal(history.length, 4);

    // Comprobar estados anteriores
    assert.deepEqual(
        history.map(h => h.old_status),
        [null, 'Nuevo', 'Asignado', 'En proceso']
    );

    // Comprobar estados nuevos
    assert.deepEqual(
        history.map(h => h.new_status),
        ['Nuevo', 'Asignado', 'En proceso', 'Resuelto']
    );

    // Comprobar responsables
    assert.deepEqual(
        history.map(h => h.changed_by),
        [3, 1, 2, 2]
    );

    // Todos los movimientos pertenecen al mismo ticket
    assert.ok(history.every(h => h.ticket_id === id));

    // Comprobar orden cronológico
    for (let i = 1; i < history.length; i++) {

        const anterior = history[i - 1];
        const actual = history[i];

        const fechaAnterior = Date.parse(anterior.created_at);
        const fechaActual = Date.parse(actual.created_at);

        assert.ok(fechaActual >= fechaAnterior);

        // Si coinciden las fechas, ordenar por identificador
        if (fechaActual === fechaAnterior) {
            assert.ok(actual.id > anterior.id);
        }
    }
});

// HISTORIAL: autenticación, identificadores e historial vacío
// HISTORIAL: autenticación, identificadores e historial vacío
test('Historial: autenticación, validaciones e historial vacío', async () => {

    const {path, id} = await createTicket();

    const url = path + '/history';

    // Solicitud sin autenticación
    const response = await fetch(base + url);

    assert.equal(response.status, 401);

    // Identificadores inválidos
    for (const valor of ['0', '-1', 'abc', '1.5', '01', '2147483648']) {

        await call(
            1,
            'tickets/' + valor + '/history',
            400
        );
    }

    // Ticket inexistente
    await call(1, 'tickets/2147483647/history', 404);

    // Consultar el ticket de prueba original
    const [[origen]] = await query(
        `SELECT
            user_id,
            category_id,
            status_id,
            priority_id,
            title,
            description
         FROM tickets
         WHERE id = ?`,
        [id]
    );

    // Comprobar que existe el ticket original
    assert.ok(origen);

    // Crear un ticket temporal sin movimientos de historial
    const [resultado] = await query(
        `INSERT INTO tickets
            (
                user_id,
                category_id,
                status_id,
                priority_id,
                title,
                description
            )
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
            origen.user_id,
            origen.category_id,
            origen.status_id,
            origen.priority_id,
            origen.title,
            origen.description
        ]
    );

    // Verificar la inserción temporal
    assert.equal(resultado.affectedRows, 1);
    assert.ok(resultado.insertId > 0);

    const emptyUrl = 'tickets/' + resultado.insertId + '/history';

    // Consultar un ticket accesible sin movimientos
    const data = await call(3, emptyUrl);

    assert.equal(data.success, true);
    assert.deepEqual(data.history, []);

    // Impedir acceso a un usuario ajeno
    await call(4, emptyUrl, 404);
});
// REGRESIÓN: campos protegidos al crear tickets

test('Regresión: rechaza campos administrativos al crear tickets', async () => {

    const {body} = await createTicket();

    const antes = await call(
        3,
        'tickets'
    );

    const modificaciones = [
        {assigned_to: 2},
        {status_id: 21},
        {priority_id: 23},
        {user_id: 1},
        {id: 999},
        {created_at: '2026-01-01'}
    ];

    for (const extra of modificaciones) {

        await call(
            3,
            'tickets',
            400,
            {
                ...body,
                ...extra
            },
            'POST'
        );
    }

    const despues = await call(
        3,
        'tickets'
    );

    assert.equal(
        despues.pagination.total,
        antes.pagination.total
    );
});

// REGRESIÓN: cambios rechazados sin movimientos adicionales

test('Regresión: operaciones rechazadas conservan el historial', async () => {

    const {path} = await createTicket();

    const url = path + '/history';

    const antes = await call(1, url);

    // Intento de asignación sin permisos
    await call(
        3,
        path + '/assignment',
        403,
        {
            assigned_to: 2
        }
    );

    // Intento de cambio de prioridad sin permisos
    await call(
        3,
        path + '/priority',
        403,
        {
            priority_id: 23
        }
    );

    // Intento de cambio de estado sin ser responsable
    await call(
        3,
        path + '/status',
        403,
        {
            status: 'Cerrado'
        }
    );

    const despues = await call(1, url);

    assert.deepEqual(
        despues.history,
        antes.history
    );

    const {ticket} = await call(1, path);

    assert.equal(ticket.status, 'Nuevo');
    assert.equal(ticket.priority, 'Media');
    assert.equal(ticket.assigned_to, null);
});

// REGRESIÓN: consistencia del dashboard

test('Regresión: dashboard coincide con los listados por estado', async () => {

    const {path} = await createTicket();

    await call(
        1,
        path + '/assignment',
        200,
        {
            assigned_to: 2
        }
    );

    await call(
        2,
        path + '/status',
        200,
        {
            status: 'En proceso'
        }
    );

    for (const actor of [1, 2, 3, 4]) {

        const resumen = await call(
            actor,
            'dashboard/summary'
        );

        const listado = await call(
            actor,
            'tickets'
        );

        assert.equal(
            resumen.total,
            listado.pagination.total
        );

        let suma = 0;

        for (const estado of resumen.statuses) {

            const filtrado = await call(
                actor,
                'tickets?status_id=' + estado.id
            );

            assert.equal(
                estado.count,
                filtrado.pagination.total
            );

            suma += estado.count;
        }

        assert.equal(suma, resumen.total);
    }
});

// REGRESIÓN: aislamiento de datos entre usuarios

test('Regresión: usuario ajeno no obtiene información del ticket', async () => {

    const {path} = await createTicket();

    await call(
        3,
        path + '/comments',
        201,
        {
            message: 'Comentario privado de prueba'
        },
        'POST'
    );

    const rutas = [
        path,
        path + '/comments',
        path + '/history'
    ];

    for (const ruta of rutas) {

        const respuesta = await call(
            4,
            ruta,
            404
        );

        assert.equal(respuesta.success, false);

        assert.equal(
            Object.hasOwn(respuesta, 'ticket'),
            false
        );

        assert.equal(
            Object.hasOwn(respuesta, 'comments'),
            false
        );

        assert.equal(
            Object.hasOwn(respuesta, 'history'),
            false
        );

        assert.doesNotMatch(
            JSON.stringify(respuesta),
            /Comentario privado de prueba/
        );
    }
});