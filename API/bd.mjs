// Acceso a la base de datos (SQLite integrado en Node, sin dependencias).
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import path from 'node:path';

const AQUI = path.dirname(new URL(import.meta.url).pathname);

export const DATOS = path.resolve(process.env.DATOS_DIR ?? path.join(AQUI, '..', 'datos'));
export const IMAGENES = path.join(DATOS, 'imagenes');

export function abrirBD() {
  mkdirSync(IMAGENES, { recursive: true });
  const bd = new DatabaseSync(path.join(DATOS, 'scouts.db'));
  bd.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  migrar(bd);
  return bd;
}

// Aplica en orden las migraciones (migraciones/NNN-nombre.sql) que aún no tenga la BD.
// PRAGMA user_version guarda el número de la última aplicada.
function migrar(bd) {
  const dir = path.join(AQUI, 'migraciones');
  const { user_version: actual } = bd.prepare('PRAGMA user_version').get();
  const pendientes = readdirSync(dir)
    .filter((f) => /^\d{3}-.*\.sql$/.test(f))
    .map((f) => ({ n: Number(f.slice(0, 3)), f }))
    .filter(({ n }) => n > actual)
    .sort((a, b) => a.n - b.n);
  if (!pendientes.length) return;
  // Sin claves foráneas mientras migra, para poder rehacer tablas (procedimiento recomendado por SQLite:
  // con ellas activas, borrar la tabla vieja borraría en cascada lo que la referencia).
  // Antes de confirmar se comprueba que no ha quedado ninguna referencia rota.
  bd.exec('PRAGMA foreign_keys = OFF');
  try {
    for (const { n, f } of pendientes) {
      bd.exec('BEGIN');
      try {
        bd.exec(readFileSync(path.join(dir, f), 'utf8'));
        const rotas = bd.prepare('PRAGMA foreign_key_check').all();
        if (rotas.length) throw new Error(`deja ${rotas.length} referencias rotas (${rotas[0].table} → ${rotas[0].parent})`);
        bd.exec(`PRAGMA user_version = ${n}`);
        bd.exec('COMMIT');
      } catch (e) {
        bd.exec('ROLLBACK');
        throw new Error(`Migración ${f}: ${e.message}`);
      }
    }
  } finally {
    bd.exec('PRAGMA foreign_keys = ON');
  }
}

// ---------- Contraseñas (scrypt) ----------

const N = 16384, R = 8, P = 1, LONG = 64;

export function hashClave(clave) {
  const sal = randomBytes(16);
  const h = scryptSync(clave, sal, LONG, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${sal.toString('base64')}$${h.toString('base64')}`;
}

export function comprobarClave(clave, guardado) {
  const [alg, n, r, p, sal, h] = String(guardado).split('$');
  if (alg !== 'scrypt') return false;
  const esperado = Buffer.from(h, 'base64');
  const calculado = scryptSync(clave, Buffer.from(sal, 'base64'), esperado.length, { N: +n, r: +r, p: +p });
  return timingSafeEqual(esperado, calculado);
}

// Hash ficticio para que un email inexistente tarde lo mismo que una clave mala.
export const HASH_FALSO = hashClave(randomBytes(12).toString('hex'));

export const sha256 = (s) => createHash('sha256').update(s).digest('hex');

// ---------- Usuarios ----------

export function crearUsuario(bd, { email, nombre, clave, rol = 'scouter', seccion = null, cambiarClave = false }) {
  if (!email || !nombre || !clave) throw new Error('Faltan email, nombre o clave');
  if (String(clave).length < 10) throw new Error('La clave debe tener al menos 10 caracteres');
  const { lastInsertRowid } = bd
    .prepare('INSERT INTO usuarios (email, nombre, hash_clave, rol, seccion_id, debe_cambiar_clave) VALUES (?, ?, ?, ?, ?, ?)')
    .run(String(email).trim(), String(nombre).trim(), hashClave(clave), rol, idSeccionUsuario(bd, seccion), cambiarClave ? 1 : 0);
  return Number(lastInsertRowid);
}

// Secciones que puede tener un usuario (y a las que puede pertenecer una ficha).
export const SECCIONES_USUARIO = ['castores', 'manada', 'tropa', 'clan'];

/** slug → id de la sección; null o '' = sin sección. Lanza si no es una de las cuatro. */
export function idSeccionUsuario(bd, slug) {
  if (slug === null || slug === undefined || slug === '') return null;
  if (!SECCIONES_USUARIO.includes(slug)) throw new Error('Sección no válida');
  return bd.prepare('SELECT id FROM secciones WHERE slug = ?').get(slug).id;
}

export function cargarUsuario(bd, id) {
  const u = bd.prepare(`
    SELECT u.id, u.email, u.nombre, u.rol, u.activo, u.debe_cambiar_clave, s.slug AS seccion
    FROM usuarios u LEFT JOIN secciones s ON s.id = u.seccion_id WHERE u.id = ?`).get(id);
  if (!u) return null;
  u.cambiarClave = !!u.debe_cambiar_clave;
  delete u.debe_cambiar_clave;
  return u;
}

// ---------- Permisos ----------

/** ¿Puede ver la publicación? Las públicas, cualquiera; las de miembros, quien tenga sesión. */
export const puedeVer = (usuario, pub) => pub.visibilidad === 'publica' || !!usuario;

/** ¿Puede crear, editar y borrar publicaciones? La comisión de redes y los admin, en cualquier sección. */
export const puedeGestionar = (usuario) => usuario?.rol === 'redes' || usuario?.rol === 'admin';

/**
 * ¿Puede ver (y editar) esta ficha? Los admin, todas; quien tiene sesión, las suyas y las de su sección;
 * quien la creó sin cuenta, solo con su token (eso se comprueba aparte).
 */
export function puedeVerFicha(usuario, ficha) {
  if (!usuario) return false;
  if (usuario.rol === 'admin') return true;
  if (ficha.autor_id === usuario.id) return true;
  return !!usuario.seccion && ficha.secciones.includes(`,${usuario.seccion},`);
}

/**
 * Enlace para elegir contraseña (olvidada o de bienvenida): guarda el SHA-256 de un token nuevo y lo devuelve.
 * Caduca a los duracionMs y sirve una sola vez (ver POST /api/clave/restablecer).
 */
export function crearEnlaceClave(bd, usuarioId, duracionMs) {
  const token = randomBytes(32).toString('base64url');
  bd.prepare('INSERT INTO restablecimientos (usuario_id, hash_token, caduca_en) VALUES (?, ?, ?)')
    .run(usuarioId, sha256(token), new Date(Date.now() + duracionMs).toISOString());
  return token;
}
