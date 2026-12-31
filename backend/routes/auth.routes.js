const express = require('express');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const db = require('../config/db');
const {
    authenticateToken
} = require('../middleware/auth.middleware');

const router = express.Router();
const attempts = require('../middleware/attempts');
router.use((req,res,next) => {
    res.set('Cache-Control','no-store');
    next();
});

// REGISTRO DE USUARIOS
router.post('/register', attempts(10,60000), async (req, res) => {
    try {
        const { full_name, email, password } = req.body || {};

        // Validar campos
        if (
            typeof full_name !== 'string' ||
            typeof email !== 'string' ||
            typeof password !== 'string' ||
            !full_name.trim() ||
            !email.trim() ||
            !password
        ) {
            return res.status(400).json({
                success: false,
                message: 'Todos los campos son obligatorios'
            });
        }

        const nombre = full_name.trim();
        const correo = email.trim().toLowerCase();

        if (nombre.length < 3 || nombre.length > 100) {
            return res.status(400).json({
                success: false,
                message: 'El nombre debe tener entre 3 y 100 caracteres'
            });
        }

        if (password.length < 8) {
            return res.status(400).json({
                success: false,
                message: 'La contraseña debe tener al menos 8 caracteres'
            });
        }

        if (Buffer.byteLength(password, 'utf8') > 72) {
            return res.status(400).json({
                success: false,
                message: 'La contraseña supera el límite permitido'
            });
        }

        const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

        if (!emailRegex.test(correo) || correo.length > 150) {
            return res.status(400).json({
                success: false,
                message: 'El correo electrónico no es válido'
            });
        }

        // Comprobar si el correo ya existe
        const [existingUsers] = await db.query(
            'SELECT id FROM users WHERE email = ?',
            [correo]
        );

        if (existingUsers.length > 0) {
            return res.status(409).json({
                success: false,
                message: 'Este correo electrónico ya está registrado'
            });
        }

        // Obtener automáticamente el rol Usuario
        const [roles] = await db.query(
            'SELECT id FROM roles WHERE name = ?',
            ['Usuario']
        );

        if (roles.length === 0) {
            return res.status(500).json({
                success: false,
                message: 'No se encontró el rol de Usuario'
            });
        }

        // Generar hash de la contraseña
        const passwordHash = await bcrypt.hash(password, 12);

        // Registrar usuario
        const [result] = await db.query(
            `INSERT INTO users
            (role_id, full_name, email, password_hash, is_active)
            VALUES (?, ?, ?, ?, ?)`,
            [roles[0].id, nombre, correo, passwordHash, 1]
        );

        return res.status(201).json({
            success: true,
            message: 'Usuario registrado correctamente',
            user: {
                id: result.insertId,
                full_name: nombre,
                email: correo,
                role: 'Usuario'
            }
        });

    } catch (error) {
        console.error('Error en registro:', error.code || 'INTERNAL');

        if (error.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({
                success: false,
                message: 'Este correo electrónico ya está registrado'
            });
        }

        return res.status(500).json({
            success: false,
            message: 'Error interno al registrar usuario'
        });
    }
});

// INICIO DE SESIÓN
router.post('/login', attempts(10,60000), async (req, res) => {
    try {
        const { email, password } = req.body || {};

        if (
            typeof email !== 'string' ||
            typeof password !== 'string' ||
            !email.trim() ||
            !password
        ) {
            return res.status(400).json({
                success: false,
                message: 'Correo y contraseña son obligatorios'
            });
        }

        const correo = email.trim().toLowerCase();

        if (correo.length > 150 || Buffer.byteLength(password,'utf8') > 72) {
            return res.status(400).json({success:false,message:'Datos de acceso inválidos'});
        }
        const [users] = await db.query(
            `SELECT users.id, users.full_name, users.email,
                    users.password_hash, users.is_active,
                    users.token_version,
                    roles.name AS role
             FROM users
             INNER JOIN roles ON users.role_id = roles.id
             WHERE users.email = ?`,
            [correo]
        );

        if (users.length === 0) {
            return res.status(401).json({
                success: false,
                message: 'Credenciales incorrectas'
            });
        }

        const user = users[0];

        const passwordMatch = await bcrypt.compare(
            password,
            user.password_hash
        );

        if (!passwordMatch || !user.is_active) {
            return res.status(401).json({
                success: false,
                message: 'Credenciales incorrectas'
            });
        }

        if (!process.env.JWT_SECRET) {
            throw new Error('Falta configurar JWT_SECRET');
        }

        // Validar version de sesion
        if (
            !Number.isSafeInteger(user.token_version) ||
            user.token_version <= 0
        ) {
            throw new Error('Version de sesion invalida');
        }

        // Generar JWT con version de sesion
        const token = jwt.sign(
            {
                id: user.id,
                role: user.role,
                token_version: user.token_version
            },
            process.env.JWT_SECRET,
            {
                algorithm: 'HS256',
                expiresIn: process.env.JWT_EXPIRES_IN || '1d'
            }
        );

        return res.json({
            success: true,
            message: 'Inicio de sesión correcto',
            token,
            user: {
                id: user.id,
                full_name: user.full_name,
                email: user.email,
                role: user.role
            }
        });

    } catch (error) {
        console.error('Error en inicio de sesión:', error.code || 'INTERNAL');

        return res.status(500).json({
            success: false,
            message: 'Error interno al iniciar sesión'
        });
    }
});

// CONSULTAR USUARIO AUTENTICADO
router.get('/me', authenticateToken, (req, res) => {
    res.set('Cache-Control', 'no-store');

    return res.status(200).json({
        success: true,
        user: {
            id: req.user.id,
            full_name: req.user.full_name,
            email: req.user.email,
            role: req.user.role
        }
    });
});

module.exports = router;
