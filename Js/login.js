// Página de acceso.
document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('form-login');
  const aviso = document.getElementById('aviso');

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const boton = form.querySelector('button');
    boton.disabled = true;
    avisar(aviso, '');
    try {
      const yo = await api('/api/login', {
        method: 'POST',
        json: { email: form.email.value, clave: form.clave.value },
      });
      // Vuelve a la página de la que venía (solo rutas de esta web) o al inicio.
      const volver = new URLSearchParams(location.search).get('volver');
      const destino = volver && volver.startsWith('/') && !volver.startsWith('//') ? volver : '../index.html';
      // Primera vez con la contraseña que le pasamos: antes, a cambiarla.
      if (yo.cambiarClave) location.href = `CambiarClave.html?volver=${encodeURIComponent(destino.startsWith('/') ? destino : '/index.html')}`;
      else location.href = destino;
    } catch (err) {
      avisar(aviso, err.estado ? err.message : 'No se puede conectar con el servidor.');
      boton.disabled = false;
    }
  });
});
