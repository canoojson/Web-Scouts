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
      const destino = rutaPropia(new URLSearchParams(location.search).get('volver')) ?? new URL('../index.html', location.href).href;
      // Primera vez con la contraseña que le pasamos: antes, a cambiarla.
      if (yo.cambiarClave) location.href = `CambiarClave.html?volver=${encodeURIComponent(destino)}`;
      else location.href = destino;
    } catch (err) {
      avisar(aviso, err.estado ? err.message : 'No se puede conectar con el servidor.');
      boton.disabled = false;
    }
  });
});
