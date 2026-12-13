// Modo claro / oscuro. Se carga en el <head> SIN defer, para poner el tema antes de pintar la página
// (si no, se vería un destello blanco al cargar en modo oscuro).
// Por defecto sigue al sistema; si se pulsa el botón del menú (menu.js), se recuerda la elección.
(() => {
  const CLAVE = 'tema';
  const sistema = matchMedia('(prefers-color-scheme: dark)');
  const guardado = () => { try { return localStorage.getItem(CLAVE); } catch { return null; } };
  const aplicar = (tema) => { document.documentElement.dataset.tema = tema; };

  aplicar(guardado() || (sistema.matches ? 'oscuro' : 'claro'));

  // Si no se ha elegido nada, cambia a la vez que el sistema (p. ej. modo automático al anochecer).
  sistema.addEventListener('change', (e) => { if (!guardado()) aplicar(e.matches ? 'oscuro' : 'claro'); });

  window.temaActual = () => document.documentElement.dataset.tema;
  window.cambiarTema = () => {
    const nuevo = temaActual() === 'oscuro' ? 'claro' : 'oscuro';
    aplicar(nuevo);
    try { localStorage.setItem(CLAVE, nuevo); } catch { /* navegación privada: solo dura esta página */ }
    return nuevo;
  };
})();
