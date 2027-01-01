import {detachChatIdentity,handleChat} from '../pvp/chat.mjs';
import {revokeHeldRoomSessions} from './room-session-revocation.mjs';
import {accountAvailable} from './account-availability.mjs';
const states=new WeakMap();
function state(ctx){let s=states.get(ctx);if(!s){s={active:new Map(),revoking:new Set()};states.set(ctx,s)}return s}
// Include admissions in the same per-account drain as chat. An admission that
// already began may finish after the first session revocation.
export async function trackedRoomAdmission(ctx,accountId,work){
 if(typeof accountId!=='string'||typeof work!=='function')throw Error('invalid_room_admission');
 const s=state(ctx);if(s.revoking.has(accountId))return {error:'account_unavailable'};
 let finish;const done=new Promise(resolve=>{finish=resolve});
 const active=s.active.get(accountId)||new Set();s.active.set(accountId,active);active.add(done);
 try{return await work()}finally{active.delete(done);if(!active.size)s.active.delete(accountId);finish()}
}
export async function trackedRoomChat(ctx,env,ws,p,m,handler=handleChat){
 if(!String(m?.type||'').startsWith('chat'))return handler(ctx,env,ws,p,m);
 const id=p.accountId,s=state(ctx);
 if(!id||s.revoking.has(id))return true;
 let finish;const done=new Promise(resolve=>{finish=resolve});
 const active=s.active.get(id)||new Set();s.active.set(id,active);active.add(done);
 try{
  const db=env.CLANS_DB;
  const session=typeof db?.withSession==='function'?db.withSession('first-primary'):db;
  if(!session||!await accountAvailable(session,id)||s.revoking.has(id))return true;
  return await handler(ctx,env,ws,p,m);
 }finally{active.delete(done);if(!active.size)s.active.delete(id);finish()}
}
export async function detachHeldRoomChat({ctx,db,accountId,world,getWorld=()=>world,sockets,getSockets=()=>sockets,disconnect,save,timeoutMs=10000,beforeDetach=null}){
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(accountId||'')||!db||!Number.isSafeInteger(timeoutMs)||timeoutMs<1||timeoutMs>30000)throw Error('invalid_chat_revocation');
 if(typeof getSockets!=='function'||typeof getWorld!=='function'||(beforeDetach!==null&&typeof beforeDetach!=='function'))throw Error('invalid_room_reader');
 const s=state(ctx);if(s.revoking.has(accountId))throw Error('chat_revocation_busy');s.revoking.add(accountId);
 try{
  const session=typeof db.withSession==='function'?db.withSession('first-primary'):db;
  const result=await revokeHeldRoomSessions({db:session,accountId,world,sockets,disconnect,save});
  if(!result.held)return result;
  let timer;try{await Promise.race([Promise.all([...(s.active.get(accountId)||[])]),new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('chat_drain_timeout')),timeoutMs)})])}finally{clearTimeout(timer)}
  if(!await session.prepare('SELECT player_id FROM privacy_account_holds WHERE player_id=?').bind(accountId).first())throw Error('hold_lost');
  // An admission already in progress can have created a ticket after the
  // first pass. Revoke again while new admissions remain blocked locally.
  const after=await revokeHeldRoomSessions({db:session,accountId,world:getWorld(),sockets:getSockets(),disconnect,save});
  if(!after.held)throw Error('hold_lost');
  // The optional hook is used only by the isolated fixture. It runs while
  // admissions and chat are still blocked, before authors are anonymized.
  let review=null;
  if(beforeDetach){review=await beforeDetach();if(review?.status!=='staged'||review.needsReview!==true)throw Error('chat_review_not_staged');
   if(!await session.prepare('SELECT player_id FROM privacy_account_holds WHERE player_id=?').bind(accountId).first())throw Error('hold_lost');}
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('google-play:'+accountId));
  const pilotId=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('').slice(0,24);
  const identities=new Set([accountId,pilotId]);
  let messages=0,reports=0;
  for(const id of identities){const counts=detachChatIdentity(ctx,id);messages+=counts.messages;reports+=counts.reports}
  return {...result,ticketsInvalidated:result.ticketsInvalidated+after.ticketsInvalidated,socketsClosed:result.socketsClosed+after.socketsClosed,messages,reports,...(review?{review}: {})};
 }finally{s.revoking.delete(accountId)}
}

