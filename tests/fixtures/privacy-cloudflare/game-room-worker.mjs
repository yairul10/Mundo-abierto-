// TEST ONLY: bind exclusively to a disposable fake D1 database and isolated Durable Object namespace.
// Never deploy this fixture with production bindings or data. Remove test resources after use.
import {SharedWorld} from '../../../server/pvp/shared-world.mjs';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002';
const assert=(v,name)=>{if(!v)throw Error('assertion_failed:'+name)};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export class GameRoom extends SharedWorld{
 constructor(ctx,env){super(ctx,env);this.testBoot=crypto.randomUUID()}
 async testEnter(body){try{return await super.enter(body)}catch(e){return {failure:String(e?.stack||e)}}}
 inspect(){const s=this.worldLoad();return {boot:this.testBoot,players:s.players.map(p=>({accountId:p.accountId,id:p.id,token:p.token,connected:p.connected})),sockets:this.ctx.getWebSockets().map(ws=>({id:ws.deserializeAttachment()?.id,readyState:ws.readyState}))}}
}
function body(id){return {accountId:id,realm:'normal',shipId:'aurora',clientVersion:5,name:id===A?'Uno':'Dos'}}
async function open(room,ticket){const r=await room.fetch('https://room.invalid/',{headers:{Upgrade:'websocket','Sec-WebSocket-Protocol':'mundo-world-v1,'+ticket}});assert(r.status===101&&r.webSocket,'websocket_open');r.webSocket.accept();return r.webSocket}
export default {async fetch(req,env){
 const url=new URL(req.url);if(url.pathname!==env.TEST_PATH)return new Response('Not found',{status:404});
 try{
  if(url.searchParams.get('phase')==='prepare'){
   for(const q of ['CREATE TABLE IF NOT EXISTS players(id TEXT PRIMARY KEY)','CREATE TABLE IF NOT EXISTS privacy_account_holds(player_id TEXT PRIMARY KEY)','CREATE TABLE IF NOT EXISTS privacy_account_rooms(account_id TEXT NOT NULL,room_id TEXT NOT NULL,PRIMARY KEY(account_id,room_id))','CREATE TABLE IF NOT EXISTS test_state(id INTEGER PRIMARY KEY,data TEXT NOT NULL)'])await env.CLANS_DB.prepare(q).run();
   await env.CLANS_DB.prepare('INSERT OR IGNORE INTO players VALUES(?),(?)').bind(A,B).run();
   const live=()=>env.ROOMS.getByName('fake-live'),restart=()=>env.ROOMS.getByName('fake-restart');
   const a=await live().testEnter(body(A));assert(a.token,'enter_a:'+JSON.stringify(a));const b=await live().testEnter(body(B));assert(b.token,'enter_b:'+JSON.stringify(b));const ar=await restart().testEnter(body(A));assert(ar.token,'enter_restart_a:'+JSON.stringify(ar));const br=await restart().testEnter(body(B));assert(br.token,'enter_restart_b:'+JSON.stringify(br));
   assert(a.token&&b.token&&ar.token&&br.token,'ticket_issue');
   const sockA=await open(live(),a.token),sockB=await open(live(),b.token);
   const closed=new Promise(resolve=>sockA.addEventListener('close',e=>resolve(e.code)));
   const before=await live().inspect();assert(before.players.filter(p=>p.connected).length===2,'both_connected');
   await env.CLANS_DB.prepare('INSERT INTO privacy_account_holds VALUES(?)').bind(A).run();
   const revoked=await live().revokeHeldAccount(A);assert(revoked.held&&revoked.ticketsInvalidated===1&&revoked.socketsClosed===1,'revoke');
   const closeCode=await Promise.race([closed,sleep(1500).then(()=>0)]);assert(closeCode===1008,'target_closed');
   const after=await live().inspect();const pb=after.players.find(p=>p.accountId===B),pa=after.players.find(p=>p.accountId===A);
   assert(!pa.token&&!pa.connected&&pb.token===b.token&&pb.connected&&sockB.readyState===1,'other_session_alive');
   const pong=new Promise(resolve=>sockB.addEventListener('message',e=>{try{const m=JSON.parse(e.data);if(m.type==='pong'&&m.echo===42)resolve(true)}catch{}}));sockB.send(JSON.stringify({type:'ping',time:42}));
   assert(await Promise.race([pong,sleep(1500).then(()=>false)]),'other_can_play');
   const denied=await live().enter(body(A));assert(denied.error==='account_unavailable','held_cannot_enter');
   const state=await restart().inspect();await env.CLANS_DB.prepare('INSERT OR REPLACE INTO test_state VALUES(1,?)').bind(JSON.stringify({boot:state.boot,aToken:ar.token,bToken:br.token})).run();
   sockB.close(1000,'test_done');return Response.json({ok:true,phase:'prepare',targetClosed:true,otherAlive:true,pingWorks:true,heldBlocked:true,restartPrepared:true});
  }
  if(url.searchParams.get('phase')==='restart'){
   const saved=JSON.parse((await env.CLANS_DB.prepare('SELECT data FROM test_state WHERE id=1').first()).data),room=()=>env.ROOMS.getByName('fake-restart');
   const before=await room().inspect();assert(before.boot!==saved.boot,'real_restart_observed');
   const denied=await room().enter(body(A));assert(denied.error==='account_unavailable','held_after_restart');
   const revoked=await room().revokeHeldAccount(A);assert(revoked.held&&revoked.ticketsInvalidated===1,'revoke_after_restart');
   const after=await room().inspect();assert(!after.players.find(p=>p.accountId===A)?.token&&after.players.find(p=>p.accountId===B)?.token===saved.bToken,'persisted_revocation');
   const retry=await room().revokeHeldAccount(A);assert(retry.held&&!retry.ticketsInvalidated&&!retry.socketsClosed,'idempotent_retry');
   const b=await room().enter(body(B));assert(b.token,'other_reentry');return Response.json({ok:true,phase:'restart',newInstance:true,heldBlocked:true,oldTicketInvalidated:true,otherTicketRetained:true,retrySafe:true,otherReentry:true});
  }
  return new Response('Bad phase',{status:400});
 }catch(e){return Response.json({ok:false,error:String(e?.stack||e)},{status:500})}
}};
