// Cambio de contraseña. Obligatorio al entrar por primera vez con una contraseña que nos pasaron (sesion.js redirige aquí).
document.addEventListener('DOMContentLoaded', async () => {
  const form = document.getElementById('form-clave');
  const aviso = document.getElementById('aviso');
  const volver = new URLSearchParams(location.search).get('volver');
  const destino = volver && volver.startsWith('/') && !volver.startsWith('//') && !volver.includes('CambiarClave') ? volver : '../index.html';

  const yo = await usuarioActual;
  if (yo === undefined) return avisar(aviso, 'No se puede conectar con el servidor.');
  if (!yo) { location.href = `Login.html?volver=${encodeURIComponent(location.pathname)}`; return; }
  form.email.value = yo.email; // para que el gestor de contraseñas sepa de qué cuenta es
  if (yo.cambiarClave) {
    document.getElementById('motivo').textContent =
      `Hola, ${yo.nombre}. Es la primera vez que entras: cambia la contraseña que te pasamos por una que solo sepas tú.`;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (form.nueva.value !== form.repetir.value) return avisar(aviso, 'Las dos contraseñas nuevas no coinciden.');
    const boton = form.querySelector('button');
    boton.disabled = true;
    try {
      await api('/api/yo/clave', { method: 'POST', json: { actual: form.actual.value, nueva: form.nueva.value } });
      avisar(aviso, 'Contraseña cambiada. Un momento…', 'ok');
      setTimeout(() => { location.href = destino; }, 900);
    } catch (err) {
      avisar(aviso, err.estado ? err.message : 'No se puede conectar con el servidor.');
      boton.disabled = false;
    }
  });
});
