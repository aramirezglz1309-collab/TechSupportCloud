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

module.exports = router;