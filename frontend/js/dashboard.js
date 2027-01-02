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

    if (!token) {
        cerrarSesion();
        return;
    }

    try {
        const response = await fetch('/api/auth/me', {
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

        const data = await response.json();

        if (
            data.success !== true ||
            !data.user ||
            !Number.isInteger(data.user.id) ||
            data.user.id <= 0 ||
            typeof data.user.full_name !== 'string' ||
            !data.user.full_name.trim() ||
            typeof data.user.email !== 'string' ||
            !data.user.email.trim() ||
            typeof data.user.role !== 'string' ||
            !data.user.role.trim()
        ) {
            cerrarSesion();
            return;
        }

        const usuario = data.user;

        // ACTUALIZAR INFORMACION LOCAL

        localStorage.setItem('user', JSON.stringify(usuario));

        // MOSTRAR INFORMACION DEL USUARIO

        nombreUsuario.textContent = usuario.full_name;
        rolUsuario.textContent = usuario.role;

        bienvenida.textContent =
            `Bienvenido, ${usuario.full_name}`;

        // MOSTRAR DASHBOARD

        estadoSesion.hidden = true;
        dashboard.hidden = false;
        iniciarCRM(usuario);

    } catch (error) {
        console.error('Error al verificar sesión:', error);

        estadoSesion.textContent =
            'No se pudo verificar la sesión. Recarga la página.';
    }
}

// EVENTO CERRAR SESION

btnCerrarSesion.addEventListener('click', cerrarSesion);

// INICIAR DASHBOARD

window.addEventListener('storage', event => {
    if (event.key === 'token' || event.key === null) {
        window.location.replace('/');
    }
});

window.addEventListener('pageshow', event => {
    if (event.persisted) {
        window.location.reload();
    }
});
verificarSesion();
