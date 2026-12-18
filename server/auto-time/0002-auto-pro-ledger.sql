-- Server-side accounting for Auto Pro. Apply only with the code that consumes it.
CREATE TABLE IF NOT EXISTS auto_pro_balances (
 player_id TEXT PRIMARY KEY,
 granted_seconds INTEGER NOT NULL DEFAULT 0 CHECK(granted_seconds>=0),
 used_seconds INTEGER NOT NULL DEFAULT 0 CHECK(used_seconds>=0 AND used_seconds<=granted_seconds)
);
CREATE TABLE IF NOT EXISTS auto_pro_usage (
 operation_id TEXT PRIMARY KEY,
 player_id TEXT NOT NULL,
 seconds INTEGER NOT NULL CHECK(seconds BETWEEN 1 AND 30),
 created_at INTEGER NOT NULL
);
-- A new claim creates the credit once, in the same transaction as the claim.
CREATE TRIGGER IF NOT EXISTS auto_pro_credit_after_claim AFTER INSERT ON gift_code_claims
WHEN COALESCE(json_extract(NEW.rewards,'$.autoTime.autoPro'),0)>0
BEGIN
 INSERT INTO auto_pro_balances(player_id,granted_seconds,used_seconds)
 VALUES(NEW.player_id,CAST(json_extract(NEW.rewards,'$.autoTime.autoPro') AS INTEGER),0)
 ON CONFLICT(player_id) DO UPDATE SET granted_seconds=granted_seconds+excluded.granted_seconds;
END;
CREATE TRIGGER IF NOT EXISTS auto_pro_usage_validate BEFORE INSERT ON auto_pro_usage
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM auto_pro_balances WHERE player_id=NEW.player_id AND granted_seconds-used_seconds>=NEW.seconds)
 THEN RAISE(ABORT,'auto_pro_insufficient') END;
END;
CREATE TRIGGER IF NOT EXISTS auto_pro_usage_debit AFTER INSERT ON auto_pro_usage
BEGIN
 UPDATE auto_pro_balances SET used_seconds=used_seconds+NEW.seconds WHERE player_id=NEW.player_id;
END;
