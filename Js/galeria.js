// Galería: solo las fotos de las actividades, la más nueva primero, en cuadrícula.
// Al pulsar una se abre el visor y se puede pasar por todas las fotos cargadas.
// Los textos de cada actividad están en la página de Actividades.
// La comisión de redes y los administradores ven una papelera en cada foto para borrarla
// (el servidor también lo comprueba: DELETE /api/imagenes/:id).
document.addEventListener('DOMContentLoaded', async () => {
  const contenedor = document.getElementById('fotos');
  const mas = document.getElementById('mas');
  const vacio = document.getElementById('vacio');
  const POR_PAGINA = 12; // publicaciones por tanda (cada una trae todas sus fotos)

  const fotos = []; // todas las cargadas, en orden, para el visor
  let ultimoId = null;
  let puedeBorrar = false;

  // Primer clic: pide confirmación en el propio botón; segundo clic (en 4 s): borra.
  function botonBorrar(img) {
    let pendiente = null;
    const boton = el('button', {
      class: 'borrar-foto', type: 'button', title: 'Borrar esta foto', 'aria-label': 'Borrar esta foto',
      onclick: async () => {
        if (!pendiente) {
          boton.classList.add('confirmar');
          boton.textContent = '¿Borrar?';
          pendiente = setTimeout(() => {
            pendiente = null;
            boton.classList.remove('confirmar');
            boton.textContent = '🗑';
          }, 4000);
          return;
        }
        clearTimeout(pendiente);
        boton.disabled = true;
        boton.textContent = 'Borrando…';
        try {
          await api(`/api/imagenes/${img.id}`, { method: 'DELETE' });
          fotos.splice(fotos.indexOf(img), 1);
          pintar();
        } catch (e) {
          boton.disabled = false;
          boton.classList.remove('confirmar');
          boton.textContent = '🗑';
          pendiente = null;
          alertaError(e);
        }
      },
    }, '🗑');
    return boton;
  }

  // Sin diálogos del navegador: el error se enseña encima de la cuadrícula unos segundos.
  function alertaError(e) {
    vacio.textContent = `No se ha podido borrar la foto: ${e.message}`;
    vacio.hidden = false;
    setTimeout(() => { vacio.hidden = fotos.length > 0; vacio.textContent = 'Todavía no hay fotos.'; }, 5000);
  }

  function celda(img, i) {
    return el('div', { class: 'celda' },
      el('button', { class: 'foto', 'aria-label': `Ver foto ${i + 1}`, onclick: () => abrirVisor(fotos, i) },
        el('img', { src: img.url, alt: img.alt, loading: 'lazy' })),
      puedeBorrar ? botonBorrar(img) : null,
    );
  }

  // Se repinta todo al borrar, para que el visor y la numeración sigan cuadrando.
  function pintar() {
    contenedor.replaceChildren(...fotos.map(celda));
    vacio.hidden = fotos.length > 0;
  }

  async function cargar(reiniciar) {
    if (reiniciar) { fotos.length = 0; ultimoId = null; }
    // Solo actividades: no muestra nudos, códigos ni páginas de contenido.
    const q = new URLSearchParams({ limite: POR_PAGINA, grupo: 'actividades,general' });
    if (ultimoId) q.set('antes', ultimoId);
    try {
      const lista = await api(`/api/publicaciones?${q}`);
      for (const p of lista) fotos.push(...p.imagenes);
      if (lista.length) ultimoId = lista.at(-1).id;
      mas.hidden = lista.length < POR_PAGINA;
      pintar();
    } catch {
      vacio.textContent = 'No se pueden cargar las fotos ahora mismo.';
      vacio.hidden = false;
    }
  }

  mas.onclick = () => cargar(false);

  const usuario = await usuarioActual;
  document.getElementById('nota-sesion').hidden = !!usuario;
  puedeBorrar = usuario?.rol === 'redes' || usuario?.rol === 'admin';
  // El ＋ (comisión de redes) publica una actividad nueva; las fotos aparecen aquí solas.
  await iniciarEdicion({ seccion: () => 'actividades', recargar: () => cargar(true) }).catch(() => {});
  cargar(true);
});
