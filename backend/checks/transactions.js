// PRUEBAS DE TRANSACCIONES CON CONEXIONES INDEPENDIENTES

const {test} = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const pool = require('../config/db');

test('Transacciones independientes: COMMIT y ROLLBACK', async () => {

    const conexiones = [];

    const tabla = 'txn_' +
        crypto.randomBytes(10).toString('hex');

    try {

        // Obtener dos conexiones simultáneamente
        const conexionA = await pool.getConnection();

        conexiones.push(conexionA);

        const conexionB = await pool.getConnection();

        conexiones.push(conexionB);

        // Comprobar que son sesiones distintas
        const [[sesionA]] = await conexionA.query(
            'SELECT CONNECTION_ID() AS id'
        );

        const [[sesionB]] = await conexionB.query(
            'SELECT CONNECTION_ID() AS id'
        );

        assert.notEqual(
            sesionA.id,
            sesionB.id
        );

        // Crear tablas temporales privadas
        for (const conexion of conexiones) {

            await conexion.query(
                `CREATE TEMPORARY TABLE ${tabla} (
                    id INT PRIMARY KEY,
                    valor INT NOT NULL
                ) ENGINE=InnoDB`
            );

            await conexion.query(
                `INSERT INTO ${tabla}
                    (id, valor)
                 VALUES (?, ?)`,
                [1, 100]
            );
        }

        // Iniciar transacciones independientes
        await Promise.all([
            conexionA.beginTransaction(),
            conexionB.beginTransaction()
        ]);

        // Actualizar registros temporales
        await Promise.all([

            conexionA.query(
                `UPDATE ${tabla}
                 SET valor = ?
                 WHERE id = ?`,
                [200, 1]
            ),

            conexionB.query(
                `UPDATE ${tabla}
                 SET valor = ?
                 WHERE id = ?`,
                [300, 1]
            )
        ]);

        // Confirmar una transacción y revertir la otra
        await Promise.all([
            conexionA.commit(),
            conexionB.rollback()
        ]);

        const [[resultadoA]] = await conexionA.query(
            `SELECT valor FROM ${tabla} WHERE id = ?`,
            [1]
        );

        const [[resultadoB]] = await conexionB.query(
            `SELECT valor FROM ${tabla} WHERE id = ?`,
            [1]
        );

        assert.equal(resultadoA.valor, 200);
        assert.equal(resultadoB.valor, 100);

    } finally {

        // Destruir conexiones y tablas temporales
        for (const conexion of conexiones) {
            conexion.destroy();
        }

        await pool.end();
    }
});