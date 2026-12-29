const db = require('../config/db');

class RequestError extends Error {
    constructor(status, message) {
        super(message);
        this.status = status;
    }
}

function check(ok, status = 400, message = 'Datos inválidos') {
    if (!ok) throw new RequestError(status, message);
}

function id(value) {
    check(Number.isInteger(value) && value > 0 && value <= 2147483647);
    return value;
}

function param(value) {
    check(typeof value === 'string' && /^[1-9]\d*$/.test(value));
    return id(Number(value));
}

function fields(body, ...keys) {
    check(body && typeof body === 'object' && !Array.isArray(body) &&
        Object.keys(body).every(k => keys.includes(k)));
    return body;
}

function clean(value, max) {
    check(typeof value === 'string' && value.trim() && value.trim().length <= max);
    return value.trim();
}

// Una sola conexión por escritura. Revalidar la sesión antes de bloquear recursos.
function route(fn, status = 200) {
    return async (req, res) => {
        let conn;
        try {
            res.set('Cache-Control','no-store');
            if (!['GET','HEAD'].includes(req.method)) {
                conn = await db.getConnection();
                await conn.beginTransaction();
                const [[actor]] = await conn.query(
                    `SELECT u.token_version, u.is_active, r.name AS role
                     FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=? FOR SHARE`,
                    [req.auth.id]);
                check(actor?.is_active === 1 && actor.role === req.auth.role &&
                    actor.token_version === req.auth.token_version, 401, 'Sesión invalidada');
            }
            const result = await fn(req, conn || db);
            if (conn) await conn.commit();
            res.status(status).json({success:true, ...result});
        } catch (err) {
            if (conn) {
                try { await conn.rollback(); }
                catch { conn.destroy(); conn = null; }
            }
            if (err instanceof RequestError) {
                return res.status(err.status).json({success:false, message:err.message});
            }
            if (err.code === 'ER_DUP_ENTRY') {
                return res.status(409).json({success:false, message:'Registro duplicado'});
            }
            res.status(500).json({success:false, message:'No se pudo completar la operación'});
        } finally {
            conn?.release();
        }
    };
}

module.exports = {check, id, param, fields, clean, route};
