-- The one baby profile. The CHECK keeps it to a single row.
CREATE TABLE profile (
    id         INTEGER PRIMARY KEY CHECK (id = 1),
    name       TEXT NOT NULL DEFAULT '',
    birth_date TEXT,
    due_date   TEXT
);
