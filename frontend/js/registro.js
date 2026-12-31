const API_URL = '/api/auth';

const formRegistro = document.getElementById('formRegistro');
const mensaje = document.getElementById('mensaje');

formRegistro.addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = formRegistro.querySelector('button[type="submit"]');
    if (submit.disabled) return;
    submit.disabled = true;

    const full_name = document.getElementById('nombre').value.trim();
    const email = document.getElementById('correo').value.trim();
    const password = document.getElementById('password').value;

    mensaje.textContent = 'Procesando registro...';

    try {
        const response = await fetch(`${API_URL}/register`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                full_name,
                email,
                password
            })
        });

        const data = await response.json();

        if (!response.ok) {
            mensaje.textContent =
                data.message || 'No fue posible completar el registro.';
            return;
        }

        mensaje.textContent =
            '¡Registro completado! Ya puedes iniciar sesión.';

        formRegistro.reset();

    } catch (error) {
        console.error('Error en el registro:', error);

        mensaje.textContent =
            'No se pudo conectar con el servidor.';
    } finally {
        submit.disabled = false;
    }
});
