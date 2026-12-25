-- Experimental only: retain clan-wide mission counts after account deletion.
-- The event ID is not treated as proof of anonymity; review historical data.
CREATE TABLE IF NOT EXISTS clan_retired_mission_events (
 realm TEXT NOT NULL CHECK(realm IN ('normal','test')),
 event_id TEXT NOT NULL, clan_id TEXT NOT NULL, week INTEGER NOT NULL,
 kind TEXT NOT NULL, occurred_at INTEGER NOT NULL,
 PRIMARY KEY(realm,event_id,clan_id,week,kind),
 FOREIGN KEY(realm,clan_id) REFERENCES clans(realm,id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS clan_retired_mission_totals ON clan_retired_mission_events(realm,week,clan_id);
CREATE TABLE IF NOT EXISTS privacy_clan_mission_commands(account_id TEXT PRIMARY KEY,request_id TEXT NOT NULL);
CREATE TRIGGER IF NOT EXISTS privacy_clan_mission_check BEFORE INSERT ON privacy_clan_mission_commands
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM players p JOIN privacy_account_holds h ON h.player_id=p.id
  JOIN privacy_deletion_requests r ON r.player_id=p.id WHERE p.id=NEW.account_id AND r.request_id=NEW.request_id AND r.status='pending')
  THEN RAISE(ABORT,'request_or_hold_missing') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM clan_members WHERE account_id=NEW.account_id)
  THEN RAISE(ABORT,'membership_remaining') END;
 -- Only known, non-account UUID-shaped event IDs and known kinds qualify.
 -- Unknown legacy formats need manual review instead of silent retention.
 SELECT CASE WHEN EXISTS(SELECT 1 FROM clan_mission_events e WHERE e.account_id=NEW.account_id AND (
  length(e.event_id)<>36 OR substr(e.event_id,9,1)<>'-' OR substr(e.event_id,14,1)<>'-' OR
  substr(e.event_id,19,1)<>'-' OR substr(e.event_id,24,1)<>'-' OR
  length(replace(e.event_id,'-',''))<>32 OR replace(e.event_id,'-','') GLOB '*[^0-9a-fA-F]*' OR
  EXISTS(SELECT 1 FROM players p WHERE lower(p.id)=lower(e.event_id)) OR
  e.kind NOT IN ('colossusPro','granTitanPro','nexo','infernoPro','raider','sentinel','destroyer','catapult','harpooner','stalker') OR
  typeof(e.week)<>'integer' OR typeof(e.occurred_at)<>'integer'))
  THEN RAISE(ABORT,'mission_event_requires_review') END;
END;
CREATE TRIGGER IF NOT EXISTS privacy_clan_mission_apply AFTER INSERT ON privacy_clan_mission_commands
BEGIN
 INSERT OR IGNORE INTO clan_retired_mission_events(realm,event_id,clan_id,week,kind,occurred_at)
  SELECT realm,event_id,clan_id,week,kind,occurred_at FROM clan_mission_events WHERE account_id=NEW.account_id;
 DELETE FROM clan_mission_events WHERE account_id=NEW.account_id;
 DELETE FROM privacy_clan_mission_commands WHERE account_id=NEW.account_id;
END;
