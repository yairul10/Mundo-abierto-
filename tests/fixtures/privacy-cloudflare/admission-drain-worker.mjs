// Disposable D1 + namespace only. Uses fixed fictional accounts and a
// deliberately delayed test-only admission to exercise the real room gate.
import {FullFlowRoom} from './full-flow-worker.mjs';
import {trackedRoomAdmission} from '../../../server/privacy/room-chat-detachment.mjs';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002';
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const must=(condition,label)=>{if(!condition)throw Error('fixture_assertion:'+label)};
const body=accountId=>({accountId,realm:'normal',shipId:'aurora',clientVersion:5,name:accountId===A?'A':'B'});
export class AdmissionFixtureRoom extends FullFlowRoom{
 arm(){this.fixtureArmed=true;this.fixtureStarted=false;this.fixtureGate=new Promise(resolve=>{this.fixtureRelease=resolve});return true}
 started(){return this.fixtureStarted===true}
 probeGate(accountId){return trackedRoomAdmission(this.ctx,accountId,()=>({allowed:true}))}
 release(){if(!this.fixtureRelease)throw Error('fixture_not_armed');this.fixtureRelease();this.fixtureRelease=null;return true}
 async enterTracked(data){
  if(data.accountId===A&&this.fixtureArmed){
   this.fixtureArmed=false;this.fixtureStarted=true;await this.fixtureGate;
   // Models an old admission that resumes after its earlier checks. The write
   // is deliberately injected and is not the normal admission path.
   const s=this.worldLoad(),p=s.players.find(x=>x.accountId===A);if(!p)throw Error('fixture_player_missing');
   p.token='fixture-late-ticket';p.connected=false;this.worldSave(s,true);return {playerId:p.id,token:p.token};
  }
  return super.enterTracked(data);
 }
}
async function open(room,token){const r=await room.fetch('https://room.invalid/',{headers:{Upgrade:'websocket','Sec-WebSocket-Protocol':'mundo-world-v1,'+token}});must(r.status===101&&r.webSocket,'socket_open');r.webSocket.accept();return r.webSocket}
export default {async fetch(request,env){
 if(env.FIXTURE_ONLY!=='yes'||new URL(request.url).pathname!==env.TEST_PATH)return new Response('not found',{status:404});
 let aSocket,bSocket,stage='fixture';try{
  const db=env.CLANS_DB,marker=await db.prepare("SELECT value FROM privacy_fixture_marker WHERE name='scope'").first();must(marker?.value==='fake-only-2026-12-31','marker');
  const room=env.ROOMS.getByName('admission-fixture-room');stage='initial_entries';
  const a=await room.enter(body(A)),b=await room.enter(body(B));must(a.token&&b.token,'tickets');
  aSocket=await open(room,a.token);bSocket=await open(room,b.token);
  await room.arm();stage='delayed_admission';const pending=room.enter(body(A));
  let started=false;for(let i=0;i<40;i++){if(await room.started()){started=true;break}await wait(25)}must(started,'admission_started');
  await db.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').bind(A,Date.now()).run();
  stage='revoke';const closing=room.detachHeldRoomChat(A);
  let revoked=false;for(let i=0;i<80;i++){const s=await room.inspect();const p=s.players.find(x=>x.accountId===A);if(p&&!p.token&&!p.connected){revoked=true;break}await wait(25)}must(revoked,'first_revocation');
  stage='release';await room.release();const late=await pending;must(late.token==='fixture-late-ticket','late_ticket_injected');
  const closed=await closing;must(closed.held&&closed.ticketsInvalidated>=2,'both_tickets_revoked');
  const final=await room.inspect(),pa=final.players.find(x=>x.accountId===A),pb=final.players.find(x=>x.accountId===B);
  must(pa&&!pa.token&&!pa.connected&&pb?.token===b.token&&pb.connected,'final_room_state');
  const response=new Promise(resolve=>bSocket.addEventListener('message',e=>{try{const m=JSON.parse(e.data);if(m.type==='pong'&&m.echo===73)resolve(true)}catch{}}));bSocket.send(JSON.stringify({type:'ping',time:73}));must(await Promise.race([response,wait(2000).then(()=>false)]),'b_alive');
  return Response.json({ok:true,realSharedWorld:true,realD1:true,realWebSockets:true,delayedWriteInjected:true,bothTicketsRevoked:true,otherPlayerResponsive:true,productionReady:false});
 }catch(error){return Response.json({ok:false,stage,error:String(error?.stack||error)},{status:500})}finally{try{aSocket?.close(1000,'fixture_done')}catch{}try{bSocket?.close(1000,'fixture_done')}catch{}}
}};
