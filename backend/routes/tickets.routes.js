const router = require('express').Router();
const {authenticateToken, authorizeRoles} = require('../middleware/auth.middleware');
const {check, id, param, fields, clean, route} = require('./support');
const admin = authorizeRoles('Administrador');
router.use(authenticateToken, authorizeRoles('Administrador','Tecnico','Usuario'));

const requested = 'Reapertura solicitada';
const approved = 'Reapertura aprobada';
const rejected = 'Reapertura rechazada';
const transitions = new Map([
    ['Asignado','En proceso'], ['Reabierto','En proceso'],
    ['En proceso','Resuelto'], ['Resuelto','Cerrado']
]);

function scope(actor, args) {
    if (actor.role === 'Administrador') return '1=1';
    args.push(actor.id);
    if (actor.role === 'Usuario') return 't.user_id=?';
    args.push(actor.id);
    return '(t.user_id=? OR t.assigned_to=?)';
}

const select = `SELECT t.id,t.title,t.description,t.created_at,t.updated_at,t.user_id,t.assigned_to,
    t.status_id,t.priority_id,t.category_id,s.name AS status,p.name AS priority,c.name AS category,
    u.full_name AS responsible,
    (SELECT h.description FROM ticket_history h WHERE h.ticket_id=t.id
     AND h.description IN (?,?,?) ORDER BY h.id DESC LIMIT 1) AS decision
    FROM tickets t JOIN ticket_status s ON s.id=t.status_id
    JOIN priorities p ON p.id=t.priority_id JOIN categories c ON c.id=t.category_id
    LEFT JOIN users u ON u.id=t.assigned_to`;

function actions(ticket, actor) {
    const pending = ticket.decision === requested;
    delete ticket.decision;
    const resolved = ['Resuelto','Cerrado'].includes(ticket.status);
    const manager = actor.role === 'Administrador';
    const responsible = actor.role !== 'Usuario' && actor.id === ticket.assigned_to;
    return {...ticket, pending,
        can_assign:manager && !resolved,
        can_request:resolved && !pending && ticket.user_id === actor.id,
        can_decide:pending && manager && resolved,
        next_status:responsible && !pending ? transitions.get(ticket.status) || null : null};
}

async function accessible(req, db, lock = false) {
    const args = [requested,approved,rejected,param(req.params.id)];
    const where = scope(req.auth,args);
    if (lock) {
        const [[row]] = await db.query('SELECT t.id FROM tickets t WHERE t.id=? AND '+where+
            ' FOR UPDATE',args.slice(3));
        check(row,404,'Ticket no disponible');
    }
    const [[ticket]] = await db.query(select+' WHERE t.id=? AND '+where,args);
    check(ticket,404,'Ticket no disponible');
    return actions(ticket,req.auth);
}

router.get('/catalogs',route(async (req,db) => {
    const [categories] = await db.query('SELECT id,name FROM categories WHERE is_active=1 ORDER BY name');
    const [priorities] = await db.query('SELECT id,name FROM priorities ORDER BY id');
    const [statuses] = await db.query('SELECT id,name FROM ticket_status ORDER BY id');
    return {categories,priorities,statuses};
}));

router.get('/technicians',admin,route(async (req,db) => {
    const [technicians] = await db.query(
        `SELECT u.id,u.full_name AS name FROM users u JOIN roles r ON r.id=u.role_id
         WHERE u.is_active=1 AND r.name=? ORDER BY u.full_name,u.id`,['Tecnico']);
    return {technicians};
}));

async function catalog(db,table,name) {
    const [[row]] = await db.query('SELECT id FROM '+table+' WHERE name=?',[name]);
    check(row,409,'Catálogo incompleto');
    return row.id;
}

async function audit(db,key,actor,oldStatus,newStatus,description) {
    await db.query(`INSERT INTO ticket_history(ticket_id,changed_by,old_status_id,new_status_id,description)
        VALUES(?,?,?,?,?)`,[key,actor.id,oldStatus,newStatus,description]);
}

router.post('/',route(async (req,db) => {
    const body = fields(req.body,'title','description','category_id');
    const title = clean(body.title,150);
    const description = clean(body.description,16000);
    const [[category]] = await db.query('SELECT id FROM categories WHERE id=? AND is_active=1 FOR SHARE',
        [id(body.category_id)]);
    check(category,400,'Selecciona una categoría activa');
    const status = await catalog(db,'ticket_status','Nuevo');
    const priority = await catalog(db,'priorities','Media');
    const [result] = await db.query(
        `INSERT INTO tickets(user_id,category_id,status_id,priority_id,title,description)
         VALUES(?,?,?,?,?,?)`,[req.auth.id,category.id,status,priority,title,description]);
    await audit(db,result.insertId,req.auth,null,status,'Ticket creado');
    return {id:result.insertId};
},201));

router.get('/',route(async (req,db) => {
    const {page='1',search,view='all',...filters} = fields(req.query,
        'page','search','view','status_id','category_id','priority_id');
    const current = param(page);
    const args = [];
    const conditions = [scope(req.auth,args)];
    check(['all','mine','assigned'].includes(view));
    if (view !== 'all') {
        check(view !== 'assigned' || req.auth.role !== 'Usuario',403,'Acceso restringido');
        conditions.push(view === 'mine'?'t.user_id=?':'t.assigned_to=?');
        args.push(req.auth.id);
    }
    if (search !== undefined) {
        const term = clean(search,150);
        conditions.push('(LOCATE(?,t.title)>0 OR LOCATE(?,t.description)>0 OR CAST(t.id AS CHAR)=?)');
        args.push(term,term,term);
    }
    for (const [key,value] of Object.entries(filters)) {
        conditions.push('t.'+key+'=?');
        args.push(param(value));
    }
    const where = ' WHERE '+conditions.join(' AND ');
    const [[{total}]] = await db.query('SELECT COUNT(*) AS total FROM tickets t'+where,args);
    const [rows] = await db.query(select+where+' ORDER BY t.id DESC LIMIT 20 OFFSET ?',
        [requested,approved,rejected,...args,(current-1)*20]);
    return {tickets:rows.map(t => actions(t,req.auth)),
        pagination:{page:current,total,total_pages:Math.ceil(total/20),limit:20}};
}));

router.get('/:id',route(async (req,db) => ({ticket:await accessible(req,db)})));

// Serializar la lectura de la última decisión y la escritura sobre el mismo ticket.
function change(fn) {
    return route(async (req,db) => {
        const ticket = await accessible(req,db,true);
        const {status = ticket.status, description, assigned = ticket.assigned_to,
            priority = ticket.priority_id} = await fn(req,db,ticket);
        const next = status === ticket.status ? ticket.status_id : await catalog(db,'ticket_status',status);
        if (next !== ticket.status_id || assigned !== ticket.assigned_to || priority !== ticket.priority_id) {
            await db.query('UPDATE tickets SET status_id=?,assigned_to=?,priority_id=? WHERE id=?',
                [next,assigned,priority,ticket.id]);
        }
        await audit(db,ticket.id,req.auth,ticket.status_id,next,description);
    });
}

router.patch('/:id/assignment',admin,change(async (req,db,t) => {
    const assigned = id(fields(req.body,'assigned_to').assigned_to);
    check(t.can_assign && t.assigned_to !== assigned,409,'Asignación no disponible');
    const [[tech]] = await db.query(
        `SELECT u.id FROM users u JOIN roles r ON u.role_id=r.id
         WHERE u.id=? AND u.is_active=1 AND r.name=? FOR SHARE`,[assigned,'Tecnico']);
    check(tech,400,'Selecciona un técnico activo');
    return {assigned,status:t.status === 'Nuevo'?'Asignado':t.status,
        description:'Responsable asignado #'+assigned};
}));

router.patch('/:id/priority',admin,change(async (req,db,t) => {
    const priority = id(fields(req.body,'priority_id').priority_id);
    check(priority !== t.priority_id,409,'La prioridad ya está seleccionada');
    const [[row]] = await db.query('SELECT id FROM priorities WHERE id=? FOR SHARE',[priority]);
    check(row,400,'Prioridad inválida');
    return {priority,description:'Prioridad #'+t.priority_id+' → #'+priority};
}));

router.patch('/:id/status',change(async (req,db,t) => {
    check(req.auth.role !== 'Usuario' && t.assigned_to === req.auth.id,403,'Solo el responsable puede atenderlo');
    const status = clean(fields(req.body,'status').status,40);
    check(t.next_status === status,409,'Transición no permitida');
    return {status,description:'Estado actualizado'};
}));

router.patch('/:id/reopen',change(async (req,db,t) => {
    const {action} = fields(req.body,'action');
    if (action === 'request') {
        check(req.auth.id === t.user_id,403,'Solo puede solicitarlo el creador');
        check(t.can_request,409,'Solicitud no disponible');
        return {description:requested};
    }
    check(['approve','reject'].includes(action));
    check(req.auth.role === 'Administrador',403,'Se requiere administrador');
    check(t.can_decide,409,'No hay solicitud pendiente');
    return action === 'approve' ? {status:'Reabierto',description:approved} : {description:rejected};
}));

router.get('/:id/comments',route(async (req,db) => {
    const args = [param(req.params.id)];
    const where = scope(req.auth,args);
    const [rows] = await db.query(
        `SELECT c.id,c.message,c.created_at,c.user_id,u.full_name AS author
         FROM tickets t LEFT JOIN comments c ON c.ticket_id=t.id
         LEFT JOIN users u ON u.id=c.user_id
         WHERE t.id=? AND ${where} ORDER BY c.created_at,c.id`,args);
    check(rows.length,404,'Ticket no disponible');
    return {comments:rows.filter(row => row.id !== null)};
}));

router.post('/:id/comments',route(async (req,db) => {
    const message = clean(fields(req.body,'message').message,16000);
    const ticket = await accessible(req,db,true);
    const [result] = await db.query('INSERT INTO comments(ticket_id,user_id,message) VALUES(?,?,?)',
        [ticket.id,req.auth.id,message]);
    return {id:result.insertId};
},201));

// CONSULTAR HISTORIAL DE UN TICKET
router.get('/:id/history', route(async (req, db) => {

    // Validar identificador del ticket
    const args = [param(req.params.id)];

    // Aplicar permisos según rol, propiedad y asignación
    const where = scope(req.auth, args);

    // Consultar movimientos en orden cronológico
    const [rows] = await db.query(
        `SELECT
            h.id,
            h.ticket_id,
            h.changed_by,
            u.full_name AS changed_by_name,
            h.old_status_id,
            os.name AS old_status,
            h.new_status_id,
            ns.name AS new_status,
            h.description,
            h.created_at
         FROM tickets t

         LEFT JOIN ticket_history h
            ON h.ticket_id = t.id

         LEFT JOIN users u
            ON u.id = h.changed_by

         LEFT JOIN ticket_status os
            ON os.id = h.old_status_id

         LEFT JOIN ticket_status ns
            ON ns.id = h.new_status_id

         WHERE t.id = ?
           AND ${where}

         ORDER BY h.created_at ASC, h.id ASC`,
        args
    );

    // Verificar existencia y autorización del ticket
    check(rows.length, 404, 'Ticket no disponible');

    // Devolver únicamente movimientos existentes
    return {
        history: rows.filter(row => row.id !== null)
    };
}));

module.exports = router;
