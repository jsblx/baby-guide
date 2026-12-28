-- The photos of a memory, kept in the database so that a memory is saved or deleted as a whole.
-- The Python app does not show them; when it deletes a memory, its photos go too.
-- AUTOINCREMENT: the address of a deleted photo never leads to another one.
CREATE TABLE memories_photo (
    id       INTEGER PRIMARY KEY AUTOINCREMENT,
    entry_id INTEGER NOT NULL REFERENCES memories_entry(id) ON DELETE CASCADE,
    type     TEXT NOT NULL,                -- image/jpeg, image/png or image/webp
    data     BLOB NOT NULL
);
CREATE INDEX memories_photo_entry ON memories_photo (entry_id);
