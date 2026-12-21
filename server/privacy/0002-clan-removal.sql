-- Prototype: an administrator-triggered membership step, not account deletion.
-- The transient command is consumed inside the same SQLite statement.
CREATE TABLE IF NOT EXISTS privacy_clan_removals (
 realm TEXT NOT NULL CHECK(realm IN ('normal','test')),
 clan_id TEXT NOT NULL,
 account_id TEXT NOT NULL,
 expected_role TEXT NOT NULL CHECK(expected_role IN ('leader','officer','member')),
 PRIMARY KEY(realm,account_id)
);
CREATE TRIGGER IF NOT EXISTS privacy_clan_removal_check BEFORE INSERT ON privacy_clan_removals
BEGIN
 SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM clan_members WHERE realm=NEW.realm AND clan_id=NEW.clan_id AND account_id=NEW.account_id AND role=NEW.expected_role)
  THEN RAISE(ABORT,'membership_changed') END;
 SELECT CASE WHEN (SELECT COUNT(*) FROM clan_members WHERE realm=NEW.realm AND clan_id=NEW.clan_id AND role='leader')<>1
  THEN RAISE(ABORT,'invalid_leadership') END;
END;
CREATE TRIGGER IF NOT EXISTS privacy_clan_removal_apply AFTER INSERT ON privacy_clan_removals
BEGIN
 DELETE FROM clan_members WHERE realm=NEW.realm AND clan_id=NEW.clan_id AND account_id=NEW.account_id;
 UPDATE clan_members SET role='leader' WHERE NEW.expected_role='leader' AND rowid=(
  SELECT rowid FROM clan_members WHERE realm=NEW.realm AND clan_id=NEW.clan_id
  ORDER BY CASE WHEN role='officer' THEN 0 ELSE 1 END,joined_at,account_id LIMIT 1
 );
 UPDATE clans SET revision=revision+1 WHERE realm=NEW.realm AND id=NEW.clan_id;
 DELETE FROM clans WHERE NEW.expected_role='leader' AND realm=NEW.realm AND id=NEW.clan_id
  AND NOT EXISTS(SELECT 1 FROM clan_members WHERE realm=NEW.realm AND clan_id=NEW.clan_id);
 DELETE FROM privacy_clan_removals WHERE realm=NEW.realm AND account_id=NEW.account_id;
END;
