// Textos de los correos que envía la web (desde noreply@impeesa243.org). Cada uno da { asunto, texto, html }.

const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/** Correo con un botón: párrafos (texto plano) + botón con enlace + nota final. */
function correoConBoton({ asunto, saludo, parrafos, boton, enlace, nota }) {
  const texto = [saludo, '', ...parrafos.flatMap((p) => [p, '']), `${boton}: ${enlace}`, '', nota, '',
    'Grupo Scout Impeesa 243 · Burjassot', '(Este correo se envía automáticamente; no respondas a esta dirección.)'].join('\n');
  const html = `<!DOCTYPE html><html lang="es"><body style="margin:0;background:#f4f6f4;font-family:Segoe UI,Arial,sans-serif;color:#222">
<div style="max-width:520px;margin:0 auto;padding:24px">
  <div style="background:#2C5234;color:#fff;padding:16px 20px;border-radius:10px 10px 0 0;font-weight:700">Grupo Scout Impeesa 243</div>
  <div style="background:#fff;padding:24px 20px;border-radius:0 0 10px 10px">
    <p>${esc(saludo)}</p>
    ${parrafos.map((p) => `<p>${esc(p)}</p>`).join('\n    ')}
    <p style="text-align:center;margin:28px 0"><a href="${esc(enlace)}" style="background:#FFD700;color:#1B3320;text-decoration:none;font-weight:700;padding:12px 22px;border-radius:999px;display:inline-block">${esc(boton)}</a></p>
    <p style="font-size:14px;color:#555">${esc(nota)}</p>
    <p style="font-size:12px;color:#888;word-break:break-all">Si el botón no funciona, copia esta dirección en el navegador:<br>${esc(enlace)}</p>
  </div>
  <p style="font-size:12px;color:#888;text-align:center">Correo automático: no respondas a esta dirección.</p>
</div></body></html>`;
  return { asunto, texto, html };
}

/** Contraseña olvidada (enlace de 1 hora). */
export const correoRestablecer = (nombre, enlace) => correoConBoton({
  asunto: 'Cambia tu contraseña · Grupo Scout Impeesa 243',
  saludo: `Hola, ${nombre}:`,
  parrafos: ['Alguien (esperamos que tú) ha pedido cambiar la contraseña de tu cuenta en la web del Grupo Scout Impeesa 243.'],
  boton: 'Elegir contraseña nueva',
  enlace,
  nota: 'El enlace caduca en 1 hora y solo sirve una vez. Si no lo has pedido tú, ignora este correo: tu contraseña no cambia.',
});

/** Bienvenida a una cuenta nueva (enlace de 7 días). */
export const correoBienvenida = (nombre, email, enlace) => correoConBoton({
  asunto: 'Tu cuenta en la web del Grupo Scout Impeesa 243',
  saludo: `Hola, ${nombre}:`,
  parrafos: [
    'Ya tienes cuenta en la web del grupo, impeesa243.org. Con ella puedes ver las crónicas y fotos de las actividades (que solo ven los miembros) y usar la herramienta de fichas de actividad, donde verás las de tu sección.',
    `Tu usuario es ${email}. Para empezar, elige tu contraseña con el botón de abajo.`,
  ],
  boton: 'Elegir mi contraseña',
  enlace,
  nota: 'El enlace caduca en 7 días y solo sirve una vez. Si caduca, en la página de Acceder pulsa «¿Has olvidado tu contraseña?» y te llegará otro.',
});

/** Aviso interno de un reporte del botón «¿Algo no funciona?» (va a AVISO_REPORTES). */
export function correoReporte({ id, descripcion, pagina, contacto, usuario, contexto, origen, responderA }) {
  const primera = descripcion.trim().split('\n')[0];
  const asunto = `[Web] Reporte #${id}: ${primera.length > 80 ? `${primera.slice(0, 77)}…` : primera}`;
  const cuando = new Date().toLocaleString('es-ES', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Europe/Madrid' });
  const enlace = pagina ? `${origen}${pagina.startsWith('/') ? '' : '/'}${pagina}` : '';
  const errores = Array.isArray(contexto.errores) ? contexto.errores.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))) : [];
  const filas = [
    ['Página', enlace || '(sin página)'],
    ['Quién', usuario ? `${usuario.nombre} <${usuario.email}>` : 'Sin sesión'],
    ...(contacto ? [['Contacto', contacto]] : []),
    ['Cuándo', cuando],
    ...(contexto.ventana || contexto.pantalla ? [['Pantalla', `ventana ${contexto.ventana ?? '?'} · pantalla ${contexto.pantalla ?? '?'}`]] : []),
    ['Navegador', String(contexto.navegador ?? contexto.navegadorServidor ?? '?')],
    ...(errores.length ? [['Errores de JavaScript', errores.join('\n')]] : []),
  ];
  const pie = 'Ya está en la Bandeja del Kanban (proyecto Web-Scouts).' + (responderA ? ` Si respondes a este correo, la respuesta irá a ${responderA}.` : '');
  const texto = [`Reporte #${id} de la web`, '', descripcion.trim(), '', ...filas.map(([k, v]) => `${k}: ${v}`), '', pie].join('\n');
  const html = `<!DOCTYPE html><html lang="es"><body style="margin:0;background:#f4f6f4;font-family:Segoe UI,Arial,sans-serif;color:#222">
<div style="max-width:600px;margin:0 auto;padding:24px">
  <div style="background:#2C5234;color:#fff;padding:16px 20px;border-radius:10px 10px 0 0"><div style="font-size:13px;opacity:.85">¿Algo no funciona? · Reporte #${id}</div><div style="font-weight:700;font-size:18px">${esc(primera)}</div></div>
  <div style="background:#fff;padding:16px 20px;white-space:pre-wrap;border-left:4px solid #FFD700">${esc(descripcion.trim())}</div>
  <table style="width:100%;background:#fff;border-collapse:collapse;border-radius:0 0 10px 10px">
    ${filas.map(([k, v]) => `<tr><td style="padding:10px 20px;border-top:1px solid #eee;vertical-align:top;width:30%;color:#555;font-size:14px">${esc(k)}</td><td style="padding:10px 20px;border-top:1px solid #eee;white-space:pre-wrap;word-break:break-word;font-size:14px">${k === 'Página' && enlace ? `<a href="${esc(enlace)}">${esc(enlace)}</a>` : esc(v)}</td></tr>`).join('\n    ')}
  </table>
  <p style="font-size:13px;color:#666">${esc(pie)}</p>
</div></body></html>`;
  return { asunto, texto, html, responderA };
}
