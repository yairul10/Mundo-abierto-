import {handleChat,detachChatIdentity} from './chat.mjs';
import {verifiedPvpAccount} from './account.mjs';
import {accountAvailable} from '../privacy/account-availability.mjs';
const contexts=new WeakMap();
function contextState(ctx){
 let state=contexts.get(ctx);
 if(!state){state={active:new Map(),revoking:new Set()};contexts.set(ctx,state)}
 return state;
}
const unavailable=()=>[{type:'chatError',error:'La cuenta no está disponible para el chat.'}];
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
// A chat-only object uses the existing namespace without creating a game room or simulation.
export async function globalChatRoute(request,env,body){
 const realm=body.realm||'normal';
 if(!['normal','test'].includes(realm))return {status:400,body:{error:'invalid_realm'}};
 if(realm==='test'&&env.TEST_SERVER_ENABLED==='false')return {status:403,body:{error:'test_closed'}};
 const actor=await verifiedPvpAccount(request,env,realm);
 if(actor.error)return {status:actor.status,body:{error:actor.error}};
 if(actor.testGuest)return {status:403,body:{error:'google_required'}};
 if(!body.message||typeof body.message.type!=='string'||!body.message.type.startsWith('chat'))return {status:400,body:{error:'invalid_chat_action'}};
 if(!env.CLANS_DB)return {status:503,body:{error:'chat_unavailable'}};
 const profile=await env.CLANS_DB.prepare('SELECT display_name FROM players WHERE id=?').bind(actor.playerId).first();
 const result=await env.ROOMS.getByName('global-chat-'+realm).globalChat({id:actor.playerId,name:profile?.display_name||'Piloto'},body.message);
 return {status:200,body:{pilotId:actor.playerId,events:result}};
}
export async function globalChatRequest(ctx,env,p,message,handler=handleChat){
 if(!uuid.test(p?.id||'')||!env?.CLANS_DB||typeof handler!=='function')return unavailable();
 const state=contextState(ctx);if(state.revoking.has(p.id))return unavailable();
 let finish;const completed=new Promise(resolve=>{finish=resolve});let active=state.active.get(p.id);
 if(!active){active=new Set();state.active.set(p.id,active)}active.add(completed);
 try{
  const db=typeof env.CLANS_DB.withSession==='function'?env.CLANS_DB.withSession('first-primary'):env.CLANS_DB;
  if(!await accountAvailable(db,p.id)||state.revoking.has(p.id))return unavailable();
  ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS global_chat_sessions(id TEXT PRIMARY KEY,data TEXT NOT NULL,updated INTEGER NOT NULL)');
  const events=[];
  const load=()=>({...JSON.parse(ctx.storage.sql.exec('SELECT data FROM global_chat_sessions WHERE id=?',p.id).toArray()[0]?.data||'{}'),id:p.id});
  const ws={deserializeAttachment:load,serializeAttachment:value=>ctx.storage.sql.exec('INSERT INTO global_chat_sessions VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data,updated=excluded.updated',p.id,JSON.stringify(value),Date.now()),send:value=>events.push(JSON.parse(value))};
  // A separate wrapper keeps concurrent request replies attached to their own
  // caller; chat initialization and translation budgets are keyed by storage.
  const scoped={storage:ctx.storage,getWebSockets:()=>[ws]};
  await handler(scoped,env,ws,p,message);
  ctx.storage.sql.exec('DELETE FROM global_chat_sessions WHERE updated<?',Date.now()-86400000);
  return events;
 }finally{active.delete(completed);if(!active.size)state.active.delete(p.id);finish()}
}
// Internal RPC only. A held account is blocked immediately while earlier
// requests settle; other accounts continue normally. Failure is not success.
export async function revokeHeldGlobalChat({ctx,db,accountId,timeoutMs=10000,detachIdentity=false}){
 if(!ctx?.storage?.sql||!db||!uuid.test(accountId||'')||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000)throw Error('invalid_chat_revocation');
 const state=contextState(ctx);if(state.revoking.has(accountId))throw Error('chat_revocation_busy');
 state.revoking.add(accountId);
 try{
  const session=typeof db.withSession==='function'?db.withSession('first-primary'):db;
  const held=async()=>!!await session.prepare('SELECT player_id FROM privacy_account_holds WHERE player_id=?').bind(accountId).first();
  if(!await held())return {held:false,sessionsCleared:0};
  let timer;
  try{await Promise.race([Promise.all([...(state.active.get(accountId)||[])]),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('chat_drain_timeout')),timeoutMs)})])}finally{clearTimeout(timer)}
  if(!await held())return {held:false,sessionsCleared:0};
  const exists=ctx.storage.sql.exec("SELECT 1 FROM sqlite_master WHERE type='table' AND name='global_chat_sessions'").toArray().length;
  const sessionsCleared=exists?ctx.storage.sql.exec('DELETE FROM global_chat_sessions WHERE id=?',accountId).rowsWritten:0;
  if(!Number.isSafeInteger(sessionsCleared)||sessionsCleared<0||sessionsCleared>1)throw Error('chat_revocation_failed');
  if(detachIdentity===true)return {held:true,sessionsCleared,...detachChatIdentity(ctx,accountId)};
  return {held:true,sessionsCleared};
 }finally{state.revoking.delete(accountId)}
}
