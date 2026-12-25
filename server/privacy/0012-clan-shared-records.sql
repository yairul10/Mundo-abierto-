-- Experimental isolated-test step. Account identity may remain indirectly
-- inferable from shared content; this does not certify account deletion.
CREATE TABLE IF NOT EXISTS privacy_clan_shared_commands(account_id TEXT PRIMARY KEY,request_id TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS privacy_clan_shared_check BEFORE INSERT ON privacy_clan_shared_commands
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM players p JOIN privacy_account_holds h ON h.player_id=p.id
  JOIN privacy_deletion_requests r ON r.player_id=p.id WHERE p.id=NEW.account_id AND r.request_id=NEW.request_id AND r.status='pending')
  THEN RAISE(ABORT,'request_or_hold_missing') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM clan_members WHERE account_id=NEW.account_id)
  THEN RAISE(ABORT,'membership_remaining') END;
 -- Historical identifiers or inconsistent receipts must be inspected, not
 -- silently preserved in a form that could identify an account.
 SELECT CASE WHEN EXISTS(SELECT 1 FROM (
  SELECT operation_id FROM clan_admin_actions WHERE actor_id=NEW.account_id OR target_id=NEW.account_id
  UNION ALL SELECT operation_id FROM clan_creation_payments WHERE account_id=NEW.account_id
  UNION ALL SELECT operation_id FROM clan_creation_receipts WHERE account_id=NEW.account_id
 ) x WHERE length(x.operation_id)<>36 OR substr(x.operation_id,9,1)<>'-' OR substr(x.operation_id,14,1)<>'-' OR
  substr(x.operation_id,19,1)<>'-' OR substr(x.operation_id,24,1)<>'-' OR
  length(replace(x.operation_id,'-',''))<>32 OR replace(x.operation_id,'-','') GLOB '*[^0-9a-fA-F]*' OR
  EXISTS(SELECT 1 FROM players p WHERE lower(p.id)=lower(x.operation_id)))
  THEN RAISE(ABORT,'shared_identifier_requires_review') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM clan_creation_receipts r LEFT JOIN clan_creation_payments p ON p.realm=r.realm AND p.operation_id=r.operation_id
  WHERE (r.account_id=NEW.account_id OR p.account_id=NEW.account_id) AND (p.operation_id IS NULL OR p.account_id<>r.account_id))
  OR EXISTS(SELECT 1 FROM clan_creation_payments p LEFT JOIN clan_creation_receipts r ON r.realm=p.realm AND r.operation_id=p.operation_id
  WHERE (r.account_id=NEW.account_id OR p.account_id=NEW.account_id) AND (r.operation_id IS NULL OR p.account_id<>r.account_id))
  THEN RAISE(ABORT,'clan_receipt_requires_review') END;
END;
CREATE TRIGGER IF NOT EXISTS privacy_clan_shared_apply AFTER INSERT ON privacy_clan_shared_commands
BEGIN
 UPDATE clan_admin_actions SET actor_id=CASE WHEN actor_id=NEW.account_id THEN 'deleted-account' ELSE actor_id END,
  target_id=CASE WHEN target_id=NEW.account_id THEN 'deleted-account' ELSE target_id END
  WHERE actor_id=NEW.account_id OR target_id=NEW.account_id;
 UPDATE clan_creation_payments SET account_id='deleted-account' WHERE account_id=NEW.account_id;
 UPDATE clan_creation_receipts SET account_id='deleted-account' WHERE account_id=NEW.account_id;
 DELETE FROM privacy_clan_shared_commands WHERE account_id=NEW.account_id;
END;
