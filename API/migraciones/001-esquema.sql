-- Base de datos de Web-Scouts (SQLite).
-- Roles (ver Docs/README.md):
--   cliente  → ve publicaciones (también las solo para miembros). No sube, edita ni borra.
--   redes    → comisión de redes sociales: sube, edita y borra publicaciones de cualquier sección.
--   admin    → lo mismo que redes y, además, gestiona los usuarios.

PRAGMA foreign_keys = ON;

CREATE TABLE secciones (
  id      INTEGER PRIMARY KEY,
  slug    TEXT NOT NULL UNIQUE,          -- castores, manada, tropa, clan, grupo
  nombre  TEXT NOT NULL,
  orden   INTEGER NOT NULL DEFAULT 0
);

INSERT INTO secciones (slug, nombre, orden) VALUES
  ('castores', 'Castores', 1),
  ('manada',   'Manada',   2),
  ('tropa',    'Tropa',    3),
  ('clan',     'Clan',     4),
  ('grupo',    'Grupo',    5);  -- publicaciones de todo el grupo

CREATE TABLE usuarios (
  id           INTEGER PRIMARY KEY,
  email        TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nombre       TEXT NOT NULL,
  hash_clave   TEXT NOT NULL,             -- scrypt: "scrypt$N$r$p$sal$hash" (base64)
  rol          TEXT NOT NULL DEFAULT 'cliente'
               CHECK (rol IN ('cliente', 'redes', 'admin')),
  activo       INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  creado_en    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ultimo_acceso TEXT
);

-- Sesiones: en la cookie va el token; aquí solo su SHA-256.
CREATE TABLE sesiones (
  hash_token  TEXT PRIMARY KEY,
  usuario_id  INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  creada_en   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  expira_en   TEXT NOT NULL
);
CREATE INDEX sesiones_usuario ON sesiones(usuario_id);

CREATE TABLE publicaciones (
  id           INTEGER PRIMARY KEY,
  seccion_id   INTEGER NOT NULL REFERENCES secciones(id),
  autor_id     INTEGER REFERENCES usuarios(id) ON DELETE SET NULL,
  titulo       TEXT NOT NULL CHECK (length(titulo) BETWEEN 1 AND 200),
  texto        TEXT NOT NULL DEFAULT '',
  -- publica: la ve cualquiera (galería abierta); miembros: solo con sesión iniciada.
  visibilidad  TEXT NOT NULL DEFAULT 'miembros' CHECK (visibilidad IN ('publica', 'miembros')),
  fecha        TEXT,                      -- fecha de la actividad (AAAA-MM-DD), opcional
  creado_en    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  editado_en   TEXT
);
CREATE INDEX publicaciones_seccion ON publicaciones(seccion_id, creado_en DESC);

CREATE TABLE imagenes (
  id              INTEGER PRIMARY KEY,
  publicacion_id  INTEGER NOT NULL REFERENCES publicaciones(id) ON DELETE CASCADE,
  archivo         TEXT NOT NULL UNIQUE,   -- nombre aleatorio en datos/imagenes/
  tipo_mime       TEXT NOT NULL,
  bytes           INTEGER NOT NULL,
  texto_alt       TEXT NOT NULL DEFAULT '',
  orden           INTEGER NOT NULL DEFAULT 0,
  creado_en       TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX imagenes_publicacion ON imagenes(publicacion_id, orden);
