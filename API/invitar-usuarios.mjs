#!/usr/bin/env node
// Envía a cada usuario un correo de bienvenida con un enlace (7 días) para elegir su contraseña.
// Uso: node API/invitar-usuarios.mjs [--simular] <email> [<email>…]
//      node API/invitar-usuarios.mjs [--simular] --pendientes   (activos que aún no han elegido contraseña)
// Necesita ORIGEN (p. ej. https://impeesa243.org) y, para enviar de verdad, SMTP_USUARIO y SMTP_CLAVE.
import { abrirBD, crearEnlaceClave } from './bd.mjs';
import { enviarCorreo, correoConfigurado } from './correo.mjs';
import { correoBienvenida } from './mensajes.mjs';

const args = process.argv.slice(2);
const simular = args.includes('--simular');
const emails = args.filter((a) => !a.startsWith('--'));
const ORIGEN = process.env.ORIGEN;
if (!ORIGEN || (!emails.length && !args.includes('--pendientes'))) {
  console.error('Uso: ORIGEN=https://impeesa243.org node API/invitar-usuarios.mjs [--simular] (--pendientes | <email>…)');
  process.exit(1);
}
if (!simular && !correoConfigurado()) { console.error('Falta SMTP_USUARIO/SMTP_CLAVE: no se enviaría nada.'); process.exit(1); }

const bd = abrirBD();
const usuarios = emails.length
  ? emails.map((e) => bd.prepare('SELECT id, email, nombre FROM usuarios WHERE email = ? AND activo = 1').get(e) ?? { falta: e })
  : bd.prepare('SELECT id, email, nombre FROM usuarios WHERE activo = 1 AND debe_cambiar_clave = 1 ORDER BY id').all();

let enviados = 0;
for (const u of usuarios) {
  if (u.falta) { console.log('No existe o no está activo:', u.falta); continue; }
  if (simular) { console.log('Enviaría a:', u.email, `(${u.nombre})`); continue; }
  const token = crearEnlaceClave(bd, u.id, 7 * 24 * 3600_000);
  const enlace = `${ORIGEN}/Pages/RestablecerClave.html?bienvenida#${token}`;
  try {
    await enviarCorreo({ para: u.email, ...correoBienvenida(u.nombre, u.email, enlace) });
    enviados++;
    console.log('Enviado:', u.email);
  } catch (e) {
    console.log('ERROR', u.email, '→', e.message);
  }
}
console.log(simular ? `${usuarios.length} destinatarios (simulación, no se ha enviado nada).` : `${enviados} correos enviados de ${usuarios.length}.`);
