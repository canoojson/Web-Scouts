// Gestión de usuarios (solo admin). Las publicaciones se editan en cada página (Js/edicion.js).
document.addEventListener('DOMContentLoaded', async () => {
  const $ = (id) => document.getElementById(id);
  const ROLES = { cliente: 'Cliente', redes: 'Redes sociales', admin: 'Administrador' };

  const yo = await usuarioActual;
  if (yo === undefined) return avisar($('aviso-general'), 'No se puede conectar con el servidor.');
  if (!yo) {
    location.href = `../Login.html?volver=${encodeURIComponent(location.pathname)}`;
    return;
  }
  if (yo.rol !== 'admin') return avisar($('aviso-general'), 'Solo los administradores pueden gestionar usuarios.');

  // ================= Usuarios (solo admin) =================
  $('bloque-usuarios').hidden = false;

  async function cargarUsuarios() {
    const usuarios = await api('/api/usuarios');
    $('usuarios').replaceChildren(...usuarios.map((u) => {
      const soyYo = u.id === yo.id;
      const cambiar = async (datos, control) => {
        try {
          await api(`/api/usuarios/${u.id}`, { method: 'PATCH', json: datos });
          avisar($('aviso-usuario'), `Guardado: ${u.nombre}.`, 'ok');
        } catch (err) {
          avisar($('aviso-usuario'), err.message);
        }
        cargarUsuarios();
      };
      return el('tr', {},
        el('td', {}, u.nombre, soyYo ? ' (tú)' : ''),
        el('td', {}, u.email),
        el('td', {}, el('select', { disabled: soyYo, 'aria-label': `Rol de ${u.nombre}`, onchange: (e) => cambiar({ rol: e.target.value }) },
          Object.entries(ROLES).map(([v, t]) => el('option', { value: v, selected: v === u.rol }, t)))),
        el('td', {}, el('input', { type: 'checkbox', checked: !!u.activo, disabled: soyYo, 'aria-label': `${u.nombre} activo`, onchange: (e) => cambiar({ activo: e.target.checked }) })),
        el('td', {}, soyYo ? '' : el('button', {
          class: 'boton-peligro', type: 'button',
          onclick: async () => {
            if (!confirm(`¿Borrar a ${u.nombre}? Sus publicaciones se conservan.`)) return;
            try { await api(`/api/usuarios/${u.id}`, { method: 'DELETE' }); } catch (err) { avisar($('aviso-usuario'), err.message); }
            cargarUsuarios();
          },
        }, 'Borrar')),
      );
    }));
  }

  $('form-usuario').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target.elements;
    try {
      await api('/api/usuarios', { method: 'POST', json: { nombre: f.nombre.value, email: f.email.value, clave: f.clave.value, rol: f.rol.value } });
      avisar($('aviso-usuario'), `Creado: ${f.nombre.value}. Pásale su email y la contraseña inicial.`, 'ok');
      e.target.reset();
      cargarUsuarios();
    } catch (err) {
      avisar($('aviso-usuario'), err.message);
    }
  });

  cargarUsuarios().catch((e) => avisar($('aviso-usuario'), e.message));
});
