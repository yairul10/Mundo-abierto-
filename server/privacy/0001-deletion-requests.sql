-- A request identifies the signed-in game account; it does not delete data.
CREATE TABLE IF NOT EXISTS privacy_deletion_requests (
 player_id TEXT PRIMARY KEY,
 request_id TEXT NOT NULL UNIQUE,
 requested_at INTEGER NOT NULL,
 status TEXT NOT NULL CHECK(status IN ('pending','completed'))
);
