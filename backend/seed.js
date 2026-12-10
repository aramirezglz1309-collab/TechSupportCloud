
const db = require('./config/db');

async function initializeDatabase() {
    try {
        console.log('Inicializando TechSupport Cloud...');

        // Roles
        const roles = [
            ['Administrador', 'Gestiona y supervisa el sistema'],
            ['Tecnico', 'Atiende y resuelve incidencias'],
            ['Usuario', 'Registra y consulta incidencias']
        ];

        for (const role of roles) {
            await db.query(
                `INSERT IGNORE INTO roles (name, description)
                 VALUES (?, ?)`,
                role
            );
        }

        // Prioridades
        const priorities = [
            ['Baja', 'Incidencia de bajo impacto'],
            ['Media', 'Incidencia de impacto moderado'],
            ['Alta', 'Incidencia de impacto importante'],
            ['Crítica', 'Incidencia de atención urgente']
        ];

        for (const priority of priorities) {
            await db.query(
                `INSERT IGNORE INTO priorities (name, description)
                 VALUES (?, ?)`,
                priority
            );
        }

        // Estados de tickets
        const statuses = [
            ['Nuevo', 'Ticket recién creado'],
            ['Asignado', 'Ticket asignado a un técnico'],
            ['En proceso', 'Incidencia en atención'],
            ['Resuelto', 'Incidencia solucionada'],
            ['Cerrado', 'Ticket finalizado'],
            ['Reabierto', 'Incidencia que requiere atención nuevamente']
        ];

        for (const status of statuses) {
            await db.query(
                `INSERT IGNORE INTO ticket_status (name, description)
                 VALUES (?, ?)`,
                status
            );
        }

        console.log('Catálogos inicializados correctamente.');

    } catch (error) {
        console.error('Error al inicializar:', error.message);
        process.exitCode = 1;

    } finally {
        await db.end();
    }
}

initializeDatabase();