import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {preserveClanInvitations} from '../server/privacy/clan-invitation-step.mjs';
import {removeClanMembership} from '../server/privacy/clan-removal.mjs';
import {unlinkClanChatAuthor} from '../server/privacy/clan-chat-author.mjs';
import {preserveClanMissionTotals} from '../server/privacy/clan-mission-step.mjs';
import {preserveClanSharedRecords} from '../server/privacy/clan-shared-step.mjs';
import {removePrivateDataStep} from '../server/privacy/private-data-step.mjs';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
 sql.exec(readFileSync(new URL('./fixtures/privacy-d1-schema-20261230.sql',import.meta.url),'utf8'));
 for(const name of ['0001-deletion-requests','0002-clan-removal','0003-account-holds','0004-account-rooms','0005-gift-retired-uses','0006-clan-chat-authors','0007-private-data-step','0008-web-google-flow','0009-clan-mission-aggregate','0010-clan-invitation-guard','0011-clan-invitation-preserve','0012-clan-shared-records'])sql.exec(readFileSync(new URL('../server/privacy/'+name+'.sql',import.meta.url),'utf8'));
 const db={prepare(q){return {bind(...args){return {async run(){return sql.prepare(q).run(...args)},async first(){return sql.prepare(q).get(...args)||null},async all(){return {results:sql.prepare(q).all(...args)}}}}}}};
 for(const n of [1,2]){
  sql.prepare('INSERT INTO players(id,display_name) VALUES(?,?)').run(id(n),'Piloto '+n);
  sql.prepare('INSERT INTO player_identities(provider,provider_subject,player_id) VALUES(?,?,?)').run('google_play_games','fixture-'+n,id(n));
  sql.prepare('INSERT INTO player_saves(player_id,revision,payload) VALUES(?,?,?)').run(id(n),1,JSON.stringify({gold:500000,level:n+10}));
  sql.prepare('INSERT INTO account_ship_grants(player_id,ship_id,reason) VALUES(?,?,?)').run(id(n),'ship','fixture');
  sql.prepare('INSERT INTO player_backup_tests(player_id,payload,bytes) VALUES(?,?,?)').run(id(n),'{}',2);
  sql.prepare('INSERT INTO player_light_backup_tests(player_id,payload,bytes) VALUES(?,?,?)').run(id(n),'{}',2);
  sql.prepare('INSERT INTO gift_code_attempts VALUES(?,?,?)').run(id(n),1,1);
  sql.prepare("INSERT INTO privacy_deletion_requests VALUES(?,?,?,'pending')").run(id(n),id(10+n),1);
 }
 const rewards=JSON.stringify({autoTime:{autoPro:60}});
 sql.prepare('INSERT INTO gift_codes VALUES(?,?,2,NULL,1,0)').run('CODE',rewards);
 for(const n of [1,2])sql.prepare('INSERT INTO gift_code_claims VALUES(?,?,?,?)').run('CODE',id(n),rewards,1);
 sql.prepare("INSERT INTO clans(realm,id,name,name_key,tag,created_at) VALUES('normal','one','Test Clan','test clan','TEST',1)").run();
 sql.prepare("INSERT INTO clan_members VALUES('normal',?,'one','leader',1),('normal',?,'one','officer',2)").run(id(1),id(2));
 sql.prepare("INSERT INTO clan_chat_messages VALUES('normal','one','a',?,'texto A',1),('normal','one','b',?,'texto B',2)").run(id(1),id(2));
 sql.prepare("INSERT INTO clan_mission_events VALUES('normal',?,?,'one',1,'nexo',1)").run(id(20),id(1));
 sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1);
 return {sql,db};
}
async function prepareSharedData(db){
 await preserveClanInvitations(db,id(1),id(11));await removeClanMembership(db,'normal',id(1));
 await unlinkClanChatAuthor(db,id(1));await preserveClanMissionTotals(db,id(1),id(11));
 await preserveClanSharedRecords(db,id(1),id(11));
}
test('esquema D1 real sin datos: sucesión y borrado parcial preservan la otra cuenta',async()=>{
 const {sql,db}=fixture();try{
  const b={save:sql.prepare('SELECT payload,revision FROM player_saves WHERE player_id=?').get(id(2)),balance:sql.prepare('SELECT * FROM auto_pro_balances WHERE player_id=?').get(id(2))};
  await prepareSharedData(db);
  assert.deepEqual(await removePrivateDataStep(db,id(1),id(11)),{status:'private_step_applied',accountDeleted:false});
  for(const table of ['player_saves','player_backup_tests','player_light_backup_tests','level_history','save_audit','account_ship_grants','gift_code_claims','gift_code_attempts','auto_pro_balances','auto_pro_usage'])assert.equal(sql.prepare(`SELECT COUNT(*) n FROM ${table} WHERE player_id=?`).get(id(1)).n,0,table);
  assert.deepEqual(sql.prepare('SELECT payload,revision FROM player_saves WHERE player_id=?').get(id(2)),b.save);
  assert.deepEqual(sql.prepare('SELECT * FROM auto_pro_balances WHERE player_id=?').get(id(2)),b.balance);
  assert.equal(sql.prepare('SELECT role FROM clan_members WHERE account_id=?').get(id(2)).role,'leader');
  assert.equal(sql.prepare("SELECT author FROM clan_chat_messages WHERE id='a'").get().author,'deleted-account');
  assert.equal(sql.prepare("SELECT author FROM clan_chat_messages WHERE id='b'").get().author,id(2));
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_retired_mission_events WHERE event_id=?').get(id(20)).n,1);
  assert.equal(sql.prepare("SELECT uses FROM gift_code_retired_uses WHERE code='CODE'").get().uses,1);
  assert.ok(sql.prepare('SELECT 1 FROM player_identities WHERE player_id=?').get(id(1)));
  await preserveClanMissionTotals(db,id(1),id(11));await removePrivateDataStep(db,id(1),id(11));
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_retired_mission_events WHERE event_id=?').get(id(20)).n,1);
  assert.equal(sql.prepare("SELECT uses FROM gift_code_retired_uses WHERE code='CODE'").get().uses,1);
 }finally{sql.close()}
});
test('esquema D1 real sin datos: un fallo revierte el paso privado y permite reintentar',async()=>{
 const {sql,db}=fixture();try{
  await prepareSharedData(db);
  const tables=['player_saves','player_backup_tests','player_light_backup_tests','level_history','save_audit','account_ship_grants','gift_code_claims','gift_code_attempts','auto_pro_balances','auto_pro_usage'];
  const snapshot=account=>Object.fromEntries(tables.map(table=>[table,sql.prepare(`SELECT COUNT(*) n FROM ${table} WHERE player_id=?`).get(account).n]));
  const beforeA=snapshot(id(1)),beforeB=snapshot(id(2));
  sql.exec("CREATE TRIGGER simulated_failure BEFORE DELETE ON player_saves BEGIN SELECT RAISE(ABORT,'simulated_failure'); END");
  await assert.rejects(removePrivateDataStep(db,id(1),id(11)),/simulated_failure/);
  assert.deepEqual(snapshot(id(1)),beforeA);assert.deepEqual(snapshot(id(2)),beforeB);
  assert.equal(sql.prepare("SELECT COUNT(*) n FROM gift_code_retired_uses WHERE code='CODE'").get().n,0);
  sql.exec('DROP TRIGGER simulated_failure');await removePrivateDataStep(db,id(1),id(11));
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM player_saves WHERE player_id=?').get(id(1)).n,0);
  assert.equal(sql.prepare("SELECT uses FROM gift_code_retired_uses WHERE code='CODE'").get().uses,1);
  assert.deepEqual(snapshot(id(2)),beforeB);
 }finally{sql.close()}
});
