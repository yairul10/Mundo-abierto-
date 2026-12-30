-- Schema-only snapshot of the live D1 structure, retrieved 2026-12-30.
-- No player data. For isolated local tests only.
CREATE TABLE account_ship_grants(player_id TEXT NOT NULL REFERENCES players(id),ship_id TEXT NOT NULL,reason TEXT NOT NULL,created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,PRIMARY KEY(player_id,ship_id));

CREATE TABLE auto_pro_balances (
 player_id TEXT PRIMARY KEY,
 granted_seconds INTEGER NOT NULL DEFAULT 0 CHECK(granted_seconds>=0),
 used_seconds INTEGER NOT NULL DEFAULT 0 CHECK(used_seconds>=0 AND used_seconds<=granted_seconds)
);

CREATE TABLE auto_pro_usage (
 operation_id TEXT PRIMARY KEY,
 player_id TEXT NOT NULL,
 seconds INTEGER NOT NULL CHECK(seconds BETWEEN 1 AND 30),
 created_at INTEGER NOT NULL
);

CREATE TABLE clan_admin_actions (
 realm TEXT NOT NULL CHECK(realm IN ('normal','test')), operation_id TEXT NOT NULL,
 clan_id TEXT NOT NULL, actor_id TEXT NOT NULL, target_id TEXT NOT NULL,
 action TEXT NOT NULL CHECK(action IN ('promote','demote','kick','transfer','disband')),
 created_at INTEGER NOT NULL, PRIMARY KEY(realm,operation_id)
);

CREATE TABLE clan_chat_messages (
 realm TEXT NOT NULL, clan_id TEXT NOT NULL, id TEXT NOT NULL,
 author TEXT NOT NULL, text TEXT NOT NULL CHECK(length(text) BETWEEN 1 AND 240),
 created_at INTEGER NOT NULL,
 PRIMARY KEY(realm,clan_id,id),
 FOREIGN KEY(realm,clan_id) REFERENCES clans(realm,id) ON DELETE CASCADE
);

CREATE TABLE clan_creation_payments (
 realm TEXT NOT NULL CHECK(realm='normal'), operation_id TEXT NOT NULL,
 account_id TEXT NOT NULL, expected_revision INTEGER NOT NULL CHECK(expected_revision>=0),
 PRIMARY KEY(realm,operation_id)
);

CREATE TABLE clan_creation_receipts (
 realm TEXT NOT NULL CHECK(realm IN ('normal','test')), operation_id TEXT NOT NULL,
 account_id TEXT NOT NULL, clan_id TEXT NOT NULL, cost INTEGER NOT NULL CHECK(cost=200000),
 created_at INTEGER NOT NULL, PRIMARY KEY(realm,operation_id), UNIQUE(realm,clan_id)
);

CREATE TABLE clan_invitations (
 realm TEXT NOT NULL, clan_id TEXT NOT NULL, account_id TEXT NOT NULL, invited_by TEXT NOT NULL,
 created_at INTEGER NOT NULL, expires_at INTEGER NOT NULL CHECK(expires_at>created_at),
 PRIMARY KEY(realm,clan_id,account_id),
 FOREIGN KEY(realm,clan_id) REFERENCES clans(realm,id) ON DELETE CASCADE
);

CREATE TABLE clan_members (
 realm TEXT NOT NULL, account_id TEXT NOT NULL, clan_id TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('leader','officer','member')),
 joined_at INTEGER NOT NULL,
 PRIMARY KEY(realm,account_id),
 FOREIGN KEY(realm,clan_id) REFERENCES clans(realm,id) ON DELETE CASCADE
);

CREATE TABLE clan_mission_events (
 realm TEXT NOT NULL CHECK(realm IN ('normal','test')),
 event_id TEXT NOT NULL, account_id TEXT NOT NULL, clan_id TEXT NOT NULL,
 week INTEGER NOT NULL, kind TEXT NOT NULL, occurred_at INTEGER NOT NULL,
 PRIMARY KEY(realm,event_id,account_id),
 FOREIGN KEY(realm,clan_id) REFERENCES clans(realm,id) ON DELETE CASCADE
);

CREATE TABLE clan_requests (
 realm TEXT NOT NULL, clan_id TEXT NOT NULL, account_id TEXT NOT NULL, created_at INTEGER NOT NULL,
 PRIMARY KEY(realm,clan_id,account_id),
 FOREIGN KEY(realm,clan_id) REFERENCES clans(realm,id) ON DELETE CASCADE
);

CREATE TABLE clan_war_points (
 realm TEXT NOT NULL CHECK(realm IN ('normal','test')),
 event_id TEXT NOT NULL, match_code TEXT NOT NULL, clan_id TEXT NOT NULL,
 week INTEGER NOT NULL, points INTEGER NOT NULL CHECK(points=100), finished_at INTEGER NOT NULL,
 PRIMARY KEY(realm,event_id,match_code),
 FOREIGN KEY(realm,clan_id) REFERENCES clans(realm,id) ON DELETE CASCADE
);

CREATE TABLE clans (
 realm TEXT NOT NULL CHECK(realm IN ('normal','test')),
 id TEXT NOT NULL,
 name TEXT NOT NULL CHECK(length(name) BETWEEN 3 AND 24),
 name_key TEXT NOT NULL,
 tag TEXT NOT NULL CHECK(length(tag) BETWEEN 2 AND 5 AND tag NOT GLOB '*[^A-Z0-9]*'),
 description TEXT NOT NULL DEFAULT '' CHECK(length(description)<=240),
 admission TEXT NOT NULL DEFAULT 'request' CHECK(admission IN ('open','request','invite')),
 created_at INTEGER NOT NULL,
 revision INTEGER NOT NULL DEFAULT 1,
 PRIMARY KEY(realm,id), UNIQUE(realm,name_key), UNIQUE(realm,tag)
);

CREATE TABLE gift_code_attempts (
 player_id TEXT PRIMARY KEY, window_start INTEGER NOT NULL, attempts INTEGER NOT NULL
);

CREATE TABLE gift_code_claims (
 code TEXT NOT NULL REFERENCES gift_codes(code),
 player_id TEXT NOT NULL,
 rewards TEXT NOT NULL CHECK (json_valid(rewards)),
 claimed_at INTEGER NOT NULL,
 PRIMARY KEY(code,player_id)
);

CREATE TABLE gift_codes (
 code TEXT PRIMARY KEY,
 rewards TEXT NOT NULL CHECK (json_valid(rewards)),
 max_uses INTEGER CHECK (max_uses IS NULL OR max_uses > 0),
 expires_at INTEGER,
 active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
 created_at INTEGER NOT NULL
);

CREATE TABLE guest_credentials (token_hash TEXT PRIMARY KEY, player_id TEXT NOT NULL UNIQUE REFERENCES players(id) ON DELETE CASCADE, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, revoked_at TEXT);

CREATE TABLE guest_registration_limits (ip_hash TEXT NOT NULL, window_start INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(ip_hash,window_start));

CREATE TABLE level_history (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
 revision INTEGER NOT NULL,
 source TEXT NOT NULL CHECK(source IN ('baseline','created','change')),
 old_level INTEGER,new_level INTEGER,
 old_xp INTEGER,new_xp INTEGER,
 old_value TEXT,new_value TEXT,
 previous_save_at INTEGER,observed_at INTEGER NOT NULL
);

CREATE TABLE player_backup_tests (player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE, payload TEXT NOT NULL CHECK(json_valid(payload)), bytes INTEGER NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE player_identities (provider TEXT NOT NULL, provider_subject TEXT NOT NULL, player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE, linked_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, PRIMARY KEY(provider, provider_subject));

CREATE TABLE player_light_backup_tests (player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE, payload TEXT NOT NULL CHECK(json_valid(payload)), bytes INTEGER NOT NULL, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE player_saves (player_id TEXT PRIMARY KEY REFERENCES players(id) ON DELETE CASCADE, save_version INTEGER NOT NULL DEFAULT 1, revision INTEGER NOT NULL DEFAULT 0, payload TEXT NOT NULL CHECK(json_valid(payload)), updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE players (id TEXT PRIMARY KEY, display_name TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE TABLE save_audit (id INTEGER PRIMARY KEY AUTOINCREMENT, player_id TEXT NOT NULL REFERENCES players(id) ON DELETE CASCADE, revision INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE INDEX clan_chat_author ON clan_chat_messages(realm,author,created_at DESC);

CREATE INDEX clan_chat_history ON clan_chat_messages(realm,clan_id,created_at DESC,id);

CREATE INDEX clan_invites_account ON clan_invitations(realm,account_id,expires_at);

CREATE INDEX clan_member_list ON clan_members(realm,clan_id,joined_at);

CREATE INDEX clan_missions_contributors ON clan_mission_events(realm,week,clan_id,account_id);

CREATE INDEX clan_missions_week ON clan_mission_events(realm,week,clan_id,kind,event_id);

CREATE UNIQUE INDEX clan_one_leader ON clan_members(realm,clan_id) WHERE role='leader';

CREATE INDEX clan_requests_account ON clan_requests(realm,account_id);

CREATE INDEX clan_war_points_week ON clan_war_points(realm,week,clan_id);

CREATE INDEX gift_code_claims_player ON gift_code_claims(player_id);

CREATE INDEX idx_guest_credentials_player ON guest_credentials(player_id);

CREATE INDEX idx_identities_player ON player_identities(player_id);

CREATE INDEX level_history_player ON level_history(player_id,id DESC);

CREATE TRIGGER auto_pro_credit_after_claim AFTER INSERT ON gift_code_claims
WHEN COALESCE(json_extract(NEW.rewards,'$.autoTime.autoPro'),0)>0
BEGIN
 INSERT INTO auto_pro_balances(player_id,granted_seconds,used_seconds)
 VALUES(NEW.player_id,CAST(json_extract(NEW.rewards,'$.autoTime.autoPro') AS INTEGER),0)
 ON CONFLICT(player_id) DO UPDATE SET granted_seconds=granted_seconds+excluded.granted_seconds;
END;

CREATE TRIGGER auto_pro_usage_debit AFTER INSERT ON auto_pro_usage
BEGIN
 UPDATE auto_pro_balances SET used_seconds=used_seconds+NEW.seconds WHERE player_id=NEW.player_id;
END;

CREATE TRIGGER auto_pro_usage_validate BEFORE INSERT ON auto_pro_usage
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM auto_pro_balances WHERE player_id=NEW.player_id AND granted_seconds-used_seconds>=NEW.seconds)
 THEN RAISE(ABORT,'auto_pro_insufficient') END;
END;

CREATE TRIGGER clan_admin_apply AFTER INSERT ON clan_admin_actions
 BEGIN
 UPDATE clan_members SET role='officer' WHERE NEW.action='transfer' AND realm=NEW.realm AND clan_id=NEW.clan_id AND account_id=NEW.actor_id;
 UPDATE clan_members SET role='leader' WHERE NEW.action='transfer' AND realm=NEW.realm AND clan_id=NEW.clan_id AND account_id=NEW.target_id;
 UPDATE clan_members SET role='officer' WHERE NEW.action='promote' AND realm=NEW.realm AND clan_id=NEW.clan_id AND account_id=NEW.target_id;
 UPDATE clan_members SET role='member' WHERE NEW.action='demote' AND realm=NEW.realm AND clan_id=NEW.clan_id AND account_id=NEW.target_id;
 DELETE FROM clan_members WHERE NEW.action='kick' AND realm=NEW.realm AND clan_id=NEW.clan_id AND account_id=NEW.target_id;
 DELETE FROM clan_invitations WHERE NEW.action IN ('kick','demote') AND realm=NEW.realm AND clan_id=NEW.clan_id AND invited_by=NEW.target_id;
 UPDATE clans SET revision=revision+1 WHERE realm=NEW.realm AND id=NEW.clan_id;
 DELETE FROM clans WHERE NEW.action='disband' AND realm=NEW.realm AND id=NEW.clan_id;
 END;

CREATE TRIGGER clan_admin_validate BEFORE INSERT ON clan_admin_actions
 BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM clan_members a WHERE a.realm=NEW.realm AND a.clan_id=NEW.clan_id AND a.account_id=NEW.actor_id AND (a.role='leader' OR NEW.action='kick' AND a.role='officer')) THEN RAISE(ABORT,'clan_forbidden') END;
 SELECT CASE WHEN NEW.action<>'disband' AND (NEW.actor_id=NEW.target_id OR NOT EXISTS(SELECT 1 FROM clan_members t WHERE t.realm=NEW.realm AND t.clan_id=NEW.clan_id AND t.account_id=NEW.target_id AND t.role<>'leader')) THEN RAISE(ABORT,'clan_target_unavailable') END;
 SELECT CASE WHEN NEW.action='promote' AND NOT EXISTS(SELECT 1 FROM clan_members t WHERE t.realm=NEW.realm AND t.clan_id=NEW.clan_id AND t.account_id=NEW.target_id AND t.role='member') THEN RAISE(ABORT,'clan_role_changed') END;
 SELECT CASE WHEN NEW.action='demote' AND NOT EXISTS(SELECT 1 FROM clan_members t WHERE t.realm=NEW.realm AND t.clan_id=NEW.clan_id AND t.account_id=NEW.target_id AND t.role='officer') THEN RAISE(ABORT,'clan_role_changed') END;
 SELECT CASE WHEN NEW.action='kick' AND EXISTS(SELECT 1 FROM clan_members a JOIN clan_members t ON t.realm=a.realm AND t.clan_id=a.clan_id WHERE a.realm=NEW.realm AND a.clan_id=NEW.clan_id AND a.account_id=NEW.actor_id AND a.role='officer' AND t.account_id=NEW.target_id AND t.role<>'member') THEN RAISE(ABORT,'clan_forbidden') END;
 END;

CREATE TRIGGER clan_capacity_insert BEFORE INSERT ON clan_members
 WHEN (SELECT count(*) FROM clan_members WHERE realm=NEW.realm AND clan_id=NEW.clan_id)>=20
 BEGIN SELECT RAISE(ABORT,'clan_full'); END;

CREATE TRIGGER clan_capacity_move BEFORE UPDATE OF realm,clan_id ON clan_members
 WHEN (OLD.realm<>NEW.realm OR OLD.clan_id<>NEW.clan_id) AND
 (SELECT count(*) FROM clan_members WHERE realm=NEW.realm AND clan_id=NEW.clan_id)>=20
 BEGIN SELECT RAISE(ABORT,'clan_full'); END;

CREATE TRIGGER clan_invitation_limit BEFORE INSERT ON clan_invitations
 WHEN (SELECT count(*) FROM clan_invitations WHERE realm=NEW.realm AND clan_id=NEW.clan_id)>=50
 BEGIN SELECT RAISE(ABORT,'clan_invitation_limit'); END;

CREATE TRIGGER clan_member_clear_pending AFTER INSERT ON clan_members
 BEGIN DELETE FROM clan_requests WHERE realm=NEW.realm AND account_id=NEW.account_id; DELETE FROM clan_invitations WHERE realm=NEW.realm AND account_id=NEW.account_id; END;

CREATE TRIGGER clan_payment_debit AFTER INSERT ON clan_creation_payments
 BEGIN UPDATE player_saves SET payload=json_set(payload,'$.gold',json_extract(payload,'$.gold')-200000,'$.clanPurchases',json_patch(COALESCE(json_extract(payload,'$.clanPurchases'),'{}'),json_object(NEW.operation_id,1))),revision=revision+1,updated_at=CURRENT_TIMESTAMP WHERE player_id=NEW.account_id; END;

CREATE TRIGGER clan_payment_validate BEFORE INSERT ON clan_creation_payments
 BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM player_saves WHERE player_id=NEW.account_id AND revision=NEW.expected_revision) THEN RAISE(ABORT,'clan_revision_conflict') END; SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM player_saves WHERE player_id=NEW.account_id AND json_valid(payload) AND json_type(payload,'$.gold') IN ('integer','real') AND json_extract(payload,'$.gold')>=200000) THEN RAISE(ABORT,'clan_insufficient_credits') END; END;

CREATE TRIGGER clan_request_limit BEFORE INSERT ON clan_requests
 WHEN (SELECT count(*) FROM clan_requests WHERE realm=NEW.realm AND account_id=NEW.account_id)>=5
 BEGIN SELECT RAISE(ABORT,'clan_request_limit'); END;

CREATE TRIGGER gift_code_claim_validate BEFORE INSERT ON gift_code_claims
BEGIN
 SELECT CASE WHEN NOT EXISTS (
  SELECT 1 FROM gift_codes g WHERE g.code=NEW.code AND g.active=1
   AND (g.expires_at IS NULL OR NEW.claimed_at<g.expires_at)
   AND (g.max_uses IS NULL OR (SELECT COUNT(*) FROM gift_code_claims c WHERE c.code=g.code)<g.max_uses)
   AND NEW.rewards=g.rewards
 ) THEN RAISE(ABORT,'gift_unavailable') END;
END;

CREATE TRIGGER level_history_changed AFTER UPDATE OF payload ON player_saves
WHEN EXISTS(SELECT 1 FROM players WHERE id=NEW.player_id) AND ((json_type((CASE WHEN json_valid(OLD.payload) THEN OLD.payload ELSE '{}' END),'$.level') IS NOT json_type((CASE WHEN json_valid(NEW.payload) THEN NEW.payload ELSE '{}' END),'$.level')) OR (COALESCE(substr(CAST(json_extract((CASE WHEN json_valid(OLD.payload) THEN OLD.payload ELSE '{}' END),'$.level') AS TEXT),1,80),'ausente') IS NOT COALESCE(substr(CAST(json_extract((CASE WHEN json_valid(NEW.payload) THEN NEW.payload ELSE '{}' END),'$.level') AS TEXT),1,80),'ausente')))
BEGIN
 INSERT INTO level_history(player_id,revision,source,old_level,new_level,old_xp,new_xp,old_value,new_value,previous_save_at,observed_at) VALUES(NEW.player_id,NEW.revision,'change',CASE WHEN json_type((CASE WHEN json_valid(OLD.payload) THEN OLD.payload ELSE '{}' END),'$.level')='integer' AND json_extract((CASE WHEN json_valid(OLD.payload) THEN OLD.payload ELSE '{}' END),'$.level') BETWEEN 1 AND 10000 THEN CAST(json_extract((CASE WHEN json_valid(OLD.payload) THEN OLD.payload ELSE '{}' END),'$.level') AS INTEGER) ELSE NULL END,CASE WHEN json_type((CASE WHEN json_valid(NEW.payload) THEN NEW.payload ELSE '{}' END),'$.level')='integer' AND json_extract((CASE WHEN json_valid(NEW.payload) THEN NEW.payload ELSE '{}' END),'$.level') BETWEEN 1 AND 10000 THEN CAST(json_extract((CASE WHEN json_valid(NEW.payload) THEN NEW.payload ELSE '{}' END),'$.level') AS INTEGER) ELSE NULL END,CASE WHEN json_type((CASE WHEN json_valid(OLD.payload) THEN OLD.payload ELSE '{}' END),'$.xp') IN ('integer','real') AND json_extract((CASE WHEN json_valid(OLD.payload) THEN OLD.payload ELSE '{}' END),'$.xp') BETWEEN 0 AND 9007199254740991 THEN CAST(json_extract((CASE WHEN json_valid(OLD.payload) THEN OLD.payload ELSE '{}' END),'$.xp') AS INTEGER) ELSE 0 END,CASE WHEN json_type((CASE WHEN json_valid(NEW.payload) THEN NEW.payload ELSE '{}' END),'$.xp') IN ('integer','real') AND json_extract((CASE WHEN json_valid(NEW.payload) THEN NEW.payload ELSE '{}' END),'$.xp') BETWEEN 0 AND 9007199254740991 THEN CAST(json_extract((CASE WHEN json_valid(NEW.payload) THEN NEW.payload ELSE '{}' END),'$.xp') AS INTEGER) ELSE 0 END,COALESCE(substr(CAST(json_extract((CASE WHEN json_valid(OLD.payload) THEN OLD.payload ELSE '{}' END),'$.level') AS TEXT),1,80),'ausente'),COALESCE(substr(CAST(json_extract((CASE WHEN json_valid(NEW.payload) THEN NEW.payload ELSE '{}' END),'$.level') AS TEXT),1,80),'ausente'),CAST((julianday(OLD.updated_at)-2440587.5)*86400000 AS INTEGER),CAST((julianday('now')-2440587.5)*86400000 AS INTEGER));
END;

CREATE TRIGGER level_history_created AFTER INSERT ON player_saves
WHEN EXISTS(SELECT 1 FROM players WHERE id=NEW.player_id)
BEGIN
 INSERT INTO level_history(player_id,revision,source,old_level,new_level,old_xp,new_xp,old_value,new_value,previous_save_at,observed_at) VALUES(NEW.player_id,NEW.revision,'created',NULL,CASE WHEN json_type((CASE WHEN json_valid(NEW.payload) THEN NEW.payload ELSE '{}' END),'$.level')='integer' AND json_extract((CASE WHEN json_valid(NEW.payload) THEN NEW.payload ELSE '{}' END),'$.level') BETWEEN 1 AND 10000 THEN CAST(json_extract((CASE WHEN json_valid(NEW.payload) THEN NEW.payload ELSE '{}' END),'$.level') AS INTEGER) ELSE NULL END,NULL,CASE WHEN json_type((CASE WHEN json_valid(NEW.payload) THEN NEW.payload ELSE '{}' END),'$.xp') IN ('integer','real') AND json_extract((CASE WHEN json_valid(NEW.payload) THEN NEW.payload ELSE '{}' END),'$.xp') BETWEEN 0 AND 9007199254740991 THEN CAST(json_extract((CASE WHEN json_valid(NEW.payload) THEN NEW.payload ELSE '{}' END),'$.xp') AS INTEGER) ELSE 0 END,NULL,COALESCE(substr(CAST(json_extract((CASE WHEN json_valid(NEW.payload) THEN NEW.payload ELSE '{}' END),'$.level') AS TEXT),1,80),'ausente'),NULL,CAST((julianday('now')-2440587.5)*86400000 AS INTEGER));
END;

