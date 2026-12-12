-- 1) «Grupo» pasa a ser una sección más de Actividades (tiene su página: Pages/Actividades/A_Grupo.html).
UPDATE secciones SET grupo = 'actividades', orden = 5 WHERE slug = 'grupo';

-- 2) Enlaces para restablecer la contraseña olvidada (se envían por correo desde noreply@).
-- Del token solo se guarda su SHA-256; caduca en 1 hora y sirve una sola vez.
CREATE TABLE restablecimientos (
  id          INTEGER PRIMARY KEY,
  usuario_id  INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE,
  hash_token  TEXT NOT NULL UNIQUE,
  caduca_en   TEXT NOT NULL,
  usado_en    TEXT,
  creado_en   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);
CREATE INDEX restablecimientos_usuario ON restablecimientos(usuario_id, creado_en);
