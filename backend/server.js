const express = require('express');
const db = require('./config/db');
const authRoutes = require('./routes/auth.routes');

require('dotenv').config();

const app = express();

// Middleware
app.use(express.json());

// Rutas de autenticación
app.use('/api/auth', authRoutes);

// Comprobar que el servidor funciona
app.get('/api/health', (req, res) => {
    res.json({
        success: true,
        message: 'Servidor de TechSupport Cloud funcionando'
    });
});

// Comprobar conexión con MySQL
app.get('/api/db-test', async (req, res) => {
    try {
        const [rows] = await db.query(
            'SELECT DATABASE() AS database_name'
        );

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
    console.log(
        `TechSupport Cloud ejecutándose en http://localhost:${PORT}`
    );
});