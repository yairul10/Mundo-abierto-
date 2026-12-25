-- Experimental. A surviving clan must not silently lose another player's
-- pending invitation while the inviter's account is being deleted.
-- A clan with no remaining members is still removed as agreed.
CREATE TRIGGER IF NOT EXISTS privacy_clan_invitation_guard BEFORE INSERT ON privacy_clan_removals
WHEN EXISTS(SELECT 1 FROM clan_members m WHERE m.realm=NEW.realm AND m.clan_id=NEW.clan_id AND m.account_id<>NEW.account_id)
 AND EXISTS(SELECT 1 FROM clan_invitations i WHERE i.realm=NEW.realm AND i.clan_id=NEW.clan_id AND i.invited_by=NEW.account_id AND i.account_id<>NEW.account_id)
BEGIN SELECT RAISE(ABORT,'sent_invitations_require_review'); END;
