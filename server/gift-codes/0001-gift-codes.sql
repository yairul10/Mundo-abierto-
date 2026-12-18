-- Apply only after the redemption and cloud-save integration has been reviewed.
CREATE TABLE IF NOT EXISTS gift_codes (
 code TEXT PRIMARY KEY,
 rewards TEXT NOT NULL CHECK (json_valid(rewards)),
 max_uses INTEGER CHECK (max_uses IS NULL OR max_uses > 0),
 expires_at INTEGER,
 active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
 created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS gift_code_claims (
 code TEXT NOT NULL REFERENCES gift_codes(code),
 player_id TEXT NOT NULL,
 rewards TEXT NOT NULL CHECK (json_valid(rewards)),
 claimed_at INTEGER NOT NULL,
 PRIMARY KEY(code,player_id)
);
CREATE INDEX IF NOT EXISTS gift_code_claims_player ON gift_code_claims(player_id);
-- A claim reserves a place and snapshots the reward in the same transaction.
-- Its existence does not mean that the reward has been applied to a save.
CREATE TRIGGER IF NOT EXISTS gift_code_claim_validate BEFORE INSERT ON gift_code_claims
BEGIN
 SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM gift_codes g WHERE g.code=NEW.code AND g.active=1
   AND (g.expires_at IS NULL OR NEW.claimed_at<g.expires_at)
   AND (g.max_uses IS NULL OR (SELECT COUNT(*) FROM gift_code_claims c WHERE c.code=g.code)<g.max_uses)
   AND NEW.rewards=g.rewards
 ) THEN RAISE(ABORT,'gift_unavailable') END;
END;

-- A fixed window limits attempts per authenticated account; expiration is checked
-- by the UPSERT so there is no read-then-write race between concurrent requests.
CREATE TABLE IF NOT EXISTS gift_code_attempts (
 player_id TEXT PRIMARY KEY, window_start INTEGER NOT NULL, attempts INTEGER NOT NULL
);
