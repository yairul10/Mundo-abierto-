// TEST ONLY: new disposable D1 database and DO namespace with fake accounts.
// Never bind this Worker to a game database, room or production namespace.
import {SharedWorld} from '../../../server/pvp/shared-world.mjs';
import {initChat} from '../../../server/pvp/chat.mjs';
import {sweepHeldRoomSessions} from '../../../server/privacy/room-session-sweep.mjs';
import {detachAccountChats} from '../../../server/privacy/chat-detachment-sweep.mjs';
import {preserveClanInvitations} from '../../../server/privacy/clan-invitation-step.mjs';
import {removeClanMembership} from '../../../server/privacy/clan-removal.mjs';
import {unlinkClanChatAuthor} from '../../../server/privacy/clan-chat-author.mjs';
import {preserveClanMissionTotals} from '../../../server/privacy/clan-mission-step.mjs';
import {preserveClanSharedRecords} from '../../../server/privacy/clan-shared-step.mjs';
import {removePrivateDataStep} from '../../../server/privacy/private-data-step.mjs';
import {removeHeldRoomPresence} from '../../../server/privacy/room-presence-step.mjs';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002',R='00000000-0000-4000-8000-000000000011',E='00000000-0000-4000-8000-000000000021';
const assert=(condition,name)=>{if(!condition)throw Error('fixture_assertion:'+name)};
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
export class FullFlowRoom extends SharedWorld{
 async enter(body){return super.enter(body)}
 async revokeHeldAccount(id){return super.revokeHeldAccount(id)}
 async drainHeldClanOutbox(id){return super.drainHeldClanOutbox(id)}
 async detachHeldRoomChat(id){return super.detachHeldRoomChat(id)}
 async detachHeldGlobalChat(id){return super.detachHeldGlobalChat(id)}
 async removeFixturePresence(accountId){return removeHeldRoomPresence({ctx:this.ctx,db:this.env.CLANS_DB,accountId,getWorld:()=>this.worldLoad(),getSockets:()=>this.ctx.getWebSockets(),persist:next=>{
  if(next.critical||next.bossRewards?.length||next.pendingKills?.length||next.botVolleys?.length)throw Error('fixture_pending_checkpoint');
  const serialized=JSON.stringify({...next,botVolleys:[],bossRewards:[],pendingKills:[],critical:false});
  this.ctx.storage.transactionSync(()=>this.ctx.storage.sql.exec('INSERT INTO shared_world(id,data) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',serialized));
  this.memory=next;this.lastCheckpoint=Date.now();
 }})}
 // Only the disposable fixture calls this to model a late persisted write.
 injectFixturePresence(pilotId){
  if(!/^[a-f0-9]{24}$/.test(pilotId))throw Error('invalid_fixture_pilot');
  const next=structuredClone(this.worldLoad());
  if(next.players.some(p=>p.accountId===A))throw Error('fixture_already_present');
  next.players.push({id:pilotId,accountId:A,connected:false,token:null});
  const serialized=JSON.stringify({...next,botVolleys:[],bossRewards:[],pendingKills:[],critical:false});
  this.ctx.storage.transactionSync(()=>this.ctx.storage.sql.exec('INSERT INTO shared_world(id,data) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',serialized));
  this.memory=next;this.lastCheckpoint=Date.now();return true;
 }
 seedChat(global){initChat(this.ctx);const s=this.ctx.storage.sql;
  s.exec('INSERT OR REPLACE INTO chat_messages(id,author,name,text,time) VALUES(?,?,?,?,?)','a',A,'A','mensaje A',1);
  s.exec('INSERT OR REPLACE INTO chat_messages(id,author,name,text,time) VALUES(?,?,?,?,?)','b',B,'B','mensaje B',2);
  s.exec('INSERT OR REPLACE INTO chat_reports(id,reporter,message_id,reason,created_at) VALUES(?,?,?,?,?)','r1',B,'a','reporte B',1);
  s.exec('INSERT OR REPLACE INTO chat_reports(id,reporter,message_id,reason,created_at) VALUES(?,?,?,?,?)','r2',A,'b','reporte A',2);
  if(global){s.exec('CREATE TABLE IF NOT EXISTS global_chat_sessions(id TEXT PRIMARY KEY,data TEXT NOT NULL,updated INTEGER NOT NULL)');s.exec('INSERT OR REPLACE INTO global_chat_sessions VALUES(?,?,?)',A,'{}',1);s.exec('INSERT OR REPLACE INTO global_chat_sessions VALUES(?,?,?)',B,'{}',1)}return true;
 }
 seedOutbox(){const s=this.ctx.storage.sql;const make=accountId=>JSON.stringify({realm:'normal',accountId,eventId:accountId===A?E:'00000000-0000-4000-8000-000000000022',kind:'nexo',time:Date.now()});s.exec('INSERT OR REPLACE INTO clan_mission_outbox VALUES(?,?)','a',make(A));s.exec('INSERT OR REPLACE INTO clan_mission_outbox VALUES(?,?)','b',make(B));return true}
 failWrites(){this.ctx.storage.sql.exec("CREATE TRIGGER test_write_failure BEFORE UPDATE ON shared_world BEGIN SELECT RAISE(ABORT,'fixture_checkpoint_failure'); END");return true}
 resumeWrites(){this.ctx.storage.sql.exec('DROP TRIGGER IF EXISTS test_write_failure');return true}
 inspect(){const s=this.worldLoad(),q=this.ctx.storage.sql;return {players:s.players.map(p=>({accountId:p.accountId,token:p.token,connected:p.connected})),outbox:q.exec('SELECT id FROM clan_mission_outbox ORDER BY id').toArray()}}
 chatState(global){const q=this.ctx.storage.sql,one=(sql,...args)=>q.exec(sql,...args).toArray();return {a:one("SELECT author FROM chat_messages WHERE id='a'")[0]?.author,b:one("SELECT author FROM chat_messages WHERE id='b'")[0]?.author,reports:one('SELECT COUNT(*) AS n FROM chat_reports')[0]?.n,reportB:one("SELECT reporter FROM chat_reports WHERE id='r1'")[0]?.reporter,sessionsB:global?one('SELECT COUNT(*) AS n FROM global_chat_sessions WHERE id=?',B)[0]?.n:null}}
 query(sql,params){if(typeof sql!=='string'||!/^SELECT /i.test(sql)||/[;]|--|\/\*/.test(sql)||!Array.isArray(params))throw Error('fixture_query_rejected');return this.ctx.storage.sql.exec(sql,...params).toArray()}
}
const enterBody=id=>({accountId:id,realm:'normal',shipId:'aurora',clientVersion:5,name:id===A?'A':'B'});
async function open(room,ticket){const r=await room.fetch('https://room.invalid/',{headers:{Upgrade:'websocket','Sec-WebSocket-Protocol':'mundo-world-v1,'+ticket}});assert(r.status===101&&r.webSocket,'socket_open');r.webSocket.accept();return r.webSocket}
export default {async fetch(req,env){
 if(env.FIXTURE_ONLY!=='yes'||new URL(req.url).pathname!==env.TEST_PATH)return new Response('not found',{status:404});
 let sockB,stage='start';try{
  const db=env.CLANS_DB,rooms=env.ROOMS,room=rooms.getByName('full-flow-room'),normal=rooms.getByName('global-chat-normal'),test=rooms.getByName('global-chat-test');
  if(new URL(req.url).searchParams.get('phase')==='warm'){
   stage='warm_global_normal';await normal.seedChat(true);
   stage='warm_global_test';await test.seedChat(true);
   return Response.json({ok:true,phase:'warm',globalChats:2},{headers:{'cache-control':'no-store'}});
  }
  stage='enter_room';
  const a=await room.enter(enterBody(A)),b=await room.enter(enterBody(B));assert(a.token&&b.token,'tickets');
  stage='open_sockets';
  const sockA=await open(room,a.token);sockB=await open(room,b.token);const close=new Promise(resolve=>sockA.addEventListener('close',e=>resolve(e.code)));
  stage='seed_room_chat';await room.seedChat(false);
  stage='verify_warmed_global_chats';for(const obj of [normal,test]){const c=await obj.chatState(true);assert(c.a===A&&c.b===B&&c.reports===2,'global_chat_not_prepared')}
  stage='pause_and_seed_outbox';
  await db.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').bind(A,Date.now()).run();await room.seedOutbox();
  stage='room_failure';
  await room.failWrites();let failed=false;try{await room.revokeHeldAccount(A)}catch(e){failed=String(e?.message||e).includes('fixture_checkpoint_failure')};assert(failed,'room_failure');
  const afterFailure=await room.inspect();assert(afterFailure.outbox.some(x=>x.id==='a'),'event_kept_on_failure');assert((await db.prepare('SELECT COUNT(*) AS n FROM player_saves WHERE player_id=?').bind(A).first()).n===1,'save_kept_on_failure');
  stage='room_retry';await room.resumeWrites();const roomId=String(rooms.idFromName('full-flow-room'));
  const sweep=await sweepHeldRoomSessions({db,accountId:A,pilotId:'a'.repeat(24),namespaces:['rooms'],listObjects:async()=>({objects:[{id:roomId}],cursor:null}),queryObject:async(_ns,_id,sql,params)=>room.query(sql,params),revokeRoom:async(_ns,_id,id)=>room.revokeHeldAccount(id),drainRoom:async(_ns,_id,id)=>room.drainHeldClanOutbox(id)});
  assert(sweep.passSucceeded&&sweep.needsReview&&!sweep.missions.pending&&!sweep.missions.unresolved&&!sweep.missions.unclassified,'room_retry_and_outbox:'+JSON.stringify({errors:sweep.errors,inventoryErrors:sweep.inventory.errors,missions:sweep.missions}));
  assert((await db.prepare('SELECT COUNT(*) AS n FROM clan_mission_events WHERE account_id=? AND event_id=?').bind(A,E).first()).n===1,'own_mission_saved_once');assert(await Promise.race([close,pause(2000).then(()=>0)])===1008,'a_socket_closed');
  const state=await room.inspect();assert(!state.players.find(p=>p.accountId===A)?.token&&state.players.find(p=>p.accountId===B)?.token===b.token,'tickets_isolated');
  const otherMission=(await db.prepare('SELECT COUNT(*) AS n FROM clan_mission_events WHERE account_id=? AND event_id=?').bind(B,'00000000-0000-4000-8000-000000000022').first()).n;
  assert(state.outbox.some(x=>x.id==='b')||otherMission===1,'other_mission_preserved');
  const pong=new Promise(resolve=>sockB.addEventListener('message',e=>{try{const m=JSON.parse(e.data);if(m.type==='pong'&&m.echo===42)resolve(true)}catch{}}));sockB.send(JSON.stringify({type:'ping',time:42}));assert(await Promise.race([pong,pause(2000).then(()=>false)]),'b_alive');
  stage='detach_chats';const chats=await detachAccountChats({db,accountId:A,binding:rooms,verifiedRoomIds:[roomId]});assert(chats.passSucceeded&&!chats.coverageVerified&&!chats.readyForDeletion,'chat_detachment');
  for(const [obj,global] of [[room,false],[normal,true],[test,true]]){const c=await obj.chatState(global);assert(c.a==='deleted-message:a'&&c.b===B&&c.reports===2&&c.reportB===B&&(!global||c.sessionsB===1),'chat_preserved')}
  stage='shared_d1';await preserveClanInvitations(db,A,R);await removeClanMembership(db,'normal',A);await unlinkClanChatAuthor(db,A);await preserveClanMissionTotals(db,A,R);await preserveClanSharedRecords(db,A,R);
  await db.prepare("CREATE TRIGGER test_private_failure BEFORE DELETE ON player_saves BEGIN SELECT RAISE(ABORT,'fixture_private_failure'); END").run();let denied=false;try{await removePrivateDataStep(db,A,R)}catch{denied=true}
  assert(denied&&(await db.prepare('SELECT COUNT(*) AS n FROM player_saves WHERE player_id=?').bind(A).first()).n===1,'private_rollback');
  stage='private_d1_retry';await db.prepare('DROP TRIGGER test_private_failure').run();await removePrivateDataStep(db,A,R);await removePrivateDataStep(db,A,R);
  const result=await db.prepare("SELECT (SELECT COUNT(*) FROM player_saves WHERE player_id=?) AS a_save,(SELECT COUNT(*) FROM player_saves WHERE player_id=?) AS b_save,(SELECT COUNT(*) FROM account_ship_grants WHERE player_id=?) AS b_ship,(SELECT COUNT(*) FROM player_identities WHERE player_id=?) AS a_identity,(SELECT role FROM clan_members WHERE account_id=?) AS b_role,(SELECT COUNT(*) FROM clan_retired_mission_events WHERE event_id=?) AS mission,(SELECT uses FROM gift_code_retired_uses WHERE code='CODE') AS gifts").bind(A,B,B,A,B,E).first();
  assert(result.a_save===0&&result.b_save===1&&result.b_ship===1&&result.a_identity===1&&result.b_role==='leader'&&result.mission===1&&result.gifts===1,'d1_final');
  return Response.json({ok:true,realD1:true,realSharedWorld:true,realWebSockets:true,roomFailureRetry:true,missionPreserved:true,chatsDetached:true,otherPlayerPreserved:true,privateFailureRetry:true,identityRetained:true,discoverySimulated:true,fullDeletion:false},{headers:{'cache-control':'no-store'}});
 }catch(e){return Response.json({ok:false,stage,error:String(e?.stack||e)},{status:500,headers:{'cache-control':'no-store'}})}finally{try{sockB?.close(1000,'fixture_done')}catch{}}
}};
