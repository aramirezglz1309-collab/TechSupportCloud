const express = require('express');
const db = require('../config/db');

const {
    authenticateToken,
    authorizeRoles
} = require('../middleware/auth.middleware');

const router = express.Router();

// Proteger todas las rutas de administracion de usuarios
router.use(
    authenticateToken,
    authorizeRoles('Administrador')
);

// Evitar almacenamiento en cache de informacion administrativa
router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
});

// Validar numeros enteros positivos
function esEnteroPositivo(valor) {
    return (
        typeof valor === 'string' &&
        /^[1-9]\d*$/.test(valor) &&
        Number.isSafeInteger(Number(valor))
    );
}

// LISTAR Y BUSCAR USUARIOS
router.get('/', async (req, res) => {
    try {
        const {
            search,
            role_id,
            is_active,
            page = '1',
            limit = '20'
        } = req.query;

        // Validar parametro de busqueda
        if (
            search !== undefined &&
            (
                typeof search !== 'string' ||
                search.length > 150
            )
        ) {
            return res.status(400).json({
                success: false,
                message: 'El parámetro de búsqueda no es válido'
            });
        }

        // Validar filtro de rol
        if (
            role_id !== undefined &&
            (
                !esEnteroPositivo(role_id) ||
                Number(role_id) > 2147483647
            )
        ) {
            return res.status(400).json({
                success: false,
                message: 'El identificador del rol no es válido'
            });
        }

        // Validar estado de cuenta
        if (
            is_active !== undefined &&
            is_active !== '0' &&
            is_active !== '1'
        ) {
            return res.status(400).json({
                success: false,
                message: 'El estado debe ser 0 o 1'
            });
        }

        // Validar numero de pagina
        if (!esEnteroPositivo(page)) {
            return res.status(400).json({
                success: false,
                message: 'El número de página no es válido'
            });
        }

        // Validar limite de resultados
        if (
            !esEnteroPositivo(limit) ||
            Number(limit) > 100
        ) {
            return res.status(400).json({
                success: false,
                message: 'El límite debe estar entre 1 y 100'
            });
        }

        const pagina = Number(page);
        const limite = Number(limit);
        const offset = (pagina - 1) * limite;

        // Validar desplazamiento de resultados
        if (!Number.isSafeInteger(offset)) {
            return res.status(400).json({
                success: false,
                message: 'El número de página excede el límite permitido'
            });
        }

        // Construir filtros de consulta
        const condiciones = [];
        const parametros = [];

        // Buscar por nombre o correo electronico
        if (search !== undefined && search.trim()) {

            const texto = search.trim().replace(
                /[!%_]/g,
                caracter => `!${caracter}`
            );

            const busqueda = `%${texto}%`;

            condiciones.push(
                `(users.full_name LIKE ? ESCAPE '!'
                  OR users.email LIKE ? ESCAPE '!')`
            );

            parametros.push(busqueda, busqueda);
        }

        // Filtrar por rol
        if (role_id !== undefined) {
            condiciones.push('users.role_id = ?');
            parametros.push(Number(role_id));
        }

        // Filtrar por estado de cuenta
        if (is_active !== undefined) {
            condiciones.push('users.is_active = ?');
            parametros.push(Number(is_active));
        }

        // Construir clausula WHERE
        const where = condiciones.length > 0
            ? `WHERE ${condiciones.join(' AND ')}`
            : '';

        // Contar usuarios que cumplen los filtros
        const [conteo] = await db.query(
            `SELECT COUNT(*) AS total
             FROM users
             INNER JOIN roles ON users.role_id = roles.id
             ${where}`,
            parametros
        );

        const total = Number(conteo[0].total);

        // Consultar usuarios
        const [usuarios] = await db.query(
            `SELECT
                users.id,
                users.full_name,
                users.email,
                users.role_id,
                roles.name AS role,
                users.is_active,
                users.created_at
             FROM users
             INNER JOIN roles ON users.role_id = roles.id
             ${where}
             ORDER BY users.id ASC
             LIMIT ? OFFSET ?`,
            [...parametros, limite, offset]
        );

        // Devolver resultados y paginacion
        return res.status(200).json({
            success: true,
            users: usuarios,
            pagination: {
                page: pagina,
                limit: limite,
                total,
                total_pages: Math.ceil(total / limite)
            }
        });

    } catch (error) {
        console.error(
            'Error al consultar usuarios:',
            error.message
        );

        return res.status(500).json({
            success: false,
            message: 'Error interno al consultar usuarios'
        });
    }
});

// LISTAR ROLES DISPONIBLES
router.get('/roles', async (req, res) => {
    try {

        const [roles] = await db.query(
            `SELECT
                id,
                name,
                description
             FROM roles
             ORDER BY id ASC`
        );

        return res.status(200).json({
            success: true,
            roles
        });

    } catch (error) {
        console.error(
            'Error al consultar roles:',
            error.message
        );

        return res.status(500).json({
            success: false,
            message: 'Error interno al consultar roles'
        });
    }
});

// CONSULTAR UN USUARIO
router.get('/:id', async (req, res) => {
    const { id } = req.params;
    if (!esEnteroPositivo(id) || Number(id) > 2147483647) {
        return res.status(400).json({ success:false, message:'Identificador inválido' });
    }
    const [[user]] = await db.query(
        `SELECT u.id, u.full_name, u.email, u.role_id, r.name AS role, u.is_active, u.created_at
         FROM users u JOIN roles r ON r.id=u.role_id WHERE u.id=?`, [Number(id)]);
    if (!user) return res.status(404).json({success:false, message:'Usuario inexistente'});
    res.json({success:true, user});
});

router.patch('/:id/role', (req, res) => actualizarUsuario(req, res, 'role_id'));
router.patch('/:id/status', (req, res) => actualizarUsuario(req, res, 'is_active'));

async function actualizarUsuario(req, res, campo) {
    const estado = campo === 'is_active';

    const { id } = req.params;

    // Validar identificador del usuario
    if (
        !esEnteroPositivo(id) ||
        Number(id) > 2147483647
    ) {
        return res.status(400).json({
            success: false,
            message: 'El identificador del usuario no es válido'
        });
    }

    const body = req.body;

    // Validar estructura del cuerpo de la solicitud
    if (
        !body ||
        typeof body !== 'object' ||
        Array.isArray(body) ||
        Object.keys(body).length !== 1 ||
        !Object.hasOwn(body, campo)
    ) {
        return res.status(400).json({
            success: false,
            message: 'La solicitud debe contener únicamente ' + campo
        });
    }

    const { role_id } = body;

    // Validar identificador del nuevo rol
    if (
        estado ? ![0, 1].includes(body.is_active) :
        !Number.isSafeInteger(role_id) ||
        role_id <= 0 ||
        role_id > 2147483647
    ) {
        return res.status(400).json({
            success: false,
            message: estado ? 'is_active debe ser 0 o 1' : 'El identificador del rol no es válido'
        });
    }

    // Verificar contexto interno de autenticacion
    if (
        !req.auth ||
        !req.user ||
        req.auth.id !== req.user.id ||
        req.auth.role !== 'Administrador' ||
        !Number.isSafeInteger(req.auth.token_version) ||
        req.auth.token_version <= 0
    ) {
        return res.status(401).json({
            success: false,
            message: 'Contexto de autenticación inválido'
        });
    }

    const usuarioId = Number(id);

    let conexion;
    let transaccionActiva = false;

    // Cancelar una operacion administrativa
    async function cancelarOperacion(status, message) {

        await conexion.rollback();

        transaccionActiva = false;

        return res.status(status).json({
            success: false,
            message
        });
    }

    try {

        // Obtener una conexion exclusiva del pool
        conexion = await db.getConnection();

        // Iniciar transaccion
        await conexion.beginTransaction();

        transaccionActiva = true;

        // Bloqueo comun para operaciones administrativas
        // que puedan afectar a los administradores activos
        const [rolesAdministrador] = await conexion.query(
            `SELECT id
             FROM roles
             WHERE name = ?
             FOR UPDATE`,
            ['Administrador']
        );

        if (rolesAdministrador.length !== 1) {
            throw new Error(
                'No se encontró el rol Administrador'
            );
        }

        const administradorRoleId = rolesAdministrador[0].id;

        // Revalidar al administrador solicitante
        const [solicitantes] = await conexion.query(
            `SELECT
                id,
                role_id,
                is_active,
                token_version
             FROM users
             WHERE id = ?
             FOR UPDATE`,
            [req.auth.id]
        );

        if (solicitantes.length === 0) {
            return await cancelarOperacion(
                401,
                'El usuario solicitante no existe'
            );
        }

        const solicitante = solicitantes[0];

        // Comprobar que la cuenta sigue activa
        if (solicitante.is_active !== 1) {
            return await cancelarOperacion(
                403,
                'Esta cuenta está desactivada'
            );
        }

        // Comprobar que conserva permisos administrativos
        if (solicitante.role_id !== administradorRoleId) {
            return await cancelarOperacion(
                401,
                'Tus permisos han cambiado. Inicia sesión nuevamente.'
            );
        }

        // Comprobar que la sesion sigue siendo valida
        if (
            solicitante.token_version !==
            req.auth.token_version
        ) {
            return await cancelarOperacion(
                401,
                'Tu sesión ha sido invalidada. Inicia sesión nuevamente.'
            );
        }

        // Consultar y bloquear al usuario objetivo
        const [usuarios] = await conexion.query(
            `SELECT
                id,
                full_name,
                email,
                role_id,
                is_active,
                token_version
             FROM users
             WHERE id = ?
             FOR UPDATE`,
            [usuarioId]
        );

        if (usuarios.length === 0) {
            return await cancelarOperacion(
                404,
                'El usuario no existe'
            );
        }

        const usuario = usuarios[0];

        // Consultar el rol solicitado
        const [roles] = await conexion.query(
            `SELECT
                id,
                name
             FROM roles
             WHERE id = ?
             FOR SHARE`,
            [estado ? usuario.role_id : role_id]
        );

        if (roles.length === 0) {
            return await cancelarOperacion(
                404,
                'El rol solicitado no existe'
            );
        }

        const nuevoRol = roles[0];

        // Construir respuesta sin informacion sensible
        const usuarioRespuesta = {
            id: usuario.id,
            full_name: usuario.full_name,
            email: usuario.email,
            role_id: nuevoRol.id,
            role: nuevoRol.name,
            is_active: estado ? body.is_active : usuario.is_active
        };

        // Evitar cambios innecesarios
        if (usuario[campo] === body[campo]) {

            await conexion.commit();

            transaccionActiva = false;

            return res.status(200).json({
                success: true,
                message: 'El usuario ya tiene el valor solicitado',
                changed: false,
                user: usuarioRespuesta
            });
        }

        // Proteger al ultimo administrador activo
        if (
            usuario.role_id === administradorRoleId &&
            usuario.is_active === 1 &&
            (estado || nuevoRol.id !== administradorRoleId)
        ) {

            const [administradoresRestantes] =
                await conexion.query(
                    `SELECT id
                     FROM users
                     WHERE role_id = ?
                       AND is_active = 1
                       AND id <> ?
                     FOR UPDATE`,
                    [
                        administradorRoleId,
                        usuarioId
                    ]
                );

            if (administradoresRestantes.length === 0) {
                return await cancelarOperacion(
                    409,
                    'Debe quedar al menos un administrador activo'
                );
            }
        }

        // Verificar que la version puede incrementarse
        // sin exceder el limite de INT UNSIGNED
        if (
            !Number.isSafeInteger(usuario.token_version) ||
            usuario.token_version <= 0 ||
            usuario.token_version >= 4294967295
        ) {
            throw new Error(
                'La versión de sesión no puede incrementarse'
            );
        }

        // Campo definido por la ruta. Invalidar sesiones anteriores.
        const [resultado] = await conexion.query(
            `UPDATE users
             SET
                ${campo} = ?,
                token_version = token_version + 1
             WHERE id = ?`,
            [
                body[campo],
                usuarioId
            ]
        );

        // Confirmar que se actualizo exactamente un usuario
        if (resultado.affectedRows !== 1) {
            throw new Error(
                'No se pudo actualizar exactamente un usuario'
            );
        }

        // Confirmar transaccion
        await conexion.commit();

        transaccionActiva = false;

        return res.status(200).json({
            success: true,
            message: estado ? 'Estado actualizado correctamente' : 'Rol actualizado correctamente',
            changed: true,
            user: usuarioRespuesta
        });

    } catch (error) {

        // Revertir cambios ante cualquier error
        if (conexion && transaccionActiva) {

            try {

                await conexion.rollback();

                transaccionActiva = false;

            } catch (rollbackError) {

                console.error(
                    'Error al revertir cambio de usuario:',
                    rollbackError.message
                );

                // Descartar conexion si no se pudo revertir
                conexion.destroy();

                conexion = null;
                transaccionActiva = false;
            }
        }

        console.error(
            'Error al actualizar usuario:',
            error.message
        );

        return res.status(500).json({
            success: false,
            message: 'Error interno al actualizar el usuario'
        });

    } finally {

        // Devolver la conexion al pool
        if (conexion) {
            conexion.release();
        }
    }
}

module.exports = router;
