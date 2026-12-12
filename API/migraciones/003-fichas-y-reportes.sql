-- Sección de cada usuario, cambio de contraseña obligatorio, fichas de actividad y reportes de errores.

-- Sección a la que pertenece el usuario (castores, manada, tropa o clan). NULL = sin sección.
-- Ve las fichas de su sección; cuando se reorganicen las secciones basta con cambiarla aquí.
ALTER TABLE usuarios ADD COLUMN seccion_id INTEGER REFERENCES secciones(id) ON DELETE SET NULL;
-- 1 = al entrar tiene que cambiar la contraseña (cuentas creadas con una contraseña que conoce otra persona).
ALTER TABLE usuarios ADD COLUMN debe_cambiar_clave INTEGER NOT NULL DEFAULT 0 CHECK (debe_cambiar_clave IN (0, 1));

-- Documentos de fichas (introducción, objetivos y una o varias fichas).
-- Cualquiera puede crearlos, también sin cuenta; nadie ve los de otros salvo:
--   · quien tiene sesión ve los que ha creado y los de su sección;
--   · los admin ven todos.
-- Quien lo crea sin cuenta solo puede seguir editándolo con el token que recibe al crearlo (aquí, su SHA-256).
CREATE TABLE fichas (
  id            INTEGER PRIMARY KEY,
  titulo        TEXT NOT NULL DEFAULT '' CHECK (length(titulo) <= 200),
  datos         TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(datos)),  -- el documento tal cual lo usa Pages/Fichas/app.js
  secciones     TEXT NOT NULL DEFAULT ',',  -- slugs de las secciones de sus fichas, p. ej. ",manada,tropa,"
  autor_id      INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  autor_nombre  TEXT NOT NULL DEFAULT '' CHECK (length(autor_nombre) <= 100),  -- nombre que pone quien no tiene cuenta
  hash_token    TEXT,                       -- solo en las creadas sin cuenta
  editado_por   INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  creado_en     TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  editado_en    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);
CREATE INDEX fichas_editado ON fichas(editado_en DESC);
CREATE INDEX fichas_autor ON fichas(autor_id);

-- Reportes de errores enviados desde el botón que hay en todas las páginas.
-- No se muestran en la web: los recogerá la herramienta Kanban.
-- usuario_id es NULL si quien reporta no tiene sesión.
CREATE TABLE reportes (
  id           INTEGER PRIMARY KEY,
  usuario_id   INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  pagina       TEXT NOT NULL CHECK (length(pagina) <= 500),
  descripcion  TEXT NOT NULL CHECK (length(descripcion) BETWEEN 1 AND 4000),
  contacto     TEXT NOT NULL DEFAULT '' CHECK (length(contacto) <= 200),
  contexto     TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(contexto)),  -- navegador, pantalla, errores JS…
  estado       TEXT NOT NULL DEFAULT 'nuevo' CHECK (estado IN ('nuevo', 'en_kanban')),
  creado_en    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX reportes_estado ON reportes(estado, id);
