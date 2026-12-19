-- Recherche plein texte (FTS5, tokeniseur trigram) : recherche de fragments de texte
-- accélérée par un index, insensible à la casse et aux accents. Les tables FTS reprennent
-- le contenu des tables d'origine (external content) et sont tenues à jour par des triggers.
CREATE VIRTUAL TABLE `events_fts` USING fts5(summary, details_json, content='events', content_rowid='rowid', tokenize='trigram remove_diacritics 1');--> statement-breakpoint
CREATE TRIGGER `events_fts_ai` AFTER INSERT ON `events` BEGIN
  INSERT INTO events_fts(rowid, summary, details_json) VALUES (new.rowid, new.summary, new.details_json);
END;--> statement-breakpoint
CREATE TRIGGER `events_fts_ad` AFTER DELETE ON `events` BEGIN
  INSERT INTO events_fts(events_fts, rowid, summary, details_json) VALUES ('delete', old.rowid, old.summary, old.details_json);
END;--> statement-breakpoint
CREATE TRIGGER `events_fts_au` AFTER UPDATE OF summary, details_json ON `events` BEGIN
  INSERT INTO events_fts(events_fts, rowid, summary, details_json) VALUES ('delete', old.rowid, old.summary, old.details_json);
  INSERT INTO events_fts(rowid, summary, details_json) VALUES (new.rowid, new.summary, new.details_json);
END;--> statement-breakpoint
CREATE VIRTUAL TABLE `commands_fts` USING fts5(command, description, content='commands', content_rowid='rowid', tokenize='trigram remove_diacritics 1');--> statement-breakpoint
CREATE TRIGGER `commands_fts_ai` AFTER INSERT ON `commands` BEGIN
  INSERT INTO commands_fts(rowid, command, description) VALUES (new.rowid, new.command, new.description);
END;--> statement-breakpoint
CREATE TRIGGER `commands_fts_ad` AFTER DELETE ON `commands` BEGIN
  INSERT INTO commands_fts(commands_fts, rowid, command, description) VALUES ('delete', old.rowid, old.command, old.description);
END;--> statement-breakpoint
CREATE TRIGGER `commands_fts_au` AFTER UPDATE OF command, description ON `commands` BEGIN
  INSERT INTO commands_fts(commands_fts, rowid, command, description) VALUES ('delete', old.rowid, old.command, old.description);
  INSERT INTO commands_fts(rowid, command, description) VALUES (new.rowid, new.command, new.description);
END;--> statement-breakpoint
CREATE VIRTUAL TABLE `files_fts` USING fts5(path, content='file_activities', content_rowid='rowid', tokenize='trigram remove_diacritics 1');--> statement-breakpoint
CREATE TRIGGER `files_fts_ai` AFTER INSERT ON `file_activities` BEGIN
  INSERT INTO files_fts(rowid, path) VALUES (new.rowid, new.path);
END;--> statement-breakpoint
CREATE TRIGGER `files_fts_ad` AFTER DELETE ON `file_activities` BEGIN
  INSERT INTO files_fts(files_fts, rowid, path) VALUES ('delete', old.rowid, old.path);
END;--> statement-breakpoint
CREATE TRIGGER `files_fts_au` AFTER UPDATE OF path ON `file_activities` BEGIN
  INSERT INTO files_fts(files_fts, rowid, path) VALUES ('delete', old.rowid, old.path);
  INSERT INTO files_fts(rowid, path) VALUES (new.rowid, new.path);
END;--> statement-breakpoint
-- Indexation des données déjà présentes dans une base existante.
INSERT INTO events_fts(events_fts) VALUES ('rebuild');--> statement-breakpoint
INSERT INTO commands_fts(commands_fts) VALUES ('rebuild');--> statement-breakpoint
INSERT INTO files_fts(files_fts) VALUES ('rebuild');
