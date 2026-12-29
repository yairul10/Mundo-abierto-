import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {removePrivateDataStep} from './private-data-step.mjs';
import {removeClanMembership} from './clan-removal.mjs';
import {unlinkClanChatAuthor} from './clan-chat-author.mjs';
import {preserveClanMissionTotals} from './clan-mission-step.mjs';
import {preserveClanInvitations} from './clan-invitation-step.mjs';
import {clanMembership} from '../clans/membership.mjs';
import {preserveClanSharedRecords} from './clan-shared-step.mjs';
import {startWebDeletionVerification,completeWebDeletionVerification} from './web-google-flow.mjs';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const owned=['gift_code_claims','gift_code_attempts','auto_pro_usage','auto_pro_balances','account_ship_grants','player_backup_tests','player_light_backup_tests','level_history','save_audit','player_saves'];
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
 sql.exec(`CREATE TABLE players(id TEXT PRIMARY KEY);
  CREATE TABLE player_identities(provider TEXT NOT NULL,provider_subject TEXT NOT NULL,player_id TEXT NOT NULL REFERENCES players(id));
  CREATE TABLE player_saves(player_id TEXT PRIMARY KEY REFERENCES players(id),payload TEXT,revision INTEGER NOT NULL DEFAULT 1,updated_at TEXT);
  CREATE TABLE player_backup_tests(player_id TEXT PRIMARY KEY REFERENCES players(id));
  CREATE TABLE player_light_backup_tests(player_id TEXT PRIMARY KEY REFERENCES players(id));
  CREATE TABLE level_history(player_id TEXT REFERENCES players(id));
  CREATE TABLE save_audit(player_id TEXT REFERENCES players(id));
  CREATE TABLE account_ship_grants(player_id TEXT NOT NULL REFERENCES players(id),ship_id TEXT NOT NULL,PRIMARY KEY(player_id,ship_id));
`);
 for(const path of ['../clans/migrations/0001-clans.sql','../clans/migrations/0002-clan-payments.sql','../clans/migrations/0003-clan-membership.sql','../clans/migrations/0004-clan-administration.sql','../clans/migrations/0005-clan-chat.sql','../clans/migrations/0006-clan-missions.sql','../clans/migrations/0007-clan-war-points.sql','./0001-deletion-requests.sql','./0002-clan-removal.sql','./0003-account-holds.sql','../gift-codes/0001-gift-codes.sql','../auto-time/0002-auto-pro-ledger.sql','./0005-gift-retired-uses.sql','./0006-clan-chat-authors.sql','./0007-private-data-step.sql','./0008-web-google-flow.sql','./0009-clan-mission-aggregate.sql','./0010-clan-invitation-guard.sql','./0011-clan-invitation-preserve.sql','./0012-clan-shared-records.sql'])sql.exec(readFileSync(new URL(path,import.meta.url),'utf8'));
 const rewards=JSON.stringify({autoTime:{autoPro:60}});
 sql.prepare('INSERT INTO gift_codes VALUES(?,?,2,NULL,1,0)').run('CODE',rewards);
 for(const n of [1,2]){
  sql.prepare('INSERT INTO players VALUES(?)').run(id(n));
  sql.prepare('INSERT INTO player_identities VALUES(?,?,?)').run('google_play_games','google-'+n,id(n));
  sql.prepare('INSERT INTO player_saves(player_id,payload) VALUES(?,?)').run(id(n),'{"gold":500000}');
  for(const table of ['player_backup_tests','player_light_backup_tests','level_history','save_audit'])sql.prepare(`INSERT INTO ${table} VALUES(?)`).run(id(n));
  sql.prepare('INSERT INTO account_ship_grants VALUES(?,?)').run(id(n),'ship');
  sql.prepare('INSERT INTO gift_code_claims VALUES(?,?,?,?)').run('CODE',id(n),rewards,1);
  sql.prepare('INSERT INTO gift_code_attempts VALUES(?,?,?)').run(id(n),1,1);
  sql.prepare('INSERT INTO auto_pro_usage VALUES(?,?,?,?)').run('operation-'+n,id(n),10,1);
  sql.prepare("INSERT INTO privacy_deletion_requests VALUES(?,?,?,'pending')").run(id(n),id(10+n),1);
 }
 const db={prepare(q){return {bind(...args){return {async run(){return sql.prepare(q).run(...args)},async first(){return sql.prepare(q).get(...args)||null}}}}}};
 return {sql,db,rewards};
}
test('borra únicamente datos propios y conserva identidad, solicitud, otras cuentas y cupos del regalo',async()=>{
 const {sql,db,rewards}=fixture();sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1);
 assert.deepEqual(await removePrivateDataStep(db,id(1),id(11)),{status:'private_step_applied',accountDeleted:false});
 for(const table of owned){
  assert.equal(sql.prepare(`SELECT COUNT(*) n FROM ${table} WHERE player_id=?`).get(id(1)).n,0,table);
  assert.equal(sql.prepare(`SELECT COUNT(*) n FROM ${table} WHERE player_id=?`).get(id(2)).n,1,table);
 }
 assert.ok(sql.prepare('SELECT 1 FROM player_identities WHERE player_id=?').get(id(1)));
 assert.ok(sql.prepare('SELECT 1 FROM privacy_deletion_requests WHERE player_id=?').get(id(1)));
 assert.equal(sql.prepare('SELECT uses FROM gift_code_retired_uses WHERE code=?').get('CODE').uses,1);
 sql.prepare('INSERT INTO players VALUES(?)').run(id(3));
 assert.throws(()=>sql.prepare('INSERT INTO gift_code_claims VALUES(?,?,?,?)').run('CODE',id(3),rewards,2),/gift_unavailable/);
 await removePrivateDataStep(db,id(1),id(11));
 assert.equal(sql.prepare('SELECT uses FROM gift_code_retired_uses WHERE code=?').get('CODE').uses,1);
});
test('detiene el paso cuando hay una invitación de otra persona sin resolver',async()=>{
 const {sql,db}=fixture();
 sql.prepare("INSERT INTO clans(realm,id,name,name_key,tag,created_at) VALUES('normal','one','Test Clan','test clan','TEST',1)").run();
 sql.prepare("INSERT INTO clan_invitations VALUES('normal','one',?,?,1,1000)").run(id(2),id(1));
 sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1);
 await assert.rejects(removePrivateDataStep(db,id(1),id(11)),/shared_clan_data_requires_review/);
 assert.ok(sql.prepare('SELECT 1 FROM clan_invitations WHERE account_id=? AND invited_by=?').get(id(2),id(1)));
 assert.ok(sql.prepare('SELECT 1 FROM player_saves WHERE player_id=?').get(id(1)));
});
test('requiere pausa y solicitud coincidente y rechaza membresías y mensajes de clan pendientes',async()=>{
 const {sql,db}=fixture();
 await assert.rejects(removePrivateDataStep(db,id(1),id(11)),/request_or_hold_missing/);
 sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1);
 await assert.rejects(removePrivateDataStep(db,id(1),id(12)),/request_or_hold_missing/);
 sql.prepare("INSERT INTO clans(realm,id,name,name_key,tag,created_at) VALUES('test','one','Test Clan','test clan','TEST',1)").run();
 sql.prepare("INSERT INTO clan_members VALUES('test',?,'one','member',1)").run(id(1));
 await assert.rejects(removePrivateDataStep(db,id(1),id(11)),/clan_cleanup_incomplete/);
 sql.prepare('DELETE FROM clan_members').run();sql.prepare("INSERT INTO clan_chat_messages VALUES('test','one','msg',?,'texto',1)").run(id(1));
 await assert.rejects(removePrivateDataStep(db,id(1),id(11)),/clan_cleanup_incomplete/);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM player_saves').get().n,2);
 await assert.rejects(removePrivateDataStep(db,'bad',id(11)),/invalid_request/);
});
test('integra sucesión y desvinculación de chat con el paso de datos propios',async()=>{
 const {sql,db}=fixture();
 sql.prepare("INSERT INTO clans(realm,id,name,name_key,tag,created_at) VALUES('normal','one','Test Clan','test clan','TEST',1)").run();
 sql.prepare("INSERT INTO clan_members VALUES('normal',?,'one','leader',1)").run(id(1));
 sql.prepare("INSERT INTO clan_members VALUES('normal',?,'one','member',2)").run(id(2));
 sql.prepare("INSERT INTO clan_chat_messages VALUES('normal','one','owner-msg',?,'mensaje original',1)").run(id(1));
 sql.prepare("INSERT INTO clan_chat_messages VALUES('normal','one','other-msg',?,'mensaje ajeno',2)").run(id(2));
 sql.prepare("INSERT INTO clan_mission_events VALUES('normal',?,?,'one',1,'nexo',1)").run(id(20),id(1));
 sql.prepare("INSERT INTO clan_admin_actions VALUES('normal',?,'one',?,?,'promote',1)").run(id(30),id(1),id(2));
 sql.prepare("INSERT INTO clan_creation_payments VALUES('normal',?,?,1)").run(id(31),id(1));
 sql.prepare("INSERT INTO clan_creation_receipts VALUES('normal',?,?,'one',200000,1)").run(id(31),id(1));
 sql.prepare('INSERT INTO players VALUES(?)').run(id(3));
 sql.prepare("INSERT INTO clan_invitations VALUES('normal','one',?,?,1,1000)").run(id(3),id(1));
 sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1);
 await preserveClanInvitations(db,id(1),id(11));
 await removeClanMembership(db,'normal',id(1));
 await unlinkClanChatAuthor(db,id(1));
 await assert.rejects(removePrivateDataStep(db,id(1),id(11)),/clan_cleanup_incomplete/);
 await preserveClanMissionTotals(db,id(1),id(11));
 await assert.rejects(removePrivateDataStep(db,id(1),id(11)),/shared_clan_data_requires_review/);
 await preserveClanSharedRecords(db,id(1),id(11));
 await removePrivateDataStep(db,id(1),id(11));
 assert.equal(sql.prepare('SELECT role FROM clan_members WHERE account_id=?').get(id(2)).role,'leader');
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_members WHERE account_id=?').get(id(1)).n,0);
 assert.deepEqual({...sql.prepare("SELECT author,text FROM clan_chat_messages WHERE id='owner-msg'").get()},{author:'deleted-account',text:'mensaje original'});
 assert.deepEqual({...sql.prepare("SELECT author,text FROM clan_chat_messages WHERE id='other-msg'").get()},{author:id(2),text:'mensaje ajeno'});
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM player_saves WHERE player_id=?').get(id(1)).n,0);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM player_saves WHERE player_id=?').get(id(2)).n,1);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_retired_mission_events WHERE event_id=?').get(id(20)).n,1);
 assert.equal(sql.prepare('SELECT account_id FROM clan_creation_receipts WHERE operation_id=?').get(id(31)).account_id,'deleted-account');
 assert.deepEqual(await clanMembership(db,'normal',id(3),{action:'acceptInvite',clanId:'one'},100),{joined:true});
 assert.ok(sql.prepare('SELECT 1 FROM player_identities WHERE player_id=?').get(id(1)));
});
test('verificación web y pasos de D1 funcionan juntos sin afectar al otro jugador',async()=>{
 const {sql,db}=fixture(),env={GOOGLE_CLIENT_ID:'client',GOOGLE_CLIENT_SECRET:'secret',PRIVACY_WEB_REDIRECT_URI:'https://example.com/privacy/callback'};
 sql.prepare('DELETE FROM privacy_deletion_requests WHERE player_id=?').run(id(1));
 sql.prepare("INSERT INTO clans(realm,id,name,name_key,tag,created_at) VALUES('normal','one','Test Clan','test clan','TEST',1)").run();
 sql.prepare("INSERT INTO clan_members VALUES('normal',?,'one','leader',1),('normal',?,'one','officer',2)").run(id(1),id(2));
 sql.prepare("INSERT INTO clan_chat_messages VALUES('normal','one','owner-msg',?,'hola',1)").run(id(1));
 sql.prepare("INSERT INTO clan_mission_events VALUES('normal',?,?,'one',1,'nexo',1)").run(id(20),id(1));
 const start=await startWebDeletionVerification({db,env,now:1000}),state=new URL(start.authorizationUrl).searchParams.get('state');
 const fetcher=async url=>url==='https://oauth2.googleapis.com/token'?Response.json({access_token:'fake-token'}):Response.json({playerId:'google-1'});
 const request=await completeWebDeletionVerification({db,env,state,browserSecret:start.browserSecret,code:'fake-code',now:1001,fetcher});
 assert.equal(sql.prepare('SELECT player_id FROM privacy_deletion_requests WHERE request_id=?').get(request.reference).player_id,id(1));
 sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1002);
 await preserveClanInvitations(db,id(1),request.reference);await removeClanMembership(db,'normal',id(1));
 await unlinkClanChatAuthor(db,id(1));await preserveClanMissionTotals(db,id(1),request.reference);
 await preserveClanSharedRecords(db,id(1),request.reference);await removePrivateDataStep(db,id(1),request.reference);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM player_saves WHERE player_id=?').get(id(1)).n,0);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM player_saves WHERE player_id=?').get(id(2)).n,1);
 assert.equal(sql.prepare('SELECT role FROM clan_members WHERE account_id=?').get(id(2)).role,'leader');
 assert.ok(sql.prepare('SELECT 1 FROM player_identities WHERE player_id=?').get(id(1)));
});
test('si falla cualquier borrado o falta el contador de regalos no deja cambios parciales',async()=>{
 const {sql,db}=fixture();sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1);
 sql.exec("CREATE TRIGGER fail_private_save BEFORE DELETE ON player_saves BEGIN SELECT RAISE(ABORT,'simulated_failure'); END;");
 await assert.rejects(removePrivateDataStep(db,id(1),id(11)),/simulated_failure/);
 for(const table of owned)assert.equal(sql.prepare(`SELECT COUNT(*) n FROM ${table} WHERE player_id=?`).get(id(1)).n,1,table);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM gift_code_retired_uses').get().n,0);
 sql.exec('DROP TRIGGER fail_private_save; DROP TRIGGER gift_code_claim_retire');
 await assert.rejects(removePrivateDataStep(db,id(1),id(11)),/gift_retirement_missing/);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM privacy_private_data_commands').get().n,0);
});

