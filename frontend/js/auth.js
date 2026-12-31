const API_URL = '/api/auth';

const formLogin = document.getElementById('formLogin');
const mensaje = document.getElementById('mensaje');

formLogin.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = formLogin.querySelector('button[type="submit"]');
    if (submit.disabled) return;
    submit.disabled = true;

    const email = document.getElementById('correo').value.trim();
    const password = document.getElementById('password').value;

    mensaje.textContent = 'Validando datos...';

    try {
        const response = await fetch(`${API_URL}/login`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                email,
                password
            })
        });

        const data = await response.json();

        if (!response.ok) {
            mensaje.textContent =
                data.message || 'No fue posible iniciar sesión.';
            return;
        }

        localStorage.setItem('token', data.token);
        localStorage.setItem('user', JSON.stringify(data.user));

        mensaje.textContent = 'Inicio de sesión correcto.';

        formLogin.reset();

        window.location.replace('/pages/dashboard.html');

    } catch (error) {
        console.error('Error al iniciar sesión:', error);
        mensaje.textContent =
            'No se pudo conectar con el servidor.';
    } finally {
        submit.disabled = false;
    }
});
