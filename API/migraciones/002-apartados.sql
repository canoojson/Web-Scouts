-- Las publicaciones ya no son solo de actividades: cada "sección" pasa a ser un apartado de la web.
--   grupo: en qué menú está (actividades, documentos, historia) o general (todo el grupo).
--   tipo:  publicaciones → lista de entradas, la más nueva primero (actividades, nudos, códigos).
--          pagina        → bloques de contenido de la página, en el orden en que se añaden
--                          (seguro, inscripción, mochila, historia).

ALTER TABLE secciones ADD COLUMN grupo TEXT NOT NULL DEFAULT 'actividades'
  CHECK (grupo IN ('actividades', 'documentos', 'historia', 'general'));
ALTER TABLE secciones ADD COLUMN tipo TEXT NOT NULL DEFAULT 'publicaciones'
  CHECK (tipo IN ('publicaciones', 'pagina'));

UPDATE secciones SET grupo = 'general', orden = 100 WHERE slug = 'grupo';

INSERT INTO secciones (slug, nombre, orden, grupo, tipo) VALUES
  ('inscripcion',        'Inscripción',              10, 'documentos', 'pagina'),
  ('seguro',             'Seguro',                   11, 'documentos', 'pagina'),
  ('mochila',            'Cómo preparar tu mochila', 12, 'documentos', 'pagina'),
  ('nudos',              'Nudos',                    13, 'documentos', 'publicaciones'),
  ('codigos',            'Códigos',                  14, 'documentos', 'publicaciones'),
  ('historia-grupo',     'Historia del grupo',       20, 'historia',   'pagina'),
  ('escultismo',         'Escultismo',               21, 'historia',   'pagina'),
  ('historia-secciones', 'Las secciones',            22, 'historia',   'pagina');
