// Edición en la propia página para la comisión de redes y los admin:
//   botón ＋ flotante → nueva publicación en el apartado de la página;
//   lápiz ✎ en cada publicación → editar texto y fotos, o borrarla.
// Uso (desde publicaciones.js o galeria.js):
//   const decorar = await iniciarEdicion({ seccion: () => 'tropa', recargar });
//   decorar(nodoDeLaPublicacion, publicacion);   // añade el lápiz si se puede editar
// Para quien no puede editar, decorar devuelve el nodo tal cual (sin lápiz).
// En las páginas sin apartado propio (portada, contacto, fichas…) sesion.js llama a iniciarEdicion.enCualquierPagina():
// el ＋ pide elegir dónde se publica y, al publicar, lleva a esa página (en la portada, la recarga).
// recargar recibe el slug del apartado donde ha quedado la publicación.
const iniciarEdicion = (() => {
  const RAIZ = new URL('../', document.currentScript.src);
  const V = new URL(document.currentScript.src).search; // «?v=…» que pone el servidor: lo heredan los archivos que cargo
  const GRUPOS = { actividades: 'Actividades', documentos: 'Documentos', historia: 'Historia', general: 'General' };
  const TIPOS_IMAGEN = 'image/jpeg,image/png,image/webp,image/avif';

  return async ({ seccion, recargar }) => {
    const yo = await usuarioActual;
    if (!yo || (yo.rol !== 'redes' && yo.rol !== 'admin')) return (nodo) => nodo;

    // Los estilos del editor solo se cargan para quien puede editar.
    document.head.append(el('link', { rel: 'stylesheet', href: new URL('CSS/edicion.css' + V, RAIZ).href }));

    const secciones = await api('/api/secciones');
    const tipoDe = (slug) => secciones.find((s) => s.slug === slug)?.tipo;
    // Actividades (también las de Grupo): solo miembros. Historia, documentos, nudos, códigos: todo el mundo.
    const visibilidadHabitual = (slug) => (tipoDe(slug) === 'pagina' || ['nudos', 'codigos'].includes(slug) ? 'publica' : 'miembros');

    const opcionesSeccion = (elegida) => [
      elegida ? null : el('option', { value: '', selected: true, disabled: true }, 'Elige dónde…'),
      ...Object.entries(GRUPOS).filter(([g]) => secciones.some((s) => s.grupo === g)).map(([g, nombre]) =>
        el('optgroup', { label: nombre }, secciones.filter((s) => s.grupo === g).map((s) =>
          el('option', { value: s.slug, selected: s.slug === elegida },
            s.nombre)))),
    ];

    // ---------- Editor (un único diálogo que se rellena cada vez) ----------
    function abrirEditor(p = null) {
      const nueva = !p;
      const quitar = new Set(); // ids de fotos existentes marcadas para quitar
      const slugInicial = p?.seccion ?? seccion() ?? null;

      const aviso = el('p', { class: 'aviso', hidden: true });
      const fotosNuevas = el('input', { type: 'file', name: 'imagenes', accept: TIPOS_IMAGEN, multiple: true, hidden: true });
      const previa = el('div', { class: 'editor-fotos' });

      // Fotos que ya tiene la publicación: ✕ las marca para quitar (se aplica al guardar).
      const existentes = el('div', { class: 'editor-fotos' }, (p?.imagenes ?? []).map((img) => {
        const fig = el('figure', {},
          el('img', { src: img.url, alt: img.alt }),
          el('button', {
            type: 'button', class: 'editor-quitar', title: 'Quitar esta foto', 'aria-label': 'Quitar esta foto',
            onclick: () => {
              const marcada = quitar.has(img.id) ? (quitar.delete(img.id), false) : (quitar.add(img.id), true);
              fig.classList.toggle('marcada', marcada);
            },
          }, '✕'));
        return fig;
      }));

      fotosNuevas.addEventListener('change', () => {
        previa.replaceChildren(...[...fotosNuevas.files].map((f) => {
          const url = URL.createObjectURL(f);
          return el('figure', { class: 'nueva' },
            el('img', { src: url, alt: '', onload: () => URL.revokeObjectURL(url) }),
            el('input', { name: 'alt', placeholder: 'Descripción (opcional)', maxlength: 300, 'aria-label': `Descripción de ${f.name}` }));
        }));
      });

      const radio = (valor, texto, marcado) =>
        el('label', { class: 'opcion' }, el('input', { type: 'radio', name: 'visibilidad', value: valor, checked: marcado }), texto);
      const vis = p?.visibilidad ?? visibilidadHabitual(slugInicial);

      const selSeccion = el('select', { name: 'seccion', required: true }, opcionesSeccion(slugInicial));
      const form = el('form', { class: 'editor', method: 'dialog' },
        el('header', { class: 'editor-cabecera' },
          el('h2', {}, nueva ? 'Nueva publicación' : 'Editar publicación'),
          el('button', { type: 'button', class: 'editor-cerrar', 'aria-label': 'Cerrar', onclick: () => dialogo.close() }, '✕')),
        el('label', {}, 'Título', el('input', { name: 'titulo', value: p?.titulo ?? '', maxlength: 200, required: true })),
        el('div', { class: 'editor-fila' },
          el('label', {}, 'Dónde se publica', selSeccion),
          el('label', {}, 'Fecha de la actividad', el('input', { name: 'fecha', type: 'date', value: p?.fecha ?? '' }))),
        el('label', {}, 'Texto', el('textarea', { name: 'texto', rows: 6 }, p?.texto ?? '')),
        el('fieldset', {}, el('legend', {}, '¿Quién puede verla?'),
          radio('publica', 'Todo el mundo', vis === 'publica'),
          radio('miembros', 'Solo miembros (con sesión iniciada)', vis === 'miembros')),
        el('div', { class: 'editor-bloque-fotos' },
          el('span', { class: 'etiqueta' }, 'Fotos'),
          existentes, previa,
          el('button', { type: 'button', class: 'boton-secundario', onclick: () => fotosNuevas.click() }, '＋ Añadir fotos'),
          fotosNuevas),
        aviso,
        el('div', { class: 'editor-botones' },
          nueva ? null : el('button', { type: 'button', class: 'boton-peligro', onclick: borrar }, 'Borrar publicación'),
          el('span', { class: 'hueco' }),
          el('button', { type: 'button', class: 'boton-secundario', onclick: () => dialogo.close() }, 'Cancelar'),
          el('button', { type: 'submit', class: 'cta-button' }, nueva ? 'Publicar' : 'Guardar')),
      );

      // Al crear, cambiar de apartado propone su visibilidad habitual.
      if (nueva) {
        selSeccion.addEventListener('change', () => {
          form.querySelector(`input[name=visibilidad][value=${visibilidadHabitual(selSeccion.value)}]`).checked = true;
        });
      }

      async function trabajar(fn) {
        const botones = form.querySelectorAll('.editor-botones button');
        botones.forEach((b) => { b.disabled = true; });
        avisar(aviso, '');
        try {
          await fn();
          dialogo.close();
          await recargar(form.elements.seccion.value);
        } catch (err) {
          avisar(aviso, err.message);
        } finally {
          botones.forEach((b) => { b.disabled = false; });
        }
      }

      form.addEventListener('submit', (e) => {
        e.preventDefault();
        trabajar(async () => {
          if (nueva) {
            await api('/api/publicaciones', { method: 'POST', body: new FormData(form) });
            return;
          }
          const f = form.elements;
          await api(`/api/publicaciones/${p.id}`, {
            method: 'PATCH',
            json: { titulo: f.titulo.value, seccion: f.seccion.value, fecha: f.fecha.value || null, texto: f.texto.value, visibilidad: f.visibilidad.value },
          });
          for (const id of quitar) await api(`/api/imagenes/${id}`, { method: 'DELETE' });
          if (fotosNuevas.files.length) {
            const fd = new FormData();
            [...fotosNuevas.files].forEach((archivo) => fd.append('imagenes', archivo));
            previa.querySelectorAll('input[name=alt]').forEach((i) => fd.append('alt', i.value));
            await api(`/api/publicaciones/${p.id}/imagenes`, { method: 'POST', body: fd });
          }
        });
      });

      function borrar() {
        if (!confirm(`¿Borrar «${p.titulo}» y todas sus fotos? No se puede deshacer.`)) return;
        trabajar(() => api(`/api/publicaciones/${p.id}`, { method: 'DELETE' }));
      }

      dialogo.replaceChildren(form);
      dialogo.showModal();
      if (nueva) form.elements.titulo.focus();
    }

    const dialogo = el('dialog', { class: 'dialogo-editor', 'aria-label': 'Editor de publicaciones' });
    dialogo.addEventListener('click', (e) => { if (e.target === dialogo) dialogo.close(); });
    document.body.append(dialogo);

    // Botón ＋ flotante.
    document.body.append(el('button', {
      class: 'boton-nueva', type: 'button', title: 'Añadir publicación', 'aria-label': 'Añadir publicación',
      onclick: () => abrirEditor(),
    }, '+'));

    // Lápiz en cada publicación.
    return (nodo, p) => {
      nodo.classList.add('editable');
      nodo.append(el('button', {
        class: 'boton-editar', type: 'button', title: 'Editar', 'aria-label': `Editar «${p.titulo}»`,
        onclick: (e) => { e.stopPropagation(); abrirEditor(p); },
      }, '✎'));
      return nodo;
    };
  };
})();

// ＋ en las páginas que no tienen apartado propio.
iniciarEdicion.enCualquierPagina = () => iniciarEdicion({
  seccion: () => null,
  recargar: (slug) => {
    const destino = paginaDeSeccion(slug);
    const enPortada = !!document.getElementById('hero');
    if (destino && !enPortada) location.href = destino;
    else location.reload(); // en la portada: se ve en el carrusel de últimas publicaciones
  },
});
