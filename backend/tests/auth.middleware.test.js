const { test, mock } = require('node:test');
const assert = require('node:assert/strict');
const jwt = require('jsonwebtoken');

// Clave exclusiva para pruebas automatizadas
const TEST_SECRET = 'techsupportcloud-unit-test-only';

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

const {
    authenticateToken,
    authorizeRoles
} = require('../middleware/auth.middleware');

// Usuario simulado
const usuarioSimulado = {
    id: 1,
    full_name: 'Usuario de prueba',
    email: 'test@example.com',
    is_active: 1,
    token_version: 1,
    role: 'Administrador'
};

// Generar JWT de prueba
function generarToken(payload) {
    return jwt.sign(payload, TEST_SECRET, {
        algorithm: 'HS256',
        expiresIn: '1h'
    });
}

// Simular solicitud HTTP
function crearRequest(token) {
    return {
        headers: token
            ? { authorization: `Bearer ${token}` }
            : {}
    };
}

// Simular respuesta HTTP
function crearResponse() {
    return {
        statusCode: 200,
        body: null,

        status(code) {
            this.statusCode = code;
            return this;
        },

        json(data) {
            this.body = data;
            return this;
        }
    };
}

// Ejecutar middleware de autenticacion
async function probarAutenticacion(payload, usuario) {

    dbMock.query.mock.resetCalls();

    dbMock.query.mock.mockImplementation(
        async () => [[usuario]]
    );

    const token = generarToken(payload);
    const req = crearRequest(token);
    const res = crearResponse();
    const next = mock.fn();

    await authenticateToken(req, res, next);

    return { req, res, next };
}

// PRUEBA 1: TOKEN VALIDO
test('Acepta JWT con version correcta', async () => {

    const { req, res, next } = await probarAutenticacion(
        {
            id: 1,
            role: 'Administrador',
            token_version: 1
        },
        usuarioSimulado
    );

    assert.equal(res.statusCode, 200);
    assert.equal(next.mock.callCount(), 1);
    assert.equal(req.user.id, 1);
    assert.equal(req.user.role, 'Administrador');
});

// PRUEBA 2: TOKEN SIN VERSION
test('Rechaza JWT sin token_version', async () => {

    const { req, res, next } = await probarAutenticacion(
        {
            id: 1,
            role: 'Administrador'
        },
        usuarioSimulado
    );

    assert.equal(res.statusCode, 401);
    assert.equal(res.body.success, false);
    assert.equal(next.mock.callCount(), 0);
    assert.equal(dbMock.query.mock.callCount(), 0);

    assert.equal(req.user, undefined);
    assert.equal(req.auth, undefined);
});

// PRUEBA 3: VERSION DIFERENTE
test('Rechaza JWT con version desactualizada', async () => {

    const { req, res, next } = await probarAutenticacion(
        {
            id: 1,
            role: 'Administrador',
            token_version: 1
        },
        {
            ...usuarioSimulado,
            token_version: 2
        }
    );

    assert.equal(res.statusCode, 401);
    assert.equal(res.body.success, false);
    assert.equal(next.mock.callCount(), 0);
    assert.equal(dbMock.query.mock.callCount(), 1);

    assert.equal(req.user, undefined);
    assert.equal(req.auth, undefined);
});

// PRUEBA 4: VERSION INVALIDA
test('Rechaza JWT con version invalida', async () => {

    const { req, res, next } = await probarAutenticacion(
        {
            id: 1,
            role: 'Administrador',
            token_version: 0
        },
        usuarioSimulado
    );

    assert.equal(res.statusCode, 401);
    assert.equal(res.body.success, false);
    assert.equal(next.mock.callCount(), 0);
    assert.equal(dbMock.query.mock.callCount(), 0);

    assert.equal(req.user, undefined);
    assert.equal(req.auth, undefined);
});

// PRUEBA 5: ROL DESACTUALIZADO
test('Rechaza JWT cuando cambia el rol', async () => {

    const { req, res, next } = await probarAutenticacion(
        {
            id: 1,
            role: 'Administrador',
            token_version: 1
        },
        {
            ...usuarioSimulado,
            role: 'Usuario'
        }
    );

    assert.equal(res.statusCode, 401);
    assert.equal(res.body.success, false);
    assert.equal(next.mock.callCount(), 0);

    assert.equal(req.user, undefined);
    assert.equal(req.auth, undefined);
});

// PRUEBA 6: CUENTA DESACTIVADA
test('Rechaza acceso de cuenta desactivada', async () => {

    const { req, res, next } = await probarAutenticacion(
        {
            id: 1,
            role: 'Administrador',
            token_version: 1
        },
        {
            ...usuarioSimulado,
            is_active: 0
        }
    );

    assert.equal(res.statusCode, 403);
    assert.equal(res.body.success, false);
    assert.equal(next.mock.callCount(), 0);

    assert.equal(req.user, undefined);
    assert.equal(req.auth, undefined);
});

// PRUEBA 7: PERMISOS INSUFICIENTES
test('Rechaza usuario sin permisos suficientes', () => {

    const req = {
        user: {
            id: 1,
            role: 'Usuario'
        }
    };

    const res = crearResponse();
    const next = mock.fn();

    const middleware = authorizeRoles('Administrador');

    middleware(req, res, next);

    assert.equal(res.statusCode, 403);
    assert.equal(res.body.success, false);
    assert.equal(next.mock.callCount(), 0);
});

// PRUEBA 8: CONTEXTO INTERNO DE AUTENTICACION
test('Genera contexto interno de autenticacion verificado', async () => {

    const { req, res, next } = await probarAutenticacion(
        {
            id: 1,
            role: 'Administrador',
            token_version: 5
        },
        {
            ...usuarioSimulado,
            token_version: 5
        }
    );

    assert.equal(res.statusCode, 200);
    assert.equal(next.mock.callCount(), 1);

    assert.deepEqual(
        req.auth,
        {
            id: 1,
            role: 'Administrador',
            token_version: 5
        }
    );

    assert.equal(dbMock.query.mock.callCount(), 1);

    assert.equal(res.body, null);
});

// PRUEBA 9: INMUTABILIDAD DEL CONTEXTO
test('Protege el contexto interno contra modificaciones', async () => {

    const { req, res, next } = await probarAutenticacion(
        {
            id: 1,
            role: 'Administrador',
            token_version: 1
        },
        usuarioSimulado
    );

    assert.equal(res.statusCode, 200);
    assert.equal(next.mock.callCount(), 1);

    assert.equal(
        Object.isFrozen(req.auth),
        true
    );

    // Intentar modificar el identificador
    assert.equal(
        Reflect.set(req.auth, 'id', 99),
        false
    );

    // Intentar modificar el rol
    assert.equal(
        Reflect.set(req.auth, 'role', 'Usuario'),
        false
    );

    // Intentar modificar la version
    assert.equal(
        Reflect.set(req.auth, 'token_version', 999),
        false
    );

    // Intentar agregar una propiedad
    assert.equal(
        Reflect.set(req.auth, 'extra', true),
        false
    );

    // Intentar eliminar una propiedad
    assert.equal(
        Reflect.deleteProperty(req.auth, 'role'),
        false
    );

    // Confirmar que los datos permanecen intactos
    assert.deepEqual(
        req.auth,
        {
            id: 1,
            role: 'Administrador',
            token_version: 1
        }
    );
});

// PRUEBA 10: SEPARACION DE INFORMACION
test('Mantiene separado el contexto interno de los datos del usuario', async () => {

    const { req, res, next } = await probarAutenticacion(
        {
            id: 1,
            role: 'Administrador',
            token_version: 1
        },
        usuarioSimulado
    );

    assert.equal(res.statusCode, 200);
    assert.equal(next.mock.callCount(), 1);

    // Verificar estructura original de req.user
    assert.deepEqual(
        req.user,
        {
            id: 1,
            full_name: 'Usuario de prueba',
            email: 'test@example.com',
            role: 'Administrador'
        }
    );

    // Verificar estructura interna de req.auth
    assert.deepEqual(
        req.auth,
        {
            id: 1,
            role: 'Administrador',
            token_version: 1
        }
    );

    // Confirmar que son objetos independientes
    assert.notEqual(req.user, req.auth);

    // Confirmar que req.user no contiene datos internos
    assert.equal(
        Object.hasOwn(req.user, 'token_version'),
        false
    );

    assert.equal(
        Object.hasOwn(req.user, 'password_hash'),
        false
    );

    assert.equal(
        Object.hasOwn(req.user, 'auth'),
        false
    );

    // Confirmar que req.auth no contiene datos personales
    assert.equal(
        Object.hasOwn(req.auth, 'full_name'),
        false
    );

    assert.equal(
        Object.hasOwn(req.auth, 'email'),
        false
    );

    assert.equal(
        Object.hasOwn(req.auth, 'password_hash'),
        false
    );
});