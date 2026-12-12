// Formulario de contacto: primero se elige el motivo y luego aparecen sus campos.
// Los motivos y campos los da la API (GET /api/contacto/formulario, definidos en API/contacto.mjs).
// Se puede llegar con un motivo ya elegido: Contacto.html?motivo=inscribir
document.addEventListener('DOMContentLoaded', async () => {
  const form = document.getElementById('form-contacto');
  const motivos = document.getElementById('motivos');
  const campos = document.getElementById('campos');
  const final = document.getElementById('final');
  const aviso = document.getElementById('aviso');
  const gracias = document.getElementById('gracias');

  let formulario;
  try {
    formulario = await api('/api/contacto/formulario');
  } catch {
    motivos.replaceChildren(el('p', { class: 'aviso aviso-error' },
      'No se puede cargar el formulario ahora mismo. Escríbenos a ', el('a', { href: 'mailto:scouts@impeesa243.org' }, 'scouts@impeesa243.org'), '.'));
    return;
  }

  // ---------- Motivos ----------
  motivos.replaceChildren(
    el('legend', { class: 'solo-lectores' }, 'Motivo del contacto'),
    ...Object.entries(formulario).map(([id, m]) =>
      el('label', { class: 'motivo' },
        el('input', { type: 'radio', name: 'motivo', value: id, required: true, onchange: () => {
          mostrar(id);
          // En pantallas pequeñas los campos quedan debajo de las tarjetas: se baja hasta ellos.
          if (campos.getBoundingClientRect().top > innerHeight * 0.6) campos.scrollIntoView({ behavior: 'smooth', block: 'start' });
        } }),
        el('span', { class: 'motivo-titulo' }, m.titulo),
        el('span', { class: 'motivo-descripcion' }, m.descripcion))));

  // ---------- Campos del motivo elegido ----------
  const hoy = new Date().toISOString().slice(0, 10);
  function campo(c) {
    const id = `c-${c.id}`;
    const etiqueta = el('span', { class: 'etiqueta-campo' }, c.etiqueta, c.obligatorio ? null : el('small', {}, ' (opcional)'));
    const ayuda = c.ayuda ? el('small', { class: 'ayuda-campo', id: `${id}-ayuda` }, c.ayuda) : null;
    const comunes = { id, name: c.id, required: c.obligatorio || null, 'aria-describedby': ayuda ? `${id}-ayuda` : null };

    if (c.tipo === 'si-no' || c.tipo === 'varias') {
      const tipo = c.tipo === 'si-no' ? 'radio' : 'checkbox';
      const opciones = c.tipo === 'si-no' ? [['si', 'Sí'], ['no', 'No']] : c.opciones.map((o) => [o, o]);
      return el('fieldset', { class: 'form-group grupo-opciones' },
        el('legend', {}, etiqueta),
        el('div', { class: 'opciones' }, opciones.map(([valor, texto]) =>
          el('label', { class: 'opcion' }, el('input', { type: tipo, name: c.id, value: valor, required: tipo === 'radio' && c.obligatorio }), texto))),
        ayuda);
    }
    const control = c.tipo === 'area'
      ? el('textarea', { ...comunes, rows: 5, maxlength: c.max })
      : el('input', {
        ...comunes, type: { fecha: 'date', email: 'email', tel: 'tel' }[c.tipo] ?? 'text',
        maxlength: c.max, autocomplete: c.autocompletar, max: c.tipo === 'fecha' ? hoy : null,
        inputmode: c.tipo === 'tel' ? 'tel' : null,
      });
    return el('div', { class: 'form-group' }, el('label', { for: id }, etiqueta), control, ayuda);
  }

  let elegido = null;
  function mostrar(id) {
    // Lo ya escrito en campos con el mismo nombre (nombre, email, teléfono…) se conserva al cambiar de motivo.
    const antes = Object.fromEntries([...campos.querySelectorAll('input:not([type=radio]):not([type=checkbox]), textarea')].map((i) => [i.name, i.value]));
    elegido = id;
    campos.replaceChildren(el('h3', {}, formulario[id].titulo), ...formulario[id].campos.map(campo));
    for (const [nombre, valor] of Object.entries(antes)) if (form.elements[nombre] && 'value' in form.elements[nombre]) form.elements[nombre].value = valor;
    campos.hidden = false;
    final.hidden = false;
    avisar(aviso, '');
  }

  const inicial = new URLSearchParams(location.search).get('motivo');
  if (formulario[inicial]) {
    form.querySelector(`input[name=motivo][value=${inicial}]`).checked = true;
    mostrar(inicial);
  }

  // ---------- Envío ----------
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!elegido) return avisar(aviso, 'Elige primero el motivo del contacto.');
    if (!form.reportValidity()) return;
    const datos = { motivo: elegido, acepto: form.elements.acepto.checked, web: form.elements.web.value };
    for (const c of formulario[elegido].campos) {
      if (c.tipo === 'varias') datos[c.id] = [...form.querySelectorAll(`input[name="${c.id}"]:checked`)].map((i) => i.value);
      else if (c.tipo === 'si-no') datos[c.id] = form.querySelector(`input[name="${c.id}"]:checked`)?.value ?? '';
      else datos[c.id] = form.elements[c.id].value;
    }
    const varias = formulario[elegido].campos.find((c) => c.tipo === 'varias' && c.obligatorio && !datos[c.id].length);
    if (varias) return avisar(aviso, `Marca al menos una opción en «${varias.etiqueta}».`);

    const boton = form.querySelector('button[type=submit]');
    boton.disabled = true;
    boton.textContent = 'Enviando…';
    try {
      await api('/api/contacto', { method: 'POST', json: datos });
      form.hidden = true;
      form.parentElement.querySelector('h2').hidden = true;
      gracias.hidden = false;
      gracias.focus();
    } catch (err) {
      avisar(aviso, err.estado ? err.message : 'No se puede conectar con el servidor. Inténtalo más tarde o escríbenos a scouts@impeesa243.org.');
      boton.disabled = false;
      boton.textContent = 'Enviar mensaje';
    }
  });
});
