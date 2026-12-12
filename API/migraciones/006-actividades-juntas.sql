-- Las actividades se publican todas juntas (siempre se suben a la vez): una sola sección «Actividades»
-- en lugar de Castores, Manada, Tropa, Clan y Grupo.
--   · «grupo» (id 5) pasa a ser «actividades».
--   · Castores, Manada, Tropa y Clan siguen existiendo porque son la sección de cada usuario (fichas),
--     pero pasan al grupo nuevo «secciones»: ya no se publica en ellas.
-- SQLite no deja cambiar un CHECK: se rehace la tabla (claves foráneas desactivadas durante la
-- migración y comprobadas antes de confirmar; ver migrar() en bd.mjs).
CREATE TABLE secciones_nueva (
  id      INTEGER PRIMARY KEY,
  slug    TEXT NOT NULL UNIQUE,
  nombre  TEXT NOT NULL,
  orden   INTEGER NOT NULL DEFAULT 0,
  grupo   TEXT NOT NULL DEFAULT 'actividades'
          CHECK (grupo IN ('actividades', 'documentos', 'historia', 'general', 'secciones')),
  tipo    TEXT NOT NULL DEFAULT 'publicaciones' CHECK (tipo IN ('publicaciones', 'pagina'))
);
INSERT INTO secciones_nueva (id, slug, nombre, orden, grupo, tipo)
  SELECT id, slug, nombre, orden, grupo, tipo FROM secciones;
DROP TABLE secciones;
ALTER TABLE secciones_nueva RENAME TO secciones;

-- Lo que hubiera publicado en una sección pasa a Actividades.
UPDATE publicaciones SET seccion_id = (SELECT id FROM secciones WHERE slug = 'grupo')
  WHERE seccion_id IN (SELECT id FROM secciones WHERE slug IN ('castores', 'manada', 'tropa', 'clan'));
UPDATE secciones SET grupo = 'secciones' WHERE slug IN ('castores', 'manada', 'tropa', 'clan');
UPDATE secciones SET slug = 'actividades', nombre = 'Actividades', orden = 0 WHERE slug = 'grupo';
