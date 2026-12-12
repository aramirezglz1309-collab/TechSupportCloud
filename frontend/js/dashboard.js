const dashboard = document.getElementById('dashboard');
const estadoSesion = document.getElementById('estadoSesion');
const nombreUsuario = document.getElementById('nombreUsuario');
const rolUsuario = document.getElementById('rolUsuario');
const bienvenida = document.getElementById('bienvenida');
const btnCerrarSesion = document.getElementById('btnCerrarSesion');

// CERRAR SESION

function cerrarSesion() {
    localStorage.removeItem('token');
    localStorage.removeItem('user');

    window.location.replace('/');
}

// VERIFICAR SESION

async function verificarSesion() {
    const token = localStorage.getItem('token');
    const usuarioGuardado = localStorage.getItem('user');

    if (!token || !usuarioGuardado) {
        cerrarSesion();
        return;
    }

    let usuario;

    try {
        usuario = JSON.parse(usuarioGuardado);

        if (!usuario || !usuario.full_name || !usuario.role) {
            cerrarSesion();
            return;
        }

    } catch (error) {
        cerrarSesion();
        return;
    }

    try {
        const response = await fetch('/api/protected-test', {
            headers: {
                Authorization: `Bearer ${token}`
            },
            cache: 'no-store'
        });

        if (response.status === 401 || response.status === 403) {
            cerrarSesion();
            return;
        }

        if (!response.ok) {
            estadoSesion.textContent =
                'No fue posible verificar la sesión.';
            return;
        }

        // MOSTRAR INFORMACION DEL USUARIO

        nombreUsuario.textContent = usuario.full_name;
        rolUsuario.textContent = usuario.role;

        bienvenida.textContent =
            `Bienvenido, ${usuario.full_name}`;

        // MOSTRAR DASHBOARD

        estadoSesion.hidden = true;
        dashboard.hidden = false;

    } catch (error) {
        console.error('Error al verificar sesión:', error);

        estadoSesion.textContent =
            'No se pudo conectar con el servidor. Recarga la página.';
    }
}

// EVENTO CERRAR SESION

btnCerrarSesion.addEventListener('click', cerrarSesion);

// INICIAR DASHBOARD

verificarSesion();