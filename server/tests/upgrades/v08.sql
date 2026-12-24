CREATE TABLE entertainment_title (id INTEGER PRIMARY KEY, slug VARCHAR NOT NULL UNIQUE, name VARCHAR NOT NULL, kind VARCHAR NOT NULL, creator VARCHAR, recommended_by VARCHAR, status VARCHAR NOT NULL, started_on DATE, finished_on DATE, progress VARCHAR, note VARCHAR, image_url VARCHAR, image_bytes BLOB, image_media_type VARCHAR, archived_at DATETIME, created_at DATETIME NOT NULL);
INSERT INTO "entertainment_title" VALUES(1,'dune','Dune','BOOK',NULL,NULL,'QUEUED',NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,'2026-08-01 12:00:00');
CREATE TABLE schema_version (id INTEGER PRIMARY KEY, version INTEGER);
INSERT INTO "schema_version" VALUES(1,8);
