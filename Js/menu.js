// Menú de navegación común a todas las páginas
document.addEventListener('DOMContentLoaded', () => {
  const toggle = document.querySelector('.menu-toggle');
  const nav = document.querySelector('.nav');

  // «Saltar al contenido»: primer elemento al que llega el tabulador; lleva al <main> de la página.
  const principal = document.querySelector('main');
  if (principal) {
    principal.id ||= 'contenido';
    principal.tabIndex = -1;
    const saltar = document.createElement('a');
    saltar.className = 'saltar-contenido';
    saltar.href = `#${principal.id}`;
    saltar.textContent = 'Saltar al contenido';
    saltar.addEventListener('click', (event) => {
      event.preventDefault();
      principal.focus();
      principal.scrollIntoView();
    });
    document.body.prepend(saltar);
  }

  // Al final del menú (a la derecha de «Acceder» / «Salir», que pone sesion.js delante):
  // el Instagram del grupo y el botón de modo claro / oscuro.
  const svg = (trazos) => `<svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">${trazos}</svg>`;
  const ICONO_INSTAGRAM = svg('<rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r="0.6" fill="currentColor"/>');
  const ICONO_LUNA = svg('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>');
  const ICONO_SOL = svg('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>');
  if (nav) {
    const extra = document.createElement('div');
    extra.className = 'nav-extra';
    const instagram = document.createElement('a');
    instagram.href = 'https://www.instagram.com/gsimpeesa243/';
    instagram.target = '_blank';
    instagram.rel = 'noopener';
    instagram.title = 'Instagram del grupo';
    instagram.setAttribute('aria-label', 'Instagram del grupo (se abre en otra pestaña)');
    instagram.innerHTML = ICONO_INSTAGRAM;
    extra.append(instagram);
    if (window.cambiarTema) {
      const tema = document.createElement('button');
      tema.type = 'button';
      const pintar = () => {
        const oscuro = temaActual() === 'oscuro';
        tema.innerHTML = oscuro ? ICONO_SOL : ICONO_LUNA;
        tema.title = oscuro ? 'Modo claro' : 'Modo oscuro';
        tema.setAttribute('aria-label', oscuro ? 'Cambiar a modo claro' : 'Cambiar a modo oscuro');
      };
      tema.addEventListener('click', () => { cambiarTema(); pintar(); });
      pintar();
      extra.append(tema);
    }
    nav.append(extra);
  }

  // Fondo oscuro que cubre la página mientras el menú móvil está abierto
  const fondo = document.createElement('div');
  fondo.className = 'menu-fondo';
  document.body.appendChild(fondo);

  function setMenuAbierto(abierto) {
    nav.classList.toggle('abierto', abierto);
    fondo.classList.toggle('visible', abierto);
    document.body.classList.toggle('menu-abierto', abierto);
    toggle.setAttribute('aria-expanded', abierto);
    toggle.setAttribute('aria-label', abierto ? 'Cerrar menú' : 'Abrir menú');
    toggle.textContent = abierto ? '✕' : '☰';
  }

  // Botón hamburguesa (móvil): muestra u oculta el panel lateral
  toggle.addEventListener('click', () => {
    setMenuAbierto(!nav.classList.contains('abierto'));
  });

  // Se cierra al tocar el fondo o pulsar Escape
  fondo.addEventListener('click', () => setMenuAbierto(false));
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && nav.classList.contains('abierto')) {
      setMenuAbierto(false);
      toggle.focus();
    }
  });

  // Si la pantalla se agranda (p. ej. al girar el móvil), se cierra el panel
  window.matchMedia('(min-width: 769px)').addEventListener('change', (event) => {
    if (event.matches) setMenuAbierto(false);
  });

  // Submenús: se abren al tocar (en escritorio también se abren al pasar el ratón).
  // «Historia» y «Documentos» no son enlaces sino botones que abren un submenú:
  // se anuncian así al lector de pantalla, con su estado (abierto o cerrado).
  const abrirSubmenu = (dropdown, abierto) => {
    dropdown.classList.toggle('open', abierto);
    dropdown.querySelector(':scope > a').setAttribute('aria-expanded', abierto);
  };
  const cerrarSubmenus = (salvo) => document.querySelectorAll('.dropdown.open').forEach((d) => {
    if (d !== salvo) abrirSubmenu(d, false);
  });
  document.querySelectorAll('.dropdown > a').forEach((enlace) => {
    const dropdown = enlace.parentElement;
    enlace.setAttribute('role', 'button');
    enlace.setAttribute('aria-haspopup', 'true');
    enlace.setAttribute('aria-expanded', 'false');
    enlace.addEventListener('click', (event) => {
      event.preventDefault();
      cerrarSubmenus(dropdown);
      abrirSubmenu(dropdown, !dropdown.classList.contains('open'));
    });
    // Como botón, también se activa con la barra espaciadora.
    enlace.addEventListener('keydown', (event) => {
      if (event.key === ' ') { event.preventDefault(); enlace.click(); }
    });
    // Escape dentro de un submenú lo cierra y devuelve el foco a su botón.
    dropdown.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && dropdown.classList.contains('open')) {
        abrirSubmenu(dropdown, false);
        enlace.focus();
      }
    });
    // Al salir con el tabulador del submenú, se cierra.
    dropdown.addEventListener('focusout', (event) => {
      if (!dropdown.contains(event.relatedTarget)) abrirSubmenu(dropdown, false);
    });
  });

  // Cierra los submenús al tocar fuera del menú
  document.addEventListener('click', (event) => {
    if (!event.target.closest('.dropdown')) cerrarSubmenus();
  });

  // Marca como activa la página actual (y su apartado del menú)
  let actual = location.href.split(/[?#]/)[0];
  if (actual.endsWith('/')) actual += 'index.html'; // la raíz del sitio es index.html
  nav.querySelectorAll('a').forEach((enlace) => {
    if (enlace.href === actual) {
      enlace.classList.add('active');
      const dropdown = enlace.closest('.dropdown');
      if (dropdown) dropdown.querySelector(':scope > a').classList.add('active');
    }
  });
});
