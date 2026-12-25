-- Visitas por página y día. Solo el número: no se guarda nada de quien visita.
CREATE TABLE visitas (
  dia     TEXT NOT NULL,               -- AAAA-MM-DD
  pagina  TEXT NOT NULL,               -- p. ej. Pages/Contacto.html
  n       INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (dia, pagina)
) WITHOUT ROWID;
