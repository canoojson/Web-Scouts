// Añade al menú "Acceder" o "Gestión / Salir" según haya sesión iniciada.
// Si la web se abre sin la API (p. ej. con Live Server), no hace nada.
(() => {
  const RAIZ = new URL('../', document.currentScript.src); // carpeta raíz de la web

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
      nav.appendChild(a);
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
    // Las publicaciones se editan en cada página (＋ y ✎); aquí solo queda la gestión de usuarios.
    if (usuario.rol === 'admin') enlace('Usuarios', new URL('Pages/Gestion/usuarios.html', RAIZ).href);
    const salir = enlace(`Salir (${usuario.nombre})`, '#', 'boton-salir');
    salir.prepend(iconoPersona());
    salir.addEventListener('click', async (e) => {
      e.preventDefault();
      await fetch('/api/logout', { method: 'POST', credentials: 'same-origin' });
      location.href = new URL('index.html', RAIZ).href;
    });
  });
})();
