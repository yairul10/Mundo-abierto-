-- Staging-only: support manually pauses access while a deletion is processed.
-- Keep the hold until sessions and all data stores have been handled.
CREATE TABLE IF NOT EXISTS privacy_account_holds (
 player_id TEXT PRIMARY KEY,
 created_at INTEGER NOT NULL
);
