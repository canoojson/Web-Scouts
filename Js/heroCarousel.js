// Carrusel de fondo de la portada: fotos de las últimas publicaciones de actividades.
// Si aún no hay publicaciones con fotos (o la web se abre sin servidor), usa las fotos fijas.
(() => {
  const FOTOS_FIJAS = ['img/imagen1.webp', 'img/imagen2.webp', 'img/imagen3.webp'];
  const MAX_FOTOS = 10;           // fotos en el carrusel
  const MAX_POR_PUBLICACION = 3;  // para que se mezclen actividades distintas
  const INTERVALO = 5000;         // cambia cada 5 segundos

  let fotos = FOTOS_FIJAS;
  let actual = 0;
  let temporizador;
  // Quien pide menos movimiento en su sistema empieza con el carrusel parado.
  let pausado = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let boton;

  // Las fotos de la API (lo que puede ver quien visita: sin sesión, solo las públicas).
  async function fotosRecientes() {
    try {
      const r = await fetch('/api/publicaciones?grupo=actividades,general&limite=20', { credentials: 'same-origin' });
      if (!r.ok) return [];
      const publicaciones = await r.json();
      return publicaciones
        .flatMap((p) => p.imagenes.slice(0, MAX_POR_PUBLICACION).map((img) => img.media))
        .slice(0, MAX_FOTOS);
    } catch {
      return [];
    }
  }

  // Descarga la foto antes de ponerla, para que el cambio no deje el fondo en blanco.
  const precargar = (url) => new Promise((ok) => {
    const img = new Image();
    img.onload = () => ok(true);
    img.onerror = () => ok(false);
    img.src = url;
  });

  async function mostrar(indice) {
    if (!fotos.length) return;
    actual = (indice + fotos.length) % fotos.length;
    const url = fotos[actual];
    if (await precargar(url)) {
      document.getElementById('hero').style.backgroundImage = `url('${url}')`;
    }
  }

  function cambiar(delta) {
    clearInterval(temporizador);
    mostrar(actual + delta);
    if (!pausado) temporizador = setInterval(() => mostrar(actual + 1), INTERVALO);
  }

  // Botón para parar o seguir el cambio automático de fotos (contenido que se mueve solo).
  function pintarBoton() {
    boton.textContent = pausado ? '▶' : '❚❚';
    boton.setAttribute('aria-label', pausado ? 'Reanudar las fotos de fondo' : 'Pausar las fotos de fondo');
    boton.setAttribute('aria-pressed', pausado);
  }

  document.addEventListener('DOMContentLoaded', async () => {
    boton = el('button', {
      type: 'button', class: 'hero-pausa',
      onclick: () => { pausado = !pausado; pintarBoton(); cambiar(pausado ? 0 : 1); },
    });
    pintarBoton();
    document.getElementById('hero').append(boton);
    const recientes = await fotosRecientes();
    if (recientes.length) fotos = recientes;
    cambiar(0);
  });

  // Flechas del teclado: cambian la foto, salvo que se esté escribiendo o moviendo por otro control.
  document.addEventListener('keydown', (e) => {
    if (document.activeElement !== document.body) return;
    if (e.key === 'ArrowLeft') cambiar(-1);
    else if (e.key === 'ArrowRight') cambiar(1);
  });
})();
