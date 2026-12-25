-- Experimental, isolated tests only. This is one step, not account deletion.
-- Never deploy or expose it until sessions, shared records, identity and all
-- other stores are covered by a verified end-to-end process.
CREATE TABLE IF NOT EXISTS privacy_private_data_commands (
 account_id TEXT PRIMARY KEY,
 request_id TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS privacy_private_data_check BEFORE INSERT ON privacy_private_data_commands
BEGIN
 SELECT CASE WHEN NOT EXISTS(
  SELECT 1 FROM players p JOIN privacy_account_holds h ON h.player_id=p.id
  JOIN privacy_deletion_requests r ON r.player_id=p.id
  WHERE p.id=NEW.account_id AND r.request_id=NEW.request_id AND r.status='pending'
 ) THEN RAISE(ABORT,'request_or_hold_missing') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM clan_members WHERE account_id=NEW.account_id)
  OR EXISTS(SELECT 1 FROM clan_chat_messages WHERE author=NEW.account_id)
  OR EXISTS(SELECT 1 FROM clan_mission_events WHERE account_id=NEW.account_id)
  THEN RAISE(ABORT,'clan_cleanup_incomplete') END;
 -- Shared invitations, actions and receipts need a separate policy that does
 -- not silently invalidate other players' data or retain identity by accident.
 SELECT CASE WHEN EXISTS(SELECT 1 FROM clan_requests WHERE account_id=NEW.account_id)
  OR EXISTS(SELECT 1 FROM clan_invitations WHERE account_id=NEW.account_id OR invited_by=NEW.account_id)
  OR EXISTS(SELECT 1 FROM clan_admin_actions WHERE actor_id=NEW.account_id OR target_id=NEW.account_id)
  OR EXISTS(SELECT 1 FROM clan_creation_payments WHERE account_id=NEW.account_id)
  OR EXISTS(SELECT 1 FROM clan_creation_receipts WHERE account_id=NEW.account_id)
  THEN RAISE(ABORT,'shared_clan_data_requires_review') END;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='gift_code_claim_retire')
  THEN RAISE(ABORT,'gift_retirement_missing') END;
END;
CREATE TRIGGER IF NOT EXISTS privacy_private_data_apply AFTER INSERT ON privacy_private_data_commands
BEGIN
 -- The gift trigger retires each use instead of making a shared code reusable.
 DELETE FROM gift_code_claims WHERE player_id=NEW.account_id;
 DELETE FROM gift_code_attempts WHERE player_id=NEW.account_id;
 DELETE FROM auto_pro_usage WHERE player_id=NEW.account_id;
 DELETE FROM auto_pro_balances WHERE player_id=NEW.account_id;
 DELETE FROM account_ship_grants WHERE player_id=NEW.account_id;
 DELETE FROM player_backup_tests WHERE player_id=NEW.account_id;
 DELETE FROM player_light_backup_tests WHERE player_id=NEW.account_id;
 DELETE FROM level_history WHERE player_id=NEW.account_id;
 DELETE FROM save_audit WHERE player_id=NEW.account_id;
 DELETE FROM player_saves WHERE player_id=NEW.account_id;
 DELETE FROM privacy_private_data_commands WHERE account_id=NEW.account_id;
END;
