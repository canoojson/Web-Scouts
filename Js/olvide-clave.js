// Pedir el enlace para restablecer la contraseña (llega por correo desde noreply@).
document.addEventListener('DOMContentLoaded', () => {
  const form = document.getElementById('form-olvido');
  const aviso = document.getElementById('aviso');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const boton = form.querySelector('button');
    boton.disabled = true;
    try {
      await api('/api/clave/olvidada', { method: 'POST', json: { email: form.email.value } });
      // El servidor responde lo mismo exista o no la cuenta.
      avisar(aviso, `Si ${form.email.value} tiene cuenta en la web, en unos minutos te llegará un correo con el enlace. Mira también en la carpeta de spam.`, 'ok');
    } catch (err) {
      avisar(aviso, err.estado ? err.message : 'No se puede conectar con el servidor.');
      boton.disabled = false;
    }
  });
});
