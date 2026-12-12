// Formulario de contacto: un formulario distinto según el motivo. De aquí salen a la vez los campos que pinta
// la página (GET /api/contacto/formulario, ver Js/contacto.js), la validación y el correo que llega a scouts@.
// Nada de esto se guarda en la base de datos: solo se envía por correo.
import { emailValido } from './correo.mjs';

// tipo: texto | email | tel | fecha | area | si-no | varias (casillas). max: caracteres.
const nombre = (etiqueta = 'Nombre y apellidos') => ({ id: 'nombre', etiqueta, tipo: 'texto', obligatorio: true, max: 120, autocompletar: 'name' });
const email = { id: 'email', etiqueta: 'Correo electrónico', tipo: 'email', obligatorio: true, max: 200, autocompletar: 'email' };
const telefono = (obligatorio = true) => ({ id: 'telefono', etiqueta: 'Teléfono', tipo: 'tel', obligatorio, max: 30, autocompletar: 'tel' });

export const MOTIVOS = {
  inscribir: {
    titulo: 'Quiero apuntar a mi hijo/a',
    descripcion: 'Te contamos cómo funciona el grupo y si hay plaza en su sección.',
    corto: 'Inscripción',
    resumen: (d) => d.nino_nombre,
    campos: [
      nombre('Tu nombre y apellidos'), email, telefono(),
      { id: 'nino_nombre', etiqueta: 'Nombre y apellidos del niño/a', tipo: 'texto', obligatorio: true, max: 120 },
      { id: 'nino_nacimiento', etiqueta: 'Fecha de nacimiento del niño/a', tipo: 'fecha', obligatorio: true },
      { id: 'scout_antes', etiqueta: '¿Ha sido scout antes?', tipo: 'si-no', obligatorio: true },
      { id: 'mensaje', etiqueta: '¿Algo más que quieras contarnos?', tipo: 'area', max: 3000,
        ayuda: 'No hace falta que nos mandes datos de salud por aquí: si se inscribe, os los pediremos en la ficha de inscripción.' },
    ],
  },
  scouter: {
    titulo: 'Quiero ser scouter del grupo',
    descripcion: 'Si te apetece ser monitor/a de alguna de nuestras secciones.',
    corto: 'Quiere ser scouter',
    resumen: (d) => d.nombre,
    campos: [
      nombre(), email, telefono(),
      { id: 'nacimiento', etiqueta: 'Fecha de nacimiento', tipo: 'fecha', obligatorio: true },
      { id: 'experiencia', etiqueta: '¿Has sido scout o scouter antes? ¿Dónde?', tipo: 'area', max: 2000 },
      { id: 'motivacion', etiqueta: 'Cuéntanos por qué te apetece y qué disponibilidad tienes', tipo: 'area', obligatorio: true, max: 3000 },
    ],
  },
  actividad: {
    titulo: 'Somos scouts y queremos hacer una actividad conjunta',
    descripcion: 'Para otros grupos scouts que quieran organizar algo con nosotros.',
    corto: 'Actividad conjunta',
    resumen: (d) => d.grupo,
    campos: [
      { id: 'grupo', etiqueta: 'Nombre de vuestro grupo scout', tipo: 'texto', obligatorio: true, max: 150 },
      { id: 'asociacion', etiqueta: 'Asociación o federación', tipo: 'texto', max: 150, ayuda: 'Por ejemplo: Scouts de España, MSC, Scouts Valencians…' },
      nombre('Persona de contacto'), email, telefono(),
      { id: 'secciones', etiqueta: 'Secciones que participarían', tipo: 'varias', obligatorio: true,
        opciones: ['Castores / Colonia', 'Manada', 'Tropa', 'Unidad / Esculta', 'Clan', 'Kraal', 'Todo el grupo'] },
      { id: 'fechas', etiqueta: 'Fechas aproximadas', tipo: 'texto', max: 150 },
      { id: 'propuesta', etiqueta: 'Contadnos la actividad que proponéis', tipo: 'area', obligatorio: true, max: 3000 },
    ],
  },
  otro: {
    titulo: 'Otra consulta',
    descripcion: 'Entidades, prensa, vecinos o cualquier otra cosa.',
    corto: 'Consulta',
    resumen: (d) => d.asunto,
    campos: [
      nombre(), email, telefono(false),
      { id: 'entidad', etiqueta: 'Entidad u organización', tipo: 'texto', max: 150, ayuda: 'Si escribes en nombre de alguna.' },
      { id: 'asunto', etiqueta: 'Asunto', tipo: 'texto', obligatorio: true, max: 150 },
      { id: 'mensaje', etiqueta: 'Mensaje', tipo: 'area', obligatorio: true, max: 3000 },
    ],
  },
};

/** Lo que necesita la página para pintar los formularios (sin funciones). */
export const formularioPublico = () => Object.fromEntries(Object.entries(MOTIVOS).map(([id, m]) =>
  [id, { titulo: m.titulo, descripcion: m.descripcion, campos: m.campos }]));

const MAX = { texto: 150, email: 200, tel: 30, area: 3000 };

/** Comprueba los datos recibidos. Devuelve { motivo, datos } limpios o lanza Error con un mensaje para la persona. */
export function validarContacto(entrada) {
  const motivo = MOTIVOS[entrada?.motivo];
  if (!motivo) throw new Error('Elige el motivo del contacto');
  if (entrada.acepto !== true) throw new Error('Tienes que aceptar el uso de los datos para que podamos responderte');
  const datos = {};
  for (const c of motivo.campos) {
    const v = entrada[c.id];
    if (c.tipo === 'varias') {
      const lista = Array.isArray(v) ? v.filter((x) => c.opciones.includes(x)) : [];
      if (c.obligatorio && !lista.length) throw new Error(`Marca al menos una opción en «${c.etiqueta}»`);
      if (lista.length) datos[c.id] = lista;
      continue;
    }
    const t = String(v ?? '').trim();
    if (!t) { if (c.obligatorio) throw new Error(`Falta «${c.etiqueta}»`); continue; }
    if (t.length > (c.max ?? MAX[c.tipo] ?? 150)) throw new Error(`«${c.etiqueta}» es demasiado largo`);
    if (c.tipo === 'email' && !emailValido(t)) throw new Error('El correo electrónico no es válido');
    if (c.tipo === 'tel' && !/^[+\d][\d\s().-]{5,}$/.test(t)) throw new Error('El teléfono no es válido');
    if (c.tipo === 'si-no' && !['si', 'no'].includes(t)) throw new Error(`Responde «${c.etiqueta}»`);
    if (c.tipo === 'fecha') {
      const d = new Date(`${t}T00:00:00Z`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(t) || Number.isNaN(+d) || d > new Date() || d.getUTCFullYear() < 1920) throw new Error(`«${c.etiqueta}» no es válida`);
    }
    datos[c.id] = t;
  }
  return { id: entrada.motivo, motivo, datos };
}

const edad = (iso) => {
  const n = new Date(`${iso}T00:00:00Z`), h = new Date();
  let a = h.getUTCFullYear() - n.getUTCFullYear();
  if (h.getUTCMonth() < n.getUTCMonth() || (h.getUTCMonth() === n.getUTCMonth() && h.getUTCDate() < n.getUTCDate())) a--;
  return a;
};
const fechaLarga = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('es-ES', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const valorLegible = (c, v) =>
  c.tipo === 'fecha' ? `${fechaLarga(v)} (${edad(v)} años)`
    : c.tipo === 'si-no' ? (v === 'si' ? 'Sí' : 'No')
      : Array.isArray(v) ? v.join(', ') : v;

/** Correo para scouts@ con los datos del formulario. */
export function correoContacto({ motivo, datos }, pagina) {
  const filas = motivo.campos.filter((c) => datos[c.id] !== undefined).map((c) => [c.etiqueta, valorLegible(c, datos[c.id])]);
  const asunto = `[Web] ${motivo.corto}: ${motivo.resumen(datos)}`.slice(0, 180);
  const cuando = new Date().toLocaleString('es-ES', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Madrid' });
  const texto = [`${motivo.titulo}`, '', ...filas.map(([k, v]) => `${/[?:]$/.test(k) ? k : `${k}:`}\n${v}\n`),
    `Enviado desde el formulario de contacto de la web (${pagina}) el ${cuando}.`,
    `Para contestar, responde a este correo: la respuesta irá a ${datos.email}.`].join('\n');
  const e = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const html = `<!DOCTYPE html><html lang="es"><body style="margin:0;background:#f4f6f4;font-family:Segoe UI,Arial,sans-serif;color:#222">
<div style="max-width:600px;margin:0 auto;padding:24px">
  <div style="background:#2C5234;color:#fff;padding:16px 20px;border-radius:10px 10px 0 0"><div style="font-size:13px;opacity:.85">Formulario de contacto de la web</div><div style="font-weight:700;font-size:18px">${e(motivo.titulo)}</div></div>
  <table style="width:100%;background:#fff;border-collapse:collapse;border-radius:0 0 10px 10px">
    ${filas.map(([k, v]) => `<tr><td style="padding:10px 20px;border-top:1px solid #eee;vertical-align:top;width:38%;color:#555;font-size:14px">${e(k)}</td><td style="padding:10px 20px;border-top:1px solid #eee;white-space:pre-wrap">${e(v)}</td></tr>`).join('\n    ')}
  </table>
  <p style="font-size:13px;color:#666">Enviado el ${e(cuando)}. Para contestar, responde a este correo: la respuesta irá a <b>${e(datos.email)}</b>.</p>
</div></body></html>`;
  return { asunto, texto, html, responderA: datos.email };
}
