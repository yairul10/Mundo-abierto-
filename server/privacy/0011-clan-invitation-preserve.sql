-- Experimental and isolated-test only. Run before removing membership; never
-- expose while the complete deletion workflow remains unverified.
CREATE TABLE IF NOT EXISTS privacy_clan_invitation_commands(account_id TEXT PRIMARY KEY,request_id TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS privacy_clan_invitation_prepare_check BEFORE INSERT ON privacy_clan_invitation_commands
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM players p JOIN privacy_account_holds h ON h.player_id=p.id
  JOIN privacy_deletion_requests r ON r.player_id=p.id WHERE p.id=NEW.account_id AND r.request_id=NEW.request_id AND r.status='pending')
  THEN RAISE(ABORT,'request_or_hold_missing') END;
 -- Do not revive an invitation whose sender was already removed or demoted.
 SELECT CASE WHEN EXISTS(SELECT 1 FROM clan_invitations i WHERE i.invited_by=NEW.account_id AND i.account_id<>NEW.account_id
  AND EXISTS(SELECT 1 FROM clan_members other WHERE other.realm=i.realm AND other.clan_id=i.clan_id AND other.account_id<>NEW.account_id)
  AND NOT EXISTS(SELECT 1 FROM clan_members author WHERE author.realm=i.realm AND author.clan_id=i.clan_id AND author.account_id=NEW.account_id AND author.role IN ('leader','officer')))
  THEN RAISE(ABORT,'invitation_requires_review') END;
END;
CREATE TRIGGER IF NOT EXISTS privacy_clan_invitation_prepare_apply AFTER INSERT ON privacy_clan_invitation_commands
BEGIN
 DELETE FROM clan_requests WHERE account_id=NEW.account_id;
 DELETE FROM clan_invitations WHERE account_id=NEW.account_id;
 UPDATE clan_invitations SET invited_by='deleted-account'
  WHERE invited_by=NEW.account_id AND account_id<>NEW.account_id
   AND EXISTS(SELECT 1 FROM clan_members author WHERE author.realm=clan_invitations.realm AND author.clan_id=clan_invitations.clan_id AND author.account_id=NEW.account_id AND author.role IN ('leader','officer'))
   AND EXISTS(SELECT 1 FROM clan_members other WHERE other.realm=clan_invitations.realm AND other.clan_id=clan_invitations.clan_id AND other.account_id<>NEW.account_id);
 DELETE FROM privacy_clan_invitation_commands WHERE account_id=NEW.account_id;
END;
