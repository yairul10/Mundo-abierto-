// TEST ONLY: create a new D1 database and DO namespace for fixed fake accounts.
// This fixture tests the stopping rule. It never removes an identity.
import {FullFlowRoom} from './full-flow-worker.mjs';
import {runFixtureDeletionSteps} from '../privacy-deletion-coordinator-core.mjs';
import {sweepHeldRoomSessions} from '../../../server/privacy/room-session-sweep.mjs';
import {inventoryRooms} from '../../../server/privacy/room-inventory.mjs';
import {detachAccountChats} from '../../../server/privacy/chat-detachment-sweep.mjs';
export {FullFlowRoom};
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002';
const assert=(v,name)=>{if(!v)throw Error('fixture_assertion:'+name)};
const body=id=>({accountId:id,realm:'normal',shipId:'aurora',clientVersion:5,name:id===A?'A':'B'});
async function open(room,ticket){const r=await room.fetch('https://room.invalid/',{headers:{Upgrade:'websocket','Sec-WebSocket-Protocol':'mundo-world-v1,'+ticket}});assert(r.status===101&&r.webSocket,'socket_open');r.webSocket.accept();return r.webSocket}
export default {async fetch(req,env){
 if(env.FIXTURE_ONLY!=='yes'||new URL(req.url).pathname!==env.TEST_PATH)return new Response('not found',{status:404});
 let aSocket,bSocket,stage='start';try{
  const db=env.CLANS_DB,rooms=env.ROOMS,room=rooms.getByName('coordinator-room'),normal=rooms.getByName('global-chat-normal'),test=rooms.getByName('global-chat-test');
  const verifyFixture=async()=>{const row=await db.prepare("SELECT value FROM privacy_fixture_marker WHERE name='scope'").first();return row?.value==='fake-only-2026-12-31'};
  if(!await verifyFixture())throw Error('fixture_marker_missing');
  if(new URL(req.url).searchParams.get('phase')==='warm'){
   stage='warm_normal';await normal.seedChat(true);stage='warm_test';await test.seedChat(true);
   return Response.json({ok:true,phase:'warm',globalChats:2},{headers:{'cache-control':'no-store'}});
  }
  stage='enter_room';const a=await room.enter(body(A)),b=await room.enter(body(B));assert(a.token&&a.playerId&&b.token,'tickets');
  stage='open_sockets';aSocket=await open(room,a.token);bSocket=await open(room,b.token);
  stage='seed_room_chat';await room.seedChat(false);
  stage='verify_global_chats';for(const obj of [normal,test]){const c=await obj.chatState(true);assert(c.a===A&&c.b===B&&c.reports===2,'global_chat_not_prepared')}
  stage='hold';await db.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').bind(A,Date.now()).run();await room.seedOutbox();
  const roomId=String(rooms.idFromName('coordinator-room'));
  const listObjects=async()=>({objects:[{id:roomId}],cursor:null});
  const queryObject=async(_ns,_id,sql,params)=>room.query(sql,params);
  const sweepRooms=()=>sweepHeldRoomSessions({db,accountId:A,pilotId:a.playerId,namespaces:['rooms'],listObjects,queryObject,revokeRoom:async(_ns,_id,id)=>room.revokeHeldAccount(id),drainRoom:async(_ns,_id,id)=>room.drainHeldClanOutbox(id)});
  const detachChats=()=>detachAccountChats({db,accountId:A,binding:rooms,verifiedRoomIds:[roomId]});
  let lastReview=null,finalCalled=false;
  const verifyRooms=async()=>lastReview=await inventoryRooms({accountId:A,pilotId:a.playerId,namespaces:['rooms'],listObjects,queryObject});
  const run=()=>runFixtureDeletionSteps({db,verifyFixture,sweepRooms,detachChats,verifyRooms,finishIdentity:async()=>{finalCalled=true;throw Error('identity_is_disabled_in_fixture')}});
  stage='room_failure';await room.failWrites();const failed=await run();assert(failed.status==='blocked'&&failed.stage==='rooms'&&!finalCalled,'stops_on_room_failure');
  assert((await db.prepare('SELECT COUNT(*) AS n FROM player_saves WHERE player_id=?').bind(A).first()).n===1,'a_save_remains');
  stage='room_retry';await room.resumeWrites();const second=await run();
  assert(second.status==='blocked'&&second.stage==='room_review'&&!finalCalled,'stops_on_remaining_room_reference:'+JSON.stringify({stage:second.stage,completed:second.completed,errors:lastReview?.errors,unclassified:lastReview?.unclassified}));
  assert(lastReview.locations.some(x=>x.table==='shared_world'),'world_reference_found');
  const accountState=await db.prepare("SELECT (SELECT COUNT(*) FROM player_saves WHERE player_id=?) AS a_save,(SELECT COUNT(*) FROM player_identities WHERE player_id=?) AS a_identity,(SELECT COUNT(*) FROM player_saves WHERE player_id=?) AS b_save,(SELECT role FROM clan_members WHERE account_id=?) AS b_role").bind(A,A,B,B).first();
  assert(accountState.a_save===1&&accountState.a_identity===1&&accountState.b_save===1&&accountState.b_role==='officer','d1_untouched_after_block');
  const state=await room.inspect();assert(state.players.some(p=>p.accountId===A)&&state.players.find(p=>p.accountId===B)?.token===b.token,'room_state_preserved');
  stage='fixture_presence_cleanup';const cleanup=await room.removeFixturePresence(A);assert(cleanup.status==='presence_removed'&&cleanup.needsReview===true,'presence_cleanup:'+JSON.stringify(cleanup));
  const retry=await room.removeFixturePresence(A);assert(retry.status==='already_absent'&&retry.removed===0,'presence_retry');
  const cleaned=await verifyRooms();assert(cleaned.scanSucceeded&&cleaned.locations.length===0&&cleaned.unclassified.length===0,'room_reference_remains:'+JSON.stringify({errors:cleaned.errors,locations:cleaned.locations,unclassified:cleaned.unclassified}));
  const stateAfter=await room.inspect();assert(!stateAfter.players.some(p=>p.accountId===A)&&stateAfter.players.find(p=>p.accountId===B)?.token===b.token,'other_player_kept');
  return Response.json({ok:true,realD1:true,realSharedWorld:true,realWebSockets:true,roomFailureStopped:true,roomRetry:true,chatDetached:true,remainingWorldReferenceDetected:true,fixturePresenceRemoved:true,presenceRetrySafe:true,identityNotDeleted:true,otherPlayerPreserved:true,discoverySimulated:true,productionReady:false},{headers:{'cache-control':'no-store'}});
 }catch(e){return Response.json({ok:false,stage,error:String(e?.stack||e)},{status:500,headers:{'cache-control':'no-store'}})}finally{try{aSocket?.close(1000,'fixture_done')}catch{}try{bSocket?.close(1000,'fixture_done')}catch{}}
}};
