#!/usr/bin/env node
// API de Web-Scouts: usuarios con roles y sección, publicaciones con imágenes, fichas de actividad y reportes de errores. Sin dependencias (Node ≥ 24).
// Sirve también la web estática del repo, para probarlo todo junto.
//
// Variables: PUERTO (8785), DATOS_DIR (../datos), ORIGEN (p. ej. https://scouts.ejemplo.es;
// si se da, solo se aceptan escrituras con ese Origin), COOKIE_SEGURA=1 detrás de HTTPS,
// SMTP_USUARIO y SMTP_CLAVE para enviar correos (ver correo.mjs),
// CONTACTO_PARA (scouts@impeesa243.org): adónde llegan los mensajes del formulario de contacto.

import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat, readFile, writeFile, unlink, mkdtemp, rm, mkdir, rename } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import os from 'node:os';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import {
  abrirBD, DATOS, IMAGENES, comprobarClave, HASH_FALSO, sha256, crearUsuario,
  cargarUsuario, hashClave, crearEnlaceClave, puedeVer, puedeGestionar, puedeVerFicha, idSeccionUsuario, SECCIONES_USUARIO,
} from './bd.mjs';
import { enviarCorreo, correoConfigurado, emailValido } from './correo.mjs';
import { correoRestablecer, correoReporte } from './mensajes.mjs';
import { formularioPublico, validarContacto, correoContacto } from './contacto.mjs';

const PUERTO = Number(process.env.PUERTO ?? 8785);
const ORIGEN = process.env.ORIGEN ?? null;
const COOKIE_SEGURA = process.env.COOKIE_SEGURA === '1';
const WEB = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

const DURACION_SESION_MS = 30 * 24 * 3600 * 1000;
const MAX_IMAGEN = 15 * 1024 * 1024;
const MAX_IMAGENES = 30;
const MAX_CUERPO = MAX_IMAGENES * MAX_IMAGEN;

const bd = abrirBD();

// ---------- Utilidades ----------

class ErrorHttp extends Error {
  constructor(estado, mensaje) { super(mensaje); this.estado = estado; }
}
const fallo = (estado, mensaje) => { throw new ErrorHttp(estado, mensaje); };

function json(res, estado, datos, cabeceras = {}) {
  res.writeHead(estado, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cabeceras });
  res.end(JSON.stringify(datos));
}

function leerCookies(req) {
  return Object.fromEntries(
    (req.headers.cookie ?? '').split(';').map((c) => c.trim().split('=')).filter(([k]) => k),
  );
}

async function leerCuerpo(req, limite) {
  const trozos = [];
  let total = 0;
  for await (const t of req) {
    total += t.length;
    if (total > limite) fallo(413, 'Demasiado grande');
    trozos.push(t);
  }
  return Buffer.concat(trozos);
}

async function leerJSON(req, limite = 100_000) {
  if (!String(req.headers['content-type']).startsWith('application/json')) fallo(415, 'Se espera JSON');
  try { return JSON.parse((await leerCuerpo(req, limite)).toString('utf8') || '{}'); }
  catch (e) { if (e instanceof ErrorHttp) throw e; fallo(400, 'JSON no válido'); }
}

async function leerFormulario(req) {
  if (!String(req.headers['content-type']).startsWith('multipart/form-data')) fallo(415, 'Se espera multipart/form-data');
  const cuerpo = await leerCuerpo(req, MAX_CUERPO);
  try {
    return await new Request('http://x/', { method: 'POST', headers: { 'content-type': req.headers['content-type'] }, body: cuerpo }).formData();
  } catch { fallo(400, 'Formulario no válido'); }
}

// Se mira el contenido real del archivo, no lo que diga el navegador.
function tipoImagen(b) {
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return ['image/jpeg', 'jpg'];
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return ['image/png', 'png'];
  if (b.length > 12 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return ['image/webp', 'webp'];
  if (b.length > 12 && b.toString('latin1', 4, 8) === 'ftyp' && /^(avif|avis)$/.test(b.toString('latin1', 8, 12))) return ['image/avif', 'avif'];
  return null;
}

function vips(orden, args) {
  return new Promise((bien, mal) => {
    const p = spawn(orden, args, { stdio: 'ignore', timeout: 30_000 });
    p.on('error', mal);
    p.on('close', (codigo) => (codigo === 0 ? bien() : mal(new Error(`${orden} terminó con ${codigo}`))));
  });
}

// Las fotos de móvil llevan dentro dónde y cuándo se hicieron, y aquí salen menores: se quita todo salvo el perfil
// de color, y se gira la foto como diga el metadato que se pierde. Si no se puede limpiar, no se publica.
async function sinMetadatos(b, ext, nombre) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'foto-'));
  try {
    const [entrada, salida] = [path.join(dir, `entrada.${ext}`), path.join(dir, `salida.${ext}`)];
    await writeFile(entrada, b);
    await vips('vips', ['autorot', entrada, `${salida}[keep=icc${ext === 'png' ? '' : ',Q=90'}]`]);
    return await readFile(salida);
  } catch (e) {
    console.error('No se ha podido limpiar una foto:', e.message);
    if (e.code === 'ENOENT') fallo(503, 'Ahora mismo no se pueden subir fotos'); // falta libvips
    fallo(415, `${nombre}: no se ha podido procesar; prueba a guardarla como JPEG`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function guardarImagenes(pubId, archivos, alts = []) {
  if (archivos.length > MAX_IMAGENES) fallo(400, `Máximo ${MAX_IMAGENES} imágenes`);
  // Primero se validan todas; si una no vale no se guarda ninguna.
  const listas = [];
  for (const f of archivos) {
    const b = Buffer.from(await f.arrayBuffer());
    if (b.length > MAX_IMAGEN) fallo(413, `${f.name}: supera ${MAX_IMAGEN / 1048576} MB`);
    const tipo = tipoImagen(b);
    if (!tipo) fallo(415, `${f.name}: solo JPEG, PNG, WebP o AVIF`);
    listas.push({ b: await sinMetadatos(b, tipo[1], f.name), tipo });
  }
  let { o } = bd.prepare('SELECT coalesce(max(orden), -1) o FROM imagenes WHERE publicacion_id = ?').get(pubId);
  const ins = bd.prepare('INSERT INTO imagenes (publicacion_id, archivo, tipo_mime, bytes, texto_alt, orden) VALUES (?, ?, ?, ?, ?, ?)');
  const escritos = [];
  try {
    for (const [i, { b, tipo }] of listas.entries()) {
      const archivo = `${randomBytes(16).toString('hex')}.${tipo[1]}`;
      await writeFile(path.join(IMAGENES, archivo), b, { flag: 'wx', mode: 0o640 });
      escritos.push(archivo);
      ins.run(pubId, archivo, tipo[0], b.length, String(alts[i] ?? '').slice(0, 300), ++o);
    }
  } catch (e) {
    await borrarArchivos(escritos);
    throw e;
  }
}

const borrarArchivos = (nombres) =>
  Promise.all(nombres.flatMap((n) => [path.join(IMAGENES, n), ...ANCHOS.map((a) => rutaMiniatura(n, a))]
    .map((f) => unlink(f).catch(() => {}))));

// Versiones reducidas en WebP: se crean con vipsthumbnail la primera vez que se piden y se guardan.
const MINIATURAS = path.join(DATOS, 'miniaturas');
const ANCHOS = [640, 1280];
const rutaMiniatura = (archivo, ancho) => path.join(MINIATURAS, `${archivo}-${ancho}.webp`);

// De una en una: la primera visita a la galería puede pedir cien a la vez.
let colaMiniaturas = Promise.resolve();
function miniatura(archivo, ancho) {
  const destino = rutaMiniatura(archivo, ancho);
  const tarea = colaMiniaturas.then(async () => {
    if (await stat(destino).catch(() => null)) return destino;
    await mkdir(MINIATURAS, { recursive: true });
    const parcial = `${destino}.parcial.webp`;
    // «640x>»: solo reduce, nunca amplía. En sRGB, porque keep=none quita también el perfil de color.
    await vips('vipsthumbnail', [path.join(IMAGENES, archivo), '-s', `${ancho}x>`, '--output-profile', 'srgb', '-o', `${parcial}[Q=75,keep=none]`]);
    await rename(parcial, destino);
    return destino;
  });
  colaMiniaturas = tarea.catch(() => {});
  return tarea;
}

// ---------- Sesión ----------

function usuarioDeSesion(req) {
  const token = leerCookies(req).sesion;
  if (!token) return null;
  const s = bd.prepare('SELECT usuario_id, expira_en FROM sesiones WHERE hash_token = ?').get(sha256(token));
  if (!s || s.expira_en < new Date().toISOString()) return null;
  const u = cargarUsuario(bd, s.usuario_id);
  return u?.activo ? u : null;
}

const cookieSesion = (valor, maxAge) =>
  `sesion=${valor}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${COOKIE_SEGURA ? '; Secure' : ''}`;

// Detrás del túnel todo llega desde 127.0.0.1: la IP real la da Cloudflare.
// Fiable porque el servidor solo escucha en 127.0.0.1 (no se puede llegar sin pasar por el túnel).
// En IPv6 cuenta la red (/64): cada casa tiene millones de direcciones y bastaría con ir cambiando.
function ipDe(req) {
  const ip = String(req.headers['cf-connecting-ip'] || req.socket.remoteAddress);
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const [izq, der] = ip.split('::').map((x) => x.split(':').filter(Boolean));
  const grupos = der ? [...izq, ...Array(Math.max(0, 8 - izq.length - der.length)).fill('0'), ...der] : izq;
  return grupos.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, '')).join(':');
}

// Freno a la fuerza bruta, cada 15 min: 10 intentos fallidos por IP y 30 por cuenta (desde cualquier IP).
// El de la cuenta es más alto para que cueste bloquear a otra persona a propósito.
const intentos = new Map();
function frenarLogin(quien, maximo) {
  const ahora = Date.now();
  const e = intentos.get(quien);
  if (e && ahora - e.desde < 15 * 60_000 && e.n >= maximo) fallo(429, 'Demasiados intentos, prueba más tarde');
}
function anotarFallo(ip) {
  const ahora = Date.now();
  const e = intentos.get(ip);
  if (!e || ahora - e.desde > 15 * 60_000) intentos.set(ip, { n: 1, desde: ahora });
  else e.n++;
}

// ---------- Publicaciones ----------

const SELECT_PUB = `
  SELECT p.id, p.titulo, p.texto, p.visibilidad, p.fecha, p.creado_en, p.editado_en,
         p.seccion_id, s.slug AS seccion, u.nombre AS autor
  FROM publicaciones p JOIN secciones s ON s.id = p.seccion_id LEFT JOIN usuarios u ON u.id = p.autor_id`;

function conImagenes(pub) {
  pub.imagenes = bd
    .prepare('SELECT id, archivo, texto_alt, orden FROM imagenes WHERE publicacion_id = ? ORDER BY orden')
    .all(pub.id)
    // mini: cuadrículas y tarjetas; media: fondo de la portada; url: la foto completa (visor).
    .map((i) => ({ id: i.id, url: `/imagenes/${i.archivo}`, mini: `/imagenes/${i.archivo}?ancho=640`, media: `/imagenes/${i.archivo}?ancho=1280`, alt: i.texto_alt }));
  return pub;
}

function cargarPub(id) {
  const p = bd.prepare(`${SELECT_PUB} WHERE p.id = ?`).get(Number(id));
  if (!p) fallo(404, 'No existe');
  return p;
}

function seccionPorSlug(slug, { paraPublicar = false } = {}) {
  const s = bd.prepare('SELECT id, grupo FROM secciones WHERE slug = ?').get(String(slug ?? ''));
  if (!s) fallo(400, 'Sección no válida');
  // Castores, Manada, Tropa y Clan son solo la sección de los usuarios: las actividades van todas a «Actividades».
  if (paraPublicar && s.grupo === 'secciones') fallo(400, 'Las actividades se publican en «Actividades»');
  return s.id;
}

const visibilidadValida = (v) => (['publica', 'miembros'].includes(v) ? v : fallo(400, 'Visibilidad no válida'));
const fechaValida = (f) => (!f ? null : /^\d{4}-\d{2}-\d{2}$/.test(f) ? f : fallo(400, 'Fecha no válida (AAAA-MM-DD)'));
const tituloValido = (t) => { t = String(t ?? '').trim(); return t && t.length <= 200 ? t : fallo(400, 'Título obligatorio (máx. 200)'); };

// ---------- Rutas ----------

const rutas = [];
const ruta = (metodo, patron, manejador) =>
  rutas.push({ metodo, re: new RegExp(`^${patron.replace(/:(\w+)/g, '(?<$1>[^/]+)')}$`), manejador });

const exigirSesion = (u) => u ?? fallo(401, 'Inicia sesión');
const exigirAdmin = (u) => (exigirSesion(u).rol === 'admin' ? u : fallo(403, 'Solo administradores'));

ruta('POST', '/api/login', async (req, res) => {
  const { email, clave } = await leerJSON(req);
  // Después de leer el cuerpo: así comprobar y anotar van seguidos y no se cuelan intentos simultáneos.
  const cuenta = `cuenta:${String(email ?? '').trim().toLowerCase().slice(0, 200)}`;
  const ip = ipDe(req);
  frenarLogin(ip, 10);
  frenarLogin(cuenta, 30);
  const fila = bd.prepare('SELECT id, hash_clave, activo FROM usuarios WHERE email = ?').get(String(email ?? '').trim());
  const ok = comprobarClave(String(clave ?? ''), fila?.hash_clave ?? HASH_FALSO) && fila?.activo;
  if (!ok) { anotarFallo(ip); anotarFallo(cuenta); fallo(401, 'Email o contraseña incorrectos'); }
  intentos.delete(ip);
  intentos.delete(cuenta);
  const token = randomBytes(32).toString('base64url');
  bd.prepare('INSERT INTO sesiones (hash_token, usuario_id, expira_en) VALUES (?, ?, ?)')
    .run(sha256(token), fila.id, new Date(Date.now() + DURACION_SESION_MS).toISOString());
  bd.prepare("UPDATE usuarios SET ultimo_acceso = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ?").run(fila.id);
  json(res, 200, cargarUsuario(bd, fila.id), { 'set-cookie': cookieSesion(token, DURACION_SESION_MS / 1000) });
});

ruta('POST', '/api/logout', (req, res) => {
  const token = leerCookies(req).sesion;
  if (token) bd.prepare('DELETE FROM sesiones WHERE hash_token = ?').run(sha256(token));
  json(res, 200, { ok: true }, { 'set-cookie': cookieSesion('', 0) });
});

// Sin sesión devuelve null (no 401), para no llenar de errores la consola de cada visitante.
ruta('GET', '/api/yo', (req, res, u) => json(res, 200, u));

ruta('POST', '/api/yo/clave', async (req, res, u) => {
  exigirSesion(u);
  const { actual, nueva } = await leerJSON(req);
  const { hash_clave } = bd.prepare('SELECT hash_clave FROM usuarios WHERE id = ?').get(u.id);
  if (!comprobarClave(String(actual ?? ''), hash_clave)) fallo(403, 'La contraseña actual no es correcta');
  if (String(nueva ?? '').length < 10) fallo(400, 'La nueva contraseña debe tener al menos 10 caracteres');
  if (String(nueva) === String(actual)) fallo(400, 'La nueva contraseña tiene que ser distinta de la actual');
  bd.prepare('UPDATE usuarios SET hash_clave = ?, debe_cambiar_clave = 0 WHERE id = ?').run(hashClave(nueva), u.id);
  // Cierra las demás sesiones.
  bd.prepare('DELETE FROM sesiones WHERE usuario_id = ? AND hash_token <> ?').run(u.id, sha256(leerCookies(req).sesion));
  json(res, 200, { ok: true });
});

// ----- Contraseña olvidada: enlace por correo (desde noreply@) -----

const DURACION_ENLACE_MS = 3600_000; // 1 hora
const MAX_ENLACES_HORA = 3;          // por usuario
const pedidosPorIp = new Map();
function frenarOlvido(ip) {
  const ahora = Date.now();
  const e = pedidosPorIp.get(ip);
  if (!e || ahora - e.desde > 15 * 60_000) { pedidosPorIp.set(ip, { n: 1, desde: ahora }); return; }
  if (++e.n > 5) fallo(429, 'Demasiadas peticiones, prueba dentro de un rato');
}

// JSON: email. Responde siempre lo mismo, exista o no la cuenta (para no revelar quién tiene cuenta).
ruta('POST', '/api/clave/olvidada', async (req, res) => {
  frenarOlvido(ipDe(req));
  const { email } = await leerJSON(req);
  const fila = bd.prepare('SELECT id, nombre, email FROM usuarios WHERE email = ? AND activo = 1').get(String(email ?? '').trim());
  if (fila) {
    const recientes = bd.prepare("SELECT count(*) AS n FROM restablecimientos WHERE usuario_id = ? AND creado_en > strftime('%Y-%m-%dT%H:%M:%SZ','now','-1 hour')").get(fila.id).n;
    if (recientes < MAX_ENLACES_HORA) {
      const token = crearEnlaceClave(bd, fila.id, DURACION_ENLACE_MS);
      // El token va tras «#»: no llega al servidor ni a los registros al abrir el enlace.
      const enlace = `${ORIGEN ?? `http://${req.headers.host}`}/Pages/RestablecerClave.html#${token}`;
      // Sin esperar al envío: la respuesta tarda lo mismo haya cuenta o no.
      enviarCorreo({ para: fila.email, ...correoRestablecer(fila.nombre, enlace) })
        .catch((e) => console.error(`No se ha podido enviar el correo de restablecer a ${fila.email}:`, e.message));
    }
  }
  json(res, 200, { ok: true });
});

// JSON: token (el del enlace), nueva. Cambia la contraseña y cierra todas las sesiones de esa cuenta.
ruta('POST', '/api/clave/restablecer', async (req, res) => {
  const { token, nueva } = await leerJSON(req);
  const r = token && bd.prepare(`
    SELECT r.id, r.usuario_id FROM restablecimientos r JOIN usuarios u ON u.id = r.usuario_id
    WHERE r.hash_token = ? AND r.usado_en IS NULL AND r.caduca_en > ? AND u.activo = 1`).get(sha256(String(token)), new Date().toISOString());
  if (!r) fallo(400, 'El enlace no es válido o ha caducado. Pide uno nuevo.');
  if (String(nueva ?? '').length < 10) fallo(400, 'La nueva contraseña debe tener al menos 10 caracteres');
  bd.prepare('UPDATE usuarios SET hash_clave = ?, debe_cambiar_clave = 0 WHERE id = ?').run(hashClave(String(nueva)), r.usuario_id);
  bd.prepare("UPDATE restablecimientos SET usado_en = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE usuario_id = ? AND usado_en IS NULL").run(r.usuario_id);
  bd.prepare('DELETE FROM sesiones WHERE usuario_id = ?').run(r.usuario_id);
  json(res, 200, { ok: true });
});

ruta('GET', '/api/salud', (req, res) => {
  bd.prepare('SELECT 1').get();
  json(res, 200, { ok: true });
});

ruta('GET', '/api/secciones', (req, res) =>
  json(res, 200, bd.prepare(`SELECT slug, nombre, grupo, tipo FROM secciones WHERE grupo != 'secciones' ORDER BY orden`).all()));

ruta('GET', '/api/publicaciones', (req, res, u, url) => {
  const donde = [], args = [];
  if (!u) donde.push("p.visibilidad = 'publica'");
  const q = url.searchParams;
  if (q.get('seccion')) { donde.push('p.seccion_id = ?'); args.push(seccionPorSlug(q.get('seccion'))); }
  // grupo=actividades,general → solo apartados de esos menús (la galería no muestra nudos ni historia)
  if (q.get('grupo')) {
    const grupos = q.get('grupo').split(',');
    donde.push(`s.grupo IN (${grupos.map(() => '?').join(',')})`);
    args.push(...grupos);
  }
  const limite = Math.min(Number(q.get('limite')) || 20, 100);
  // orden=asc: de la más antigua a la más nueva (bloques de contenido de una página)
  const asc = q.get('orden') === 'asc';
  const cursor = Number(q.get(asc ? 'despues' : 'antes')) || null; // paginación por id
  if (cursor) { donde.push(`p.id ${asc ? '>' : '<'} ?`); args.push(cursor); }
  const filas = bd
    .prepare(`${SELECT_PUB} ${donde.length ? 'WHERE ' + donde.join(' AND ') : ''} ORDER BY p.id ${asc ? 'ASC' : 'DESC'} LIMIT ?`)
    .all(...args, limite);
  json(res, 200, filas.map(conImagenes));
});

ruta('GET', '/api/publicaciones/:id', (req, res, u, url, { id }) => {
  const p = cargarPub(id);
  if (!puedeVer(u, p)) fallo(u ? 403 : 401, 'Solo para miembros');
  json(res, 200, conImagenes(p));
});

// multipart: titulo, texto, seccion, visibilidad, fecha, imagenes (varios archivos), alt (uno por imagen)
ruta('POST', '/api/publicaciones', async (req, res, u) => {
  if (!puedeGestionar(u)) fallo(u ? 403 : 401, 'Solo la comisión de redes puede publicar');
  const f = await leerFormulario(req);
  const seccionId = seccionPorSlug(f.get('seccion'), { paraPublicar: true });
  const datos = [
    seccionId, u.id, tituloValido(f.get('titulo')), String(f.get('texto') ?? ''),
    visibilidadValida(f.get('visibilidad') ?? 'miembros'), fechaValida(f.get('fecha')),
  ];
  const archivos = f.getAll('imagenes').filter((x) => typeof x !== 'string' && x.size > 0);
  const { lastInsertRowid } = bd
    .prepare('INSERT INTO publicaciones (seccion_id, autor_id, titulo, texto, visibilidad, fecha) VALUES (?, ?, ?, ?, ?, ?)')
    .run(...datos);
  const id = Number(lastInsertRowid);
  try { await guardarImagenes(id, archivos, f.getAll('alt')); }
  catch (e) { bd.prepare('DELETE FROM publicaciones WHERE id = ?').run(id); throw e; }
  json(res, 201, conImagenes(cargarPub(id)));
});

// JSON: titulo, texto, visibilidad, fecha, seccion (cualquiera de ellos)
ruta('PATCH', '/api/publicaciones/:id', async (req, res, u, url, { id }) => {
  const p = cargarPub(id);
  if (!puedeGestionar(u)) fallo(u ? 403 : 401, 'No puedes editar esta publicación');
  const c = await leerJSON(req);
  const seccionId = c.seccion !== undefined ? seccionPorSlug(c.seccion, { paraPublicar: true }) : p.seccion_id;
  bd.prepare(
    `UPDATE publicaciones SET seccion_id = ?, titulo = ?, texto = ?, visibilidad = ?, fecha = ?,
     editado_en = strftime('%Y-%m-%dT%H:%M:%SZ','now') WHERE id = ?`,
  ).run(
    seccionId,
    c.titulo !== undefined ? tituloValido(c.titulo) : p.titulo,
    c.texto !== undefined ? String(c.texto) : p.texto,
    c.visibilidad !== undefined ? visibilidadValida(c.visibilidad) : p.visibilidad,
    c.fecha !== undefined ? fechaValida(c.fecha) : p.fecha,
    p.id,
  );
  json(res, 200, conImagenes(cargarPub(p.id)));
});

ruta('DELETE', '/api/publicaciones/:id', async (req, res, u, url, { id }) => {
  const p = cargarPub(id);
  if (!puedeGestionar(u)) fallo(u ? 403 : 401, 'No puedes borrar esta publicación');
  const archivos = bd.prepare('SELECT archivo FROM imagenes WHERE publicacion_id = ?').all(p.id).map((i) => i.archivo);
  bd.prepare('DELETE FROM publicaciones WHERE id = ?').run(p.id);
  await borrarArchivos(archivos);
  json(res, 200, { ok: true });
});

ruta('POST', '/api/publicaciones/:id/imagenes', async (req, res, u, url, { id }) => {
  const p = cargarPub(id);
  if (!puedeGestionar(u)) fallo(u ? 403 : 401, 'No puedes editar esta publicación');
  const f = await leerFormulario(req);
  const archivos = f.getAll('imagenes').filter((x) => typeof x !== 'string' && x.size > 0);
  if (!archivos.length) fallo(400, 'No hay imágenes');
  const { n } = bd.prepare('SELECT count(*) n FROM imagenes WHERE publicacion_id = ?').get(p.id);
  if (n + archivos.length > MAX_IMAGENES) fallo(400, `Máximo ${MAX_IMAGENES} imágenes por publicación`);
  await guardarImagenes(p.id, archivos, f.getAll('alt'));
  json(res, 201, conImagenes(cargarPub(p.id)));
});

ruta('DELETE', '/api/imagenes/:id', async (req, res, u, url, { id }) => {
  const img = bd.prepare('SELECT id, archivo FROM imagenes WHERE id = ?').get(Number(id));
  if (!img) fallo(404, 'No existe');
  if (!puedeGestionar(u)) fallo(u ? 403 : 401, 'No puedes borrar esta imagen');
  bd.prepare('DELETE FROM imagenes WHERE id = ?').run(img.id);
  await borrarArchivos([img.archivo]);
  json(res, 200, { ok: true });
});

// Las imágenes heredan la visibilidad de su publicación.
ruta('GET', '/imagenes/:archivo', async (req, res, u, url, { archivo }) => {
  const img = bd.prepare(
    'SELECT i.archivo, i.tipo_mime, i.bytes, p.visibilidad FROM imagenes i JOIN publicaciones p ON p.id = i.publicacion_id WHERE i.archivo = ?',
  ).get(archivo);
  if (!img || !puedeVer(u, img)) fallo(404, 'No existe');
  let [abs, tipo, bytes] = [path.join(IMAGENES, img.archivo), img.tipo_mime, img.bytes];
  let cache = img.visibilidad === 'publica' ? 'public, max-age=31536000, immutable' : 'private, max-age=86400';
  const ancho = Number(url.searchParams.get('ancho'));
  if (ANCHOS.includes(ancho)) {
    try {
      abs = await miniatura(img.archivo, ancho);
      [tipo, bytes] = ['image/webp', (await stat(abs)).size];
    } catch (e) {
      // Sin miniatura se manda la foto completa, sin guardarla en caché para volver a intentarlo.
      console.error(`Miniatura de ${img.archivo}:`, e.message);
      cache = 'no-store';
    }
  }
  res.writeHead(200, { 'content-type': tipo, 'content-length': bytes, 'cache-control': cache, 'x-content-type-options': 'nosniff' });
  createReadStream(abs).pipe(res);
});

// ----- Visitas (solo admin) -----
// Solo cuántas veces se abre cada página al día: ni IP, ni cookies, ni quién.

const ROBOT = /bot|crawl|spider|slurp|preview|lighthouse|headless|curl|wget|python|monitor/i;
const sumarVisita = bd.prepare(`INSERT INTO visitas (dia, pagina, n) VALUES (date('now', 'localtime'), ?, 1)
  ON CONFLICT (dia, pagina) DO UPDATE SET n = n + 1`);
function contarVisita(req, pagina) {
  if (req.method !== 'GET' || ROBOT.test(req.headers['user-agent'] ?? 'bot')) return;
  try { sumarVisita.run(pagina); } catch (e) { console.error('Visitas:', e.message); } // nunca impide ver la página
}

// Visitas de cada página en los últimos 30 días.
ruta('GET', '/api/visitas', (req, res, u) => {
  exigirAdmin(u);
  json(res, 200, bd.prepare(`SELECT pagina, sum(n) AS n FROM visitas WHERE dia > date('now', 'localtime', '-30 days')
    GROUP BY pagina ORDER BY n DESC`).all());
});

// ----- Gestión de usuarios (solo admin) -----

ruta('GET', '/api/usuarios', (req, res, u) => {
  exigirAdmin(u);
  const ids = bd.prepare('SELECT id FROM usuarios ORDER BY nombre').all();
  json(res, 200, ids.map(({ id }) => cargarUsuario(bd, id)));
});

// JSON: email, nombre, clave, rol (scouter | redes | admin), seccion (castores | manada | tropa | clan | '')
ruta('POST', '/api/usuarios', async (req, res, u) => {
  exigirAdmin(u);
  const c = await leerJSON(req);
  try {
    // Quien la crea conoce la contraseña inicial: el usuario tendrá que cambiarla al entrar.
    const id = crearUsuario(bd, { ...c, cambiarClave: true });
    json(res, 201, cargarUsuario(bd, id));
  } catch (e) {
    fallo(400, /UNIQUE/.test(e.message) ? 'Ese email ya existe' : /CHECK/.test(e.message) ? 'Rol no válido' : e.message);
  }
});

ruta('GET', '/api/usuarios/secciones', (req, res, u) => {
  exigirAdmin(u);
  json(res, 200, bd.prepare(`SELECT slug, nombre FROM secciones WHERE slug IN (${SECCIONES_USUARIO.map(() => '?').join(',')}) ORDER BY orden`).all(...SECCIONES_USUARIO));
});

// JSON: nombre, rol, activo, seccion, clave (cualquiera de ellos). Con clave nueva, tendrá que cambiarla al entrar.
ruta('PATCH', '/api/usuarios/:id', async (req, res, u, url, { id }) => {
  exigirAdmin(u);
  const obj = cargarUsuario(bd, Number(id)) ?? fallo(404, 'No existe');
  const c = await leerJSON(req);
  if (obj.id === u.id && (c.rol !== undefined && c.rol !== 'admin' || c.activo === false))
    fallo(400, 'No puedes quitarte el rol de admin ni desactivarte a ti mismo');
  if (c.clave !== undefined && String(c.clave).length < 10) fallo(400, 'La clave debe tener al menos 10 caracteres');
  bd.exec('BEGIN');
  try {
    bd.prepare('UPDATE usuarios SET nombre = ?, rol = ?, activo = ? WHERE id = ?')
      .run(c.nombre !== undefined ? String(c.nombre).trim() : obj.nombre, c.rol ?? obj.rol, c.activo !== undefined ? (c.activo ? 1 : 0) : obj.activo, obj.id);
    if (c.seccion !== undefined) bd.prepare('UPDATE usuarios SET seccion_id = ? WHERE id = ?').run(idSeccionUsuario(bd, c.seccion), obj.id);
    if (c.clave !== undefined) bd.prepare('UPDATE usuarios SET hash_clave = ?, debe_cambiar_clave = 1 WHERE id = ?').run(hashClave(c.clave), obj.id);
    if (c.activo === false || c.clave !== undefined) bd.prepare('DELETE FROM sesiones WHERE usuario_id = ?').run(obj.id);
    bd.exec('COMMIT');
  } catch (e) {
    bd.exec('ROLLBACK');
    fallo(400, /CHECK/.test(e.message) ? 'Rol no válido' : e.message);
  }
  json(res, 200, cargarUsuario(bd, obj.id));
});

ruta('DELETE', '/api/usuarios/:id', (req, res, u, url, { id }) => {
  exigirAdmin(u);
  if (Number(id) === u.id) fallo(400, 'No puedes borrarte a ti mismo');
  // Sus publicaciones se conservan (autor_id pasa a NULL).
  if (bd.prepare('DELETE FROM usuarios WHERE id = ?').run(Number(id)).changes === 0) fallo(404, 'No existe');
  json(res, 200, { ok: true });
});

// ----- Fichas de actividad -----
// Crear: cualquiera, también sin cuenta. Ver y editar: los admin todas; con sesión, las propias y las de su
// sección; sin cuenta, solo la que ha creado, con el token que recibe al crearla (cabecera x-token-ficha).

const MAX_FICHA = 2_000_000;
// Sin cuenta: tope de tamaño y de documentos en total, para que nadie llene el disco (500 MB como mucho).
const MAX_FICHA_SIN_CUENTA = 500_000;
const MAX_FICHAS_SIN_CUENTA = 1000;
// Secciones de la herramienta → secciones del grupo (Unidad no existe en el grupo).
const SECCION_FICHA = { Colonia: 'castores', Castores: 'castores', Manada: 'manada', Tropa: 'tropa', Clan: 'clan' };
const SELECT_FICHA = `
  SELECT f.id, f.titulo, f.secciones, f.creado_en, f.editado_en, f.autor_id, f.hash_token,
         coalesce(a.nombre, nullif(f.autor_nombre, ''), 'Sin cuenta') AS autor, e.nombre AS editado_por
  FROM fichas f LEFT JOIN usuarios a ON a.id = f.autor_id LEFT JOIN usuarios e ON e.id = f.editado_por`;
const tituloFicha = (t) => String(t ?? '').trim().slice(0, 200);
// Crear fichas es público y las abren los monitores y los admin: solo se guarda la forma que escribe
// Pages/Fichas/app.js (textos, y listas donde tocan), para que nadie cuele otra cosa.
const esObjeto = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const esSimple = (x) => x === null || typeof x !== 'object';
const listaDe = (l, vale) => l === undefined || (Array.isArray(l) && l.every(vale));
const elegidoValido = (x) => esObjeto(x) && Object.values(x).every(esSimple);
const kotickValido = (x) => esObjeto(x) && Number.isInteger(x.n)
  && Object.values(x).every((v) => esSimple(v) || (esObjeto(v) && Object.values(v).every(esSimple)));
const fichaValida = (f) => esObjeto(f) && Object.entries(f).every(([k, v]) =>
  (k === 'pe' ? listaDe(v, elegidoValido) : k === 'kotick' ? listaDe(v, kotickValido) : esSimple(v)));
function datosFicha(d) {
  if (!esObjeto(d) || !Object.entries(d).every(([k, v]) => (k === 'fichas' ? listaDe(v, fichaValida) : esSimple(v))))
    fallo(400, 'Datos de la ficha no válidos');
  return JSON.stringify(d);
}
// Secciones del grupo que aparecen en las fichas del documento, como ",manada,tropa,".
function seccionesFicha(d) {
  const slugs = new Set((Array.isArray(d?.fichas) ? d.fichas : []).map((f) => SECCION_FICHA[f?.seccion]).filter(Boolean));
  return `,${[...slugs].join(',')}${slugs.size ? ',' : ''}`;
}
const publica = ({ hash_token, ...f }) => ({ ...f, sinCuenta: !!hash_token });
const cargarFicha = (id) => bd.prepare(`${SELECT_FICHA} WHERE f.id = ?`).get(Number(id)) ?? fallo(404, 'No existe');

// Devuelve la ficha si quien pide puede abrirla; si no, 404 (no se dice que existe).
function fichaAccesible(req, u, id) {
  const f = bd.prepare(`${SELECT_FICHA} WHERE f.id = ?`).get(Number(id));
  const token = req.headers['x-token-ficha'];
  if (f && (puedeVerFicha(u, f) || (token && f.hash_token && f.hash_token === sha256(String(token))))) return f;
  fallo(404, 'No existe');
}

// Freno a quien crea sin cuenta: 30 documentos por IP cada hora.
const creadasPorIp = new Map();
function frenarCreacion(ip) {
  const ahora = Date.now();
  const e = creadasPorIp.get(ip);
  if (!e || ahora - e.desde > 3600_000) { creadasPorIp.set(ip, { n: 1, desde: ahora }); return; }
  if (++e.n > 30) fallo(429, 'Has creado muchos documentos seguidos; espera un rato');
}

// Con sesión: las que puede ver. Sin sesión: nada (cada cual guarda en su navegador el enlace a las suyas).
ruta('GET', '/api/fichas', (req, res, u) => {
  if (!u) return json(res, 200, []);
  const filas = u.rol === 'admin'
    ? bd.prepare(`${SELECT_FICHA} ORDER BY f.editado_en DESC LIMIT 500`).all()
    : bd.prepare(`${SELECT_FICHA} WHERE f.autor_id = ? OR instr(f.secciones, ?) > 0 ORDER BY f.editado_en DESC LIMIT 500`)
      .all(u.id, `,${u.seccion ?? '-'},`);
  json(res, 200, filas.map(publica));
});

ruta('GET', '/api/fichas/:id', (req, res, u, url, { id }) => {
  const f = fichaAccesible(req, u, id);
  const datos = JSON.parse(bd.prepare('SELECT datos FROM fichas WHERE id = ?').get(f.id).datos);
  json(res, 200, { ...publica(f), datos });
});

// ---------- Ficha en PDF ----------
// La página genera el Word y aquí se convierte con LibreOffice: el PDF sale igual que exportar ese Word.
// Cualquiera puede usarlo (crear fichas es público), así que: solo .docx, máx. 10 MB, de una en una,
// 20 por hora por IP sin sesión, y en Linux LibreOffice corre encerrado con bubblewrap: sin red, sin las variables
// del servidor (clave del correo) y viendo solo el sistema, su perfil y el documento. La memoria la limita systemd.
const SOFFICE = process.env.SOFFICE ?? 'soffice';
const PERFIL_LIBREOFFICE = path.join(DATOS, 'libreoffice'); // perfil reutilizado: arranca más rápido
const pdfsPorIp = new Map();
function frenarPdf(ip) {
  const ahora = Date.now();
  const e = pdfsPorIp.get(ip);
  if (!e || ahora - e.desde > 3600_000) { pdfsPorIp.set(ip, { n: 1, desde: ahora }); return; }
  if (++e.n > 20) fallo(429, 'Has generado muchos PDF seguidos; espera un rato o descarga el Word');
}

let colaPdf = Promise.resolve();
function convertirAPdf(docx) {
  const tarea = colaPdf.then(() => soffice(docx));
  colaPdf = tarea.catch(() => {});
  return tarea;
}

async function soffice(docx) {
  const dir = await mkdtemp(path.join(os.tmpdir(), 'ficha-'));
  try {
    const entrada = path.join(dir, 'ficha.docx');
    await writeFile(entrada, docx);
    await mkdir(PERFIL_LIBREOFFICE, { recursive: true });
    const args = ['--headless', '--norestore', '--nolockcheck', '--nologo', '--nodefault',
      `-env:UserInstallation=${pathToFileURL(PERFIL_LIBREOFFICE).href}`, '--convert-to', 'pdf', '--outdir', dir, entrada];
    const [orden, ...resto] = process.platform === 'linux'
      ? ['bwrap', '--unshare-all', '--die-with-parent', '--new-session', '--ro-bind', '/usr', '/usr',
        '--symlink', 'usr/bin', '/bin', '--symlink', 'usr/lib', '/lib', '--symlink', 'usr/lib', '/lib64',
        '--ro-bind', '/etc/fonts', '/etc/fonts', '--ro-bind-try', '/etc/libreoffice', '/etc/libreoffice',
        '--proc', '/proc', '--dev', '/dev', '--tmpfs', '/tmp',
        '--bind', PERFIL_LIBREOFFICE, PERFIL_LIBREOFFICE, '--bind', dir, dir, SOFFICE, ...args]
      : [SOFFICE, ...args];
    await new Promise((bien, mal) => {
      const p = spawn(orden, resto, { stdio: ['ignore', 'ignore', 'pipe'], timeout: 90_000, killSignal: 'SIGKILL', env: { PATH: process.env.PATH, LANG: 'C.UTF-8', HOME: dir } });
      let errores = '';
      p.stderr.on('data', (d) => { errores += d; });
      p.on('error', (e) => mal(e.code === 'ENOENT' ? new ErrorHttp(503, 'La descarga en PDF no está disponible ahora mismo; descarga el Word') : e));
      p.on('close', (codigo, senal) => (codigo === 0 ? bien() : mal(new Error(`soffice terminó con ${codigo ?? senal}: ${errores.slice(-300)}`))));
    });
    return await readFile(path.join(dir, 'ficha.pdf'));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

ruta('POST', '/api/fichas/pdf', async (req, res, u) => {
  if (!u) frenarPdf(ipDe(req));
  const docx = await leerCuerpo(req, 10_000_000);
  if (docx.length < 4 || docx.readUInt32LE(0) !== 0x04034b50) fallo(400, 'No es un documento Word');
  let pdf;
  try {
    pdf = await convertirAPdf(docx);
  } catch (e) {
    if (e instanceof ErrorHttp) throw e;
    console.error('Error al convertir una ficha a PDF:', e.message);
    fallo(502, 'No se ha podido generar el PDF; descarga el Word');
  }
  res.writeHead(200, { 'content-type': 'application/pdf', 'content-length': pdf.length, 'cache-control': 'no-store' });
  res.end(pdf);
});

// JSON: titulo, datos, autor (nombre, solo sin cuenta; también vale datos.autor). Sin cuenta devuelve también el token para seguir editando.
ruta('POST', '/api/fichas', async (req, res, u) => {
  if (!u) frenarCreacion(ipDe(req));
  const c = await leerJSON(req, u ? MAX_FICHA : MAX_FICHA_SIN_CUENTA);
  if (!u && bd.prepare('SELECT count(*) AS n FROM fichas WHERE hash_token IS NOT NULL').get().n >= MAX_FICHAS_SIN_CUENTA)
    fallo(503, 'Ahora mismo no se pueden crear más documentos sin cuenta. Avísanos con «¿Algo no funciona?»');
  const datos = c.datos ?? {};
  const token = u ? null : randomBytes(32).toString('base64url');
  const { lastInsertRowid } = bd
    .prepare('INSERT INTO fichas (titulo, datos, secciones, autor_id, autor_nombre, hash_token, editado_por) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .run(tituloFicha(c.titulo), datosFicha(datos), seccionesFicha(datos), u?.id ?? null,
      u ? '' : String(c.autor ?? datos.autor ?? '').trim().slice(0, 100), token ? sha256(token) : null, u?.id ?? null);
  json(res, 201, { ...publica(cargarFicha(lastInsertRowid)), ...(token ? { token } : {}) });
});

// JSON: titulo, datos, autor, base (editado_en que tenía el navegador al empezar a editar), forzar.
// Si alguien lo ha guardado entre medias, 409 para no pisar su trabajo.
ruta('PUT', '/api/fichas/:id', async (req, res, u, url, { id }) => {
  const f = fichaAccesible(req, u, id);
  const c = await leerJSON(req, u ? MAX_FICHA : MAX_FICHA_SIN_CUENTA);
  if (c.base && c.base !== f.editado_en && !c.forzar) {
    return json(res, 409, { error: `${f.editado_por ?? 'Otra persona'} ha guardado cambios mientras editabas`, ficha: publica(f) });
  }
  const datos = c.datos ?? {};
  const autor = u ? null : (c.autor ?? datos.autor ?? null); // nombre que pone quien no tiene cuenta
  bd.prepare(
    `UPDATE fichas SET titulo = ?, datos = ?, secciones = ?, editado_por = ?,
     autor_nombre = CASE WHEN autor_id IS NULL AND ? IS NOT NULL THEN ? ELSE autor_nombre END,
     editado_en = strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE id = ?`,
  ).run(tituloFicha(c.titulo), datosFicha(datos), seccionesFicha(datos), u?.id ?? null,
    autor, String(autor ?? '').trim().slice(0, 100), f.id);
  json(res, 200, publica(cargarFicha(f.id)));
});

// Borrar: quien la creó (con sesión o con su token) o un admin.
ruta('DELETE', '/api/fichas/:id', (req, res, u, url, { id }) => {
  const f = fichaAccesible(req, u, id);
  const esSuya = (u && f.autor_id === u.id) || (f.hash_token && req.headers['x-token-ficha'] && f.hash_token === sha256(String(req.headers['x-token-ficha'])));
  if (!esSuya && u?.rol !== 'admin') fallo(403, 'Solo quien la creó o un admin puede borrarla');
  bd.prepare('DELETE FROM fichas WHERE id = ?').run(f.id);
  json(res, 200, { ok: true });
});

// ----- Formulario de contacto (público): se envía por correo a scouts@ y no se guarda -----

const CONTACTO_PARA = process.env.CONTACTO_PARA ?? 'scouts@impeesa243.org';
// AVISO_REPORTES: a quién se avisa por correo de cada reporte (se configura en el servidor; vacío = sin aviso).
const AVISO_REPORTES = process.env.AVISO_REPORTES ?? '';
const contactosPorIp = new Map();
function frenarContacto(ip) {
  const ahora = Date.now();
  const e = contactosPorIp.get(ip);
  if (!e || ahora - e.desde > 3600_000) { contactosPorIp.set(ip, { n: 1, desde: ahora }); return; }
  if (++e.n > 5) fallo(429, `Has enviado varios mensajes seguidos. Si es urgente, escríbenos a ${CONTACTO_PARA}`);
}

ruta('GET', '/api/contacto/formulario', (req, res) => json(res, 200, formularioPublico()));

// JSON: motivo, acepto (true), los campos del motivo (ver contacto.mjs), web (trampa para bots: debe ir vacío)
ruta('POST', '/api/contacto', async (req, res) => {
  const c = await leerJSON(req, 30_000);
  if (c.web) return json(res, 200, { ok: true }); // bot: se ignora sin decírselo
  let contacto;
  try { contacto = validarContacto(c); } catch (e) { fallo(400, e.message); }
  frenarContacto(ipDe(req));
  try {
    await enviarCorreo({ para: CONTACTO_PARA, ...correoContacto(contacto, ORIGEN ?? `http://${req.headers.host}`) });
  } catch (e) {
    console.error(`Formulario de contacto (${contacto.id}): no se ha podido enviar:`, e.message);
    fallo(502, `No hemos podido enviar tu mensaje. Inténtalo más tarde o escríbenos a ${CONTACTO_PARA}`);
  }
  json(res, 200, { ok: true });
});

// ----- Reportes de errores (cualquiera, con o sin sesión) -----
// Solo se reciben: no se muestran en la web. Los recogerá la herramienta Kanban.

// Freno al spam (solo sin sesión): 6 reportes por IP cada 10 min.
const reportesPorIp = new Map();
function frenarReportes(ip) {
  const ahora = Date.now();
  const e = reportesPorIp.get(ip);
  if (!e || ahora - e.desde > 10 * 60_000) { reportesPorIp.set(ip, { n: 1, desde: ahora }); return; }
  if (++e.n > 6) fallo(429, 'Has enviado muchos reportes seguidos; espera unos minutos');
}

// JSON: descripcion, pagina, contacto (opcional), contexto (objeto), web (trampa para bots: debe ir vacío)
ruta('POST', '/api/reportes', async (req, res, u) => {
  const c = await leerJSON(req, 60_000);
  if (c.web) return json(res, 201, { ok: true }); // bot: se ignora sin decírselo
  const descripcion = String(c.descripcion ?? '').trim();
  if (!descripcion) fallo(400, 'Cuéntanos qué ha fallado');
  if (descripcion.length > 4000) fallo(400, 'El texto es demasiado largo (máx. 4000 caracteres)');
  if (!u) frenarReportes(ipDe(req)); // con sesión, sin límite
  const contexto = c.contexto && typeof c.contexto === 'object' && !Array.isArray(c.contexto) ? c.contexto : {};
  contexto.navegadorServidor = String(req.headers['user-agent'] ?? '').slice(0, 300);
  let ctx = JSON.stringify(contexto);
  if (ctx.length > 40_000) ctx = JSON.stringify({ recortado: true, navegadorServidor: contexto.navegadorServidor });
  const { lastInsertRowid } = bd
    .prepare('INSERT INTO reportes (usuario_id, pagina, descripcion, contacto, contexto) VALUES (?, ?, ?, ?, ?)')
    .run(u?.id ?? null, String(c.pagina ?? '').slice(0, 500), descripcion, String(c.contacto ?? '').trim().slice(0, 200), ctx);
  const id = Number(lastInsertRowid);
  json(res, 201, { ok: true, id });
  // Aviso por correo (sin esperar: si falla, el reporte ya está guardado y llegará igual al Kanban).
  if (AVISO_REPORTES) {
    const contacto = String(c.contacto ?? '').trim().slice(0, 200);
    const responderA = emailValido(contacto) ? contacto : u?.email;
    enviarCorreo({
      para: AVISO_REPORTES,
      ...correoReporte({ id, descripcion, pagina: String(c.pagina ?? ''), contacto, usuario: u, contexto: JSON.parse(ctx), origen: ORIGEN ?? `http://${req.headers.host}`, responderA }),
    }).catch((e) => console.error(`No se pudo avisar del reporte #${id}:`, e.message || e.code || String(e)));
  }
});

// ---------- Web estática ----------

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.pdf': 'application/pdf',
  '.ico': 'image/x-icon', '.webp': 'image/webp', '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8', '.txt': 'text/plain; charset=utf-8',
  '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};
const OCULTO = /(^|\/)(\.|API\/|datos\/|PHP\/)/;

// Versión de la web: cambia con cada arranque del servidor, y desplegar siempre lo reinicia.
const VERSION = Date.now().toString(36);
// href/src de archivos .css o .js propios (sin «:», o sea sin http…, y sin «?» ni «#» ya puestos).
const ENLACE_LOCAL = /((?:href|src)=")([^"?#:]+\.(?:css|js))"/g;

const leerPagina = async (abs) => Buffer.from((await readFile(abs, 'utf8')).replace(ENLACE_LOCAL, `$1$2?v=${VERSION}"`));

async function servir404(req, res) {
  const cuerpo = await leerPagina(path.join(WEB, 'Pages/404.html'));
  res.writeHead(404, { 'content-type': MIME['.html'], 'content-length': cuerpo.length, 'cache-control': 'no-store' });
  res.end(req.method === 'HEAD' ? undefined : cuerpo);
}

async function servirEstatico(req, res, url) {
  let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  const abs = path.resolve(WEB, rel);
  const tipo = MIME[path.extname(abs).toLowerCase()];
  if (!abs.startsWith(WEB + path.sep) || OCULTO.test(rel) || !tipo) fallo(404, 'No existe');
  const st = await stat(abs).catch(() => null);
  if (!st?.isFile()) fallo(404, 'No existe');
  // «no-cache»: el navegador (y Cloudflare) pueden guardarlo, pero preguntan antes de usarlo; si no ha cambiado
  // se responde 304 sin cuerpo. Así, tras desplegar, nadie se queda con JS o CSS viejos.
  const html = tipo.startsWith('text/html');
  if (html) contarVisita(req, path.relative(WEB, abs));
  const etag = `"${st.size.toString(36)}-${Math.floor(st.mtimeMs).toString(36)}${html ? '-' + VERSION : ''}"`;
  const cabeceras = { 'content-type': tipo, 'cache-control': 'no-cache', etag, 'last-modified': st.mtime.toUTCString() };
  if (req.headers['if-none-match'] === etag) { res.writeHead(304, cabeceras); return res.end(); }
  if (html) {
    // Cloudflare guarda CSS y JS en su caché varias horas aunque digamos «no-cache». Por eso cada página
    // enlaza sus CSS y JS con «?v=<versión>»: tras desplegar (y reiniciar) cambia la versión, la dirección
    // es nueva y nadie recibe estilos o scripts viejos.
    const cuerpo = await leerPagina(abs);
    res.writeHead(200, { ...cabeceras, 'content-length': cuerpo.length });
    return res.end(req.method === 'HEAD' ? undefined : cuerpo);
  }
  res.writeHead(200, { ...cabeceras, 'content-length': st.size });
  if (req.method === 'HEAD') return res.end();
  createReadStream(abs).pipe(res);
}

// ---------- Servidor ----------

// Solo se ejecutan scripts de esta web: aunque alguien lograra colar HTML en una página, no correría.
// Los estilos en línea sí hacen falta (Pages/Fichas/app.js y los iconos).
const PROTECCION = {
  'content-security-policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
    + "object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
};

const LIBRES_SIN_CAMBIAR = new Set(['GET /api/yo', 'POST /api/yo/clave', 'POST /api/logout']);

if (!correoConfigurado()) console.log('Correo sin configurar (SMTP_USUARIO/SMTP_CLAVE): los correos se escriben en el registro.');

http.createServer(async (req, res) => {
  try {
    for (const [k, v] of Object.entries(PROTECCION)) res.setHeader(k, v);
    const url = new URL(req.url, 'http://localhost');
    if (ORIGEN?.startsWith('https:')) {
      // Siempre por https: los navegadores lo recuerdan (HSTS) y no vuelven a probar http.
      res.setHeader('strict-transport-security', 'max-age=31536000');
      // Cloudflare cuenta cómo llegó la visita; si fue por http, a https (si no, entrar o publicar
      // fallaría con «Origen no permitido» y la contraseña viajaría sin cifrar hasta Cloudflare).
      const porHttp = req.headers['x-forwarded-proto'] === 'http' || /"scheme"\s*:\s*"http"/.test(req.headers['cf-visitor'] ?? '');
      if (porHttp) {
        res.writeHead(301, { location: ORIGEN + req.url });
        return res.end();
      }
    }
    // www.<dominio> → <dominio>, para que la sesión y el Origin sean siempre los mismos.
    if (ORIGEN && req.headers.host === `www.${new URL(ORIGEN).host}`) {
      res.writeHead(301, { location: ORIGEN + req.url });
      return res.end();
    }
    if (req.method !== 'GET' && req.method !== 'HEAD' && ORIGEN && req.headers.origin !== ORIGEN) fallo(403, 'Origen no permitido');
    let u = usuarioDeSesion(req);
    // Con el cambio de contraseña pendiente, solo puede cambiarla (o salir): para el resto es como si no hubiera entrado.
    if (u?.cambiarClave && url.pathname.startsWith('/api/') && !LIBRES_SIN_CAMBIAR.has(`${req.method} ${url.pathname}`)) u = null;
    for (const r of rutas) {
      const m = r.metodo === req.method && r.re.exec(url.pathname);
      if (m) return await r.manejador(req, res, u, url, m.groups ?? {});
    }
    if (url.pathname.startsWith('/api/')) fallo(404, 'No existe');
    if (req.method !== 'GET' && req.method !== 'HEAD') fallo(405, 'Método no permitido');
    try {
      await servirEstatico(req, res, url);
    } catch (e) {
      // decodeURIComponent lanza URIError con direcciones mal escritas (/%).
      if (e.estado !== 404 && !(e instanceof URIError)) throw e;
      // Página propia para quien navega; a lo demás (imágenes, scripts…) le basta el código.
      if (!req.headers.accept?.includes('text/html')) fallo(404, 'No existe');
      await servir404(req, res);
    }
  } catch (e) {
    if (!(e instanceof ErrorHttp)) console.error(e);
    if (!res.headersSent) json(res, e.estado ?? 500, { error: e instanceof ErrorHttp ? e.message : 'Error interno' });
    else res.destroy();
  }
}).listen(PUERTO, '127.0.0.1', () => console.log(`Web-Scouts en http://127.0.0.1:${PUERTO}`));

// Limpieza de sesiones caducadas e intentos de acceso antiguos cada hora.
setInterval(() => {
  bd.prepare('DELETE FROM sesiones WHERE expira_en < ?').run(new Date().toISOString());
  for (const [quien, e] of intentos) if (Date.now() - e.desde > 15 * 60_000) intentos.delete(quien);
}, 3600_000).unref();
