#!/usr/bin/env node
// API de Web-Scouts: usuarios con roles y publicaciones con imágenes. Sin dependencias (Node ≥ 24).
// Sirve también la web estática del repo, para probarlo todo junto.
//
// Variables: PUERTO (8785), DATOS_DIR (../datos), ORIGEN (p. ej. https://scouts.ejemplo.es;
// si se da, solo se aceptan escrituras con ese Origin), COOKIE_SEGURA=1 detrás de HTTPS.

import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat, writeFile, unlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import {
  abrirBD, IMAGENES, comprobarClave, HASH_FALSO, sha256, crearUsuario,
  cargarUsuario, hashClave, puedeVer, puedeGestionar,
} from './bd.mjs';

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

async function leerJSON(req) {
  if (!String(req.headers['content-type']).startsWith('application/json')) fallo(415, 'Se espera JSON');
  try { return JSON.parse((await leerCuerpo(req, 100_000)).toString('utf8') || '{}'); }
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

async function guardarImagenes(pubId, archivos, alts = []) {
  if (archivos.length > MAX_IMAGENES) fallo(400, `Máximo ${MAX_IMAGENES} imágenes`);
  // Primero se validan todas; si una no vale no se guarda ninguna.
  const listas = [];
  for (const f of archivos) {
    const b = Buffer.from(await f.arrayBuffer());
    if (b.length > MAX_IMAGEN) fallo(413, `${f.name}: supera ${MAX_IMAGEN / 1048576} MB`);
    const tipo = tipoImagen(b);
    if (!tipo) fallo(415, `${f.name}: solo JPEG, PNG, WebP o AVIF`);
    listas.push({ b, tipo });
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
  Promise.all(nombres.map((n) => unlink(path.join(IMAGENES, n)).catch(() => {})));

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

// Freno simple a la fuerza bruta: 10 intentos fallidos por IP cada 15 min.
const intentos = new Map();
function frenarLogin(ip) {
  const ahora = Date.now();
  const e = intentos.get(ip);
  if (e && ahora - e.desde < 15 * 60_000 && e.n >= 10) fallo(429, 'Demasiados intentos, prueba más tarde');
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
    .map((i) => ({ id: i.id, url: `/imagenes/${i.archivo}`, alt: i.texto_alt }));
  return pub;
}

function cargarPub(id) {
  const p = bd.prepare(`${SELECT_PUB} WHERE p.id = ?`).get(Number(id));
  if (!p) fallo(404, 'No existe');
  return p;
}

function seccionPorSlug(slug) {
  const s = bd.prepare('SELECT id FROM secciones WHERE slug = ?').get(String(slug ?? ''));
  if (!s) fallo(400, 'Sección no válida');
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
  // Detrás del túnel todo llega desde 127.0.0.1: la IP real la da Cloudflare.
  // Fiable porque el servidor solo escucha en 127.0.0.1 (no se puede llegar sin pasar por el túnel).
  const ip = req.headers['cf-connecting-ip'] || req.socket.remoteAddress;
  frenarLogin(ip);
  const { email, clave } = await leerJSON(req);
  const fila = bd.prepare('SELECT id, hash_clave, activo FROM usuarios WHERE email = ?').get(String(email ?? '').trim());
  const ok = comprobarClave(String(clave ?? ''), fila?.hash_clave ?? HASH_FALSO) && fila?.activo;
  if (!ok) { anotarFallo(ip); fallo(401, 'Email o contraseña incorrectos'); }
  intentos.delete(ip);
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
  bd.prepare('UPDATE usuarios SET hash_clave = ? WHERE id = ?').run(hashClave(nueva), u.id);
  // Cierra las demás sesiones.
  bd.prepare('DELETE FROM sesiones WHERE usuario_id = ? AND hash_token <> ?').run(u.id, sha256(leerCookies(req).sesion));
  json(res, 200, { ok: true });
});

ruta('GET', '/api/salud', (req, res) => {
  bd.prepare('SELECT 1').get();
  json(res, 200, { ok: true });
});

ruta('GET', '/api/secciones', (req, res) =>
  json(res, 200, bd.prepare('SELECT slug, nombre, grupo, tipo FROM secciones ORDER BY orden').all()));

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
  const seccionId = seccionPorSlug(f.get('seccion'));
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
  const seccionId = c.seccion !== undefined ? seccionPorSlug(c.seccion) : p.seccion_id;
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
  res.writeHead(200, {
    'content-type': img.tipo_mime,
    'content-length': img.bytes,
    'cache-control': img.visibilidad === 'publica' ? 'public, max-age=31536000, immutable' : 'private, max-age=86400',
    'x-content-type-options': 'nosniff',
  });
  createReadStream(path.join(IMAGENES, img.archivo)).pipe(res);
});

// ----- Gestión de usuarios (solo admin) -----

ruta('GET', '/api/usuarios', (req, res, u) => {
  exigirAdmin(u);
  const ids = bd.prepare('SELECT id FROM usuarios ORDER BY nombre').all();
  json(res, 200, ids.map(({ id }) => cargarUsuario(bd, id)));
});

// JSON: email, nombre, clave, rol (cliente | redes | admin)
ruta('POST', '/api/usuarios', async (req, res, u) => {
  exigirAdmin(u);
  const c = await leerJSON(req);
  try {
    const id = crearUsuario(bd, c);
    json(res, 201, cargarUsuario(bd, id));
  } catch (e) {
    fallo(400, /UNIQUE/.test(e.message) ? 'Ese email ya existe' : /CHECK/.test(e.message) ? 'Rol no válido' : e.message);
  }
});

// JSON: nombre, rol, activo, clave (cualquiera de ellos)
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
    if (c.clave !== undefined) bd.prepare('UPDATE usuarios SET hash_clave = ? WHERE id = ?').run(hashClave(c.clave), obj.id);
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

// ---------- Web estática ----------

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.svg': 'image/svg+xml', '.pdf': 'application/pdf',
  '.ico': 'image/x-icon', '.webp': 'image/webp',
};
const OCULTO = /(^|\/)(\.|API\/|datos\/|PHP\/)/;

async function servirEstatico(res, url) {
  let rel = decodeURIComponent(url.pathname).replace(/^\/+/, '');
  if (rel === '' || rel.endsWith('/')) rel += 'index.html';
  const abs = path.resolve(WEB, rel);
  const tipo = MIME[path.extname(abs).toLowerCase()];
  if (!abs.startsWith(WEB + path.sep) || OCULTO.test(rel) || !tipo) fallo(404, 'No existe');
  const st = await stat(abs).catch(() => null);
  if (!st?.isFile()) fallo(404, 'No existe');
  res.writeHead(200, { 'content-type': tipo, 'content-length': st.size });
  createReadStream(abs).pipe(res);
}

// ---------- Servidor ----------

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    // www.<dominio> → <dominio>, para que la sesión y el Origin sean siempre los mismos.
    if (ORIGEN && req.headers.host === `www.${new URL(ORIGEN).host}`) {
      res.writeHead(301, { location: ORIGEN + req.url });
      return res.end();
    }
    if (req.method !== 'GET' && req.method !== 'HEAD' && ORIGEN && req.headers.origin !== ORIGEN) fallo(403, 'Origen no permitido');
    const u = usuarioDeSesion(req);
    for (const r of rutas) {
      const m = r.metodo === req.method && r.re.exec(url.pathname);
      if (m) return await r.manejador(req, res, u, url, m.groups ?? {});
    }
    if (url.pathname.startsWith('/api/')) fallo(404, 'No existe');
    if (req.method !== 'GET') fallo(405, 'Método no permitido');
    await servirEstatico(res, url);
  } catch (e) {
    if (!(e instanceof ErrorHttp)) console.error(e);
    if (!res.headersSent) json(res, e.estado ?? 500, { error: e instanceof ErrorHttp ? e.message : 'Error interno' });
    else res.destroy();
  }
}).listen(PUERTO, '127.0.0.1', () => console.log(`Web-Scouts en http://127.0.0.1:${PUERTO}`));

// Limpieza de sesiones caducadas cada hora.
setInterval(() => bd.prepare('DELETE FROM sesiones WHERE expira_en < ?').run(new Date().toISOString()), 3600_000).unref();
