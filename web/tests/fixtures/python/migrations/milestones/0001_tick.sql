-- One row per ticked milestone; unticking removes it. The id is the content
-- file's id. A row stays even if that item is missing from the content.
CREATE TABLE milestones_tick (
    milestone_id TEXT NOT NULL PRIMARY KEY,
    ticked_on    TEXT NOT NULL
);
