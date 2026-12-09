// Galería: publicaciones con sus fotos, filtrables por sección y con visor a pantalla completa.
document.addEventListener('DOMContentLoaded', async () => {
  const contenedor = document.getElementById('publicaciones');
  const filtros = document.getElementById('filtros');
  const mas = document.getElementById('mas');
  const vacio = document.getElementById('vacio');
  const POR_PAGINA = 12;

  let seccion = new URLSearchParams(location.search).get('seccion') || '';
  let ultimoId = null;
  let nombres = {};
  let decorar = (nodo) => nodo; // añade el lápiz ✎ si se puede editar (ver edicion.js)

  function tarjeta(p) {
    return el('article', { class: 'publicacion' },
      el('header', {},
        el('h2', {}, p.titulo),
        el('p', { class: 'meta' },
          el('span', { class: 'etiqueta-seccion' }, nombres[p.seccion] || p.seccion),
          formatoFecha(p.fecha || p.creado_en),
          p.visibilidad === 'miembros' ? el('span', { class: 'etiqueta-miembros' }, 'Solo miembros') : null,
        ),
      ),
      p.texto ? el('p', { class: 'texto' }, p.texto) : null,
      p.imagenes.length
        ? el('div', { class: 'fotos' }, p.imagenes.map((img, i) =>
            el('button', { class: 'foto', 'aria-label': `Ver foto ${i + 1}`, onclick: () => abrirVisor(p.imagenes, i) },
              el('img', { src: img.url, alt: img.alt, loading: 'lazy' }))))
        : null,
    );
  }

  async function cargar(reiniciar) {
    if (reiniciar) { contenedor.replaceChildren(); ultimoId = null; }
    // La galería es de fotos de actividades: no muestra nudos, códigos ni páginas de contenido.
    const q = new URLSearchParams({ limite: POR_PAGINA, grupo: 'actividades,general' });
    if (seccion) q.set('seccion', seccion);
    if (ultimoId) q.set('antes', ultimoId);
    try {
      const lista = await api(`/api/publicaciones?${q}`);
      lista.forEach((p) => contenedor.append(decorar(tarjeta(p), p)));
      if (lista.length) ultimoId = lista.at(-1).id;
      mas.hidden = lista.length < POR_PAGINA;
      vacio.hidden = contenedor.children.length > 0;
    } catch {
      vacio.textContent = 'No se pueden cargar las publicaciones ahora mismo.';
      vacio.hidden = false;
    }
  }

  function pintarFiltros(secciones) {
    filtros.replaceChildren(...[{ slug: '', nombre: 'Todas' }, ...secciones].map((s) =>
      el('button', {
        class: s.slug === seccion ? 'activo' : '',
        onclick: () => {
          seccion = s.slug;
          history.replaceState(null, '', s.slug ? `?seccion=${s.slug}` : location.pathname);
          pintarFiltros(secciones);
          cargar(true);
        },
      }, s.nombre)));
  }

  mas.onclick = () => cargar(false);

  try {
    const secciones = (await api('/api/secciones')).filter((s) => s.grupo === 'actividades' || s.grupo === 'general');
    nombres = Object.fromEntries(secciones.map((s) => [s.slug, s.nombre]));
    pintarFiltros(secciones);
  } catch { /* sin API: se queda sin filtros */ }

  document.getElementById('nota-sesion').hidden = !!(await usuarioActual);
  // El ＋ publica en la sección del filtro elegido, o en "todo el grupo" si están todas.
  decorar = await iniciarEdicion({ seccion: () => seccion || 'grupo', recargar: () => cargar(true) }).catch(() => decorar);
  cargar(true);
});
