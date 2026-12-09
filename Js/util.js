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

/** Muestra un mensaje en una caja .aviso (tipo: 'error' | 'ok'). */
function avisar(caja, texto, tipo = 'error') {
  caja.textContent = texto;
  caja.className = `aviso aviso-${tipo}`;
  caja.hidden = !texto;
}
