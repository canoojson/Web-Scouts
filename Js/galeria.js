// Galería: solo las fotos de las actividades, la más nueva primero, en cuadrícula.
// Al pulsar una se abre el visor y se puede pasar por todas las fotos cargadas.
// El botón «Presentación» las pasa solas a pantalla completa, cargando más según avanza.
// Los textos de cada actividad están en la página de Actividades.
// La comisión de redes y los administradores ven una papelera en cada foto para borrarla
// (el servidor también lo comprueba: DELETE /api/imagenes/:id).
document.addEventListener('DOMContentLoaded', async () => {
  const contenedor = document.getElementById('fotos');
  const mas = document.getElementById('mas');
  const presentacion = document.getElementById('presentacion');
  const vacio = document.getElementById('vacio');
  const POR_PAGINA = 12; // publicaciones por tanda (cada una trae todas sus fotos)

  const fotos = []; // todas las cargadas, en orden, para el visor
  let ultimoId = null;
  let puedeBorrar = false;

  // Primer clic: pide confirmación en el propio botón; segundo clic (en 4 s): borra.
  // La etiqueta para el lector de pantalla cambia con el estado, igual que lo que se ve.
  function botonBorrar(img) {
    let pendiente = null;
    const que = img.alt ? `${img.alt.charAt(0).toLowerCase()}${img.alt.slice(1)}` : 'esta foto';
    const estado = (texto, etiqueta, confirmar = false) => {
      boton.textContent = texto;
      boton.setAttribute('aria-label', etiqueta);
      boton.classList.toggle('confirmar', confirmar);
    };
    const reposo = () => estado('🗑', `Borrar ${que}`);
    const boton = el('button', {
      class: 'borrar-foto', type: 'button', title: 'Borrar esta foto',
      onclick: async () => {
        if (!pendiente) {
          estado('¿Borrar?', `¿Seguro? Pulsa otra vez para borrar ${que}`, true);
          pendiente = setTimeout(() => { pendiente = null; reposo(); }, 4000);
          return;
        }
        clearTimeout(pendiente);
        boton.disabled = true;
        estado('Borrando…', `Borrando ${que}`, true);
        try {
          await api(`/api/imagenes/${img.id}`, { method: 'DELETE' });
          const pos = fotos.indexOf(img);
          fotos.splice(pos, 1);
          pintar();
          // El foco pasa a la foto que ocupa su lugar (o a la última), para no perderlo.
          contenedor.children[Math.min(pos, fotos.length - 1)]?.querySelector('.foto')?.focus();
        } catch (e) {
          boton.disabled = false;
          pendiente = null;
          reposo();
          alertaError(e);
        }
      },
    });
    reposo();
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
      el('button', { class: 'foto', 'aria-label': img.alt ? `Ver ${img.alt.charAt(0).toLowerCase()}${img.alt.slice(1)}` : `Ver foto ${i + 1}`, onclick: () => abrirVisor(fotos, i) },
        el('img', { src: img.mini, alt: img.alt, loading: 'lazy' })),
      puedeBorrar ? botonBorrar(img) : null,
    );
  }

  // Se repinta todo al borrar, para que el visor y la numeración sigan cuadrando.
  function pintar() {
    contenedor.replaceChildren(...fotos.map(celda));
    vacio.hidden = fotos.length > 0;
    presentacion.hidden = fotos.length === 0;
  }

  // Una carga detrás de otra: «Cargar más» y la presentación podrían pedir la misma tanda a la vez.
  let enCurso = Promise.resolve();
  const cargar = (reiniciar) => (enCurso = enCurso.then(() => cargarTanda(reiniciar)));

  // Devuelve true si puede haber más fotos por cargar.
  async function cargarTanda(reiniciar) {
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
      return !mas.hidden;
    } catch {
      vacio.textContent = 'No se pueden cargar las fotos ahora mismo.';
      vacio.hidden = false;
      return false;
    }
  }

  mas.onclick = () => cargar(false);
  presentacion.onclick = () => abrirVisor(fotos, 0, {
    presentacion: true,
    cargarMas: mas.hidden ? null : () => cargar(false),
  });

  const usuario = await usuarioActual;
  document.getElementById('nota-sesion').hidden = !!usuario;
  puedeBorrar = usuario?.rol === 'redes' || usuario?.rol === 'admin';
  // El ＋ (comisión de redes) publica una actividad nueva; las fotos aparecen aquí solas.
  await iniciarEdicion({ seccion: () => 'actividades', recargar: () => cargar(true) }).catch(() => {});
  cargar(true);
});
