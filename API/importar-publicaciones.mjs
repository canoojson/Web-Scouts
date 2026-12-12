// Importa publicaciones ya preparadas (p. ej. sacadas de Instagram) en la base de datos.
//
//   node API/importar-publicaciones.mjs publicaciones.json [--seccion actividades] [--probar]
//
// El JSON: { "publicaciones": [ { "titulo", "texto", "fecha": "AAAA-MM-DD",
//            "visibilidad": "publica" | "miembros", "fotos": ["<jpeg en base64>", ...] } ] }
//
// Las fotos se guardan igual que al publicar desde la web (nombre aleatorio en datos/imagenes).
// Si ya hay una publicación con el mismo título y fecha en esa sección, se salta: se puede
// repetir la importación sin duplicar nada. Con --probar solo dice lo que haría.
import { readFileSync } from 'node:fs';
import { writeFile, unlink } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import path from 'node:path';
import { abrirBD, IMAGENES } from './bd.mjs';

const args = process.argv.slice(2);
const archivo = args.find((a) => !a.startsWith('--'));
const probar = args.includes('--probar');
const slug = args.includes('--seccion') ? args[args.indexOf('--seccion') + 1] : 'actividades';
if (!archivo) {
  console.error('Uso: node API/importar-publicaciones.mjs publicaciones.json [--seccion actividades] [--probar]');
  process.exit(1);
}

const MAX_IMAGEN = 15 * 1024 * 1024;
const MAX_IMAGENES = 30;
const esJpeg = (b) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

const { publicaciones } = JSON.parse(readFileSync(archivo, 'utf8'));
const bd = abrirBD();
const seccion = bd.prepare("SELECT id FROM secciones WHERE slug = ? AND grupo != 'secciones'").get(slug);
if (!seccion) { console.error(`No existe la sección «${slug}»`); process.exit(1); }

// Se valida todo antes de escribir nada.
for (const [i, p] of publicaciones.entries()) {
  const donde = `publicación ${i + 1} («${p.titulo}»)`;
  if (!p.titulo || p.titulo.length > 200) throw new Error(`${donde}: título vacío o de más de 200 caracteres`);
  if (p.fecha && !/^\d{4}-\d{2}-\d{2}$/.test(p.fecha)) throw new Error(`${donde}: fecha no válida`);
  if (!['publica', 'miembros'].includes(p.visibilidad ?? 'publica')) throw new Error(`${donde}: visibilidad no válida`);
  if ((p.fotos ?? []).length > MAX_IMAGENES) throw new Error(`${donde}: más de ${MAX_IMAGENES} fotos`);
  p.buffers = (p.fotos ?? []).map((f, n) => {
    const b = Buffer.from(f, 'base64');
    if (!esJpeg(b) || b.length > MAX_IMAGEN) throw new Error(`${donde}: la foto ${n + 1} no es un JPEG válido de menos de 15 MB`);
    return b;
  });
}

const existe = bd.prepare('SELECT id FROM publicaciones WHERE seccion_id = ? AND titulo = ? AND fecha IS ?');
const insPub = bd.prepare('INSERT INTO publicaciones (seccion_id, autor_id, titulo, texto, visibilidad, fecha, creado_en) VALUES (?, NULL, ?, ?, ?, ?, ?)');
const insImg = bd.prepare('INSERT INTO imagenes (publicacion_id, archivo, tipo_mime, bytes, texto_alt, orden) VALUES (?, ?, ?, ?, ?, ?)');

let nuevas = 0, fotos = 0;
for (const p of publicaciones) {
  if (existe.get(seccion.id, p.titulo, p.fecha ?? null)) { console.log(`= ya estaba: ${p.fecha} ${p.titulo}`); continue; }
  console.log(`${probar ? '(probar) ' : ''}+ ${p.fecha} ${p.titulo} · ${p.buffers.length} fotos`);
  if (probar) continue;
  const escritos = [];
  bd.exec('BEGIN');
  try {
    // creado_en = la fecha original, para que se ordenen como en Instagram.
    const creado = p.fecha ? `${p.fecha}T12:00:00Z` : new Date().toISOString().slice(0, 19) + 'Z';
    const id = Number(insPub.run(seccion.id, p.titulo, p.texto ?? '', p.visibilidad ?? 'publica', p.fecha ?? null, creado).lastInsertRowid);
    for (const [n, b] of p.buffers.entries()) {
      const nombre = `${randomBytes(16).toString('hex')}.jpg`;
      await writeFile(path.join(IMAGENES, nombre), b, { flag: 'wx', mode: 0o640 });
      escritos.push(nombre);
      insImg.run(id, nombre, 'image/jpeg', b.length, `Foto ${n + 1} de «${p.titulo}»`, n);
    }
    bd.exec('COMMIT');
    nuevas++; fotos += p.buffers.length;
  } catch (e) {
    bd.exec('ROLLBACK');
    await Promise.all(escritos.map((n) => unlink(path.join(IMAGENES, n)).catch(() => {})));
    throw e;
  }
}
console.log(`${probar ? 'Se importarían' : 'Importadas'}: ${probar ? publicaciones.length : nuevas} publicaciones${probar ? '' : `, ${fotos} fotos`}.`);
