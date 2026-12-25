// Publicaciones de un apartado de la web (actividades, documentos, historia).
// En el HTML: <div id="publicaciones" data-seccion="tropa" data-tipo="publicaciones">
//   tipo "publicaciones" → tarjetas con foto de portada, la más nueva primero (Tropa, Nudos...).
//   tipo "pagina"        → bloques de contenido de la página, en el orden en que se añadieron
//                          (Seguro, Inscripción, Historia...).
document.addEventListener('DOMContentLoaded', () => {
  const contenedor = document.getElementById('publicaciones');
  const vacio = document.getElementById('vacio');
  const mas = document.getElementById('mas');
  const { seccion, tipo = 'publicaciones' } = contenedor.dataset;
  const esPagina = tipo === 'pagina';
  const POR_PAGINA = esPagina ? 50 : 10;
  let cursor = null;
  let decorar = (nodo) => nodo; // añade el lápiz ✎ si se puede editar (ver edicion.js)

  // Nombre del botón de cada foto: su descripción, para que el lector de pantalla no diga solo «foto 3».
  const nombreFoto = (img, i) => (img.alt ? `Ver ${img.alt.charAt(0).toLowerCase()}${img.alt.slice(1)}` : `Ver foto ${i + 1}`);

  const miniaturas = (imagenes, desde) =>
    el('div', { class: 'mas-fotos' }, imagenes.slice(desde).map((img, i) =>
      el('button', { 'aria-label': nombreFoto(img, desde + i), onclick: () => abrirVisor(imagenes, desde + i) },
        el('img', { src: img.mini, alt: img.alt, loading: 'lazy' }))));

  // Tarjeta de publicación: portada grande a la izquierda, texto y resto de fotos a la derecha.
  function tarjeta(p) {
    const [portada] = p.imagenes;
    return el('section', { class: 'publicacion', id: `pub-${p.id}` },
      portada
        ? el('button', { class: 'publicacion-portada', 'aria-label': `Ver las fotos de «${p.titulo}»`, onclick: () => abrirVisor(p.imagenes, 0) },
            el('img', { src: portada.mini, alt: portada.alt, class: 'publicacion-img', loading: 'lazy' }))
        : null,
      el('div', { class: 'contenido' },
        el('h2', {}, p.titulo),
        el('p', { class: 'fecha' }, formatoFecha(p.fecha || p.creado_en)),
        p.texto ? el('p', { class: 'texto' }, p.texto) : null,
        p.imagenes.length > 1 ? miniaturas(p.imagenes, 1) : null,
      ),
    );
  }

  // Bloque de contenido de página: título, texto y fotos debajo.
  function bloque(p) {
    return el('article', { class: 'bloque' },
      el('h2', {}, p.titulo),
      p.texto ? el('p', { class: 'texto' }, p.texto) : null,
      p.imagenes.length
        ? el('div', { class: `bloque-fotos${p.imagenes.length === 1 ? ' una' : ''}` }, p.imagenes.map((img, i) =>
            el('button', { 'aria-label': nombreFoto(img, i), onclick: () => abrirVisor(p.imagenes, i) },
              el('img', { src: p.imagenes.length === 1 ? img.media : img.mini, alt: img.alt, loading: 'lazy' }))))
        : null,
    );
  }

  async function cargar() {
    const q = new URLSearchParams({ seccion, limite: POR_PAGINA });
    if (esPagina) q.set('orden', 'asc');
    if (cursor) q.set(esPagina ? 'despues' : 'antes', cursor);
    try {
      const lista = await api(`/api/publicaciones?${q}`);
      contenedor.append(...lista.map((p) => decorar(esPagina ? bloque(p) : tarjeta(p), p)));
      if (lista.length) cursor = lista.at(-1).id;
      mas.hidden = lista.length < POR_PAGINA;
      vacio.hidden = contenedor.children.length > 0;
    } catch {
      vacio.textContent = 'No se puede cargar el contenido ahora mismo.';
      vacio.hidden = false;
    }
  }

  async function recargar() {
    contenedor.replaceChildren();
    cursor = null;
    await cargar();
  }

  // Enlace a una publicación concreta (#pub-123, p. ej. desde el carrusel de la portada):
  // se cargan más tandas hasta encontrarla, se baja hasta ella y se resalta un momento.
  async function irAPublicacion() {
    const id = location.hash.match(/^#pub-(\d+)$/)?.[1];
    if (!id) return;
    let destino = document.getElementById(`pub-${id}`);
    for (let i = 0; !destino && !mas.hidden && i < 20; i++) {
      await cargar();
      destino = document.getElementById(`pub-${id}`);
    }
    if (!destino) return;
    destino.scrollIntoView({ behavior: 'smooth', block: 'start' });
    destino.classList.add('destacada');
    setTimeout(() => destino.classList.remove('destacada'), 2500);
  }

  mas.onclick = cargar;
  window.addEventListener('hashchange', irAPublicacion);
  (async () => {
    decorar = await iniciarEdicion({ seccion: () => seccion, recargar }).catch(() => decorar);
    await cargar();
    irAPublicacion();
  })();
});
