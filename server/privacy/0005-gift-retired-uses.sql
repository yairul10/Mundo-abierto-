-- Experimental migration. Apply and verify before deploying the matching API.
-- Rows contain only a code and an aggregate count, not a player identifier.
CREATE TABLE IF NOT EXISTS gift_code_retired_uses (
 code TEXT PRIMARY KEY REFERENCES gift_codes(code),
 uses INTEGER NOT NULL CHECK(uses>=0)
);
-- Any deletion retires the use; it must not return to the shared pool.
CREATE TRIGGER IF NOT EXISTS gift_code_claim_retire AFTER DELETE ON gift_code_claims
BEGIN
 INSERT INTO gift_code_retired_uses(code,uses) VALUES(OLD.code,1)
 ON CONFLICT(code) DO UPDATE SET uses=uses+1;
END;
DROP TRIGGER IF EXISTS gift_code_claim_validate;
CREATE TRIGGER gift_code_claim_validate BEFORE INSERT ON gift_code_claims
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM players p WHERE p.id=NEW.player_id AND NOT EXISTS
  (SELECT 1 FROM privacy_account_holds h WHERE h.player_id=p.id)) OR NOT EXISTS (
  SELECT 1 FROM gift_codes g WHERE g.code=NEW.code AND g.active=1
   AND (g.expires_at IS NULL OR NEW.claimed_at<g.expires_at)
   AND (g.max_uses IS NULL OR (SELECT COUNT(*) FROM gift_code_claims c WHERE c.code=g.code)
    + COALESCE((SELECT uses FROM gift_code_retired_uses r WHERE r.code=g.code),0)<g.max_uses)
   AND NEW.rewards=g.rewards
 ) THEN RAISE(ABORT,'gift_unavailable') END;
END;
