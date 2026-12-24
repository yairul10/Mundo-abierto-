-- Experimental and isolated-test only. Does not implement account deletion.
-- The transient command runs the checks and update in one SQLite statement.
CREATE TABLE IF NOT EXISTS privacy_clan_chat_commands (
 account_id TEXT PRIMARY KEY
);
CREATE TRIGGER IF NOT EXISTS privacy_clan_chat_check BEFORE INSERT ON privacy_clan_chat_commands
BEGIN
 SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM privacy_account_holds WHERE player_id=NEW.account_id)
  THEN RAISE(ABORT,'account_not_paused') END;
 SELECT CASE WHEN EXISTS (SELECT 1 FROM clan_members WHERE account_id=NEW.account_id)
  THEN RAISE(ABORT,'membership_remaining') END;
END;
CREATE TRIGGER IF NOT EXISTS privacy_clan_chat_apply AFTER INSERT ON privacy_clan_chat_commands
BEGIN
 UPDATE clan_chat_messages SET author='deleted-account' WHERE author=NEW.account_id;
 DELETE FROM privacy_clan_chat_commands WHERE account_id=NEW.account_id;
END;
