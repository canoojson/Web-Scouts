#!/usr/bin/env node
// Da de alta varios usuarios de golpe. Todos tendrán que cambiar la contraseña al entrar.
// Lee por la entrada estándar un JSON: [{ "email", "nombre", "clave", "rol"?, "seccion"? }]
// (así las contraseñas no se quedan en ningún archivo del servidor). Los emails que ya existen se saltan.
// Uso: node API/importar-usuarios.mjs < lista.json
import { abrirBD, crearUsuario } from './bd.mjs';

let entrada = '';
for await (const trozo of process.stdin) entrada += trozo;
const lista = JSON.parse(entrada);
if (!Array.isArray(lista)) throw new Error('Se espera una lista de usuarios');

const bd = abrirBD();
const existe = bd.prepare('SELECT 1 FROM usuarios WHERE lower(email) = lower(?)');
let creados = 0;
for (const u of lista) {
  const email = String(u.email ?? '').trim().toLowerCase();
  if (existe.get(email)) { console.log('Ya existe, se salta:', email); continue; }
  try {
    crearUsuario(bd, { ...u, email, cambiarClave: true });
    creados++;
    console.log('Creado:', email);
  } catch (e) {
    console.log('ERROR', email, '→', e.message);
  }
}
console.log(`${creados} creados de ${lista.length}.`);
