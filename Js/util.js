// Utilidades compartidas por galería, acceso y gestión.

/** Crea un elemento: el('p', { class: 'x', onclick: fn }, 'texto', otroNodo). El texto nunca se interpreta como HTML. */
function el(etiqueta, atributos = {}, ...hijos) {
  const nodo = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(atributos)) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) nodo.addEventListener(k.slice(2), v);
    else if (k === 'class') nodo.className = v;
    else if (v === true) nodo.setAttribute(k, '');
    else nodo.setAttribute(k, v);
  }
  for (const h of hijos.flat()) if (h !== null && h !== undefined && h !== false) nodo.append(h);
  return nodo;
}

/** Llama a la API y devuelve el JSON; si falla, lanza un Error con el mensaje del servidor. */
async function api(ruta, opciones = {}) {
  const init = { credentials: 'same-origin', ...opciones };
  if (opciones.json !== undefined) {
    init.body = JSON.stringify(opciones.json);
    init.headers = { 'content-type': 'application/json' };
    delete init.json;
  }
  const r = await fetch(ruta, init);
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) {
    const e = new Error(datos.error || `Error ${r.status}`);
    e.estado = r.status;
    throw e;
  }
  return datos;
}

function formatoFecha(iso) {
  if (!iso) return '';
  const [a, m, d] = iso.slice(0, 10).split('-');
  return new Date(a, m - 1, d).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric' });
}

/** Dirección completa a la que volver (?volver=…) si es de esta web; si no, null. Decide el navegador, no el texto: «/\otra.com» es otra web. */
function rutaPropia(volver) {
  try {
    const url = new URL(volver ?? '', location.origin);
    return volver && url.origin === location.origin ? url.href : null;
  } catch { return null; }
}

/** Muestra un mensaje en una caja .aviso (tipo: 'error' | 'ok'). */
function avisar(caja, texto, tipo = 'error') {
  caja.textContent = texto;
  caja.className = `aviso aviso-${tipo}`;
  caja.hidden = !texto;
}

// Página de la web donde se ve cada apartado (para enlazar a una publicación o ir allí tras publicar).
const RAIZ_WEB = new URL('../', document.currentScript.src);
const PAGINAS_SECCION = {
  actividades: 'Pages/Actividades/Actividades.html',
  inscripcion: 'Pages/Documentos/D_Inscripcion.html',
  seguro: 'Pages/Documentos/D_Seguro.html',
  mochila: 'Pages/Documentos/D_CPTM.html',
  nudos: 'Pages/Documentos/D_Nudos.html',
  codigos: 'Pages/Documentos/D_Codigos.html',
  'historia-grupo': 'Pages/Historia/H_Grupo.html',
  escultismo: 'Pages/Historia/H_Escultismo.html',
  'historia-secciones': 'Pages/Historia/H_Secciones.html',
};
/** URL de la página de un apartado (slug), o null si no tiene. */
function paginaDeSeccion(slug) {
  return PAGINAS_SECCION[slug] ? new URL(PAGINAS_SECCION[slug], RAIZ_WEB).href : null;
}
