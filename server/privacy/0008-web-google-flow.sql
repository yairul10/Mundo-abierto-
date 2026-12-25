-- Experimental. No public route is enabled by this migration.
CREATE TABLE IF NOT EXISTS privacy_web_google_flows (
 state_hash TEXT PRIMARY KEY,
 browser_hash TEXT NOT NULL,
 verifier TEXT NOT NULL,
 expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS privacy_web_google_flow_expiry ON privacy_web_google_flows(expires_at);
