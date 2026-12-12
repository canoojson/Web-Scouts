// Botón «¿Algo no funciona?» en todas las páginas. Lo carga sesion.js.
// Envía a /api/reportes lo que cuenta la persona y, para poder reproducirlo, la página,
// el navegador, el tamaño de pantalla y los últimos errores de JavaScript.
// Una página puede añadir su propio contexto definiendo window.contextoReporte = () => ({ ... }).
(() => {
  if (document.getElementById('reportar-boton')) return;
  const RAIZ = new URL('../', document.currentScript.src);
  const V = new URL(document.currentScript.src).search; // «?v=…» que pone el servidor: lo heredan los archivos que cargo

  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = new URL('CSS/reportar.css' + V, RAIZ).href;
  document.head.appendChild(css);

  const crear = (etiqueta, atributos = {}, ...hijos) => {
    const n = document.createElement(etiqueta);
    for (const [k, v] of Object.entries(atributos)) {
      if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
      else if (k === 'class') n.className = v;
      else if (v === true) n.setAttribute(k, '');
      else if (v !== false && v != null) n.setAttribute(k, v);
    }
    n.append(...hijos);
    return n;
  };

  function contexto() {
    const c = {
      url: location.href,
      titulo: document.title,
      ventana: `${innerWidth}×${innerHeight}`,
      pantalla: `${screen.width}×${screen.height} @${devicePixelRatio}x`,
      navegador: navigator.userAgent,
      idioma: navigator.language,
      hora: new Date().toString(),
      errores: (window.__erroresJS || []).slice(-10),
    };
    try {
      if (typeof window.contextoReporte === 'function') c.pagina = window.contextoReporte();
    } catch (e) {
      c.pagina = { error: String(e) };
    }
    return c;
  }

  const boton = crear('button', {
    id: 'reportar-boton', type: 'button', class: 'reportar-boton',
    'aria-haspopup': 'dialog', title: 'Avisar de un error en la web',
  }, crear('span', { class: 'reportar-icono', 'aria-hidden': 'true' }, '!'), crear('span', { class: 'reportar-texto' }, '¿Algo no funciona?'));

  const texto = crear('textarea', { id: 'reportar-texto', rows: '5', maxlength: '4000', required: true,
    placeholder: 'Por ejemplo: «Al pulsar Descargar Word en la ficha 2 no pasa nada» o «En el móvil no se ve el menú».' });
  const contacto = crear('input', { id: 'reportar-contacto', type: 'text', maxlength: '200', autocomplete: 'email',
    placeholder: 'Email o teléfono (opcional)' });
  const trampa = crear('input', { type: 'text', name: 'web', tabindex: '-1', autocomplete: 'off', class: 'reportar-trampa', 'aria-hidden': 'true' });
  const estado = crear('p', { class: 'reportar-estado', role: 'status' });
  const enviar = crear('button', { type: 'submit', class: 'reportar-enviar' }, 'Enviar');
  const cancelar = crear('button', { type: 'button', class: 'reportar-cancelar', onclick: () => dialogo.close() }, 'Cancelar');
  const filaContacto = crear('div', { class: 'reportar-campo' },
    crear('label', { for: 'reportar-contacto' }, '¿Cómo te contactamos si hace falta?'), contacto);

  const form = crear('form', { method: 'dialog', class: 'reportar-form' },
    crear('h2', {}, 'Avisar de un error'),
    crear('p', { class: 'reportar-ayuda' }, 'Cuéntanos qué estabas haciendo y qué ha pasado. Se envía también la página en la que estás y datos técnicos del navegador para poder arreglarlo.'),
    crear('div', { class: 'reportar-campo' }, crear('label', { for: 'reportar-texto' }, '¿Qué ha fallado?'), texto),
    filaContacto, trampa, estado,
    crear('div', { class: 'reportar-botones' }, cancelar, enviar),
  );
  const dialogo = crear('dialog', { class: 'reportar-dialogo', 'aria-labelledby': 'reportar-titulo' }, form);
  form.querySelector('h2').id = 'reportar-titulo';

  boton.addEventListener('click', async () => {
    estado.textContent = '';
    estado.className = 'reportar-estado';
    enviar.disabled = false;
    // Con sesión iniciada ya sabemos quién es: no hace falta pedir contacto.
    const usuario = await window.usuarioActual;
    filaContacto.hidden = !!usuario;
    dialogo.showModal();
    texto.focus();
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!texto.value.trim()) { texto.focus(); return; }
    enviar.disabled = true;
    estado.textContent = 'Enviando…';
    try {
      const r = await fetch('/api/reportes', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          descripcion: texto.value, contacto: contacto.value, web: trampa.value,
          pagina: location.pathname + location.search, contexto: contexto(),
        }),
      });
      const datos = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(datos.error || `Error ${r.status}`);
      estado.textContent = '¡Gracias! Lo hemos recibido.';
      estado.className = 'reportar-estado ok';
      texto.value = '';
      setTimeout(() => dialogo.open && dialogo.close(), 1600);
    } catch (err) {
      estado.textContent = `No se ha podido enviar: ${err.message}`;
      estado.className = 'reportar-estado error';
      enviar.disabled = false;
    }
  });

  const montar = () => document.body.append(boton, dialogo);
  if (document.body) montar(); else document.addEventListener('DOMContentLoaded', montar);
})();
