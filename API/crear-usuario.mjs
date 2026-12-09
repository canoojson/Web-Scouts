#!/usr/bin/env node
// Crea un usuario desde la terminal (sirve para el primer admin).
// Uso: node API/crear-usuario.mjs <email> "<nombre>" <cliente|redes|admin>
// La contraseña se pide por teclado (o por la variable CLAVE).
import { createInterface } from 'node:readline/promises';
import { abrirBD, crearUsuario, cargarUsuario } from './bd.mjs';

const [email, nombre, rol = 'cliente'] = process.argv.slice(2);
if (!email || !nombre) {
  console.error('Uso: node API/crear-usuario.mjs <email> "<nombre>" <cliente|redes|admin>');
  process.exit(1);
}

let clave = process.env.CLAVE;
if (!clave) {
  if (!process.stdin.isTTY) {
    console.error('Hace falta una terminal para pedir la contraseña: ejecútalo desde Terminal (ssh -t servidor ...).');
    process.exit(1);
  }
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  rl._writeToOutput = (s) => { if (!s.startsWith('Contraseña')) return; rl.output.write(s); }; // no mostrar lo tecleado
  clave = await rl.question('Contraseña (mín. 10 caracteres): ');
  rl.close();
  console.log();
}

const bd = abrirBD();
const id = crearUsuario(bd, { email, nombre, clave, rol });
console.log('Creado:', cargarUsuario(bd, id));
