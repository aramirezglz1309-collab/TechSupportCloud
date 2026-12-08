
const express = require('express');
const mysql = require('mysql2/promise');
require('dotenv').config();

const app = express();

// Permitir recibir información en formato JSON
app.use(express.json());

// Configuración de conexión con MySQL

const db = mysql.createPool({
    host: process.env.DB_HOST,
    user: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    port: Number(process.env.DB_PORT),
    waitForConnections: true,
    connectionLimit: 10,

    // Solo para desarrollo local
    allowPublicKeyRetrieval: true
});

// Ruta para comprobar que el servidor funciona
app.get('/api/health', (req, res) => {
    res.json({
        success: true,
        message: 'Servidor de TechSupport Cloud funcionando'
    });
});

// Ruta para comprobar la conexión con MySQL
app.get('/api/db-test', async (req, res) => {
    try {
        const [rows] = await db.query('SELECT DATABASE() AS database_name');

        res.json({
            success: true,
            message: 'Conexión con MySQL exitosa',
            database: rows[0].database_name
        });
    } catch (error) {
        console.error('Error de conexión:', error.message);

        res.status(500).json({
            success: false,
            message: 'No se pudo conectar con MySQL'
        });
    }
});

// Iniciar servidor
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(`TechSupport Cloud ejecutándose en http://localhost:${PORT}`);
});
