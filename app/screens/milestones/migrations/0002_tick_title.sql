-- The milestone's title as it was ticked, so a tick can still be shown when its
-- source rewords it (which gives it a new id). NULL for an older tick until the
-- app next sees that id in the content.
ALTER TABLE milestones_tick ADD COLUMN title TEXT;
