const express = require('express');
const path = require('path');
const db = require('./config/db');
const authRoutes = require('./routes/auth.routes');
const usersRoutes = require('./routes/users.routes');
const {
    authenticateToken
} = require('./middleware/auth.middleware');

require('dotenv').config();

const app = express();

// Configuración general
app.use(express.json());

// Servir archivos del frontend
app.use(express.static(path.join(__dirname, '../frontend')));

// Rutas de autenticación
app.use('/api/auth', authRoutes);

// Rutas de administración de usuarios
app.use('/api/users', usersRoutes);

// Comprobar funcionamiento del servidor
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

// Ruta protegida para comprobar JWT
app.get('/api/protected-test', authenticateToken, (req, res) => {
    res.json({
        success: true,
        message: 'Autenticación correcta',
        user: req.user
    });
});

// Iniciar servidor
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(
        `TechSupport Cloud ejecutándose en http://localhost:${PORT}`
    );
});