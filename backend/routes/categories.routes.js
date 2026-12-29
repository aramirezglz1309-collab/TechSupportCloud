const router = require('express').Router();
const { authenticateToken, authorizeRoles } = require('../middleware/auth.middleware');
const { check, param, fields, clean, route } = require('./support');

router.use(authenticateToken, authorizeRoles('Administrador'));

router.get('/', route(async (req, db) => {
    const [categories] = await db.query('SELECT id,name,description,is_active FROM categories ORDER BY name');
    return {categories};
}));

function values(body) {
    const {name,description = ''} = fields(body,'name','description');
    check(typeof description === 'string' && description.trim().length <= 200);
    return [clean(name,80), description.trim() || null];
}

router.post('/', route(async (req, db) => {
    const [result] = await db.query('INSERT INTO categories(name,description,is_active) VALUES(?,?,1)',values(req.body));
    return {id:result.insertId};
},201));

async function lock(db, key) {
    const [[category]] = await db.query('SELECT id FROM categories WHERE id=? FOR UPDATE',[key]);
    check(category,404,'Categoría inexistente');
}

router.patch('/:id', route(async (req, db) => {
    const key = param(req.params.id);
    const data = values(req.body);
    await lock(db,key);
    await db.query('UPDATE categories SET name=?,description=? WHERE id=?',[...data,key]);
}));

router.patch('/:id/status', route(async (req, db) => {
    const key = param(req.params.id);
    const {is_active} = fields(req.body,'is_active');
    check([0,1].includes(is_active));
    await lock(db,key);
    await db.query('UPDATE categories SET is_active=? WHERE id=?',[is_active,key]);
}));

module.exports = router;
