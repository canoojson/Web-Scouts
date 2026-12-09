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
      await api('/api/login', {
        method: 'POST',
        json: { email: form.email.value, clave: form.clave.value },
      });
      // Vuelve a la página de la que venía (solo rutas de esta web) o al inicio.
      const volver = new URLSearchParams(location.search).get('volver');
      if (volver && volver.startsWith('/') && !volver.startsWith('//')) location.href = volver;
      else location.href = '../index.html';
    } catch (err) {
      avisar(aviso, err.estado ? err.message : 'No se puede conectar con el servidor.');
      boton.disabled = false;
    }
  });
});
