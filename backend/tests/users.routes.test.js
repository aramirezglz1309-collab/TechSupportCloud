const { test, mock, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const express = require('express');
const jwt = require('jsonwebtoken');

// Clave exclusiva para pruebas automatizadas
const TEST_SECRET = 'techsupportcloud-users-test-only';

process.env.JWT_SECRET = TEST_SECRET;

// Simular el modulo de conexion a MySQL
const dbPath = require.resolve('../config/db');

const dbMock = {
    query: mock.fn()
};

require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: dbMock
};

// Importar el modulo real de usuarios
const usersRoutes = require('../routes/users.routes');

// Usuario administrador simulado
const administrador = {
    id: 1,
    full_name: 'Administrador de prueba',
    email: 'admin@example.com',
    role: 'Administrador',
    is_active: 1,
    token_version: 1
};

// Registros simulados para el listado
const usuariosSimulados = [
    {
        id: 1,
        full_name: 'Administrador de prueba',
        email: 'admin@example.com',
        role_id: 1,
        role: 'Administrador',
        is_active: 1,
        created_at: '2026-01-01T00:00:00.000Z'
    },
    {
        id: 2,
        full_name: 'Tecnico de prueba',
        email: 'tecnico@example.com',
        role_id: 2,
        role: 'Tecnico',
        is_active: 1,
        created_at: '2026-01-01T00:00:00.000Z'
    },
    {
        id: 3,
        full_name: 'Usuario de prueba',
        email: 'usuario@example.com',
        role_id: 3,
        role: 'Usuario',
        is_active: 0,
        created_at: '2026-01-01T00:00:00.000Z'
    }
];

let servidor;
let baseURL;

// Generar JWT exclusivo para pruebas
function generarToken(usuario = administrador) {
    return jwt.sign(
        {
            id: usuario.id,
            role: usuario.role,
            token_version: usuario.token_version
        },
        TEST_SECRET,
        {
            algorithm: 'HS256',
            expiresIn: '1h'
        }
    );
}

// Configurar respuestas simuladas de MySQL
function configurarDB({
    usuario = administrador,
    registros = usuariosSimulados,
    total = registros.length,
    errorListado = false
} = {}) {

    dbMock.query.mock.mockImplementation(
        async (sql, parametros = []) => {

            const consulta = sql
                .replace(/\s+/g, ' ')
                .trim();

            // Consulta de autenticacion
            if (
                consulta.includes('users.token_version') &&
                consulta.includes('WHERE users.id')
            ) {
                assert.deepEqual(parametros, [usuario.id]);

                return [[usuario]];
            }

            // Consulta de conteo
            if (consulta.includes('COUNT(*) AS total')) {

                if (errorListado) {
                    throw new Error('Error simulado de MySQL');
                }

                return [[{ total }]];
            }

            // Consulta de listado
            if (
                consulta.includes('ORDER BY users.id ASC') &&
                consulta.includes('LIMIT ? OFFSET ?')
            ) {
                const limite = parametros[parametros.length - 2];
                const offset = parametros[parametros.length - 1];

                return [
                    registros.slice(offset, offset + limite)
                ];
            }

            throw new Error(
                'Consulta SQL no contemplada en las pruebas'
            );
        }
    );
}

// Realizar solicitud HTTP al servidor temporal
async function solicitar(
    ruta = '',
    token = generarToken()
) {
    const headers = {};

    if (token !== null) {
        headers.Authorization = `Bearer ${token}`;
    }

    const response = await fetch(
        `${baseURL}/api/users${ruta}`,
        { headers }
    );

    return {
        status: response.status,
        headers: response.headers,
        body: await response.json()
    };
}

// Iniciar servidor temporal
before(async () => {

    const app = express();

    app.use(express.json());
    app.use('/api/users', usersRoutes);

    await new Promise((resolve, reject) => {

        servidor = app.listen(0, '127.0.0.1', resolve);

        servidor.once('error', reject);
    });

    const puerto = servidor.address().port;

    baseURL = `http://127.0.0.1:${puerto}`;
});

// Restablecer datos simulados antes de cada prueba
beforeEach(() => {

    dbMock.query.mock.resetCalls();

    configurarDB();
});

// Cerrar servidor temporal
after(async () => {

    if (servidor) {
        await new Promise((resolve, reject) => {

            servidor.close(error => {

                if (error) {
                    reject(error);
                    return;
                }

                resolve();
            });
        });
    }
});

// PRUEBA 1: ADMINISTRADOR AUTENTICADO
test('Permite consultar usuarios al administrador', async () => {

    const resultado = await solicitar();

    assert.equal(resultado.status, 200);
    assert.equal(resultado.body.success, true);
    assert.equal(resultado.body.users.length, 3);
    assert.equal(resultado.body.pagination.total, 3);

    assert.equal(
        resultado.headers.get('cache-control'),
        'no-store'
    );

    for (const usuario of resultado.body.users) {

        assert.equal(
            Object.hasOwn(usuario, 'password_hash'),
            false
        );

        assert.equal(
            Object.hasOwn(usuario, 'token_version'),
            false
        );
    }

    assert.equal(dbMock.query.mock.callCount(), 3);
});

// PRUEBA 2: TECNICO AUTENTICADO
test('Rechaza acceso administrativo de un tecnico', async () => {

    const tecnico = {
        ...administrador,
        id: 2,
        role: 'Tecnico'
    };

    configurarDB({ usuario: tecnico });

    const resultado = await solicitar(
        '',
        generarToken(tecnico)
    );

    assert.equal(resultado.status, 403);
    assert.equal(resultado.body.success, false);

    // Solo debe ejecutarse la consulta de autenticacion
    assert.equal(dbMock.query.mock.callCount(), 1);
});

// PRUEBA 3: USUARIO AUTENTICADO
test('Rechaza acceso administrativo de un usuario', async () => {

    const usuario = {
        ...administrador,
        id: 3,
        role: 'Usuario'
    };

    configurarDB({ usuario });

    const resultado = await solicitar(
        '',
        generarToken(usuario)
    );

    assert.equal(resultado.status, 403);
    assert.equal(resultado.body.success, false);
    assert.equal(dbMock.query.mock.callCount(), 1);
});

// PRUEBA 4: ADMINISTRADOR DESACTIVADO
test('Rechaza acceso de administrador desactivado', async () => {

    configurarDB({
        usuario: {
            ...administrador,
            is_active: 0
        }
    });

    const resultado = await solicitar();

    assert.equal(resultado.status, 403);
    assert.equal(resultado.body.success, false);
    assert.equal(dbMock.query.mock.callCount(), 1);
});

// PRUEBA 5: SESION INVALIDADA
test('Rechaza administrador con sesion invalidada', async () => {

    configurarDB({
        usuario: {
            ...administrador,
            token_version: 2
        }
    });

    const resultado = await solicitar();

    assert.equal(resultado.status, 401);
    assert.equal(resultado.body.success, false);
    assert.equal(dbMock.query.mock.callCount(), 1);
});

// PRUEBA 6: SOLICITUD SIN TOKEN
test('Rechaza listado sin token de autenticacion', async () => {

    const resultado = await solicitar('', null);

    assert.equal(resultado.status, 401);
    assert.equal(resultado.body.success, false);
    assert.equal(dbMock.query.mock.callCount(), 0);
});

// PRUEBA 7: TOKEN INVALIDO
test('Rechaza listado con token invalido', async () => {

    const resultado = await solicitar(
        '',
        'token_invalido'
    );

    assert.equal(resultado.status, 401);
    assert.equal(resultado.body.success, false);
    assert.equal(dbMock.query.mock.callCount(), 0);
});

// PRUEBA 8: PAGINACION CON MULTIPLES USUARIOS
test('Pagina correctamente multiples usuarios simulados', async () => {

    const primera = await solicitar('?page=1&limit=2');

    assert.equal(primera.status, 200);
    assert.equal(primera.body.success, true);

    assert.deepEqual(
        primera.body.users.map(usuario => usuario.id),
        [1, 2]
    );

    assert.deepEqual(
        primera.body.pagination,
        {
            page: 1,
            limit: 2,
            total: 3,
            total_pages: 2
        }
    );

    const segunda = await solicitar('?page=2&limit=2');

    assert.equal(segunda.status, 200);
    assert.equal(segunda.body.success, true);

    assert.deepEqual(
        segunda.body.users.map(usuario => usuario.id),
        [3]
    );

    assert.deepEqual(
        segunda.body.pagination,
        {
            page: 2,
            limit: 2,
            total: 3,
            total_pages: 2
        }
    );

    const tercera = await solicitar('?page=3&limit=2');

    assert.equal(tercera.status, 200);
    assert.equal(tercera.body.success, true);
    assert.deepEqual(tercera.body.users, []);
    assert.equal(tercera.body.pagination.total, 3);

    assert.equal(dbMock.query.mock.callCount(), 9);

    const llamadas = dbMock.query.mock.calls;

    assert.deepEqual(llamadas[2].arguments[1], [2, 0]);
    assert.deepEqual(llamadas[5].arguments[1], [2, 2]);
    assert.deepEqual(llamadas[8].arguments[1], [2, 4]);
});

// PRUEBA 9: CUENTAS DESACTIVADAS
test('Consulta cuentas desactivadas simuladas', async () => {

    const desactivados = usuariosSimulados.filter(
        usuario => usuario.is_active === 0
    );

    configurarDB({
        registros: desactivados
    });

    const resultado = await solicitar('?is_active=0');

    assert.equal(resultado.status, 200);
    assert.equal(resultado.body.success, true);
    assert.equal(resultado.body.users.length, 1);
    assert.equal(resultado.body.users[0].is_active, 0);
    assert.equal(resultado.body.pagination.total, 1);

    const llamadas = dbMock.query.mock.calls;

    assert.equal(llamadas.length, 3);

    assert.match(
        llamadas[1].arguments[0],
        /users\.is_active\s*=\s*\?/
    );

    assert.match(
        llamadas[2].arguments[0],
        /users\.is_active\s*=\s*\?/
    );

    assert.deepEqual(
        llamadas[1].arguments[1],
        [0]
    );

    assert.deepEqual(
        llamadas[2].arguments[1],
        [0, 20, 0]
    );
});

// PRUEBA 10: PARAMETROS INCORRECTOS
test('Rechaza parametros de consulta incorrectos', async () => {

    const casos = [
        '?limit=101',
        '?limit=0',
        '?page=0',
        '?page=-1',
        '?page=1.5',
        '?role_id=-1',
        '?role_id=2147483648',
        '?is_active=2',
        '?search=' + 'a'.repeat(151),
        '?role_id=1&role_id=2'
    ];

    for (const ruta of casos) {

        dbMock.query.mock.resetCalls();

        const resultado = await solicitar(ruta);

        assert.equal(
            resultado.status,
            400,
            `Parametro no rechazado: ${ruta}`
        );

        assert.equal(resultado.body.success, false);

        // Solo debe ejecutarse la autenticacion
        assert.equal(dbMock.query.mock.callCount(), 1);
    }
});

// PRUEBA 11: BUSQUEDA SIN COINCIDENCIAS
test('Devuelve listado vacio cuando no hay coincidencias', async () => {

    configurarDB({
        registros: [],
        total: 0
    });

    const resultado = await solicitar(
        '?search=inexistente'
    );

    assert.equal(resultado.status, 200);
    assert.equal(resultado.body.success, true);
    assert.deepEqual(resultado.body.users, []);

    assert.deepEqual(
        resultado.body.pagination,
        {
            page: 1,
            limit: 20,
            total: 0,
            total_pages: 0
        }
    );

    const llamadas = dbMock.query.mock.calls;

    assert.equal(llamadas.length, 3);

    assert.deepEqual(
        llamadas[1].arguments[1],
        ['%inexistente%', '%inexistente%']
    );

    assert.deepEqual(
        llamadas[2].arguments[1],
        ['%inexistente%', '%inexistente%', 20, 0]
    );
});

// PRUEBA 12: ERROR DE MYSQL
test('Controla errores de MySQL durante el listado', async () => {

    configurarDB({
        errorListado: true
    });

    const resultado = await solicitar();

    assert.equal(resultado.status, 500);
    assert.equal(resultado.body.success, false);

    assert.equal(
        resultado.body.message,
        'Error interno al consultar usuarios'
    );

    assert.equal(dbMock.query.mock.callCount(), 2);
});