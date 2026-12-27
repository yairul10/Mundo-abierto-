// TEST ONLY: bind exclusively to a newly created fake D1 database and isolated Durable Object namespace.
// Never deploy this fixture with production bindings or data. Remove test resources after use.
import {DurableObject} from 'cloudflare:workers';
import {globalChatRequest,revokeHeldGlobalChat} from '../../../server/pvp/global-chat.mjs';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002';
const assert=(value,name)=>{if(!value)throw Error('assertion_failed:'+name)};
const delay=ms=>new Promise(r=>setTimeout(r,ms));
export class ChatTest extends DurableObject{
 async prepareRpc(){
  const env=this.env,ctx=this.ctx;
  const a=await globalChatRequest(ctx,env,{id:A,name:'Uno'},{type:'chatSend',text:'evidencia entre llamadas',rulesVersion:1});
  assert(a[0]?.type==='chatMessage','rpc_message_created');this.msg=a[0].message.id;
  const b=await globalChatRequest(ctx,env,{id:B,name:'Dos'},{type:'chatReport',id:this.msg,reason:'prueba rpc'});assert(b[0]?.type==='chatNotice','rpc_report_created');return true;
 }
 async beginSlow(){
  let release;const wait=new Promise(r=>{release=r});this.releaseSlow=release;
  const out=await globalChatRequest(this.ctx,this.env,{id:A},{type:'chatHistory'},async(_ctx,_env,ws)=>{this.slowStarted=true;await wait;ws.serializeAttachment({id:A});ws.send(JSON.stringify({type:'chatNotice',text:'termino'}))});
  return out;
 }
 slowReady(){return this.slowStarted===true}
 release(){assert(typeof this.releaseSlow==='function','rpc_release');this.releaseSlow();return true}
 async revoke(){return revokeHeldGlobalChat({ctx:this.ctx,db:this.env.CLANS_DB,accountId:A})}
 async action(id){return globalChatRequest(this.ctx,this.env,{id,name:'Jugador'},{type:'chatHistory'})}
 inspect(){const sql=this.ctx.storage.sql;const rows=(q,...a)=>sql.exec(q,...a).toArray();return {a:rows('SELECT id FROM global_chat_sessions WHERE id=?',A).length,b:rows('SELECT id FROM global_chat_sessions WHERE id=?',B).length,messages:rows('SELECT id FROM chat_messages WHERE id=?',this.msg).length,reports:rows('SELECT id FROM chat_reports WHERE message_id=?',this.msg).length}}
 async scenario(){
  const db=this.env.CLANS_DB,ctx=this.ctx,env=this.env;
  const q=(sql,...values)=>ctx.storage.sql.exec(sql,...values).toArray();
  await db.prepare('DELETE FROM privacy_account_holds').run();
  const sent=await globalChatRequest(ctx,env,{id:A,name:'Uno'},{type:'chatSend',text:'mensaje ficticio',rulesVersion:1});
  assert(sent[0]?.type==='chatMessage','message_created');
  const msg=sent[0].message.id;
  const report=await globalChatRequest(ctx,env,{id:B,name:'Dos'},{type:'chatReport',id:msg,reason:'ensayo'});
  assert(report[0]?.type==='chatNotice','report_created');
  let release,signal;const wait=new Promise(r=>{release=r}),began=new Promise(r=>{signal=r});
  const active=globalChatRequest(ctx,env,{id:A},{type:'chatHistory'},async(_ctx,_env,ws)=>{signal();await wait;ws.serializeAttachment({id:A});ws.send(JSON.stringify({type:'chatNotice',text:'accion terminada'}))});
  await began;await db.prepare('INSERT INTO privacy_account_holds VALUES(?)').bind(A).run();
  let finished=false;const revoke=revokeHeldGlobalChat({ctx,db,accountId:A}).then(v=>{finished=true;return v});
  await delay(25);assert(!finished,'waits_for_action');
  const denied=await globalChatRequest(ctx,env,{id:A},{type:'chatHistory'});assert(denied[0]?.type==='chatError','blocked_held');
  const other=await globalChatRequest(ctx,env,{id:B,name:'Dos'},{type:'chatHistory'});assert(other[0]?.type==='chatHistory'&&other[0].messages.some(m=>m.id===msg),'other_player_works');
  release();assert((await active)[0]?.text==='accion terminada','active_finishes');const closed=await revoke;
  assert(closed.held===true&&closed.sessionsCleared===1,'session_closed');
  assert(q('SELECT id FROM global_chat_sessions WHERE id=?',A).length===0,'own_session_removed');
  assert(q('SELECT id FROM global_chat_sessions WHERE id=?',B).length===1,'other_session_preserved');
  assert(q('SELECT id FROM chat_messages WHERE id=?',msg).length===1&&q('SELECT id FROM chat_reports WHERE message_id=?',msg).length===1,'evidence_preserved');
  await db.prepare('DELETE FROM privacy_account_holds WHERE player_id=?').bind(A).run();
  const resumed=await globalChatRequest(ctx,env,{id:A},{type:'chatHistory'});assert(resumed[0]?.type==='chatHistory','resumes_after_hold');
  return {waiting:true,heldBlocked:true,otherPlayerWorks:true,sessionIsolation:true,evidencePreserved:true,resumes:true};
 }
 async timeoutScenario(){
  const db=this.env.CLANS_DB,ctx=this.ctx,env=this.env;await db.prepare('DELETE FROM privacy_account_holds').run();
  let release,signal;const wait=new Promise(r=>{release=r}),began=new Promise(r=>{signal=r});
  const active=globalChatRequest(ctx,env,{id:A},{type:'chatHistory'},async(_ctx,_env,ws)=>{signal();await wait;ws.serializeAttachment({id:A})});
  await began;await db.prepare('INSERT INTO privacy_account_holds VALUES(?)').bind(A).run();
  let timedOut=false;try{await revokeHeldGlobalChat({ctx,db,accountId:A,timeoutMs:30})}catch(e){timedOut=e.message==='chat_drain_timeout'}
  assert(timedOut,'timeout_rejected');release();await active;
  const retry=await revokeHeldGlobalChat({ctx,db,accountId:A});assert(retry.held&&retry.sessionsCleared===1,'retry');
  return {timeoutRejected:true,retrySucceeded:true};
 }
}
export default {async fetch(request,env){
 if(new URL(request.url).pathname!==env.TEST_PATH)return new Response('Not found',{status:404});
 try{
  await env.CLANS_DB.prepare('CREATE TABLE IF NOT EXISTS players(id TEXT PRIMARY KEY)').run();
  await env.CLANS_DB.prepare('CREATE TABLE IF NOT EXISTS privacy_account_holds(player_id TEXT PRIMARY KEY)').run();
  await env.CLANS_DB.prepare('INSERT OR IGNORE INTO players VALUES(?),(?)').bind(A,B).run();
  const first=await env.ROOMS.getByName('fake-global-normal').scenario();
  const second=await env.ROOMS.getByName('fake-global-test').scenario();
  const timeout=await env.ROOMS.getByName('fake-timeout').timeoutScenario();
  await env.CLANS_DB.prepare('DELETE FROM privacy_account_holds').run();
  const obj=()=>env.ROOMS.getByName('fake-separate-rpc');await obj().prepareRpc();
  const inFlight=obj().beginSlow();let started=false;
  for(let i=0;i<40&&!started;i++){await delay(25);started=await obj().slowReady()}
  assert(started,'rpc_action_started');await env.CLANS_DB.prepare('INSERT INTO privacy_account_holds VALUES(?)').bind(A).run();
  let completed=false;const revoking=obj().revoke().then(x=>{completed=true;return x});await delay(40);assert(!completed,'rpc_waits');
  const blocked=await obj().action(A);assert(blocked[0]?.type==='chatError','rpc_held_blocked');
  const other=await obj().action(B);assert(other[0]?.type==='chatHistory'&&other[0].messages.length===1,'rpc_other_works');
  await obj().release();const done=await inFlight,closed=await revoking;assert(done[0]?.text==='termino'&&closed.sessionsCleared===1,'rpc_closed');
  const status=await obj().inspect();assert(status.a===0&&status.b===1&&status.messages===1&&status.reports===1,'rpc_preserved');
  return Response.json({ok:true,first,second,timeout,separateRpc:{waits:true,heldBlocked:true,otherWorks:true,isolatedSessions:true,evidencePreserved:true}},{headers:{'Cache-Control':'no-store'}});
 }catch(e){return Response.json({ok:false,error:String(e?.stack||e)},{status:500,headers:{'Cache-Control':'no-store'}})}
}};
