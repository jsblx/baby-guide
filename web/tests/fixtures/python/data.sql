BEGIN TRANSACTION;
CREATE TABLE memories_entry (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    title        TEXT NOT NULL,
    happened_on  TEXT NOT NULL,            -- YYYY-MM-DD
    note         TEXT NOT NULL DEFAULT '',
    milestone_id TEXT                      -- id of a content milestone, or NULL
);
INSERT INTO "memories_entry" VALUES(1,'Made-up first','2026-12-01','Two
lines',NULL);
CREATE TABLE milestones_tick (
    milestone_id TEXT NOT NULL PRIMARY KEY,
    ticked_on    TEXT NOT NULL
, title TEXT, source TEXT);
INSERT INTO "milestones_tick" VALUES('sample-milestone-movement','2026-12-02','Kept',NULL);
CREATE TABLE profile (
    id         INTEGER PRIMARY KEY CHECK (id = 1),
    name       TEXT NOT NULL DEFAULT '',
    birth_date TEXT,
    due_date   TEXT
);
INSERT INTO "profile" VALUES(1,'Example Zoë','2026-09-28','2026-10-01');
CREATE TABLE schema_migrations ( feature TEXT NOT NULL, number INTEGER NOT NULL, name TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY (feature, number));
INSERT INTO "schema_migrations" VALUES('core',1,'0001_profile.sql','2026-12-28 20:22:22');
INSERT INTO "schema_migrations" VALUES('milestones',1,'0001_tick.sql','2026-12-28 20:22:22');
INSERT INTO "schema_migrations" VALUES('milestones',2,'0002_tick_title.sql','2026-12-28 20:22:22');
INSERT INTO "schema_migrations" VALUES('milestones',3,'0003_tick_source.sql','2026-12-28 20:22:22');
INSERT INTO "schema_migrations" VALUES('memories',1,'0001_entry.sql','2026-12-28 20:22:22');
DELETE FROM "sqlite_sequence";
INSERT INTO "sqlite_sequence" VALUES('memories_entry',1);
COMMIT;
