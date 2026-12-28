-- One row per memory. AUTOINCREMENT: the id of a deleted memory is never given
-- to a new one, so an old "delete" page cannot remove the wrong memory.
CREATE TABLE memories_entry (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    title        TEXT NOT NULL,
    happened_on  TEXT NOT NULL,            -- YYYY-MM-DD
    note         TEXT NOT NULL DEFAULT '',
    milestone_id TEXT                      -- id of a content milestone, or NULL
);
