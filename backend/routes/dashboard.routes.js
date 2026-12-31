const router = require('express').Router();
const {authenticateToken, authorizeRoles} = require('../middleware/auth.middleware');
const {route, fields, check} = require('./support');
const scope = require('./ticketScope');

router.use(authenticateToken, authorizeRoles('Administrador','Tecnico','Usuario'));

router.get('/summary', route(async (req, db) => {
    fields(req.query);
    const args = [];
    const where = scope(req.auth, args);
    // Filtrar en ON conserva los estados sin tickets para este usuario.
    const [rows] = await db.query(
        `SELECT s.id, s.name, COUNT(t.id) AS count,
                COUNT(CASE WHEN p.name = ? THEN 1 END) AS critical
         FROM ticket_status s
         LEFT JOIN tickets t ON t.status_id=s.id AND ${where}
         LEFT JOIN priorities p ON p.id=t.priority_id
         GROUP BY s.id,s.name ORDER BY s.id`, ['Crítica', ...args]);
    const [[priority]] = await db.query('SELECT id FROM priorities WHERE name=?',['Crítica']);
    check(priority && rows.length,409,'Catálogos incompletos');
    return {
        total: rows.reduce((n,r) => n + r.count,0),
        statuses: rows.map(({id,name,count}) => ({id,name,count})),
        critical: {id:priority.id,count:rows.reduce((n,r) => n + r.critical,0)}
    };
}));

module.exports = router;
