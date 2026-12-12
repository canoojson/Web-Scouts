// Elegir contraseña nueva desde el enlace del correo: Pages/RestablecerClave.html#<token>
document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('form-restablecer');
  const aviso = document.getElementById('aviso');
  const token = location.hash.slice(1);
  // Enlace del correo de bienvenida (?bienvenida): la cuenta es nueva, se elige la primera contraseña.
  if (new URLSearchParams(location.search).has('bienvenida')) {
    document.querySelector('h1').textContent = '¡Bienvenido/a! Elige tu contraseña';
    document.querySelector('.subtitulo').textContent = 'Con ella entrarás en la web del grupo con tu correo de impeesa243.org.';
    document.querySelector('.enlace-secundario').hidden = true;
  }
  // Se quita el token de la barra de direcciones (y del historial) en cuanto se lee.
  if (token) history.replaceState(null, '', location.pathname + location.search);
  else {
    avisar(aviso, 'Este enlace no es válido. Pide uno nuevo.');
    form.querySelector('button').disabled = true;
    return;
  }
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (form.nueva.value !== form.repetir.value) return avisar(aviso, 'Las dos contraseñas no coinciden.');
    const boton = form.querySelector('button');
    boton.disabled = true;
    try {
      await api('/api/clave/restablecer', { method: 'POST', json: { token, nueva: form.nueva.value } });
      avisar(aviso, 'Contraseña guardada. Ya puedes entrar con ella.', 'ok');
      setTimeout(() => { location.href = 'Login.html'; }, 1500);
    } catch (err) {
      avisar(aviso, err.estado ? err.message : 'No se puede conectar con el servidor.');
      boton.disabled = false;
    }
  });
});
