// Visor de fotos a pantalla completa, compartido por la galería y las páginas de sección.
// Uso: abrirVisor([{ url, alt }, ...], indiceInicial)
const abrirVisor = (() => {
  let visor, img, fotos = [], indice = 0;

  function crear() {
    visor = el('dialog', { class: 'visor' },
      el('button', { class: 'visor-cerrar', 'aria-label': 'Cerrar', onclick: () => visor.close() }, '✕'),
      el('button', { class: 'visor-ant', 'aria-label': 'Anterior', onclick: () => mostrar(indice - 1) }, '‹'),
      img = el('img', { alt: '' }),
      el('button', { class: 'visor-sig', 'aria-label': 'Siguiente', onclick: () => mostrar(indice + 1) }, '›'));
    visor.addEventListener('click', (e) => { if (e.target === visor) visor.close(); });
    document.addEventListener('keydown', (e) => {
      if (!visor.open) return;
      if (e.key === 'ArrowLeft') mostrar(indice - 1);
      if (e.key === 'ArrowRight') mostrar(indice + 1);
    });
    document.body.append(visor);
  }

  function mostrar(i) {
    indice = (i + fotos.length) % fotos.length;
    img.src = fotos[indice].url;
    img.alt = fotos[indice].alt;
    visor.querySelector('.visor-ant').hidden = visor.querySelector('.visor-sig').hidden = fotos.length < 2;
  }

  return (lista, i = 0) => {
    if (!visor) crear();
    fotos = lista;
    mostrar(i);
    visor.showModal();
  };
})();
