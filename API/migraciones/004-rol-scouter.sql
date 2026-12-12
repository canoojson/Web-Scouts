-- El rol «cliente» pasa a llamarse «scouter».
-- SQLite no deja cambiar un CHECK: se rehace la tabla (las migraciones corren con las claves foráneas
-- desactivadas y se comprueba la integridad antes de confirmar; ver migrar() en bd.mjs).
--   scouter → ve publicaciones (también las solo para miembros) y las fichas de su sección. No publica.
--   redes   → además crea, edita y borra publicaciones.
--   admin   → todo, incluida la gestión de usuarios.
CREATE TABLE usuarios_nueva (
  id                 INTEGER PRIMARY KEY,
  email              TEXT NOT NULL UNIQUE COLLATE NOCASE,
  nombre             TEXT NOT NULL,
  hash_clave         TEXT NOT NULL,             -- scrypt: "scrypt$N$r$p$sal$hash" (base64)
  rol                TEXT NOT NULL DEFAULT 'scouter'
                     CHECK (rol IN ('scouter', 'redes', 'admin')),
  activo             INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
  creado_en          TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  ultimo_acceso      TEXT,
  seccion_id         INTEGER REFERENCES secciones(id) ON DELETE SET NULL,
  debe_cambiar_clave INTEGER NOT NULL DEFAULT 0 CHECK (debe_cambiar_clave IN (0, 1))
);
INSERT INTO usuarios_nueva (id, email, nombre, hash_clave, rol, activo, creado_en, ultimo_acceso, seccion_id, debe_cambiar_clave)
  SELECT id, email, nombre, hash_clave, CASE rol WHEN 'cliente' THEN 'scouter' ELSE rol END,
         activo, creado_en, ultimo_acceso, seccion_id, debe_cambiar_clave
  FROM usuarios;
DROP TABLE usuarios;
ALTER TABLE usuarios_nueva RENAME TO usuarios;
