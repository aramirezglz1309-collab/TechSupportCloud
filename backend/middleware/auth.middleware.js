const jwt = require('jsonwebtoken');
const db = require('../config/db');

// Verifica la autenticacion del usuario
async function authenticateToken(req, res, next) {

    const authHeader = req.headers.authorization;

    // Validar encabezado de autenticacion
    if (!authHeader) {
        return res.status(401).json({
            success: false,
            message: 'No se proporcionó un token de autenticación'
        });
    }

    const partes = authHeader.trim().split(/\s+/);

    if (
        partes.length !== 2 ||
        partes[0].toLowerCase() !== 'bearer' ||
        !partes[1]
    ) {
        return res.status(401).json({
            success: false,
            message: 'Formato de autenticación incorrecto'
        });
    }

    const token = partes[1];

    // Verificar configuracion del servidor
    if (!process.env.JWT_SECRET) {
        return res.status(500).json({
            success: false,
            message: 'Error de configuración del servidor'
        });
    }

    let decoded;

    // Verificar token JWT
    try {
        decoded = jwt.verify(
            token,
            process.env.JWT_SECRET,
            { algorithms: ['HS256'] }
        );

        if (
            !decoded ||
            !Number.isInteger(decoded.id) ||
            decoded.id <= 0 ||
            typeof decoded.role !== 'string' ||
            !decoded.role.trim()
        ) {
            return res.status(401).json({
                success: false,
                message: 'Token de autenticación inválido'
            });
        }

        // Validar version de sesion del JWT
        if (
            !Number.isSafeInteger(decoded.token_version) ||
            decoded.token_version <= 0
        ) {
            return res.status(401).json({
                success: false,
                message: 'Sesión desactualizada. Inicia sesión nuevamente.'
            });
        }

    } catch (error) {
        return res.status(401).json({
            success: false,
            message: 'Token inválido o expirado'
        });
    }

    // Consultar informacion actual del usuario
    try {
        const [users] = await db.query(
            `SELECT
                users.id,
                users.full_name,
                users.email,
                users.is_active,
                users.token_version,
                roles.name AS role
            FROM users
            INNER JOIN roles ON users.role_id = roles.id
            WHERE users.id = ?`,
            [decoded.id]
        );

        if (users.length === 0) {
            return res.status(401).json({
                success: false,
                message: 'El usuario no existe'
            });
        }

        const user = users[0];

        // Verificar estado de la cuenta
        if (!user.is_active) {
            return res.status(403).json({
                success: false,
                code: 'INACTIVE_ACCOUNT',
                message: 'Esta cuenta está desactivada'
            });
        }

        // Verificar cambios de rol
        if (decoded.role !== user.role) {
            return res.status(401).json({
                success: false,
                message: 'Tus permisos han cambiado. Inicia sesión nuevamente.'
            });
        }

        // Verificar version actual de la sesion
        if (decoded.token_version !== user.token_version) {
            return res.status(401).json({
                success: false,
                message: 'Tu sesión ha sido invalidada. Inicia sesión nuevamente.'
            });
        }

        // Guardar informacion verificada del usuario
        req.user = {
            id: user.id,
            full_name: user.full_name,
            email: user.email,
            role: user.role
        };

        // Guardar contexto interno de autenticacion
        // para revalidaciones dentro de transacciones
        req.auth = Object.freeze({
            id: decoded.id,
            role: decoded.role,
            token_version: decoded.token_version
        });

        next();

    } catch (error) {
        console.error(
            'Error al verificar usuario:',
            error.message
        );

        return res.status(500).json({
            success: false,
            message: 'Error interno al verificar la sesión'
        });
    }
}

// Comprueba los permisos del usuario
function authorizeRoles(...allowedRoles) {

    return (req, res, next) => {

        if (!req.user) {
            return res.status(401).json({
                success: false,
                message: 'Autenticación requerida'
            });
        }

        if (!allowedRoles.includes(req.user.role)) {
            return res.status(403).json({
                success: false,
                message: 'No tienes permisos para realizar esta acción'
            });
        }

        next();
    };
}

module.exports = {
    authenticateToken,
    authorizeRoles
};
