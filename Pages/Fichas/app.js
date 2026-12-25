"use strict";
/* Fichas de actividad · Impeesa 243
   Datos: recursos/kotick.json (Catálogo Kotick, ASDE 2015) y recursos/programa.json (Programa Educativo Scouts de España).
   Los documentos se guardan en el servidor (/api/fichas). Crear puede cualquiera, también sin cuenta; ver:
   con sesión, los propios y los de su sección (los admin, todos); sin cuenta, solo los creados en este
   navegador, con el token que da el servidor al crearlos (se guarda en localStorage, «fichas-mias»).
   Salida: la plantilla recursos/plantilla.docx rellenada, o impresión desde la vista previa.
   El código de extracción de los PDF está en el proyecto fichas-actividad (herramientas/). */

// Las del grupo. El id es el nombre que usan el Programa Educativo y Kotick (Castores = «Colonia»).
const SECCIONES = [
  { id: "Colonia", nombre: "Castores", edad: "Colonia · 6-8", slug: "castores" },
  { id: "Manada", nombre: "Manada", edad: "Lobatos · 8-11", slug: "manada" },
  { id: "Tropa", nombre: "Tropa", edad: "Scouts · 11-14", slug: "tropa" },
  { id: "Clan", nombre: "Clan", edad: "Rovers · 17-21", slug: "clan" },
];
const nombreSeccion = (id) => SECCIONES.find((s) => s.id === id)?.nombre ?? id;
const COMPROMISOS = [
  { id: "Social", nombre: "Compromiso social" },
  { id: "Ambiental", nombre: "Compromiso ambiental" },
  { id: "Salud", nombre: "Compromiso para la salud" },
  { id: "Espiritual", nombre: "Compromiso espiritual" },
];
const TIPOS = { objetivos: "Objetivo", contenidos: "Contenido", indicadores: "Indicador" };
const BORRADOR = (id) => `fichas-borrador-${id}`; // copia local por si falla la conexión
// Documentos creados sin cuenta desde este navegador: [{ id, token, titulo }]
const MIAS = "fichas-mias";
const mias = () => { try { return JSON.parse(localStorage.getItem(MIAS)) || []; } catch { return []; } };
function guardarMia(id, cambios) {
  const l = mias(); const i = l.findIndex((x) => x.id === id);
  if (i >= 0) Object.assign(l[i], cambios); else l.unshift({ id, ...cambios });
  try { localStorage.setItem(MIAS, JSON.stringify(l)); } catch { /* sin espacio */ }
}
const quitarMia = (id) => localStorage.setItem(MIAS, JSON.stringify(mias().filter((x) => x.id !== id)));
const tokenDe = (id) => mias().find((x) => x.id === Number(id))?.token;

let KOTICK = [], PROGRAMA = {}, PLANTILLA = null;
let estado = null;
let docId = null, base = null;           // documento abierto y versión del servidor sobre la que se edita
let usuario = null;
let vista = { pagina: "doc", ficha: 0, paso: 0, comp: "Social", buscaPE: "", buscaK: "" };

/* ---------- utilidades ---------- */
const $ = (s, el = document) => el.querySelector(s);
const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const norm = (t) => String(t).toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
const lineas = (t) => String(t || "").split("\n").map((s) => s.trim()).filter(Boolean);
function aviso(msg) {
  const a = $("#aviso"); a.textContent = msg; a.hidden = false;
  clearTimeout(aviso.t); aviso.t = setTimeout(() => (a.hidden = true), 2600);
}

function seccionPorDefecto() {
  return SECCIONES.find((s) => s.slug === usuario?.seccion)?.id ?? "Manada";
}
function fichaNueva() {
  return {
    nombre: "", fecha: "", lugar: "", seccion: seccionPorDefecto(), duracion: "", responsable: "", scouters: "", participantes: "",
    materiales: "", pautas: "", descripcion: "", preparacion: "", biblio: "",
    pe: [],            // [{comp, bloque, tipo, texto}]
    kotick: [],        // [{n, quitar: {clave: true}}]  (todo marcado salvo lo quitado)
    extraRiesgos: "", extraMedidas: "",
  };
}
function docNuevo() {
  return { titulo: "", autor: "", intro: "", descripcion: "", objetivos: "", objetivosAuto: true, fichas: [fichaNueva()] };
}
const tituloDoc = () => (estado.titulo || "").trim() || estado.fichas.map((f) => f.nombre).filter(Boolean).join(" + ").slice(0, 200) || "Sin título";

/* ---------- Guardado en el servidor ---------- */
async function apiFichas(ruta, opciones = {}) {
  const init = { credentials: "same-origin", ...opciones, headers: {} };
  if (opciones.json !== undefined) { init.body = JSON.stringify(opciones.json); init.headers["content-type"] = "application/json"; delete init.json; }
  // Documentos creados sin cuenta: se abren con su token.
  const m = /^\/api\/fichas\/(\d+)/.exec(ruta);
  if (m && tokenDe(m[1])) init.headers["x-token-ficha"] = tokenDe(m[1]);
  const r = await fetch(ruta, init);
  const datos = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(datos.error || `Error ${r.status}`); e.estado = r.status; e.datos = datos; throw e; }
  return datos;
}
let temporizador = null, guardando = false, pendiente = false, conflicto = null;
function marcaGuardado(texto, clase = "") {
  const g = $("#guardado"); if (!g) return;
  g.textContent = texto; g.className = "guardado " + clase;
}
// Se llama en cada cambio: copia local inmediata y guardado en el servidor al dejar de escribir.
function guardar() {
  if (!docId) return;
  try { localStorage.setItem(BORRADOR(docId), JSON.stringify({ base, estado })); } catch (e) { /* sin espacio */ }
  pendiente = true;
  marcaGuardado("Cambios sin guardar…", "pendiente");
  clearTimeout(temporizador);
  temporizador = setTimeout(guardarYa, 1200);
}
async function guardarYa(forzar = false) {
  if (!docId || conflicto) return;
  if (guardando) { clearTimeout(temporizador); temporizador = setTimeout(guardarYa, 800); return; }
  guardando = true; pendiente = false;
  marcaGuardado("Guardando…", "pendiente");
  try {
    const r = await apiFichas(`/api/fichas/${docId}`, { method: "PUT", json: { titulo: tituloDoc(), datos: estado, base, forzar } });
    base = r.editado_en;
    if (tokenDe(docId)) guardarMia(docId, { titulo: tituloDoc() });
    if (!pendiente) { localStorage.removeItem(BORRADOR(docId)); marcaGuardado("Guardado"); }
  } catch (e) {
    if (e.estado === 409) { conflicto = e.datos; marcaGuardado("Conflicto: otra persona ha guardado", "error"); render(); }
    else { pendiente = true; marcaGuardado("Sin conexión: los cambios se guardan en este navegador", "error"); clearTimeout(temporizador); temporizador = setTimeout(guardarYa, 8000); }
  } finally { guardando = false; }
}
window.addEventListener("beforeunload", (e) => { if (pendiente || guardando) { guardarYa(); e.preventDefault(); e.returnValue = ""; } });

/* ---------- Lista de documentos ---------- */
const fechaCorta = (iso) => new Date(iso).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" });
function filaDoc(d, puedeBorrar) {
  const secs = (d.secciones || "").split(",").filter(Boolean).map((sl) => SECCIONES.find((x) => x.slug === sl)?.nombre ?? sl);
  return `<div class="doc-fila">
    <div><a href="#${d.id}" data-abrir="${d.id}">${esc(d.titulo || "Sin título")}</a>
      <div class="meta">${secs.length ? esc(secs.join(", ")) + " · " : ""}${d.autor ? `creado por ${esc(d.autor)} · ` : ""}${d.editado_en ? `editado ${fechaCorta(d.editado_en)}${d.editado_por ? ` por ${esc(d.editado_por)}` : ""}` : "en este navegador"}</div></div>
    ${puedeBorrar ? `<button type="button" class="sec" data-borrar-doc="${d.id}" data-titulo="${esc(d.titulo || "Sin título")}">Borrar</button>` : ""}
  </div>`;
}
async function abrirLista() {
  if (pendiente) await guardarYa();
  docId = null; base = null; estado = null; conflicto = null;
  history.replaceState(null, "", location.pathname);
  $("#vista-editor").hidden = true; $("#acciones-editor").hidden = true;
  $("#titulo-doc").textContent = "Plantilla del grupo + riesgos Kotick + Programa Educativo ASDE";
  const caja = $("#vista-lista"); caja.hidden = false;
  caja.innerHTML = `<div class="tarjeta"><p class="ayuda">Cargando…</p></div>`;
  let docs = [];
  if (usuario) {
    try { docs = await apiFichas("/api/fichas"); }
    catch (e) { caja.innerHTML = `<div class="tarjeta"><h3>No se ha podido cargar la lista</h3><p class="ayuda">${esc(e.message)}</p></div>`; return; }
  }
  const enLista = new Set(docs.map((d) => d.id));
  const locales = mias().filter((m) => !enLista.has(m.id));
  const quien = !usuario ? ""
    : usuario.rol === "admin" ? "Como administrador ves todos los documentos."
    : usuario.seccion ? `Ves los que has creado tú y los de ${esc(SECCIONES.find((x) => x.slug === usuario.seccion)?.nombre ?? usuario.seccion)}.`
    : "Ves los que has creado tú. Cuando un administrador te asigne una sección, verás también los suyos.";
  caja.innerHTML = `<div class="tarjeta">
      <h3>Prepara una ficha de actividad</h3>
      <p class="ayuda">Rellena la plantilla del grupo eligiendo objetivos del Programa Educativo y riesgos de Kotick, y descárgala en Word o PDF. Se guarda sola mientras escribes.</p>
      <button type="button" id="btn-crear">＋ Nuevo documento</button>
      ${usuario ? "" : `<p class="ayuda" style="margin:12px 0 0">Sin cuenta solo podrás volver a abrir tus documentos desde este navegador. Los monitores de tu sección podrán verlos.</p>`}
    </div>
    ${usuario ? `<div class="tarjeta"><h3>Documentos</h3><p class="ayuda">${quien}</p>
      ${docs.length ? docs.map((d) => filaDoc(d, d.autor_id === usuario.id || usuario.rol === "admin")).join("") : `<p class="vacio">Aún no hay documentos.</p>`}</div>` : ""}
    ${locales.length ? `<div class="tarjeta"><h3>Creados en este navegador</h3>
      ${locales.map((m) => filaDoc({ ...m, autor: "" }, true)).join("")}</div>` : ""}`;
}
async function crearDoc() {
  try {
    const datos = docNuevo();
    const d = await apiFichas("/api/fichas", { method: "POST", json: { titulo: "", datos } });
    if (d.token) guardarMia(d.id, { token: d.token, titulo: "" });
    await abrirDoc(d.id);
  } catch (e) { aviso("No se ha podido crear: " + e.message); }
}
async function abrirDoc(id) {
  let d;
  try { d = await apiFichas(`/api/fichas/${id}`); }
  catch (e) {
    if (e.estado === 404 && tokenDe(id)) quitarMia(Number(id));
    aviso(e.estado === 404 ? "Ese documento no existe o no tienes acceso" : "No se ha podido abrir: " + e.message); return abrirLista();
  }
  docId = d.id; base = d.editado_en; conflicto = null; pendiente = false;
  estado = d.datos && Array.isArray(d.datos.fichas) && d.datos.fichas.length ? d.datos : docNuevo();
  // ¿Quedaron cambios sin subir en este navegador sobre esta misma versión?
  try {
    const b = JSON.parse(localStorage.getItem(BORRADOR(docId)));
    if (b && b.base === base && b.estado) { estado = b.estado; pendiente = true; aviso("Recuperados cambios que no se habían guardado"); }
    else localStorage.removeItem(BORRADOR(docId));
  } catch (e) { /* nada */ }
  vista = { ...vista, pagina: "doc", ficha: 0, paso: 0 };
  history.replaceState(null, "", "#" + docId);
  $("#vista-lista").hidden = true; $("#vista-editor").hidden = false; $("#acciones-editor").hidden = false;
  marcaGuardado(pendiente ? "Cambios sin guardar…" : "Guardado", pendiente ? "pendiente" : "");
  if (pendiente) guardarYa();
  render();
}
const ficha = () => estado.fichas[vista.ficha];

/* ---------- Kotick: qué entra en la ficha ---------- */
const kAct = (n) => KOTICK.find((a) => a.n === n);
const esCabecera = (t) => /:\s*$/.test(t) && t.length < 60;

// Grupos de una actividad Kotick para una sección: [{id, titulo, items, defecto}]
function kGrupos(a, seccion) {
  const g = [
    { id: "r", titulo: "Riesgos (consecuencias / daños)", items: a.riesgos, defecto: true, destino: "riesgos" },
    { id: "f", titulo: "Focos del peligro", items: a.focos, defecto: false, destino: "riesgos" },
    { id: "d", titulo: "Debes", items: a.debes, defecto: true, destino: "medidas" },
    { id: "np", titulo: "No puedes", items: a.nopuedes, defecto: true, destino: "medidas" },
    { id: "c", titulo: "Condiciones para llevarlo a cabo", items: a.cond, defecto: true, destino: "medidas" },
  ];
  if (a.sec[seccion]?.length) g.push({ id: "s", titulo: "Específicas para " + nombreSeccion(seccion), items: a.sec[seccion], defecto: true, destino: "medidas" });
  if (a.sug.length) g.push({ id: "su", titulo: "Sugerencias y casos especiales", items: a.sug, defecto: false, destino: "medidas" });
  return g.filter((x) => x.items.length);
}
// clave de cada ítem: grupo + índice. Guardamos lo que cambia respecto al valor por defecto.
function kMarcado(sel, grupo, i) {
  const k = grupo.id + i;
  const cambiado = !!sel.cambios?.[k];
  return grupo.defecto ? !cambiado : cambiado;
}
function kAlternar(sel, grupo, i) {
  sel.cambios = sel.cambios || {};
  const k = grupo.id + i;
  if (sel.cambios[k]) delete sel.cambios[k]; else sel.cambios[k] = true;
}

// Contenido final de las celdas "Riesgos Kotick" y "Medidas preventivas"
// Devuelve bloques [{titulo, sub:[{titulo, items}]}]
function kResumen(f) {
  const riesgos = [], medidas = [];
  for (const sel of f.kotick) {
    const a = kAct(sel.n); if (!a) continue;
    const titulo = `${a.nombre} (Kotick nº ${a.n})` + (a.ini ? ` · riesgo inicial ${a.ini.toLowerCase()}` + (a.fin ? `, final ${a.fin.toLowerCase()}` : "") : "");
    const r = { titulo, sub: [] }, m = { titulo: `${a.nombre}`, sub: [] };
    for (const g of kGrupos(a, f.seccion)) {
      let items = [];
      g.items.forEach((t, i) => {
        if (esCabecera(t)) { items.push({ cab: t }); return; }
        if (kMarcado(sel, g, i)) items.push(t);
      });
      // quita cabeceras sin ítems debajo
      items = items.filter((x, i) => !(x.cab && (i + 1 >= items.length || items[i + 1].cab)));
      if (!items.length) continue;
      const tit = g.id === "r" ? "" : g.id === "f" ? "Focos del peligro" : g.titulo;
      (g.destino === "riesgos" ? r : m).sub.push({ titulo: tit, items });
    }
    if (r.sub.length) riesgos.push(r);
    if (m.sub.length) medidas.push(m);
  }
  if (lineas(f.extraRiesgos).length) riesgos.push({ titulo: "Otros riesgos", sub: [{ titulo: "", items: lineas(f.extraRiesgos) }] });
  if (lineas(f.extraMedidas).length) medidas.push({ titulo: "Otras medidas", sub: [{ titulo: "", items: lineas(f.extraMedidas) }] });
  return { riesgos, medidas };
}

/* ---------- Programa educativo ---------- */
const peDe = (f, tipo) => f.pe.filter((x) => x.tipo === tipo);
const peTiene = (f, comp, bloque, tipo, texto) => f.pe.some((x) => x.comp === comp && x.bloque === bloque && x.tipo === tipo && x.texto === texto);
function peAlternar(f, comp, bloque, tipo, texto) {
  const i = f.pe.findIndex((x) => x.comp === comp && x.bloque === bloque && x.tipo === tipo && x.texto === texto);
  if (i >= 0) f.pe.splice(i, 1); else f.pe.push({ comp, bloque, tipo, texto, seccion: f.seccion });
}
function compromisosDe(f) {
  return COMPROMISOS.filter((c) => f.pe.some((x) => x.comp === c.id)).map((c) => c.nombre);
}
function objetivosDoc() {
  if (!estado.objetivosAuto) return lineas(estado.objetivos);
  const vistos = new Set(), out = [];
  for (const f of estado.fichas) for (const o of peDe(f, "objetivos")) if (!vistos.has(o.texto)) { vistos.add(o.texto); out.push(o.texto); }
  return out;
}

/* ---------- Render: navegación ---------- */
const PAGINAS_DOC = [{ id: "doc", nombre: "Introducción y objetivos" }];
const PASOS = ["Datos", "Plan educativo", "Riesgos Kotick", "Desarrollo"];

function renderNav() {
  $("#nav-doc").innerHTML = PAGINAS_DOC.map((p) =>
    `<a href="#" data-pag="${p.id}" class="${vista.pagina === p.id ? "activo" : ""}">${esc(p.nombre)}</a>`).join("");
  $("#nav-fichas").innerHTML = estado.fichas.map((f, i) =>
    `<a href="#" data-ficha="${i}" class="${vista.pagina === "ficha" && vista.ficha === i ? "activo" : ""}">
       <span>${i + 1}. ${esc(f.nombre || "Sin nombre")}</span>
       ${estado.fichas.length > 1 ? `<span class="x" data-borrar="${i}" title="Quitar ficha" aria-label="Quitar ficha ${i + 1}">✕</span>` : ""}
     </a>`).join("");
}

function render() {
  if (!estado) return;
  renderNav();
  const ed = $("#editor");
  ed.innerHTML = renderConflicto() + (vista.pagina === "doc" ? renderDoc() : renderFicha());
  $("#titulo-doc").textContent = tituloDoc();
  renderPreview();
}

/* ---------- Render: página del documento ---------- */
function renderConflicto() {
  if (!conflicto) return "";
  const f = conflicto.ficha || {};
  return `<div class="tarjeta conflicto">
    <h3>${esc(f.editado_por || "Otra persona")} ha guardado este documento mientras lo editabas</h3>
    <p class="ayuda">Para no pisar el trabajo de nadie, no se ha guardado lo tuyo. Elige qué hacer:</p>
    <div style="display:flex;gap:8px;flex-wrap:wrap">
      <button type="button" id="btn-conf-suyo" class="sec">Cargar su versión (pierdo mis últimos cambios)</button>
      <button type="button" id="btn-conf-mio">Guardar la mía encima</button>
    </div>
  </div>`;
}

function renderDoc() {
  const auto = objetivosDoc();
  return `
  <div class="tarjeta">
    <h3>Título del documento</h3>
    <p class="ayuda">Así aparece en la lista de documentos. Si lo dejas vacío se usa el nombre de las fichas.</p>
    <input type="text" data-doc="titulo" value="${esc(estado.titulo || "")}" placeholder="${esc(tituloDoc())}">
    ${usuario ? "" : `<label class="campo" style="margin-top:12px">Tu nombre <small>para que tu sección sepa de quién es</small>
      <input type="text" data-doc="autor" maxlength="100" value="${esc(estado.autor || "")}"></label>`}
    <p class="ayuda" style="margin:12px 0 0">${usuario
      ? "Lo ven tú, los monitores de las secciones de sus fichas y los administradores."
      : "Lo verán los monitores de la sección de cada ficha. Sin cuenta, solo podrás volver a abrirlo desde este navegador: descarga el Word cuando termines."}</p>
  </div>`+`
  <div class="tarjeta">
    <h3>Introducción</h3>
    <p class="ayuda">Va en el apartado «1. Introducción» de la plantilla.</p>
    <textarea data-doc="intro" rows="5" placeholder="Contexto de la programación, momento de la ronda, centro de interés…">${esc(estado.intro)}</textarea>
  </div>
  <div class="tarjeta">
    <h3>C. Descripción de la actividad</h3>
    <p class="ayuda">Resumen general (cada ficha tiene además su propia descripción detallada).</p>
    <textarea data-doc="descripcion" rows="5">${esc(estado.descripcion)}</textarea>
  </div>
  <div class="tarjeta">
    <h3>D. Objetivos educativos</h3>
    <p class="ayuda">«Mediante la actividad propuesta, se pretende:» — por defecto se rellena con los objetivos que marques en las fichas.</p>
    <label class="op"><input type="checkbox" id="obj-auto" ${estado.objetivosAuto ? "checked" : ""}> Usar los objetivos elegidos en las fichas</label>
    ${estado.objetivosAuto
      ? (auto.length ? `<ol>${auto.map((o) => `<li>${esc(o)}</li>`).join("")}</ol>` : `<p class="vacio">Aún no has marcado objetivos en ninguna ficha.</p>`)
      : `<textarea data-doc="objetivos" rows="6" placeholder="Un objetivo por línea">${esc(estado.objetivos)}</textarea>`}
  </div>
  <div class="tarjeta">
    <h3>Fichas</h3>
    <p class="ayuda">Cada ficha es una actividad de la programación («FICHA ACTIVIDAD 1, 2…»).</p>
    <button type="button" data-ir-ficha="0">Ir a la ficha 1 →</button>
  </div>`;
}

/* ---------- Render: ficha ---------- */
function renderFicha() {
  const f = ficha();
  const cuentas = [
    "", `${f.pe.length || ""}`, `${f.kotick.length || ""}`, "",
  ];
  const pasos = `<div class="pasos" role="tablist">${PASOS.map((p, i) =>
    `<button type="button" role="tab" aria-selected="${vista.paso === i}" data-paso="${i}" class="${vista.paso === i ? "activo" : ""}">
      <span class="num">${i + 1}</span>${p}${cuentas[i] ? ` <span class="cuenta">(${esc(cuentas[i])})</span>` : ""}</button>`).join("")}</div>`;
  const cuerpo = [pasoDatos, pasoPE, pasoKotick, pasoDesarrollo][vista.paso](f);
  const nav = `<div style="display:flex;justify-content:space-between;gap:8px">
    ${vista.paso > 0 ? `<button type="button" class="sec" data-paso="${vista.paso - 1}">← ${PASOS[vista.paso - 1]}</button>` : "<span></span>"}
    ${vista.paso < PASOS.length - 1 ? `<button type="button" data-paso="${vista.paso + 1}">${PASOS[vista.paso + 1]} →</button>` : `<button type="button" id="btn-word2">Descargar Word</button>`}
  </div>`;
  return pasos + cuerpo + nav;
}

function campo(clave, etiqueta, valor, extra = "", tipo = "text") {
  return `<label class="campo ${extra}">${etiqueta}<input type="${tipo}" data-f="${clave}" value="${esc(valor)}"></label>`;
}
function area(clave, etiqueta, valor, ayuda = "", filas = 4) {
  return `<label class="campo todo">${etiqueta}${ayuda ? ` <small>${ayuda}</small>` : ""}<textarea data-f="${clave}" rows="${filas}">${esc(valor)}</textarea></label>`;
}

function pasoDatos(f) {
  return `<div class="tarjeta">
    <h3>Datos de la actividad</h3>
    <p class="ayuda">La sección filtra los objetivos del Programa Educativo y las medidas específicas de Kotick.</p>
    <div class="rejilla">
      ${campo("nombre", "Actividad", f.nombre, "todo")}
      ${campo("fecha", "Fecha", f.fecha)}
      ${campo("lugar", "Lugar", f.lugar)}
      <div class="campo todo"><span style="font-size:13px;font-weight:600;color:#3b3448">Sección educativa</span>
        <div class="chips" role="radiogroup" aria-label="Sección educativa">${SECCIONES.map((s) =>
          `<button type="button" role="radio" aria-checked="${f.seccion === s.id}" class="chip ${f.seccion === s.id ? "activo" : ""}" data-seccion="${s.id}">${s.nombre} <small>${s.edad}</small></button>`).join("")}</div>
      </div>
      ${campo("duracion", "Duración", f.duracion)}
      ${campo("responsable", "Responsable de la actividad", f.responsable)}
      ${campo("scouters", "Nº óptimo de scouters", f.scouters)}
      ${campo("participantes", "Nº aprox. de participantes", f.participantes)}
    </div>
  </div>`;
}

function pasoPE(f) {
  const sec = f.seccion;
  const q = norm(vista.buscaPE.trim());
  const comps = q ? COMPROMISOS : COMPROMISOS.filter((c) => c.id === vista.comp);
  let bloquesHTML = "";
  for (const c of comps) {
    const bloques = PROGRAMA[c.id]?.[sec] || [];
    for (const b of bloques) {
      const cols = Object.keys(TIPOS).map((tipo) => {
        const items = b[tipo].filter((t) => !q || norm(t).includes(q));
        return { tipo, items };
      });
      if (q && cols.every((x) => !x.items.length)) continue;
      const n = f.pe.filter((x) => x.comp === c.id && x.bloque === b.bloque).length;
      const abierto = q || n > 0;
      bloquesHTML += `<details class="bloque" ${abierto ? "open" : ""}>
        <summary><span class="t">${q ? esc(c.nombre) + " · " : ""}${esc(b.bloque)}</span>${n ? `<span class="badge">${n} elegidos</span>` : ""}</summary>
        <div class="cols">${cols.map(({ tipo, items }) => `<div><h4>${TIPOS[tipo]}s</h4>${items.length ? items.map((t) => {
          const m = peTiene(f, c.id, b.bloque, tipo, t);
          return `<label class="op ${m ? "marcado" : ""}"><input type="checkbox" ${m ? "checked" : ""} data-pe='${esc(JSON.stringify([c.id, b.bloque, tipo, t]))}'><span>${esc(t)}</span></label>`;
        }).join("") : `<div class="vacio">—</div>`}</div>`).join("")}</div>
      </details>`;
    }
  }
  if (!bloquesHTML) bloquesHTML = `<p class="vacio">No hay resultados para «${esc(vista.buscaPE)}» en ${esc(nombreSeccion(sec))}.</p>`;

  const otras = f.pe.filter((x) => x.seccion && x.seccion !== sec).length;
  const elegidos = f.pe.length ? `<div class="tarjeta"><h3>Elegidos (${f.pe.length})</h3>
    ${otras ? `<p class="ayuda" style="color:var(--aviso)">${otras} elegidos son de otra sección (los marcaste antes de cambiarla).</p>` : ""}
    <div class="resumen-sel">${["objetivos", "contenidos", "indicadores"].flatMap((tipo) => f.pe.map((x, i) => [x, i]).filter(([x]) => x.tipo === tipo).map(([x, i]) =>
      `<div class="fila"><span class="tipo">${TIPOS[tipo]}</span><span class="txt">${esc(x.texto)}</span><button type="button" data-quitar-pe="${i}" aria-label="Quitar">✕</button></div>`)).join("")}</div>
  </div>` : "";

  return `<div class="tarjeta">
    <h3>Programa Educativo ASDE · ${esc(nombreSeccion(sec))}</h3>
    <p class="ayuda">Marca objetivos, contenidos e indicadores de evaluación. El campo «Compromiso» se rellena solo.</p>
    <div class="comp-tabs">${COMPROMISOS.map((c) => {
      const n = f.pe.filter((x) => x.comp === c.id).length;
      return `<button type="button" class="chip ${!q && vista.comp === c.id ? "activo" : ""}" data-comp="${c.id}">${c.nombre}${n ? ` · ${n}` : ""}</button>`;
    }).join("")}</div>
    <input type="search" class="buscador" id="busca-pe" placeholder="Buscar en los cuatro compromisos (p. ej. «fuego», «normas», «cocina»)…" value="${esc(vista.buscaPE)}">
    <div id="pe-bloques">${bloquesHTML}</div>
  </div>${elegidos}`;
}

function pasoKotick(f) {
  const q = norm(vista.buscaK.trim());
  let lista = "", cat = null;
  for (const a of KOTICK) {
    if (q && !norm(a.nombre + " " + a.cat + " " + a.n).includes(q)) continue;
    if (a.cat !== cat) { cat = a.cat; lista += `<div class="k-cat">${esc(cat || "Otras")}</div>`; }
    const puesto = f.kotick.some((s) => s.n === a.n);
    lista += `<div class="k-item ${puesto ? "puesto" : ""}"><span><span class="n">${a.n}.</span>${esc(a.nombre)}
      ${a.ini ? `<span class="nivel ${a.ini}">${a.ini}</span>` : ""}</span>
      ${puesto ? `<button type="button" class="sec" data-k-quitar="${a.n}">Quitar</button>` : `<button type="button" data-k-add="${a.n}">Añadir</button>`}</div>`;
  }
  if (!lista) lista = `<p class="vacio" style="padding:10px">Nada coincide con «${esc(vista.buscaK)}».</p>`;

  const fichas = f.kotick.map((sel) => {
    const a = kAct(sel.n); if (!a) return "";
    const grupos = kGrupos(a, f.seccion).map((g) => {
      const items = g.items.map((t, i) => esCabecera(t)
        ? `<div class="k-sub">${esc(t)}</div>`
        : (() => { const m = kMarcado(sel, g, i); return `<label class="op ${m ? "marcado" : ""}"><input type="checkbox" ${m ? "checked" : ""} data-k-item="${a.n}|${g.id}|${i}"><span>${esc(t)}</span></label>`; })()).join("");
      return `<div class="k-grupo"><div class="k-grupo-cab"><h5>${esc(g.titulo)}</h5>
        <span><button type="button" class="todos" data-k-todos="${a.n}|${g.id}|1">todos</button><button type="button" class="todos" data-k-todos="${a.n}|${g.id}|0">ninguno</button></span></div>${items}</div>`;
    }).join("");
    return `<div class="k-ficha">
      <div class="k-ficha-cab"><h4>${a.n}. ${esc(a.nombre)}</h4>
        <span class="niveles">${a.ini ? `<span class="nivel ${a.ini}">${a.ini}</span>` : ""}${a.fin ? ` → <span class="nivel ${a.fin}">${a.fin}</span>` : ""}
        <button type="button" class="sec" data-k-quitar="${a.n}" style="padding:3px 8px;font-size:12px">Quitar</button></span></div>
      <div class="k-ficha-cuerpo">${grupos}<p class="ayuda" style="font-size:12px;color:var(--gris);margin:8px 0 0">Catálogo Kotick, pág. ${a.pag} del PDF.</p></div>
    </div>`;
  }).join("");

  return `<div class="tarjeta">
    <h3>Catálogo Kotick</h3>
    <p class="ayuda">Busca el tipo de actividad (puedes añadir varias: p. ej. «Juegos de ciudad» + «Excursiones»). Se marcan por defecto los riesgos y las medidas obligatorias; desmarca lo que no aplique.</p>
    <input type="search" class="buscador" id="busca-k" placeholder="Buscar: rastreo, velada, cocina, piraguas…" value="${esc(vista.buscaK)}">
    <div class="k-lista">${lista}</div>
  </div>
  ${fichas ? `<div class="tarjeta"><h3>En esta ficha</h3><p class="ayuda">Medidas específicas mostradas para ${esc(nombreSeccion(f.seccion))}.</p>${fichas}</div>` : ""}
  <div class="tarjeta">
    <h3>Añadir a mano</h3>
    <div class="rejilla">
      ${area("extraRiesgos", "Otros riesgos", f.extraRiesgos, "uno por línea", 3)}
      ${area("extraMedidas", "Otras medidas preventivas", f.extraMedidas, "una por línea", 3)}
    </div>
  </div>`;
}

function pasoDesarrollo(f) {
  return `<div class="tarjeta">
    <h3>Desarrollo</h3>
    <p class="ayuda">Segunda tabla de la ficha y bibliografía.</p>
    <div class="rejilla">
      ${area("descripcion", "Descripción de la actividad", f.descripcion, "", 6)}
      ${area("materiales", "Materiales necesarios", f.materiales, "uno por línea", 4)}
      ${area("pautas", "Pautas, recomendaciones para scouters", f.pautas, "", 4)}
      ${area("preparacion", "Preparación previa", f.preparacion, "", 3)}
      ${area("biblio", "Bibliografía y anexos", f.biblio, "", 3)}
    </div>
  </div>`;
}

/* ---------- Vista previa (estilo plantilla) ---------- */
function celdaLista(items) {
  if (!items.length) return "";
  return `<ul>${items.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>`;
}
function celdaKotick(bloques) {
  return bloques.map((b) => `<div class="kt">${esc(b.titulo)}</div>` + b.sub.map((s) =>
    (s.titulo ? `<div class="sub">${esc(s.titulo)}:</div>` : "") +
    `<ul>${s.items.map((x) => x.cab ? `</ul><div>${esc(x.cab)}</div><ul>` : `<li>${esc(x)}</li>`).join("")}</ul>`).join("")).join("");
}
function fichaHTML(f, i) {
  const k = kResumen(f);
  const fila = (l, v) => `<tr><td class="l">${l}</td><td>${v || ""}</td></tr>`;
  const fl = [f.fecha, f.lugar].filter(Boolean).join(" · ");
  return `
  <table>
    <tr><td colspan="2" class="tit"><span>FICHA ACTIVIDAD ${i + 1}</span></td></tr>
    ${fila("Actividad", esc(f.nombre))}
    ${fila("Fecha y lugar", esc(fl))}
    ${fila("Sección Educativa", esc(nombreSeccion(f.seccion)))}
    ${fila("Compromiso", esc(compromisosDe(f).join(", ")))}
    ${fila("Objetivos educativos", celdaLista(peDe(f, "objetivos").map((x) => x.texto)))}
    ${fila("Contenidos educativos", celdaLista(peDe(f, "contenidos").map((x) => x.texto)))}
    ${fila("Indicadores evaluación", celdaLista(peDe(f, "indicadores").map((x) => x.texto)))}
    ${fila("Duración", esc(f.duracion))}
    ${fila("Responsable actividad", esc(f.responsable))}
    ${fila("Nº óptimo scouters", esc(f.scouters))}
    ${fila("Nº aprox. Participantes", esc(f.participantes))}
  </table>
  <table>
    ${fila("Materiales necesarios", celdaLista(lineas(f.materiales)))}
    ${fila("Pautas, recomendaciones para scouters", `<p>${esc(f.pautas)}</p>`)}
    ${fila("Descripción de la actividad", `<p>${esc(f.descripcion)}</p>`)}
    ${fila("Preparación previa", `<p>${esc(f.preparacion)}</p>`)}
  </table>
  <table>
    ${fila("Riesgos Kotick", celdaKotick(k.riesgos))}
    ${fila("Medidas preventivas", celdaKotick(k.medidas))}
  </table>
  <table>${fila("Bibliografía y anexos", `<p>${esc(f.biblio)}</p>`)}</table>`;
}
function docHTML(todo) {
  const obj = objetivosDoc();
  const cab = `<div class="cab-logos"><span>SCOUTS</span><span>ASDE</span></div>
    <div class="indice">ÍNDICE DE CONTENIDOS</div>
    <h2 class="h1"><b>1.</b> Introducción</h2><p>${esc(estado.intro) || '<span class="vacio-doc">—</span>'}</p>
    <div class="banda">C. Descripción de la actividad</div><p>${esc(estado.descripcion) || '<span class="vacio-doc">—</span>'}</p>
    <div class="banda">D. Objetivos educativos</div><p class="pretende">Mediante la actividad propuesta, se pretende:</p>
    <ol>${(obj.length ? obj : ["", "", ""]).map((o) => `<li>${esc(o)}</li>`).join("")}</ol>
    <h2 class="h1"><b>2.</b> Programación actividad</h2>`;
  if (!todo) return vista.pagina === "doc" ? cab : fichaHTML(ficha(), vista.ficha);
  return cab + estado.fichas.map((f, i) => (i ? '<div class="salto"></div>' : "") + fichaHTML(f, i)).join("");
}
function renderPreview() {
  if (!estado) return;
  $("#preview").innerHTML = `<div class="doc">${docHTML($("#ver-todo").checked)}</div>`;
}

/* ---------- Eventos ---------- */
function cambiado(rerender = false) {
  guardar();
  if (rerender) render(); else { renderPreview(); renderNav(); }
}

document.addEventListener("input", (e) => {
  const t = e.target;
  if (t.dataset.f) { ficha()[t.dataset.f] = t.value; cambiado(); }
  else if (t.dataset.doc) { estado[t.dataset.doc] = t.value; cambiado(); if (t.dataset.doc === "titulo") $("#titulo-doc").textContent = tituloDoc(); }
  else if (t.id === "busca-pe") { vista.buscaPE = t.value; refrescarConFoco("busca-pe"); }
  else if (t.id === "busca-k") { vista.buscaK = t.value; refrescarConFoco("busca-k"); }
});

function refrescarConFoco(id) {
  const el = document.getElementById(id); const pos = el.selectionStart;
  $("#editor").innerHTML = renderConflicto() + renderFicha();
  const n = document.getElementById(id); n.focus(); n.setSelectionRange(pos, pos);
}
// Mantener el scroll del editor al re-renderizar tras marcar casillas
function renderManteniendoScroll() {
  const y = window.scrollY; const lista = $(".k-lista"); const ly = lista ? lista.scrollTop : 0;
  render();
  window.scrollTo(0, y); const l2 = $(".k-lista"); if (l2) l2.scrollTop = ly;
}

document.addEventListener("change", (e) => {
  const t = e.target;
  if (t.dataset.pe) {
    const [c, b, tipo, texto] = JSON.parse(t.dataset.pe);
    peAlternar(ficha(), c, b, tipo, texto);
    guardar(); renderManteniendoScroll();
  } else if (t.dataset.kItem) {
    const [n, gid, i] = t.dataset.kItem.split("|");
    const f = ficha(); const sel = f.kotick.find((s) => s.n === +n); const a = kAct(+n);
    const g = kGrupos(a, f.seccion).find((x) => x.id === gid);
    kAlternar(sel, g, +i); guardar(); renderManteniendoScroll();
  } else if (t.id === "obj-auto") {
    estado.objetivosAuto = t.checked;
    if (!t.checked && !estado.objetivos) estado.objetivos = objetivosDoc().join("\n");
    cambiado(true);
  } else if (t.id === "ver-todo") renderPreview();
});

document.addEventListener("click", (e) => {
  const t = e.target.closest("button, a, [data-borrar]");
  if (!t || !t.closest(".fichas-app")) return;
  const d = t.dataset;
  if (d.borrar !== undefined) {
    e.preventDefault(); e.stopPropagation();
    const i = +d.borrar; const f = estado.fichas[i];
    if (!confirmarBorrado(f, i)) return;
    estado.fichas.splice(i, 1);
    vista.ficha = Math.min(vista.ficha, estado.fichas.length - 1);
    cambiado(true); return;
  }
  if (d.pag) { e.preventDefault(); vista.pagina = d.pag; render(); return; }
  if (d.ficha !== undefined) { e.preventDefault(); vista.pagina = "ficha"; vista.ficha = +d.ficha; render(); return; }
  if (d.irFicha !== undefined) { vista.pagina = "ficha"; vista.ficha = +d.irFicha; vista.paso = 0; render(); return; }
  if (d.paso !== undefined) { vista.paso = +d.paso; render(); window.scrollTo(0, 0); return; }
  if (d.seccion) { ficha().seccion = d.seccion; cambiado(true); return; }
  if (d.comp) { vista.comp = d.comp; vista.buscaPE = ""; render(); return; }
  if (d.quitarPe !== undefined) { ficha().pe.splice(+d.quitarPe, 1); guardar(); renderManteniendoScroll(); return; }
  if (d.kAdd) { ficha().kotick.push({ n: +d.kAdd, cambios: {} }); guardar(); renderManteniendoScroll(); return; }
  if (d.kQuitar) { const f = ficha(); f.kotick = f.kotick.filter((s) => s.n !== +d.kQuitar); guardar(); renderManteniendoScroll(); return; }
  if (d.kTodos) {
    const [n, gid, on] = d.kTodos.split("|"); const f = ficha();
    const sel = f.kotick.find((s) => s.n === +n); const g = kGrupos(kAct(+n), f.seccion).find((x) => x.id === gid);
    g.items.forEach((_, i) => { if (kMarcado(sel, g, i) !== (on === "1")) kAlternar(sel, g, i); });
    guardar(); renderManteniendoScroll(); return;
  }
  if (t.id === "btn-add-ficha") {
    const prev = ficha() || estado.fichas[0]; const f = fichaNueva();
    f.seccion = prev.seccion; f.fecha = prev.fecha; f.lugar = prev.lugar; f.responsable = prev.responsable;
    estado.fichas.push(f); vista.pagina = "ficha"; vista.ficha = estado.fichas.length - 1; vista.paso = 0;
    cambiado(true); return;
  }
  if (d.abrir) { e.preventDefault(); abrirDoc(+d.abrir); return; }
  if (d.borrarDoc) {
    if (!window.confirm(`¿Borrar «${d.titulo}»? Nadie podrá recuperarlo.`)) return;
    apiFichas(`/api/fichas/${d.borrarDoc}`, { method: "DELETE" }).then(() => { localStorage.removeItem(BORRADOR(d.borrarDoc)); quitarMia(+d.borrarDoc); abrirLista(); },
      (err) => { if (err.estado === 404) { quitarMia(+d.borrarDoc); abrirLista(); } else aviso(err.message); });
    return;
  }
  if (t.id === "btn-crear") { crearDoc(); return; }
  if (t.id === "btn-lista") { abrirLista(); return; }
  if (t.id === "btn-conf-suyo") { localStorage.removeItem(BORRADOR(docId)); pendiente = false; abrirDoc(docId); return; }
  if (t.id === "btn-conf-mio") { conflicto = null; guardarYa(true); render(); return; }
  if (t.id === "btn-pdf") { descargar("pdf"); return; }
  if (t.id === "btn-word" || t.id === "btn-word2") { descargar("docx"); return; }
});

function confirmarBorrado(f, i) {
  const vacia = !f.nombre && !f.pe.length && !f.kotick.length && !f.descripcion;
  return vacia || window.confirm(`¿Quitar la ficha ${i + 1}${f.nombre ? ` («${f.nombre}»)` : ""}?`);
}

/* ---------- Word: rellenar la plantilla ---------- */
const W = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const wq = (el, name) => Array.from(el.getElementsByTagNameNS(W, name));
const hijos = (el, name) => Array.from(el.childNodes).filter((n) => n.nodeType === 1 && n.namespaceURI === W && n.localName === name);
const textoDe = (el) => wq(el, "t").map((t) => t.textContent).join("");
const clave = (t) => norm(t).replace(/[^a-z0-9º]/g, "");

// Rellena un párrafo/celda: `plantillaP` es el párrafo modelo; `parrafos` = [{texto, b, u, vineta}]
const W14 = "http://schemas.microsoft.com/office/word/2010/wordml";
// Quita identificadores que Word espera únicos (párrafos y controles de contenido) en nodos copiados
function limpiarIds(nodo) {
  const todos = [nodo, ...nodo.getElementsByTagName("*")];
  for (const el of todos) {
    if (el.removeAttributeNS) { el.removeAttributeNS(W14, "paraId"); el.removeAttributeNS(W14, "textId"); }
    if (el.localName === "sdtPr") hijos(el, "id").forEach((x) => el.removeChild(x));
  }
  return nodo;
}
function parrafosDesde(xml, plantillaP, parrafos) {
  return parrafos.map((p) => {
    const np = limpiarIds(plantillaP.cloneNode(true));
    hijos(np, "r").forEach((r) => np.removeChild(r));
    hijos(np, "hyperlink").forEach((r) => np.removeChild(r));
    const pPr = hijos(np, "pPr")[0];
    const r = xml.createElementNS(W, "w:r");
    const rPrModelo = pPr && hijos(pPr, "rPr")[0];
    const rPr = rPrModelo ? rPrModelo.cloneNode(true) : xml.createElementNS(W, "w:rPr");
    hijos(rPr, "b").forEach((x) => rPr.removeChild(x));
    hijos(rPr, "u").forEach((x) => rPr.removeChild(x));
    if (p.b) { const b = xml.createElementNS(W, "w:b"); b.setAttributeNS(W, "w:val", "1"); rPr.insertBefore(b, rPr.firstChild); }
    if (p.u) { const u = xml.createElementNS(W, "w:u"); u.setAttributeNS(W, "w:val", "single"); rPr.appendChild(u); }
    r.appendChild(rPr);
    const t = xml.createElementNS(W, "w:t");
    t.setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve");
    t.textContent = (p.vineta ? "• " : "") + p.texto;
    r.appendChild(t);
    np.appendChild(r);
    return np;
  });
}
function rellenarCelda(xml, tc, parrafos) {
  const ps = hijos(tc, "p");
  const modelo = ps[0];
  if (!modelo) return;
  const nuevos = parrafosDesde(xml, modelo, parrafos.length ? parrafos : [{ texto: "" }]);
  nuevos.forEach((n) => tc.insertBefore(n, ps[0]));
  ps.forEach((p) => tc.removeChild(p));
}
const comoLista = (items) => items.map((t) => ({ texto: t, vineta: true }));
const comoTexto = (t) => String(t || "").split("\n").map((s) => ({ texto: s }));
function comoKotick(bloques) {
  const out = [];
  bloques.forEach((b, bi) => {
    if (bi) out.push({ texto: "" });
    out.push({ texto: b.titulo, b: true, u: true });
    for (const s of b.sub) {
      if (s.titulo) out.push({ texto: s.titulo + ":", b: true });
      for (const x of s.items) out.push(x.cab ? { texto: x.cab } : { texto: x, vineta: true });
    }
  });
  return out;
}

const tablasDe = (nodos) => nodos.flatMap((n) => (n.localName === "tbl" ? [n] : wq(n, "tbl")));
function rellenarTablas(xml, tablas, f, i) {
  const k = kResumen(f);
  const valores = {
    actividad: comoTexto(f.nombre),
    fechaylugar: comoTexto([f.fecha, f.lugar].filter(Boolean).join(" · ")),
    seccioneducativa: comoTexto(nombreSeccion(f.seccion)),
    compromiso: comoTexto(compromisosDe(f).join(", ")),
    objetivoseducativos: comoLista(peDe(f, "objetivos").map((x) => x.texto)),
    contenidoseducativos: comoLista(peDe(f, "contenidos").map((x) => x.texto)),
    indicadoresevaluacion: comoLista(peDe(f, "indicadores").map((x) => x.texto)),
    duracion: comoTexto(f.duracion),
    responsableactividad: comoTexto(f.responsable),
    nºoptimoscouters: comoTexto(f.scouters),
    nºaproxparticipantes: comoTexto(f.participantes),
    materialesnecesarios: comoLista(lineas(f.materiales)),
    pautasrecomendacionesparascouters: comoTexto(f.pautas),
    descripciondelaactividad: comoTexto(f.descripcion),
    preparacionprevia: comoTexto(f.preparacion),
    riesgoskotick: comoKotick(k.riesgos),
    medidaspreventivas: comoKotick(k.medidas),
    bibliografiayanexos: comoTexto(f.biblio),
  };
  for (const tbl of tablas) {
    for (const tr of hijos(tbl, "tr")) {
      const tcs = hijos(tr, "tc");
      const etiqueta = clave(textoDe(tcs[0] || tr));
      if (tcs.length === 1 && /^fichaactividad/.test(etiqueta)) {
        const ts = wq(tcs[0], "t");
        ts.forEach((t, j) => (t.textContent = j === 0 ? `FICHA ACTIVIDAD ${i + 1}` : ""));
        continue;
      }
      if (tcs.length >= 2 && etiqueta in valores) rellenarCelda(xml, tcs[1], valores[etiqueta]);
    }
  }
}

// formato "docx": el Word tal cual. "pdf": ese mismo Word convertido en el servidor (LibreOffice),
// así el PDF sale idéntico a exportar el Word.
async function descargar(formato = "docx") {
  if (!window.JSZip) { aviso("No se ha podido cargar el generador de documentos (¿sin conexión?). Inténtalo de nuevo en un momento."); return; }
  const tipo = formato === "pdf" ? "PDF" : "Word";
  const botones = document.querySelectorAll("#btn-pdf, #btn-word, #btn-word2");
  botones.forEach((b) => { b.disabled = true; });
  try {
    const zip = await JSZip.loadAsync(PLANTILLA);
    const src = await zip.file("word/document.xml").async("string");
    const xml = new DOMParser().parseFromString(src, "application/xml");
    const body = wq(xml, "body")[0];
    const nodos = Array.from(body.childNodes).filter((n) => n.nodeType === 1);

    // 1) Introducción, descripción y objetivos generales
    const esVacio = (p) => p.localName === "p" && !textoDe(p).trim() && !wq(p, "drawing").length && !p.getElementsByTagName("mc:AlternateContent").length && !wq(p, "pict").length;
    const tras = (pred) => {
      const i = nodos.findIndex(pred);
      if (i < 0) return null;
      for (let j = i + 1; j < nodos.length; j++) { if (esVacio(nodos[j])) return nodos[j]; if (nodos[j].localName === "tbl") break; }
      return null;
    };
    const sustituir = (p, parrafos) => {
      if (!p || !parrafos.length) return;
      parrafosDesde(xml, p, parrafos).forEach((n) => body.insertBefore(n, p));
      body.removeChild(p);
    };
    const pIntro = tras((n) => n.localName === "p" && clave(textoDe(n)) === "introduccion");
    const pDesc = tras((n) => n.localName === "p" && clave(textoDe(n)).includes("cdescripciondelaactividad"));
    sustituir(pIntro, comoTexto(estado.intro));
    sustituir(pDesc, comoTexto(estado.descripcion));

    const iPretende = nodos.findIndex((n) => n.localName === "p" && clave(textoDe(n)).startsWith("mediantelaactividad"));
    const iTabla = nodos.findIndex((x) => x.localName === "tbl");
    const listaObj = iPretende < 0 ? [] : nodos.slice(iPretende + 1, iTabla).filter((n) => n.localName === "p" && wq(n, "numPr").length && !wq(n, "pStyle").length);
    const obj = objetivosDoc();
    if (listaObj.length && obj.length) {
      const modelo = listaObj[0];
      parrafosDesde(xml, modelo, obj.map((t) => ({ texto: t }))).forEach((n) => body.insertBefore(n, modelo));
      listaObj.forEach((p) => body.removeChild(p));
    }

    // 2) Fichas: el bloque de tablas se clona por cada ficha
    const actuales = Array.from(body.childNodes).filter((n) => n.nodeType === 1);
    const tieneTabla = (n) => n.localName === "tbl" || wq(n, "tbl").length > 0;
    const iIni = actuales.findIndex(tieneTabla);
    let iFin = -1; actuales.forEach((n, j) => { if (tieneTabla(n)) iFin = j; });
    const bloque = actuales.slice(iIni, iFin + 1);
    const modeloBloque = bloque.map((n) => n.cloneNode(true));
    const sectPr = hijos(body, "sectPr")[0];

    rellenarTablas(xml, tablasDe(bloque), estado.fichas[0], 0);
    let ancla = bloque[bloque.length - 1].nextSibling;
    for (let i = 1; i < estado.fichas.length; i++) {
      const salto = xml.createElementNS(W, "w:p");
      const r = xml.createElementNS(W, "w:r"); const br = xml.createElementNS(W, "w:br");
      br.setAttributeNS(W, "w:type", "page"); r.appendChild(br); salto.appendChild(r);
      body.insertBefore(salto, ancla);
      const copia = modeloBloque.map((n) => limpiarIds(n.cloneNode(true)));
      copia.forEach((n) => body.insertBefore(n, ancla));
      rellenarTablas(xml, tablasDe(copia), estado.fichas[i], i);
    }

    let out = new XMLSerializer().serializeToString(xml);
    if (!out.startsWith("<?xml")) out = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + out;
    zip.file("word/document.xml", out);
    const blob = await zip.generateAsync({ type: "blob", mimeType: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" });
    const nombre = (tituloDoc() === "Sin título" ? "ficha-actividad" : tituloDoc()).replace(/[\\/:*?"<>|]+/g, "").trim().slice(0, 60) || "ficha-actividad";
    let archivo = blob;
    if (formato === "pdf") {
      aviso("Generando el PDF…");
      const r = await fetch("/api/fichas/pdf", { method: "POST", headers: { "content-type": blob.type }, body: blob });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `error ${r.status}`);
      archivo = await r.blob();
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(archivo); a.download = `Ficha - ${nombre}.${formato}`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    aviso(`${tipo} descargado`);
  } catch (err) {
    console.error(err);
    aviso(`No se ha podido generar el ${tipo}: ${err.message}`);
  } finally {
    botones.forEach((b) => { b.disabled = false; });
  }
}

/* ---------- Arranque ---------- */
// Para el botón «¿Algo no funciona?»: en qué punto de la herramienta estaba quien reporta.
window.contextoReporte = () => ({
  herramienta: "fichas",
  documento: docId,
  vista: docId ? (vista.pagina === "doc" ? "Introducción y objetivos" : `Ficha ${vista.ficha + 1} · ${PASOS[vista.paso]}`) : "lista",
  seccion: estado && vista.pagina === "ficha" ? ficha()?.seccion : undefined,
  guardado: $("#guardado")?.textContent,
});

async function iniciar() {
  usuario = await window.usuarioActual;
  const caja = $("#vista-lista");
  if (usuario === undefined) { caja.hidden = false; caja.innerHTML = `<div class="tarjeta"><h3>No se puede conectar con el servidor</h3></div>`; return; }
  if (usuario?.cambiarClave) return; // sesion.js le lleva a cambiar la contraseña
  try {
    const [k, p, t] = await Promise.all([
      fetch("recursos/kotick.json").then((r) => r.json()),
      fetch("recursos/programa.json").then((r) => r.json()),
      fetch("recursos/plantilla.docx").then((r) => r.arrayBuffer()),
    ]);
    KOTICK = k; PROGRAMA = p; PLANTILLA = t;
  } catch (e) {
    caja.hidden = false; caja.innerHTML = `<div class="tarjeta"><h3>No se han podido cargar los datos de la herramienta</h3></div>`;
    return;
  }
  const id = Number(location.hash.slice(1));
  if (id) abrirDoc(id); else abrirLista();
}
iniciar();
