// Añade al menú "Acceder" o "Gestión / Salir" según haya sesión iniciada.
// Si la web se abre sin la API (p. ej. con Live Server), no hace nada.
// También carga el botón de reportar errores (Js/reportar.js) en todas las páginas.
(() => {
  const RAIZ = new URL('../', document.currentScript.src); // carpeta raíz de la web
  const V = new URL(document.currentScript.src).search; // «?v=…» que pone el servidor: lo heredan los archivos que cargo

  // Últimos errores de JavaScript, para adjuntarlos a los reportes.
  window.__erroresJS = window.__erroresJS || [];
  const anotarError = (mensaje) => {
    window.__erroresJS.push({ mensaje: String(mensaje).slice(0, 500), hora: new Date().toISOString() });
    if (window.__erroresJS.length > 20) window.__erroresJS.shift();
  };
  window.addEventListener('error', (e) => anotarError(`${e.message} (${e.filename?.split('/').pop()}:${e.lineno})`));
  window.addEventListener('unhandledrejection', (e) => anotarError(`Promesa: ${e.reason?.message ?? e.reason}`));

  const reportar = document.createElement('script');
  reportar.src = new URL('Js/reportar.js' + V, RAIZ).href;
  reportar.defer = true;
  document.head.appendChild(reportar);

  // Icono de persona (SVG en línea, sin archivos aparte)
  function iconoPersona() {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('aria-hidden', 'true');
    svg.classList.add('icono-acceso');
    const cabeza = document.createElementNS(NS, 'circle');
    cabeza.setAttribute('cx', '12'); cabeza.setAttribute('cy', '8'); cabeza.setAttribute('r', '4');
    const cuerpo = document.createElementNS(NS, 'path');
    cuerpo.setAttribute('d', 'M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7');
    svg.append(cabeza, cuerpo);
    return svg;
  }

  // Usuario con sesión iniciada (o null). Lo usan también otros scripts, p. ej. edicion.js.
  // undefined = no hay API (web abierta sin servidor).
  window.usuarioActual = fetch('/api/yo', { credentials: 'same-origin' })
    .then((r) => (r.ok && r.headers.get('content-type')?.includes('json') ? r.json() : undefined))
    .catch(() => undefined);

  document.addEventListener('DOMContentLoaded', async () => {
    const nav = document.querySelector('.nav');
    if (!nav) return;

    const usuario = await window.usuarioActual;
    if (usuario === undefined) return; // no hay API

    const enlace = (texto, href, clase) => {
      const a = document.createElement('a');
      a.textContent = texto;
      if (clase) a.className = clase;
      a.href = href;
      if (a.href === location.href.split(/[?#]/)[0]) a.classList.add('active');
      nav.insertBefore(a, nav.querySelector('.nav-extra')); // delante de Instagram y el tema (menu.js)
      return a;
    };

    if (!usuario) {
      // Tras entrar, vuelve a esta misma página (para poder editarla directamente).
      const login = new URL('Pages/Login.html', RAIZ);
      if (!location.pathname.endsWith('/Login.html')) login.searchParams.set('volver', location.pathname + location.search);
      const acceder = enlace('Acceder', login.href, 'boton-acceso');
      acceder.prepend(iconoPersona());
      return;
    }
    // Cuenta creada con una contraseña que conoce otra persona: hasta cambiarla no puede hacer nada más.
    const pagClave = new URL('Pages/CambiarClave.html', RAIZ);
    if (usuario.cambiarClave && location.pathname !== pagClave.pathname) {
      pagClave.searchParams.set('volver', location.pathname + location.search);
      location.replace(pagClave.href);
      return;
    }
    // Las publicaciones se editan en cada página (＋ y ✎); aquí queda la gestión de usuarios.
    if (usuario.rol === 'admin') enlace('Usuarios', new URL('Pages/Gestion/usuarios.html', RAIZ).href);
    // El ＋ de publicar en todas las páginas: las que tienen publicaciones ya cargan edicion.js;
    // en el resto (portada, contacto, fichas…) se carga aquí, solo para quien puede publicar.
    if ((usuario.rol === 'redes' || usuario.rol === 'admin') && typeof iniciarEdicion === 'undefined') {
      const cargar = (ruta) => new Promise((ok, mal) => {
        document.head.append(Object.assign(document.createElement('script'), { src: new URL(ruta + V, RAIZ).href, onload: ok, onerror: mal }));
      });
      (async () => {
        if (typeof el === 'undefined') await cargar('Js/util.js');
        await cargar('Js/edicion.js');
        await iniciarEdicion.enCualquierPagina();
      })().catch((e) => console.error('No se ha podido cargar el editor', e));
    }
    const salir = enlace(`Salir (${usuario.nombre})`, '#', 'boton-salir');
    salir.prepend(iconoPersona());
    salir.addEventListener('click', async (e) => {
      e.preventDefault();
      await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
      location.href = new URL('index.html', RAIZ).href;
    });
  });
})();
