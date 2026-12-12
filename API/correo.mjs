// Envío de correos por SMTP (Google Workspace) sin dependencias: TLS directo al puerto 465 y AUTH PLAIN.
// Variables: SMTP_USUARIO (noreply@impeesa243.org), SMTP_CLAVE (contraseña de aplicación de esa cuenta),
// SMTP_HOST (smtp.gmail.com), SMTP_PUERTO (465), CORREO_NOMBRE (nombre del remitente).
// Sin SMTP_USUARIO/SMTP_CLAVE no se envía nada: el correo se escribe en el registro (para probar en local).
import tls from 'node:tls';
import { randomUUID } from 'node:crypto';

const HOST = process.env.SMTP_HOST ?? 'smtp.gmail.com';
const PUERTO = Number(process.env.SMTP_PUERTO ?? 465);
const USUARIO = process.env.SMTP_USUARIO ?? '';
const CLAVE = process.env.SMTP_CLAVE ?? '';
const NOMBRE = process.env.CORREO_NOMBRE ?? 'Grupo Scout Impeesa 243';

export const correoConfigurado = () => !!(USUARIO && CLAVE);

const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
const lineas76 = (s) => s.match(/.{1,76}/g).join('\r\n');
const cabecera = (s) => (/^[\x20-\x7e]*$/.test(s) ? s : `=?UTF-8?B?${b64(s)}?=`);
export const emailValido = (e) => /^[^\s<>@,;:"]+@[^\s<>@,;:"]+\.[^\s<>@,;:"]+$/.test(e);

/** Mensaje MIME con versión de texto y HTML. */
function componer({ para, asunto, texto, html, responderA }) {
  const dominio = USUARIO.split('@')[1] || 'localhost';
  const limite = `=_${randomUUID()}`;
  const parte = (tipo, contenido) => [
    `--${limite}`, `Content-Type: ${tipo}; charset=UTF-8`, 'Content-Transfer-Encoding: base64', '', lineas76(b64(contenido)),
  ].join('\r\n');
  return [
    `From: ${cabecera(NOMBRE)} <${USUARIO}>`,
    `To: <${para}>`,
    ...(responderA ? [`Reply-To: <${responderA}>`] : []),
    `Subject: ${cabecera(asunto)}`,
    `Date: ${new Date().toUTCString()}`,
    `Message-ID: <${randomUUID()}@${dominio}>`,
    'Auto-Submitted: auto-generated',
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${limite}"`,
    '',
    parte('text/plain', texto),
    parte('text/html', html),
    `--${limite}--`,
    '',
  ].join('\r\n');
}

/** Conversación SMTP: envía cada orden y espera el código esperado. */
function conversar(socket) {
  let bufer = '';
  let esperando = null;
  socket.setEncoding('utf8');
  socket.on('data', (d) => {
    bufer += d;
    // Una respuesta termina en una línea «NNN texto» (las intermedias son «NNN-texto»).
    const m = bufer.match(/(?:^|\r\n)(\d{3}) [^\r\n]*\r\n$/);
    if (m && esperando) { const r = { codigo: Number(m[1]), texto: bufer.trim() }; bufer = ''; const e = esperando; esperando = null; e(r); }
  });
  return (orden, codigos) => new Promise((ok, mal) => {
    esperando = (r) => (codigos.includes(r.codigo) ? ok(r) : mal(new Error(`SMTP ${r.texto.split('\r\n').at(-1)}`)));
    if (orden !== null) socket.write(`${orden}\r\n`);
  });
}

/**
 * Envía un correo. { para, asunto, texto, html, responderA? }. Lanza si falla.
 * responderA: a quién va la respuesta si se pulsa «Responder» (p. ej. quien rellenó el formulario de contacto).
 * Sin configurar, lo escribe en el registro y no envía nada.
 */
export async function enviarCorreo({ para, asunto, texto, html, responderA }) {
  if (!emailValido(para)) throw new Error('Dirección de correo no válida');
  if (responderA && !emailValido(responderA)) throw new Error('Dirección de respuesta no válida');
  if (!correoConfigurado()) {
    console.log(`[correo sin configurar] Para: ${para}${responderA ? ` (responder a ${responderA})` : ''} · ${asunto}\n${texto}`);
    return { simulado: true };
  }
  const socket = tls.connect({ host: HOST, port: PUERTO, servername: HOST });
  socket.setTimeout(20_000, () => socket.destroy(new Error('SMTP: tiempo de espera agotado')));
  const errores = new Promise((_, mal) => socket.once('error', mal));
  const paso = conversar(socket);
  const sesion = (async () => {
    await paso(null, [220]);                                   // saludo del servidor
    await paso(`EHLO ${USUARIO.split('@')[1]}`, [250]);
    await paso(`AUTH PLAIN ${b64(`\0${USUARIO}\0${CLAVE}`)}`, [235]);
    await paso(`MAIL FROM:<${USUARIO}>`, [250]);
    await paso(`RCPT TO:<${para}>`, [250, 251]);
    await paso('DATA', [354]);
    // Las líneas que empiezan por «.» se duplican (transparencia SMTP).
    const cuerpo = componer({ para, asunto, texto, html, responderA }).replace(/^\./gm, '..');
    await paso(`${cuerpo}\r\n.`, [250]);
    await paso('QUIT', [221]).catch(() => {});
  })();
  try {
    await Promise.race([sesion, errores]);
  } finally {
    socket.end();
  }
  return { simulado: false };
}
