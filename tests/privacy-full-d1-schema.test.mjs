import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {preserveClanInvitations} from '../server/privacy/clan-invitation-step.mjs';
import {removeClanMembership} from '../server/privacy/clan-removal.mjs';
import {unlinkClanChatAuthor} from '../server/privacy/clan-chat-author.mjs';
import {preserveClanMissionTotals} from '../server/privacy/clan-mission-step.mjs';
import {preserveClanSharedRecords} from '../server/privacy/clan-shared-step.mjs';
import {removePrivateDataStep} from '../server/privacy/private-data-step.mjs';
import {sweepHeldRoomSessions} from '../server/privacy/room-session-sweep.mjs';
import {revokeHeldRoomSessions} from '../server/privacy/room-session-revocation.mjs';
import {drainKnownClanOutbox} from '../server/privacy/clan-outbox-step.mjs';
import {detachAccountChats} from '../server/privacy/chat-detachment-sweep.mjs';
import {detachHeldRoomChat} from '../server/privacy/room-chat-detachment.mjs';
import {revokeHeldGlobalChat} from '../server/pvp/global-chat.mjs';
import {initChat} from '../server/pvp/chat.mjs';
import worker from '../server/cloud-save/play-games-identity-worker.mjs';
import {removeFixedFixtureIdentity} from './fixtures/privacy-final-identity-fixture.mjs';
import {runFixtureDeletion} from './fixtures/privacy-deletion-coordinator.mjs';
import {inventoryRooms} from '../server/privacy/room-inventory.mjs';
import {removeHeldRoomPresence} from '../server/privacy/room-presence-step.mjs';
import {stageHeldRoomChat} from '../server/privacy/room-chat-manifest.mjs';
import {inspectFixtureChatReview,completeFixtureChatReview} from './fixtures/privacy-room-manual-review.mjs';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
 sql.exec(readFileSync(new URL('./fixtures/privacy-d1-schema-20261230.sql',import.meta.url),'utf8'));
 for(const name of ['0001-deletion-requests','0002-clan-removal','0003-account-holds','0004-account-rooms','0005-gift-retired-uses','0006-clan-chat-authors','0007-private-data-step','0008-web-google-flow','0009-clan-mission-aggregate','0010-clan-invitation-guard','0011-clan-invitation-preserve','0012-clan-shared-records'])sql.exec(readFileSync(new URL('../server/privacy/'+name+'.sql',import.meta.url),'utf8'));
 sql.exec("CREATE TABLE privacy_fixture_marker(id TEXT PRIMARY KEY); INSERT INTO privacy_fixture_marker VALUES('isolated-fixture-only')");
 sql.exec(readFileSync(new URL('./fixtures/privacy-final-d1-fixture.sql',import.meta.url),'utf8'));
 const db={prepare(q){return {bind(...args){return {async run(){const result=sql.prepare(q).run(...args);return {...result,meta:{changes:Number(result.changes)}}},async first(){return sql.prepare(q).get(...args)||null},async all(){return {results:sql.prepare(q).all(...args)}}}}}}};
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

test('esquema D1 completo: sala, chat y paso privado conservan a B y permiten reintentos',async()=>{
 const {sql,db}=fixture();db.batch=async statements=>Promise.all(statements.map(s=>s.run()));
 const stores=[new DatabaseSync(':memory:'),new DatabaseSync(':memory:'),new DatabaseSync(':memory:')];
 try{
  const beforeB={save:sql.prepare('SELECT payload,revision FROM player_saves WHERE player_id=?').get(id(2)),balance:sql.prepare('SELECT * FROM auto_pro_balances WHERE player_id=?').get(id(2))};
  function context(store){return {storage:{sql:{exec(q,...args){const stmt=store.prepare(q);if(stmt.columns().length){const rows=stmt.all(...args);return {toArray:()=>rows,rowsWritten:0}}const result=stmt.run(...args);return {toArray:()=>[],rowsWritten:result.changes}}},transactionSync(fn){store.exec('BEGIN');try{const r=fn();store.exec('COMMIT');return r}catch(e){store.exec('ROLLBACK');throw e}}},getWebSockets:()=>[]}}
  const contexts=stores.map(context);contexts.forEach(initChat);
  stores[0].exec('CREATE TABLE clan_mission_outbox(id TEXT PRIMARY KEY,event TEXT NOT NULL)');
  const event=(account,n)=>JSON.stringify({realm:'normal',accountId:account,eventId:id(n),kind:'nexo',time:1000});
  stores[0].prepare('INSERT INTO clan_mission_outbox VALUES(?,?),(?,?)').run('a',event(id(1),21),'b',event(id(2),22));
  for(const [i,store] of stores.entries()){
   store.prepare('INSERT INTO chat_messages(id,author,name,text,time) VALUES(?,?,?,?,?),(?,?,?,?,?)').run('a',id(1),'A','mensaje A',1,'b',id(2),'B','mensaje B',2);
   store.prepare('INSERT INTO chat_reports(id,reporter,message_id,reason,created_at) VALUES(?,?,?,?,?),(?,?,?,?,?)').run('r1',id(2),'a','razón B',1,'r2',id(1),'b','razón A',2);
   if(i){store.exec('CREATE TABLE global_chat_sessions(id TEXT PRIMARY KEY,data TEXT NOT NULL,updated INTEGER NOT NULL)');store.prepare("INSERT INTO global_chat_sessions VALUES(?,'{}',1),(?,'{}',1)").run(id(1),id(2))}
  }
  const roomId='3'.repeat(64),globalIds=['1'.repeat(64),'2'.repeat(64)],world={players:[{id:'a',accountId:id(1),token:'ticket-a'},{id:'b',accountId:id(2),token:'ticket-b'}]};
  const sockets=world.players.map(player=>({id:player.id,closed:false,deserializeAttachment(){return {id:this.id}},close(){this.closed=true}}));
  let savedTicket='ticket-a',failSave=true,drainCount=0;
  const revoke=()=>revokeHeldRoomSessions({db,accountId:id(1),world,sockets,save(){if(failSave)throw Error('fixture_failure');savedTicket=world.players[0].token},async disconnect(){}});
  const sweep=()=>sweepHeldRoomSessions({db,accountId:id(1),pilotId:'a'.repeat(24),namespaces:['rooms'],listObjects:async()=>({objects:[{id:roomId}],cursor:null}),queryObject:async(_ns,_id,q,args)=>stores[0].prepare(q).all(...args).map(x=>({...x})),revokeRoom:revoke,drainRoom:async()=>{drainCount++;return drainKnownClanOutbox({ctx:contexts[0],db,accountId:id(1)})}});
  const failure=await sweep();assert.equal(failure.passSucceeded,false);assert.equal(drainCount,0);assert.equal(savedTicket,'ticket-a');assert.ok(sql.prepare('SELECT 1 FROM player_saves WHERE player_id=?').get(id(1)));
  failSave=false;const result=await sweep();assert.equal(result.passSucceeded,true);assert.equal(result.needsReview,true);assert.equal(result.missions.saved,1);assert.equal(savedTicket,null);
  assert.equal(sockets[0].closed,true);assert.equal(sockets[1].closed,false);assert.equal(world.players[1].token,'ticket-b');assert.ok(stores[0].prepare("SELECT 1 FROM clan_mission_outbox WHERE id='b'").get());
  const binding={idFromName:name=>name.endsWith('-test')?globalIds[1]:globalIds[0],idFromString:x=>x,get:objectId=>{
   if(objectId===roomId)return {detachHeldRoomChat:accountId=>detachHeldRoomChat({ctx:contexts[0],db,accountId,world,sockets,save(){},async disconnect(){}})};
   const index=globalIds.indexOf(objectId);if(index<0)throw Error('unknown_test_object');return {detachHeldGlobalChat:accountId=>revokeHeldGlobalChat({ctx:contexts[index+1],db,accountId,detachIdentity:true})};
  }};
  const detach=()=>detachAccountChats({db,accountId:id(1),binding,verifiedRoomIds:[roomId]});
  stores[1].exec("CREATE TRIGGER test_failure BEFORE UPDATE ON chat_reports BEGIN SELECT RAISE(ABORT,'fixture_failure'); END");
  const chatFailure=await detach();assert.equal(chatFailure.passSucceeded,false);assert.equal(chatFailure.readyForDeletion,false);assert.ok(sql.prepare('SELECT 1 FROM player_saves WHERE player_id=?').get(id(1)));
  stores[1].exec('DROP TRIGGER test_failure');const chatRetry=await detach();assert.equal(chatRetry.passSucceeded,true);assert.equal(chatRetry.coverageVerified,false);
  for(const [i,store] of stores.entries()){
   assert.equal(store.prepare("SELECT author FROM chat_messages WHERE id='a'").get().author,'deleted-message:a');assert.equal(store.prepare("SELECT author FROM chat_messages WHERE id='b'").get().author,id(2));
   assert.equal(store.prepare('SELECT COUNT(*) n FROM chat_reports').get().n,2);assert.equal(store.prepare("SELECT reporter FROM chat_reports WHERE id='r1'").get().reporter,id(2));
   if(i)assert.equal(store.prepare('SELECT COUNT(*) n FROM global_chat_sessions WHERE id=?').get(id(2)).n,1);
  }
  await prepareSharedData(db);sql.exec("CREATE TRIGGER test_private_failure BEFORE DELETE ON player_saves BEGIN SELECT RAISE(ABORT,'fixture_failure'); END");
  await assert.rejects(removePrivateDataStep(db,id(1),id(11)),/fixture_failure/);assert.ok(sql.prepare('SELECT 1 FROM player_saves WHERE player_id=?').get(id(1)));
  sql.exec('DROP TRIGGER test_private_failure');await removePrivateDataStep(db,id(1),id(11));await removePrivateDataStep(db,id(1),id(11));
  for(const table of ['player_saves','player_backup_tests','player_light_backup_tests','level_history','account_ship_grants','gift_code_claims','auto_pro_balances'])assert.equal(sql.prepare(`SELECT COUNT(*) n FROM ${table} WHERE player_id=?`).get(id(1)).n,0,table);
  assert.deepEqual(sql.prepare('SELECT payload,revision FROM player_saves WHERE player_id=?').get(id(2)),beforeB.save);assert.deepEqual(sql.prepare('SELECT * FROM auto_pro_balances WHERE player_id=?').get(id(2)),beforeB.balance);
  for(const table of ['player_backup_tests','player_light_backup_tests','account_ship_grants','gift_code_claims'])assert.equal(sql.prepare(`SELECT COUNT(*) n FROM ${table} WHERE player_id=?`).get(id(2)).n,1,table);
  assert.equal(sql.prepare('SELECT role FROM clan_members WHERE account_id=?').get(id(2)).role,'leader');assert.equal(sql.prepare("SELECT author FROM clan_chat_messages WHERE id='b'").get().author,id(2));
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_retired_mission_events WHERE event_id=?').get(id(21)).n,1);assert.equal(sql.prepare("SELECT uses FROM gift_code_retired_uses WHERE code='CODE'").get().uses,1);
  assert.ok(sql.prepare('SELECT 1 FROM player_identities WHERE player_id=?').get(id(1)));
  // This last operation is test-only and does not certify any external store.
  removeFixedFixtureIdentity(sql,id(1),id(11));
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM players WHERE id=?').get(id(1)).n,0);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM player_identities WHERE player_id=?').get(id(1)).n,0);
  assert.deepEqual(sql.prepare('SELECT payload,revision FROM player_saves WHERE player_id=?').get(id(2)),beforeB.save);
 }finally{stores.forEach(store=>store.close());sql.close()}
});

test('identidad ficticia: eliminación atómica y sesión antigua rechazada después de un fallo',async()=>{
 const {sql,db}=fixture(),oldFetch=globalThis.fetch;
 const env={DB:db,GOOGLE_CLIENT_ID:'fixture',GOOGLE_CLIENT_SECRET:'fixture',SESSION_SIGNING_KEY:'fixture-only-secret'};
 globalThis.fetch=async url=>String(url)==='https://oauth2.googleapis.com/token'?Response.json({access_token:'fake-token'}):Response.json({playerId:'fixture-1',displayName:'A'});
 const request=(path,method='GET',token=null,body=undefined)=>worker.fetch(new Request('https://example.test'+path,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},...(body?{body:JSON.stringify(body)}:{})}),env);
 try{
  const bSave=sql.prepare('SELECT payload,revision FROM player_saves WHERE player_id=?').get(id(2));
  sql.prepare('DELETE FROM privacy_account_holds WHERE player_id=?').run(id(1));
  const initial=await request('/v1/play-games/session','POST',null,{code:'fixture-code'});assert.equal(initial.status,200);
  const oldSession=await initial.json();assert.equal(oldSession.playerId,id(1));
  sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1);
  assert.throws(()=>removeFixedFixtureIdentity(sql,id(2),id(11)),/fixture_accounts_only/);
  assert.throws(()=>removeFixedFixtureIdentity(sql,id(1),id(11)),/fixture_references_remaining/);
  assert.ok(sql.prepare('SELECT 1 FROM player_identities WHERE player_id=?').get(id(1)));
  await prepareSharedData(db);await removePrivateDataStep(db,id(1),id(11));
  sql.exec("CREATE TRIGGER final_fixture_failure BEFORE DELETE ON players BEGIN SELECT RAISE(ABORT,'fixture_final_failure'); END");
  assert.throws(()=>removeFixedFixtureIdentity(sql,id(1),id(11)),/fixture_final_failure/);
  assert.ok(sql.prepare('SELECT 1 FROM player_identities WHERE player_id=?').get(id(1)));
  assert.ok(sql.prepare('SELECT 1 FROM privacy_deletion_requests WHERE player_id=?').get(id(1)));
  assert.ok(sql.prepare('SELECT 1 FROM privacy_account_holds WHERE player_id=?').get(id(1)));
  sql.exec('DROP TRIGGER final_fixture_failure');
  assert.deepEqual(removeFixedFixtureIdentity(sql,id(1),id(11)),{status:'fixture_identity_removed'});
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM players WHERE id=?').get(id(1)).n,0);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM player_identities WHERE player_id=?').get(id(1)).n,0);
  assert.equal((await request('/v1/play-games/me','GET',oldSession.sessionToken)).status,401);
  assert.equal((await request('/v1/play-games/save','PUT',oldSession.sessionToken,{revision:1,progress:{level:11}})).status,401);
  const fresh=await request('/v1/play-games/session','POST',null,{code:'fixture-code'});assert.equal(fresh.status,200);
  const replacement=await fresh.json();assert.notEqual(replacement.playerId,id(1));assert.notEqual(replacement.playerId,id(2));
  const newSave=await request('/v1/play-games/save','GET',replacement.sessionToken);assert.equal((await newSave.json()).save,null);
  assert.deepEqual(sql.prepare('SELECT payload,revision FROM player_saves WHERE player_id=?').get(id(2)),bSave);
  assert.equal(sql.prepare('SELECT role FROM clan_members WHERE account_id=?').get(id(2)).role,'leader');
 }finally{globalThis.fetch=oldFetch;sql.close()}
});

test('coordinador ficticio se detiene en cada fallo y completa un reintento sin afectar a B',async()=>{
 const {sql,db}=fixture();db.batch=async statements=>Promise.all(statements.map(s=>s.run()));
 const stores=[new DatabaseSync(':memory:'),new DatabaseSync(':memory:'),new DatabaseSync(':memory:')];
 try{
  const bSave=sql.prepare('SELECT payload,revision FROM player_saves WHERE player_id=?').get(id(2));
  const makeContext=store=>({storage:{sql:{exec(q,...args){const stmt=store.prepare(q);if(stmt.columns().length){const rows=stmt.all(...args);return {toArray:()=>rows,rowsWritten:0}}const r=stmt.run(...args);return {toArray:()=>[],rowsWritten:r.changes}}},transactionSync(fn){store.exec('BEGIN');try{const r=fn();store.exec('COMMIT');return r}catch(e){store.exec('ROLLBACK');throw e}}},getWebSockets:()=>[]});
  const contexts=stores.map(makeContext);contexts.forEach(initChat);stores[0].exec('CREATE TABLE clan_mission_outbox(id TEXT PRIMARY KEY,event TEXT NOT NULL)');
  stores[0].prepare('INSERT INTO clan_mission_outbox VALUES(?,?),(?,?)').run('a',JSON.stringify({realm:'normal',accountId:id(1),eventId:id(21),kind:'nexo',time:1000}),'b',JSON.stringify({realm:'normal',accountId:id(2),eventId:id(22),kind:'nexo',time:1000}));
  for(const [i,store] of stores.entries()){
   store.prepare('INSERT INTO chat_messages(id,author,name,text,time) VALUES(?,?,?,?,?),(?,?,?,?,?)').run('a',id(1),'A','A',1,'b',id(2),'B','B',2);
   store.prepare('INSERT INTO chat_reports(id,reporter,message_id,reason,created_at) VALUES(?,?,?,?,?),(?,?,?,?,?)').run('r1',id(2),'a','B',1,'r2',id(1),'b','A',2);
   if(i){store.exec('CREATE TABLE global_chat_sessions(id TEXT PRIMARY KEY,data TEXT NOT NULL,updated INTEGER NOT NULL)');store.prepare("INSERT INTO global_chat_sessions VALUES(?,'{}',1),(?,'{}',1)").run(id(1),id(2))}
  }
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('google-play:'+id(1)));
  const pilot=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('').slice(0,24);
  const roomId='3'.repeat(64),globalIds=['1'.repeat(64),'2'.repeat(64)];
  let world={players:[{id:pilot,accountId:id(1),token:'a'},{id:'b',accountId:id(2),token:'b'}]};
  stores[0].exec('CREATE TABLE shared_world(data TEXT NOT NULL)');stores[0].prepare('INSERT INTO shared_world VALUES(?)').run(JSON.stringify(world));
  const sockets=world.players.map(p=>({id:p.id,readyState:1,closed:false,deserializeAttachment(){return {id:this.id}},close(){this.closed=true;this.readyState=3}}));
  let failSave=true,savedTicket='a',drains=0;
  const revoke=()=>revokeHeldRoomSessions({db,accountId:id(1),world,sockets,save(){if(failSave)throw Error('fixture_failure');savedTicket=world.players[0].token},async disconnect(){}});
  const sweepRooms=()=>sweepHeldRoomSessions({db,accountId:id(1),pilotId:pilot,namespaces:['rooms'],listObjects:async()=>({objects:[{id:roomId}],cursor:null}),queryObject:async(_n,_id,q,args)=>stores[0].prepare(q).all(...args).map(x=>({...x})),revokeRoom:revoke,drainRoom:async()=>{drains++;return drainKnownClanOutbox({ctx:contexts[0],db,accountId:id(1)})}});
  const binding={idFromName:n=>n.endsWith('-test')?globalIds[1]:globalIds[0],idFromString:x=>x,get:objectId=>{
   if(objectId===roomId)return {detachHeldRoomChat:accountId=>detachHeldRoomChat({ctx:contexts[0],db,accountId,world,getWorld:()=>world,sockets,getSockets:()=>sockets,save(){},async disconnect(){},beforeDetach:()=>stageHeldRoomChat({ctx:contexts[0],db,accountId,requestId:id(11),getWorld:()=>world,getSockets:()=>sockets})})};
   const i=globalIds.indexOf(objectId);if(i<0)throw Error('unknown_fixture_room');return {detachHeldGlobalChat:accountId=>revokeHeldGlobalChat({ctx:contexts[i+1],db,accountId,detachIdentity:true})};
  }};
  const detachChats=()=>detachAccountChats({db,accountId:id(1),binding,verifiedRoomIds:[roomId]});
  let injectLate=false,scans=0;
  const verifyRooms=()=>{
   scans++;
   if(injectLate&&scans===2)stores[0].prepare('UPDATE shared_world SET data=?').run(JSON.stringify({players:[...world.players,{id:pilot,accountId:id(1)}]}));
   return inventoryRooms({accountId:id(1),pilotId:pilot,namespaces:['rooms'],listObjects:async()=>({objects:[{id:roomId}],cursor:null}),queryObject:async(_n,_id,q,args)=>stores[0].prepare(q).all(...args).map(x=>({...x}))});
  };
  const run=()=>runFixtureDeletion({sql,sweepRooms,detachChats,verifyRooms});
  let chatCalled=false;const incomplete={passSucceeded:true,roomsAttempted:1,errors:[],inventory:{scanSucceeded:true,errors:[],unclassified:[]},missions:{roomsAttempted:1,pending:1,unresolved:0,unclassified:0}};
  let guard=await runFixtureDeletion({sql,sweepRooms:async()=>incomplete,detachChats:async()=>{chatCalled=true},verifyRooms});assert.equal(guard.stage,'rooms');assert.equal(chatCalled,false);
  guard=await runFixtureDeletion({sql,sweepRooms:async()=>({...incomplete,missions:{...incomplete.missions,pending:0},inventory:{...incomplete.inventory,unclassified:[{table:'unknown'}]}}),detachChats:async()=>{chatCalled=true},verifyRooms});assert.equal(guard.stage,'rooms');assert.equal(chatCalled,false);
  guard=await runFixtureDeletion({sql,sweepRooms:async()=>{sql.prepare('DELETE FROM privacy_account_holds WHERE player_id=?').run(id(1));return {...incomplete,missions:{...incomplete.missions,pending:0}}},detachChats:async()=>{chatCalled=true},verifyRooms});assert.equal(guard.stage,'rooms');assert.equal(chatCalled,false);
  sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1);
  let result=await run();assert.equal(result.status,'blocked');assert.equal(result.stage,'rooms');assert.equal(drains,0);assert.equal(savedTicket,'a');
  assert.ok(sql.prepare('SELECT 1 FROM player_saves WHERE player_id=?').get(id(1)));assert.equal(sql.prepare('SELECT role FROM clan_members WHERE account_id=?').get(id(1)).role,'leader');
  failSave=false;stores[1].exec("CREATE TRIGGER fixture_chat_failure BEFORE UPDATE ON chat_reports BEGIN SELECT RAISE(ABORT,'fixture'); END");
  result=await run();assert.equal(result.status,'blocked');assert.equal(result.stage,'chats');assert.equal(savedTicket,null);assert.equal(sockets[1].closed,false);assert.ok(sql.prepare('SELECT 1 FROM player_saves WHERE player_id=?').get(id(1)));
  stores[1].exec('DROP TRIGGER fixture_chat_failure');
  result=await run();assert.equal(result.status,'blocked');assert.equal(result.stage,'room_review');
  assert.ok(sql.prepare('SELECT 1 FROM player_saves WHERE player_id=?').get(id(1)));assert.ok(sql.prepare('SELECT 1 FROM player_identities WHERE player_id=?').get(id(1)));
  // The experimental presence step uses a synchronous test checkpoint. It is
  // not yet wired to the real SharedWorld Durable Object.
  const removed=await removeHeldRoomPresence({ctx:contexts[0],db,accountId:id(1),getWorld:()=>world,getSockets:()=>sockets,persist:next=>{stores[0].prepare('UPDATE shared_world SET data=?').run(JSON.stringify(next));world=next}});
  assert.equal(removed.status,'presence_removed');assert.equal(world.players[0].accountId,id(2));
  result=await run();assert.equal(result.status,'blocked');assert.equal(result.stage,'room_review');
  assert.equal(stores[0].prepare('SELECT COUNT(*) n FROM privacy_room_chat_manifest').get().n,3);
  assert.ok(sql.prepare('SELECT 1 FROM player_identities WHERE player_id=?').get(id(1)));
  // Simulated preserve decisions, limited to the in-memory fixture. The proof
  // DB and room DB are separate; no cross-system atomicity is claimed.
  const review=inspectFixtureChatReview(stores[0],sql);
  const beforeMessages=stores[0].prepare('SELECT * FROM chat_messages ORDER BY id').all();
  const beforeReports=stores[0].prepare('SELECT * FROM chat_reports ORDER BY id').all();
  const decisions=review.items.map(({kind,id})=>({kind,id,decision:'preserve'}));
  assert.equal(completeFixtureChatReview(stores[0],review,decisions,sql).referencesRemoved,3);
  assert.deepEqual(stores[0].prepare('SELECT * FROM chat_messages ORDER BY id').all(),beforeMessages);
  assert.deepEqual(stores[0].prepare('SELECT * FROM chat_reports ORDER BY id').all(),beforeReports);
  // Even without a direct ID match, retained shared text needs review.
  stores[0].prepare('INSERT INTO chat_originals(message_id,text,name) VALUES(?,?,?)').run('fixture-review','texto ficticio','Cuenta eliminada');
  result=await run();assert.equal(result.status,'blocked');assert.equal(result.stage,'room_review');
  assert.ok(sql.prepare('SELECT 1 FROM player_identities WHERE player_id=?').get(id(1)));
  stores[0].prepare('DELETE FROM chat_originals WHERE message_id=?').run('fixture-review');
  sql.exec("CREATE TRIGGER fixture_private_failure BEFORE DELETE ON player_saves BEGIN SELECT RAISE(ABORT,'fixture'); END");
  result=await run();assert.equal(result.status,'blocked');assert.equal(result.stage,'private');assert.ok(sql.prepare('SELECT 1 FROM player_saves WHERE player_id=?').get(id(1)));assert.ok(sql.prepare('SELECT 1 FROM player_identities WHERE player_id=?').get(id(1)));
  sql.exec('DROP TRIGGER fixture_private_failure');sql.exec("CREATE TRIGGER fixture_identity_failure BEFORE DELETE ON players BEGIN SELECT RAISE(ABORT,'fixture'); END");
  result=await run();assert.equal(result.status,'blocked');assert.equal(result.stage,'fixture_identity');assert.ok(sql.prepare('SELECT 1 FROM player_identities WHERE player_id=?').get(id(1)));assert.ok(sql.prepare('SELECT 1 FROM privacy_account_holds WHERE player_id=?').get(id(1)));
  sql.exec('DROP TRIGGER fixture_identity_failure');
  scans=0;injectLate=true;result=await run();assert.equal(result.status,'blocked');assert.equal(result.stage,'room_review_final');
  assert.ok(sql.prepare('SELECT 1 FROM player_identities WHERE player_id=?').get(id(1)));assert.ok(sql.prepare('SELECT 1 FROM privacy_account_holds WHERE player_id=?').get(id(1)));
  injectLate=false;stores[0].prepare('UPDATE shared_world SET data=?').run(JSON.stringify(world));
  result=await run();assert.equal(result.status,'fixture_complete');assert.equal(result.productionReady,false);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM players WHERE id=?').get(id(1)).n,0);assert.equal(sql.prepare('SELECT role FROM clan_members WHERE account_id=?').get(id(2)).role,'leader');
  assert.deepEqual(sql.prepare('SELECT payload,revision FROM player_saves WHERE player_id=?').get(id(2)),bSave);assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_retired_mission_events WHERE event_id=?').get(id(21)).n,1);
  assert.equal(sql.prepare("SELECT uses FROM gift_code_retired_uses WHERE code='CODE'").get().uses,1);assert.ok(stores[0].prepare("SELECT 1 FROM clan_mission_outbox WHERE id='b'").get());
  for(const store of stores){assert.equal(store.prepare("SELECT author FROM chat_messages WHERE id='b'").get().author,id(2));assert.equal(store.prepare('SELECT COUNT(*) n FROM chat_reports').get().n,2)}
 }finally{stores.forEach(store=>store.close());sql.close()}
});

test('el coordinador de prueba rechaza una base SQLite en archivo',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'cosmos-fixture-')),sql=new DatabaseSync(join(dir,'test.sqlite'));
 try{
  let called=false;
  await assert.rejects(runFixtureDeletion({sql,sweepRooms:async()=>{called=true},detachChats:async()=>{called=true},verifyRooms:async()=>{called=true}}),/in_memory_fixture_required/);
  assert.throws(()=>removeFixedFixtureIdentity(sql,id(1),id(11)),/in_memory_fixture_required/);
  assert.equal(called,false);
 }finally{sql.close();rmSync(dir,{recursive:true,force:true})}
});
