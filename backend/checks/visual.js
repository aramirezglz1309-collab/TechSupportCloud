// ENTORNO TEMPORAL DE PRUEBAS VISUALES
// TechSupport Cloud
// Ejecutar desde backend con: node checks/visual.js

const express = require('express');
const crypto = require('node:crypto');
const path = require('node:path');
const bcrypt = require('bcryptjs');
const assert = require('node:assert/strict');
const pool = require('../config/db');

// CONFIGURACION DEL ENTORNO

const PORT = 3001;
const HOST = '127.0.0.1';

// Clave JWT independiente y temporal
process.env.JWT_SECRET = crypto.randomBytes(32).toString('hex');

// Prefijo aleatorio para aislar las tablas temporales
const prefix = 'visual_' +
    crypto.randomBytes(10).toString('hex') + '_';

// Tablas necesarias para las pruebas visuales
const tables = [
    'users',
    'roles',
    'categories',
    'tickets',
    'priorities',
    'ticket_status',
    'ticket_history',
    'comments'
];

// Identificar las tablas utilizadas en las consultas
const pattern = new RegExp(
    '\\b(' + tables.join('|') + ')\\b',
    'g'
);

// Variables del entorno temporal
let connection;
let server;

// CREAR TABLAS TEMPORALES

async function crearTablasTemporales() {

    console.log('Creando tablas temporales...');

    for (const name of tables) {

        await connection.query(
            'CREATE TEMPORARY TABLE ' +
            prefix + name +
            ' LIKE ' + name
        );
    }

    console.log('Tablas temporales creadas correctamente.');
}

// CONSULTAS AISLADAS DE PRUEBA

function query(sql, args = []) {

    assert.ok(
        connection,
        'Conexión temporal no disponible'
    );

    assert.ok(
        typeof sql === 'string',
        'Consulta SQL inválida'
    );

    // Sustituir las tablas conocidas
    let statement = sql.replace(
        pattern,
        prefix + '$1'
    );

    // Segunda tabla temporal para el historial
    statement = statement.replace(
        new RegExp(
            '\\b' + prefix + 'ticket_status\\s+ns\\b',
            'i'
        ),
        prefix + 'ticket_status_new ns'
    );

    const consulta = statement.trim();

    // Tablas temporales autorizadas
    const permitidas = new Set(
        [...tables, 'ticket_status_new'].map(
            nombre => prefix + nombre
        )
    );

    // Permitir exclusivamente consultas previstas
    assert.ok(
        /^(SELECT|INSERT INTO|UPDATE)\s/i.test(consulta),
        'Operación SQL no autorizada'
    );

    // Impedir múltiples instrucciones
    assert.ok(
        !consulta.includes(';'),
        'No se permiten instrucciones SQL múltiples'
    );

    // Comprobar las tablas utilizadas
    const referencias = [
        ...consulta.matchAll(
            /\b(?:FROM|JOIN|INSERT\s+INTO|UPDATE)\s+([a-zA-Z0-9_]+)/gi
        )
    ];

    assert.ok(
        referencias.length > 0,
        'Consulta sin tabla temporal reconocida'
    );

    for (const referencia of referencias) {

        assert.ok(
            permitidas.has(referencia[1]),
            'Referencia a tabla no autorizada'
        );
    }

    return connection.query(statement, args);
}

// CONFIGURAR CONEXION TEMPORAL DE PRUEBAS

async function configurarConexion() {

    console.log('Iniciando entorno de pruebas visuales...');

    // Obtener una conexión exclusiva
    connection = await pool.getConnection();

    console.log('Conexión MySQL establecida.');

    // Crear tablas temporales independientes
    await crearTablasTemporales();

    // Adaptador de conexión para las rutas del CRM
    const dbTemporal = {

        query,

        getConnection: async () => dbTemporal,

        beginTransaction: () =>
            connection.beginTransaction(),

        commit: () =>
            connection.commit(),

        rollback: () =>
            connection.rollback(),

        // Mantener la conexión mientras el servidor esté activo
        release() {},

        // Descartar la conexión ante un error crítico
        destroy() {
            connection.destroy();
        }
    };

    // Sustituir la conexión únicamente en este proceso
    const dbPath = require.resolve('../config/db');

    require.cache[dbPath].exports = dbTemporal;

    console.log('Adaptador de pruebas configurado.');
}

// CERRAR ENTORNO DE PRUEBAS VISUALES

let cerrando = false;

async function cerrarEntorno() {

    if (cerrando) return;

    cerrando = true;

    console.log('\nCerrando entorno de pruebas...');

    try {

        // Detener servidor temporal
        if (server && server.listening) {

            await new Promise(resolve => {
                server.close(resolve);
            });
        }

        // Destruir conexión y sus tablas temporales
        if (connection) {
            connection.destroy();
            connection = null;
        }

        // Cerrar pool de conexiones
        await pool.end();

        console.log('Entorno temporal cerrado correctamente.');

    } catch (error) {

        console.error(
            'Error al cerrar el entorno temporal.'
        );

        process.exitCode = 1;
    }
}

// Detectar cierre manual mediante Ctrl + C
process.once('SIGINT', cerrarEntorno);
process.once('SIGTERM', cerrarEntorno);

// CREAR CATALOGOS TEMPORALES

async function crearCatalogos() {

    console.log('Creando catálogos temporales...');

    const catalogos = {

        roles: [
            'Administrador',
            'Tecnico',
            'Usuario'
        ],

        priorities: [
            'Baja',
            'Media',
            'Alta',
            'Crítica'
        ],

        ticket_status: [
            'Nuevo',
            'Asignado',
            'En proceso',
            'Resuelto',
            'Cerrado',
            'Reabierto'
        ]
    };

    // Insertar registros en los catálogos temporales
    for (const [tabla, nombres] of Object.entries(catalogos)) {

        for (const nombre of nombres) {

            await query(
                'INSERT INTO ' + tabla + ' (name) VALUES (?)',
                [nombre]
            );
        }
    }

    // Crear segunda tabla temporal para el historial
    await connection.query(
        'CREATE TEMPORARY TABLE ' +
        prefix + 'ticket_status_new ' +
        'LIKE ' + prefix + 'ticket_status'
    );

    // Copiar los estados temporales
    await connection.query(
        'INSERT INTO ' + prefix + 'ticket_status_new ' +
        'SELECT * FROM ' + prefix + 'ticket_status'
    );

    console.log('Catálogos temporales creados correctamente.');
}


// CREAR CATEGORIAS TEMPORALES

async function crearCategorias() {

    console.log('Creando categorías temporales...');

    const categorias = [

        {
            name: 'Hardware',
            description: 'Incidencias de equipos y componentes'
        },

        {
            name: 'Software',
            description: 'Incidencias de aplicaciones y programas'
        },

        {
            name: 'Redes',
            description: 'Incidencias de conectividad y red'
        },

        {
            name: 'Accesos',
            description: 'Incidencias de acceso a sistemas'
        }
    ];

    for (const categoria of categorias) {

        await query(
            `INSERT INTO categories
                (name, description, is_active)
             VALUES (?, ?, 1)`,
            [
                categoria.name,
                categoria.description
            ]
        );
    }

    console.log('Categorías temporales creadas correctamente.');
}


// CREAR USUARIOS TEMPORALES

async function crearUsuarios(passwordTemporal) {

    console.log('Creando usuarios temporales...');

    // Validar contraseña exclusiva de pruebas
    assert.ok(
        typeof passwordTemporal === 'string' &&
        passwordTemporal.length >= 12 &&
        Buffer.byteLength(passwordTemporal, 'utf8') <= 72,
        'La contraseña temporal no cumple los requisitos'
    );

    // Generar hash mediante bcrypt
    const passwordHash = await bcrypt.hash(
        passwordTemporal,
        12
    );

    const usuarios = [

        {
            full_name: 'Administrador de prueba',
            email: 'admin@example.invalid',
            role: 'Administrador'
        },

        {
            full_name: 'Técnico de prueba',
            email: 'tecnico@example.invalid',
            role: 'Tecnico'
        },

        {
            full_name: 'Usuario de prueba',
            email: 'usuario@example.invalid',
            role: 'Usuario'
        },

        {
            full_name: 'Segundo técnico',
            email: 'tecnico2@example.invalid',
            role: 'Tecnico'
        },

        {
            full_name: 'Segundo usuario',
            email: 'usuario2@example.invalid',
            role: 'Usuario'
        }
    ];

    for (const usuario of usuarios) {

        // Obtener el identificador real del rol temporal
        const [roles] = await query(
            'SELECT id FROM roles WHERE name = ?',
            [usuario.role]
        );

        assert.equal(
            roles.length,
            1,
            'No se encontró el rol temporal solicitado'
        );

        // Registrar usuario temporal
        await query(
            `INSERT INTO users
                (
                    role_id,
                    full_name,
                    email,
                    password_hash,
                    is_active,
                    token_version
                )
             VALUES (?, ?, ?, ?, 1, 1)`,
            [
                roles[0].id,
                usuario.full_name,
                usuario.email,
                passwordHash
            ]
        );
    }

    console.log('Usuarios temporales creados correctamente.');
}

// REALIZAR SOLICITUDES AL SERVIDOR TEMPORAL

async function solicitarAPI(ruta, metodo, datos, token) {

    // Verificar que el servidor temporal está disponible
    assert.ok(
        server && server.listening,
        'El servidor temporal no está disponible'
    );

    const direccion = server.address();

    assert.equal(direccion.address, HOST);
    assert.equal(direccion.port, PORT);

    const headers = {
        'Content-Type': 'application/json'
    };

    if (token) {
        headers.Authorization = 'Bearer ' + token;
    }

    const respuesta = await fetch(
        `http://${HOST}:${PORT}/api/${ruta}`,
        {
            method: metodo,
            headers,
            redirect: 'error',
            body: datos === undefined
                ? undefined
                : JSON.stringify(datos)
        }
    );

    const resultado = await respuesta.json();

    if (!respuesta.ok || resultado.success !== true) {
        throw new Error(
            'Error en ' + ruta +
            ' - HTTP ' + respuesta.status
        );
    }

    return resultado;
}


// INICIAR SESION CON USUARIOS TEMPORALES

async function obtenerToken(email, passwordTemporal) {

    const resultado = await solicitarAPI(
        'auth/login',
        'POST',
        {
            email,
            password: passwordTemporal
        }
    );

    assert.ok(
        typeof resultado.token === 'string' &&
        resultado.token.length > 0,
        'No se recibió un token válido'
    );

    return resultado.token;
}

// CREAR TICKETS Y MOVIMIENTOS DE PRUEBA

async function crearTicketsPrueba(passwordTemporal) {

    console.log('Preparando tickets de prueba...');

    // Autenticar usuarios temporales
    const tokenAdmin = await obtenerToken(
        'admin@example.invalid',
        passwordTemporal
    );

    const tokenTecnico = await obtenerToken(
        'tecnico@example.invalid',
        passwordTemporal
    );

    const tokenUsuario = await obtenerToken(
        'usuario@example.invalid',
        passwordTemporal
    );

    // Consultar categorías disponibles
    const {categories} = await solicitarAPI(
        'tickets/catalogs',
        'GET',
        undefined,
        tokenUsuario
    );

    const hardware = categories.find(
        c => c.name === 'Hardware'
    );

    const redes = categories.find(
        c => c.name === 'Redes'
    );

    const software = categories.find(
        c => c.name === 'Software'
    );

    assert.ok(
        hardware && redes && software,
        'No se encontraron las categorías temporales'
    );

    // Consultar técnicos activos
    const {technicians} = await solicitarAPI(
        'tickets/technicians',
        'GET',
        undefined,
        tokenAdmin
    );

    const tecnico = technicians.find(
        t => t.name === 'Técnico de prueba'
    );

    assert.ok(tecnico, 'No se encontró el técnico temporal');


    // TICKET 1: NUEVO

    const ticket1 = await solicitarAPI(
        'tickets',
        'POST',
        {
            title: 'Equipo de cómputo no enciende',
            description: 'El equipo no responde al presionar el botón de encendido.',
            category_id: hardware.id
        },
        tokenUsuario
    );

    console.log('Ticket temporal creado: #' + ticket1.id);


    // TICKET 2: EN PROCESO

    const ticket2 = await solicitarAPI(
        'tickets',
        'POST',
        {
            title: 'Problemas de conexión a internet',
            description: 'El equipo pierde la conexión de manera intermitente.',
            category_id: redes.id
        },
        tokenUsuario
    );

    // Asignar al técnico
    await solicitarAPI(
        'tickets/' + ticket2.id + '/assignment',
        'PATCH',
        {
            assigned_to: tecnico.id
        },
        tokenAdmin
    );

    // Iniciar atención
    await solicitarAPI(
        'tickets/' + ticket2.id + '/status',
        'PATCH',
        {
            status: 'En proceso'
        },
        tokenTecnico
    );

    // Registrar comentario
    await solicitarAPI(
        'tickets/' + ticket2.id + '/comments',
        'POST',
        {
            message: 'Se está revisando la conectividad del equipo.'
        },
        tokenTecnico
    );

    console.log('Ticket temporal creado: #' + ticket2.id);


    // TICKET 3: RESUELTO

    const ticket3 = await solicitarAPI(
        'tickets',
        'POST',
        {
            title: 'Error al iniciar una aplicación',
            description: 'La aplicación presenta un error al intentar abrirla.',
            category_id: software.id
        },
        tokenUsuario
    );

    // Asignar al técnico
    await solicitarAPI(
        'tickets/' + ticket3.id + '/assignment',
        'PATCH',
        {
            assigned_to: tecnico.id
        },
        tokenAdmin
    );

    // Iniciar atención
    await solicitarAPI(
        'tickets/' + ticket3.id + '/status',
        'PATCH',
        {
            status: 'En proceso'
        },
        tokenTecnico
    );

    // Registrar comentario técnico
    await solicitarAPI(
        'tickets/' + ticket3.id + '/comments',
        'POST',
        {
            message: 'Se corrigió la configuración de la aplicación.'
        },
        tokenTecnico
    );

    // Resolver ticket
    await solicitarAPI(
        'tickets/' + ticket3.id + '/status',
        'PATCH',
        {
            status: 'Resuelto'
        },
        tokenTecnico
    );

    console.log('Ticket temporal creado: #' + ticket3.id);

    console.log('Tickets de prueba preparados correctamente.');
}

// CONFIGURAR SERVIDOR EXPRESS TEMPORAL

async function configurarServidor() {

    const app = express();

    // Procesar solicitudes JSON
    app.use(express.json({
        limit: '100kb'
    }));

    // Procesar una solicitud API a la vez.
    // Las tablas temporales comparten una conexión.
    let cola = Promise.resolve();

    app.use('/api', (req, res, next) => {

        const anterior = cola;

        let liberar;

        cola = new Promise(resolve => {
            liberar = resolve;
        });

        anterior.then(() => {

            if (req.destroyed && !req.complete) {
                liberar();
                return;
            }

            res.once('finish', liberar);

            res.once('close', () => {

                if (!res.writableFinished) {

                    // Ante una interrupción inesperada,
                    // cerrar el entorno para evitar reutilizar
                    // una conexión con una operación pendiente.
                    if (connection) {
                        connection.destroy();
                        connection = null;
                    }

                    process.exitCode = 1;
                    cerrarEntorno();
                }

                liberar();
            });

            next();
        });
    });

    // Importar rutas después de configurar
    // la conexión temporal
    const authRoutes = require('../routes/auth.routes');
    const usersRoutes = require('../routes/users.routes');
    const categoriesRoutes = require('../routes/categories.routes');
    const ticketsRoutes = require('../routes/tickets.routes');

    // Registrar endpoints
    app.use('/api/auth', authRoutes);
    app.use('/api/users', usersRoutes);
    app.use('/api/categories', categoriesRoutes);
    app.use('/api/tickets', ticketsRoutes);
    app.use('/api/dashboard', require('../routes/dashboard.routes'));

    // Servir el frontend original
    app.use(
        express.static(
            path.join(__dirname, '../../frontend')
        )
    );

    // Manejo de errores
    app.use((error, req, res, next) => {

        if (res.headersSent) {
            return next(error);
        }

        return res.status(500).json({
            success: false,
            message: 'Error en el entorno de pruebas'
        });
    });

    // Iniciar servidor exclusivamente en el equipo local
    await new Promise((resolve, reject) => {

        server = app.listen(PORT, HOST, resolve);

        server.once('error', reject);
    });

    console.log('Servidor temporal iniciado.');
}

// VERIFICAR DATOS DEL ENTORNO TEMPORAL

async function verificarEntorno() {

    console.log('\nVerificando datos temporales...');

    const esperados = {

        roles: 3,
        users: 5,
        categories: 4,
        priorities: 4,
        ticket_status: 6,
        tickets: 3,
        ticket_history: 8,
        comments: 2
    };

    for (const [tabla, cantidad] of Object.entries(esperados)) {

        const [[resultado]] = await query(
            'SELECT COUNT(*) AS total FROM ' + tabla
        );

        assert.equal(
            Number(resultado.total),
            cantidad,
            'Cantidad incorrecta en la tabla ' + tabla
        );

        console.log(
            tabla + ': ' + resultado.total + ' registros'
        );
    }

    console.log('\nVerificación temporal completada.');
}

// INICIAR ENTORNO DE PRUEBAS VISUALES

async function iniciarEntorno() {

    try {

        console.log('');
        console.log('========================================');
        console.log('         TECHSUPPORT CLOUD');
        console.log('     ENTORNO TEMPORAL DE PRUEBAS');
        console.log('========================================');
        console.log('');

        // Obtener contraseña temporal
        const passwordTemporal =
            process.env.VISUAL_TEST_PASSWORD;

        assert.ok(
            typeof passwordTemporal === 'string' &&
            passwordTemporal.length >= 12 &&
            Buffer.byteLength(passwordTemporal, 'utf8') <= 72,
            'Configura una contraseña temporal válida'
        );

        // Retirar la variable del proceso una vez recuperada
        delete process.env.VISUAL_TEST_PASSWORD;

        // Configurar conexión y tablas temporales
        await configurarConexion();

        // Cargar datos de prueba
        await crearCatalogos();

        await crearCategorias();

        await crearUsuarios(passwordTemporal);

        // Iniciar servidor temporal
        await configurarServidor();

        // Crear tickets mediante los endpoints
        await crearTicketsPrueba(passwordTemporal);

        // Verificar resultados
        await verificarEntorno();

        console.log('');
        console.log('========================================');
        console.log(' ENTORNO DE PRUEBAS DISPONIBLE');
        console.log('========================================');
        console.log('');

        console.log(
            `Dirección: http://${HOST}:${PORT}`
        );

        console.log('');
        console.log('Usuarios disponibles:');
        console.log('admin@example.invalid');
        console.log('tecnico@example.invalid');
        console.log('usuario@example.invalid');
        console.log('tecnico2@example.invalid');
        console.log('usuario2@example.invalid');

        console.log('');
        console.log('Utiliza la contraseña temporal configurada.');
        console.log('Presiona Ctrl + C para finalizar.');
        console.log('');

    } catch (error) {

        console.error('');
        console.error('No fue posible iniciar el entorno.');

        if (error.code === 'ERR_ASSERTION') {

            console.error(error.message);

        } else if (error.code) {

            console.error('Código de error:', error.code);

        } else if (
            error.message.startsWith('Error en ')
        ) {

            console.error(error.message);
        }

        process.exitCode = 1;

        await cerrarEntorno();
    }
}

// Ejecutar únicamente desde este archivo
if (require.main === module) {
    iniciarEntorno();
}
