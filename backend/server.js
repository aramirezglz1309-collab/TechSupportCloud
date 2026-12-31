const express = require('express');
const path = require('path');
const db = require('./config/db');
const authRoutes = require('./routes/auth.routes');
const usersRoutes = require('./routes/users.routes');
const {
    authenticateToken, authorizeRoles
} = require('./middleware/auth.middleware');

require('dotenv').config();

const app = express();
app.disable('x-powered-by');
app.use((req,res,next) => {
    res.set('X-Content-Type-Options','nosniff');
    res.set('Content-Security-Policy',"default-src 'self'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
    next();
});

// Configuración general
app.use(express.json());

// Servir archivos del frontend
app.use(express.static(path.join(__dirname, '../frontend')));

// Rutas de autenticación
app.use('/api/auth', authRoutes);

// Rutas de administración de usuarios
app.use('/api/users', usersRoutes);
app.use('/api/categories', require('./routes/categories.routes'));
app.use('/api/tickets', require('./routes/tickets.routes'));
app.use('/api/dashboard', require('./routes/dashboard.routes'));

// Comprobar funcionamiento del servidor
app.get('/api/health', (req, res) => {
    res.json({
        success: true,
        message: 'Servidor de TechSupport Cloud funcionando'
    });
});

// Comprobar conexión con MySQL
app.get('/api/db-test', authenticateToken, authorizeRoles('Administrador'), async (req, res) => {
    try {
        await db.query('SELECT 1');

        res.json({
            success: true,
            message: 'Conexión con MySQL exitosa'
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

app.use((error, req, res, next) => {
    const status = [400, 413, 415].includes(error.status) ? error.status : 500;
    res.status(status).json({ success:false, message:status === 500 ?
        'Error interno del servidor' : 'Solicitud inválida' });
});

// Iniciar servidor
const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
    console.log(
        `TechSupport Cloud ejecutándose en http://localhost:${PORT}`
    );
});
