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
import {drainKnownClanOutbox} from './clan-outbox-step.mjs';
import {revokeHeldRoomSessions} from './room-session-revocation.mjs';
import {sweepHeldRoomSessions} from './room-session-sweep.mjs';
import {detachAccountChats} from './chat-detachment-sweep.mjs';
import {detachHeldRoomChat} from './room-chat-detachment.mjs';
import {revokeHeldGlobalChat} from '../pvp/global-chat.mjs';
import {initChat} from '../pvp/chat.mjs';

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

test('sala conocida: cierra A, guarda su misión, transfiere el clan y conserva a B',async()=>{
 const {sql,db}=fixture();
 db.batch=async statements=>Promise.all(statements.map(s=>s.run()));
 sql.prepare("INSERT INTO clans(realm,id,name,name_key,tag,created_at) VALUES('normal','one','Test Clan','test clan','TEST',1)").run();
 sql.prepare("INSERT INTO clan_members VALUES('normal',?,'one','leader',1),('normal',?,'one','officer',2)").run(id(1),id(2));
 sql.prepare("INSERT INTO clan_chat_messages VALUES('normal','one','clan-a',?,'hola A',1),('normal','one','clan-b',?,'hola B',2)").run(id(1),id(2));
 sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1);
 const room=new DatabaseSync(':memory:');room.exec('CREATE TABLE clan_mission_outbox(id TEXT PRIMARY KEY,event TEXT NOT NULL)');
 const event=(n,account)=>JSON.stringify({realm:'normal',accountId:account,eventId:id(n),kind:'nexo',time:1000});
 room.prepare('INSERT INTO clan_mission_outbox VALUES(?,?),(?,?)').run('a',event(20,id(1)),'b',event(21,id(2)));
 const otherSave=sql.prepare('SELECT payload,revision FROM player_saves WHERE player_id=?').get(id(2));
 const chatContext=store=>({storage:{sql:{exec(q,...a){const stmt=store.prepare(q);if(stmt.columns().length){const rows=stmt.all(...a);return {toArray:()=>rows,rowsWritten:0}}const r=stmt.run(...a);return {toArray:()=>[],rowsWritten:r.changes}}},transactionSync(fn){store.exec('BEGIN');try{const value=fn();store.exec('COMMIT');return value}catch(e){store.exec('ROLLBACK');throw e}}},getWebSockets:()=>[]});
 const ctx=chatContext(room);initChat(ctx);
 const chatStores=[room,new DatabaseSync(':memory:'),new DatabaseSync(':memory:')];
 const contexts=[ctx,chatContext(chatStores[1]),chatContext(chatStores[2])];
 for(const c of contexts.slice(1))initChat(c);
 for(const [i,store] of chatStores.entries()){
  store.prepare('INSERT INTO chat_messages(id,author,name,text,time) VALUES(?,?,?,?,?),(?,?,?,?,?)').run('a',id(1),'A','texto A',1000,'b',id(2),'B','texto B',1000);
  store.prepare('INSERT INTO chat_reports(id,reporter,message_id,reason,created_at) VALUES(?,?,?,?,?),(?,?,?,?,?)').run('r1',id(2),'a','reporte B',1000,'r2',id(1),'b','reporte A',1000);
  if(i>0){store.exec('CREATE TABLE global_chat_sessions(id TEXT PRIMARY KEY,data TEXT NOT NULL,updated INTEGER NOT NULL)');store.prepare("INSERT INTO global_chat_sessions VALUES(?,'{}',1),(?,'{}',1)").run(id(1),id(2))}
 }
 const world={players:[{id:'pilot-a',accountId:id(1),token:'ticket-a'},{id:'pilot-b',accountId:id(2),token:'ticket-b'}]};
 const sockets=world.players.map(p=>({id:p.id,closed:false,deserializeAttachment(){return {id:this.id}},close(){this.closed=true}}));
 let failSave=true,savedTicket='ticket-a',drainCalls=0;
 const revoke=()=>revokeHeldRoomSessions({db,accountId:id(1),world,sockets,save(){if(failSave)throw Error('test_save_failure');savedTicket=world.players[0].token},async disconnect(){}});
 const drain=()=>drainKnownClanOutbox({ctx,db,accountId:id(1)});
 const roomId='3'.repeat(64);
 const sweep=()=>sweepHeldRoomSessions({db,accountId:id(1),pilotId:'a'.repeat(24),namespaces:['rooms'],
  listObjects:async()=>({objects:[{id:roomId,hasStoredData:true}],cursor:null}),
  queryObject:async(_ns,_id,q,args)=>room.prepare(q).all(...args).map(row=>({...row})),
  revokeRoom:revoke,drainRoom:async()=>{drainCalls++;return drain()}});
 const failure=await sweep();assert.equal(failure.passSucceeded,false);assert.equal(failure.errors[0].stage,'revoke');
 assert.equal(drainCalls,0);assert.equal(savedTicket,'ticket-a');assert.equal(sockets[0].closed,false);
 assert.ok(room.prepare("SELECT 1 FROM clan_mission_outbox WHERE id='a'").get());
 assert.ok(sql.prepare('SELECT 1 FROM player_saves WHERE player_id=?').get(id(1)));
 failSave=false;const first=await sweep();assert.equal(first.passSucceeded,true);assert.equal(first.socketsClosed,1);
 assert.equal(first.missions.saved,1);assert.equal(savedTicket,null);assert.equal(drainCalls,1);
 assert.equal(world.players[1].token,'ticket-b');assert.equal(sockets[1].closed,false);
 assert.ok(room.prepare("SELECT 1 FROM clan_mission_outbox WHERE id='b'").get());
 assert.equal((await drain()).saved,0);
 const globalIds=['1'.repeat(64),'2'.repeat(64)];
 const binding={idFromName:name=>name.endsWith('-test')?globalIds[1]:globalIds[0],idFromString:x=>x,get:objectId=>{
  if(objectId===roomId)return {detachHeldRoomChat:accountId=>detachHeldRoomChat({ctx,db,accountId,world,sockets,save(){},async disconnect(){}})};
  const index=globalIds.indexOf(objectId);if(index<0)throw Error('unknown_test_object');
  return {detachHeldGlobalChat:accountId=>revokeHeldGlobalChat({ctx:contexts[index+1],db,accountId,detachIdentity:true})};
 }};
 const detach=()=>detachAccountChats({db,accountId:id(1),binding,verifiedRoomIds:[roomId]});
 chatStores[1].exec("CREATE TRIGGER fail_report BEFORE UPDATE ON chat_reports BEGIN SELECT RAISE(ABORT,'test_failure'); END");
 const failed=await detach();assert.equal(failed.passSucceeded,false);assert.equal(failed.readyForDeletion,false);
 assert.ok(failed.errors.some(error=>error.stage==='global_chat'));
 assert.equal(chatStores[1].prepare("SELECT author FROM chat_messages WHERE id='a'").get().author,id(1));
 assert.ok(sql.prepare('SELECT 1 FROM player_saves WHERE player_id=?').get(id(1)));
 chatStores[1].exec('DROP TRIGGER fail_report');
 const chats=await detach();assert.equal(chats.passSucceeded,true);assert.equal(chats.coverageVerified,false);assert.equal(chats.readyForDeletion,false);
 assert.equal(chats.global.messages,1);assert.equal(chats.global.reports,1);assert.equal(chats.rooms[0].messages,0);assert.equal(chats.rooms[0].reports,0);
 for(const [i,store] of chatStores.entries()){
  assert.equal(store.prepare("SELECT author FROM chat_messages WHERE id='a'").get().author,'deleted-message:a');
  assert.equal(store.prepare("SELECT author FROM chat_messages WHERE id='b'").get().author,id(2));
  assert.equal(store.prepare("SELECT reporter FROM chat_reports WHERE id='r1'").get().reporter,id(2));
  assert.equal(store.prepare("SELECT reporter FROM chat_reports WHERE id='r2'").get().reporter,'deleted-report:r2');
  assert.equal(store.prepare('SELECT COUNT(*) n FROM chat_reports').get().n,2);
  if(i>0){assert.equal(store.prepare('SELECT COUNT(*) n FROM global_chat_sessions WHERE id=?').get(id(1)).n,0);assert.equal(store.prepare('SELECT COUNT(*) n FROM global_chat_sessions WHERE id=?').get(id(2)).n,1)}
 }
 const retry=await detach();assert.equal(retry.passSucceeded,true);assert.equal(retry.global.messages,0);assert.equal(retry.rooms[0].messages,0);
 await preserveClanInvitations(db,id(1),id(11));await removeClanMembership(db,'normal',id(1));
 await unlinkClanChatAuthor(db,id(1));await preserveClanMissionTotals(db,id(1),id(11));
 await preserveClanSharedRecords(db,id(1),id(11));await removePrivateDataStep(db,id(1),id(11));
 assert.equal(sql.prepare('SELECT role FROM clan_members WHERE account_id=?').get(id(2)).role,'leader');
 assert.equal(sql.prepare("SELECT author FROM clan_chat_messages WHERE id='clan-a'").get().author,'deleted-account');
 assert.equal(sql.prepare("SELECT author FROM clan_chat_messages WHERE id='clan-b'").get().author,id(2));
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_retired_mission_events WHERE event_id=?').get(id(20)).n,1);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM player_saves WHERE player_id=?').get(id(1)).n,0);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM player_saves WHERE player_id=?').get(id(2)).n,1);
 assert.deepEqual(sql.prepare('SELECT payload,revision FROM player_saves WHERE player_id=?').get(id(2)),otherSave);
 assert.ok(sql.prepare('SELECT 1 FROM gift_code_claims WHERE player_id=?').get(id(2)));
 assert.ok(sql.prepare('SELECT 1 FROM account_ship_grants WHERE player_id=?').get(id(2)));
 assert.ok(sql.prepare('SELECT 1 FROM player_identities WHERE player_id=?').get(id(1)));
 await preserveClanMissionTotals(db,id(1),id(11));await removePrivateDataStep(db,id(1),id(11));
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_retired_mission_events WHERE event_id=?').get(id(20)).n,1);
 for(const store of chatStores)store.close();sql.close();
});


