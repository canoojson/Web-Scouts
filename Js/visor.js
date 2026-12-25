// Visor de fotos a pantalla completa, compartido por la galería y las páginas de sección.
// Uso: abrirVisor([{ url, alt }, ...], indiceInicial)
// Modo presentación: abrirVisor(fotos, 0, { presentacion: true, cargarMas })
//   Las fotos pasan solas, a pantalla completa y con los controles ocultos si no se usan.
//   cargarMas (opcional): añade más fotos a la misma lista; devuelve true si puede haber más.
const abrirVisor = (() => {
  const INTERVALO = 5000;        // cada foto se ve 5 segundos
  const OCULTAR_CONTROLES = 3000; // sin tocar nada, los botones desaparecen

  let visor, marco, img, pausa, fotos = [], indice = 0;
  let presentacion = false, pausado = false, cargarMas = null;
  let temporizador, temporizadorControles, bloqueoPantalla = null;

  function crear() {
    visor = el('dialog', { class: 'visor', 'aria-label': 'Visor de fotos' }, marco = el('div', { class: 'visor-marco' },
      el('button', { class: 'visor-cerrar', 'aria-label': 'Cerrar', onclick: () => visor.close() }, '✕'),
      el('button', { class: 'visor-ant', 'aria-label': 'Anterior', onclick: () => mostrar(indice - 1) }, '‹'),
      img = el('img', { alt: '', onload: programar, onerror: programar }),
      el('button', { class: 'visor-sig', 'aria-label': 'Siguiente', onclick: () => avanzar() }, '›'),
      pausa = el('button', { class: 'visor-pausa', onclick: () => { pausado = !pausado; pintarPausa(); programar(); } })));
    // En la presentación, tocar la pantalla solo enseña los controles: no cierra.
    visor.addEventListener('click', (e) => { if (e.target === marco && !presentacion) visor.close(); });
    visor.addEventListener('close', terminar);
    visor.addEventListener('pointermove', enseñarControles);
    visor.addEventListener('pointerdown', enseñarControles);
    document.addEventListener('keydown', (e) => {
      if (!visor.open) return;
      enseñarControles();
      if (e.key === 'ArrowLeft') mostrar(indice - 1);
      if (e.key === 'ArrowRight') avanzar();
    });
    // Con Escape el navegador sale de la pantalla completa: se cierra también la presentación.
    document.addEventListener('fullscreenchange', () => {
      if (!document.fullscreenElement && presentacion && visor.open) visor.close();
      // Si se cerró antes de que el navegador llegara a ponerla, se quita.
      if (document.fullscreenElement === marco && !visor.open) document.exitFullscreen().catch(() => {});
    });
    // El sistema suelta el bloqueo de pantalla al cambiar de pestaña: se vuelve a pedir al regresar.
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && presentacion && visor.open) mantenerEncendida();
    });
    document.body.append(visor);
  }

  function mostrar(i) {
    clearTimeout(temporizador);
    indice = (i + fotos.length) % fotos.length;
    img.src = fotos[indice].url; // al terminar de cargar, programar() cuenta el tiempo de la foto
    img.alt = fotos[indice].alt;
    visor.querySelector('.visor-ant').hidden = visor.querySelector('.visor-sig').hidden = fotos.length < 2;
  }

  // Siguiente foto. Si es la última cargada, antes intenta traer más; si no hay, vuelve a la primera.
  async function avanzar() {
    clearTimeout(temporizador);
    const desde = indice;
    while (cargarMas && indice === fotos.length - 1) {
      if (!await cargarMas()) cargarMas = null;
      if (!visor.open || indice !== desde) return; // se ha cerrado o cambiado de foto mientras tanto
    }
    mostrar(indice + 1);
  }

  // ---------- Presentación ----------

  function programar() {
    clearTimeout(temporizador);
    if (!presentacion || pausado || !visor.open) return;
    if (fotos.length > 1) new Image().src = fotos[(indice + 1) % fotos.length].url; // descarga la siguiente
    if (fotos.length > 1 || cargarMas) temporizador = setTimeout(avanzar, INTERVALO);
  }

  function pintarPausa() {
    pausa.textContent = pausado ? '▶' : '❚❚';
    pausa.setAttribute('aria-label', pausado ? 'Reanudar la presentación' : 'Pausar la presentación');
  }

  function enseñarControles() {
    clearTimeout(temporizadorControles);
    visor.classList.remove('inactivo');
    if (presentacion) temporizadorControles = setTimeout(() => visor.classList.add('inactivo'), OCULTAR_CONTROLES);
  }

  // Que el móvil o el portátil no apague la pantalla durante la presentación (si el navegador lo permite).
  async function mantenerEncendida() {
    try {
      const bloqueo = await navigator.wakeLock.request('screen');
      if (presentacion && visor.open) bloqueoPantalla = bloqueo;
      else bloqueo.release();
    } catch { /* sin soporte o sin batería: no es imprescindible */ }
  }

  function terminar() {
    clearTimeout(temporizador);
    clearTimeout(temporizadorControles);
    if (presentacion && document.fullscreenElement) document.exitFullscreen().catch(() => {});
    presentacion = false;
    cargarMas = null;
    bloqueoPantalla?.release().catch(() => {});
    bloqueoPantalla = null;
  }

  return (lista, i = 0, opciones = {}) => {
    if (!lista.length) return;
    if (!visor) crear();
    if (visor.open) return;
    fotos = lista;
    presentacion = !!opciones.presentacion;
    cargarMas = opciones.cargarMas ?? null;
    pausado = false;
    visor.classList.toggle('presentacion', presentacion);
    pausa.hidden = !presentacion;
    pintarPausa();
    visor.showModal();
    mostrar(i);
    enseñarControles();
    if (presentacion) {
      // Se pide para el marco porque un <dialog> no puede ponerse a pantalla completa.
      // Si no se puede (en iPhone no existe), la presentación ocupa la ventana del navegador.
      marco.requestFullscreen?.()?.catch(() => {});
      pausa.focus(); // así la barra espaciadora pausa y reanuda
      mantenerEncendida();
    }
  };
})();
