// Carrusel de las últimas publicaciones en la portada (actividades de las secciones y del grupo).
// Cada tarjeta lleva a esa publicación dentro de la página de su sección (#pub-<id>). Sin sesión solo salen las públicas: si no hay ninguna,
// se invita a entrar (las de actividades suelen ser solo para miembros).
document.addEventListener('DOMContentLoaded', async () => {
  const bloque = document.getElementById('ultimas');
  if (!bloque) return;
  const pista = bloque.querySelector('.ultimas-pista');
  const anterior = bloque.querySelector('.ultimas-anterior');
  const siguiente = bloque.querySelector('.ultimas-siguiente');
  const LIMITE = 12;
  const INTERVALO = 6000; // avance automático (se para al pasar el ratón, al enfocar o al tocar)
  // Imagen de las publicaciones sin fotos: el logo de su sección.
  const LOGOS = { castores: 'img/castores.webp', manada: 'img/manada.webp', tropa: 'img/tropa.webp', clan: 'img/clan.webp', grupo: 'img/logoImpeesa.webp', actividades: 'img/logoImpeesa.webp' };

  let publicaciones, secciones, usuario;
  try {
    [publicaciones, secciones, usuario] = await Promise.all([
      api(`/api/publicaciones?grupo=actividades,general&limite=${LIMITE}`),
      api('/api/secciones'),
      window.usuarioActual,
    ]);
  } catch {
    return; // sin servidor: el bloque se queda oculto
  }

  if (!publicaciones.length) {
    if (usuario) return; // con sesión y sin nada publicado: no se muestra
    bloque.querySelector('.ultimas-controles').hidden = true;
    const login = new URL('Pages/Login.html', RAIZ_WEB);
    login.searchParams.set('volver', location.pathname);
    pista.replaceWith(el('p', { class: 'ultimas-vacio' },
      'Las crónicas de las actividades son solo para miembros. ',
      el('a', { href: login.href }, 'Inicia sesión'), ' para verlas.'));
    bloque.hidden = false;
    return;
  }

  const nombreSeccion = (slug) => (secciones.find((s) => s.slug === slug)?.nombre ?? slug);
  const resumen = (texto) => (texto.length > 160 ? `${texto.slice(0, 160).replace(/\s+\S*$/, '')}…` : texto);

  pista.replaceChildren(...publicaciones.map((p) => {
    const [portada] = p.imagenes;
    return el('li', { class: 'ultimas-item' },
      el('a', { class: 'ultimas-tarjeta', href: paginaDeSeccion(p.seccion) ? `${paginaDeSeccion(p.seccion)}#pub-${p.id}` : '#' },
        portada
          ? el('img', { class: 'ultimas-foto', src: portada.mini, alt: portada.alt || '', loading: 'lazy' })
          : el('img', { class: 'ultimas-foto ultimas-sin-foto', src: new URL(LOGOS[p.seccion] ?? LOGOS.grupo, RAIZ_WEB).href, alt: '', loading: 'lazy' }),
        el('div', { class: 'ultimas-cuerpo' },
          el('p', { class: 'ultimas-meta' },
            el('span', { class: 'ultimas-chip' }, nombreSeccion(p.seccion)),
            ' ', formatoFecha(p.fecha || p.creado_en)),
          el('h3', {}, p.titulo),
          p.texto ? el('p', { class: 'ultimas-texto' }, resumen(p.texto)) : null)));
  }));
  bloque.hidden = false;

  // ---------- Desplazamiento ----------
  const paso = () => pista.querySelector('.ultimas-item')?.getBoundingClientRect().width + 20 || pista.clientWidth;
  const alFinal = () => pista.scrollLeft + pista.clientWidth >= pista.scrollWidth - 4;
  function mover(dir) {
    if (dir > 0 && alFinal()) pista.scrollTo({ left: 0, behavior: 'smooth' }); // vuelve al principio
    else pista.scrollBy({ left: dir * paso(), behavior: 'smooth' });
  }
  function actualizarBotones() {
    anterior.disabled = pista.scrollLeft <= 4;
    const cabe = pista.scrollWidth <= pista.clientWidth + 4;
    bloque.querySelector('.ultimas-controles').hidden = cabe;
  }
  anterior.addEventListener('click', () => mover(-1));
  siguiente.addEventListener('click', () => mover(1));
  pista.addEventListener('scroll', actualizarBotones, { passive: true });
  window.addEventListener('resize', actualizarBotones);
  actualizarBotones();

  // Avance automático, salvo que se haya pedido menos movimiento. Se para solo mientras el ratón
  // o el foco están en el carrusel, y del todo con el botón de pausa.
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let parado = false;
    let pausado = false;
    const pausa = bloque.querySelector('.ultimas-pausa');
    pausa.hidden = false;
    pausa.addEventListener('click', () => {
      pausado = !pausado;
      pausa.textContent = pausado ? '▶' : '❚❚';
      pausa.setAttribute('aria-label', pausado ? 'Reanudar el avance automático' : 'Pausar el avance automático');
      pausa.setAttribute('aria-pressed', pausado);
    });
    const parar = () => { parado = true; };
    const seguir = () => { parado = false; };
    bloque.addEventListener('mouseenter', parar);
    bloque.addEventListener('mouseleave', seguir);
    bloque.addEventListener('focusin', parar);
    bloque.addEventListener('focusout', seguir);
    pista.addEventListener('touchstart', parar, { passive: true });
    setInterval(() => { if (!parado && !pausado && !document.hidden) mover(1); }, INTERVALO);
  }
});
