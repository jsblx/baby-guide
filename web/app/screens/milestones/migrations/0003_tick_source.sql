-- Where the wording came from, so a tick on a milestone that has gone still says it.
ALTER TABLE milestones_tick ADD COLUMN source TEXT;
