import {giftRoute} from '../gift-codes/routes.mjs';
import {createDeletionRequest} from '../privacy/deletion-request.mjs';
import {accountAvailable} from '../privacy/account-availability.mjs';
import {webDeletionHttp} from '../privacy/web-google-http.mjs';
import {authorizePrivacyReviewer} from '../privacy/reviewer-authorization.mjs';
import {reviewFinalIdentity} from '../privacy/final-identity-review.mjs';
// Cosmos Legacy Google Play Games identity endpoint.
// Deploy as a separate Cloudflare Worker with D1 DB, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and SESSION_SIGNING_KEY bindings.
// Do not deploy over the existing guest backup Worker without routing review.
// Cooperative reward receipt IDs are part of the save and must not be truncated.
export const MAX_SAVE_BYTES=1024*1024;
async function readSaveBody(request){
 const reader=request.body?.getReader();if(!reader)return '';
 const chunks=[];let size=0;
 try{
  for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
   if(size>MAX_SAVE_BYTES){await reader.cancel();throw Object.assign(Error('too_large'),{status:413})}
   chunks.push(value);
  }
 }finally{reader.releaseLock()}
 const bytes=new Uint8Array(size);let offset=0;
 for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.byteLength}
 return new TextDecoder().decode(bytes);
}
const headers={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'};
const origins=new Set(['https://yairul10.github.io','https://localhost','capacitor://localhost']);
const encoder=new TextEncoder();
const b64=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const unb64=value=>Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')+'='.repeat((4-value.length%4)%4)),c=>c.charCodeAt(0));
async function hmac(secret,value){const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign','verify']);return new Uint8Array(await crypto.subtle.sign('HMAC',key,encoder.encode(value)))}
async function createSession(secret,playerId){const payload=b64(encoder.encode(JSON.stringify({sub:playerId,exp:Math.floor(Date.now()/1000)+86400})));return payload+'.'+b64(await hmac(secret,payload))}
async function sessionPlayer(request,env){const token=(request.headers.get('authorization')||'').replace(/^Bearer /,'');const parts=token.split('.');if(parts.length!==2||parts[0].length>2048)return null;try{const signature=await hmac(env.SESSION_SIGNING_KEY,parts[0]);const actual=unb64(parts[1]);if(actual.length!==signature.length||!(await crypto.subtle.verify('HMAC',await crypto.subtle.importKey('raw',encoder.encode(env.SESSION_SIGNING_KEY),{name:'HMAC',hash:'SHA-256'},false,['verify']),actual,encoder.encode(parts[0]))))return null;const data=JSON.parse(new TextDecoder().decode(unb64(parts[0])));if(!data.sub||!Number.isSafeInteger(data.exp)||data.exp<=Date.now()/1000)return null;return data.sub}catch{return null}}
const reply=(data,status=200,origin='')=>new Response(JSON.stringify(data),{status,headers:{...headers,...(origins.has(origin)?{'access-control-allow-origin':origin,'vary':'Origin'}:{})}});
async function activeSession(request,env){
 const playerId=await sessionPlayer(request,env);if(!playerId)return {error:'unauthorized',status:401};
 try{return await accountAvailable(env.DB,playerId)?{playerId}:{error:'unauthorized',status:401}}
 catch{return {error:'service_unavailable',status:503}}
}
export default {
 async fetch(request,env){
  const requestPath=new URL(request.url).pathname;
  if(requestPath==='/v1/privacy/web/start'||requestPath==='/v1/privacy/web/callback')return webDeletionHttp(request,env);
  const origin=request.headers.get('origin')||'';
  if(request.method==='OPTIONS'&&origins.has(origin))return new Response(null,{status:204,headers:{'access-control-allow-origin':origin,'access-control-allow-methods':'GET,PUT,POST,OPTIONS','access-control-allow-headers':'Content-Type,Authorization','vary':'Origin'}});
  if(origin&&!origins.has(origin))return reply({error:'origin_not_allowed'},403);
  const pathname=new URL(request.url).pathname;
  if(!['/v1/play-games/session','/v1/play-games/save','/v1/play-games/me','/v1/privacy/deletion-request','/v1/privacy/review/preflight','/v1/gifts/admin','/v1/gifts/claims','/v1/gifts/redeem'].includes(pathname))return reply({error:'not_found'},404,origin);
  if(!env.DB||!env.GOOGLE_CLIENT_ID||!env.GOOGLE_CLIENT_SECRET||!env.SESSION_SIGNING_KEY)return reply({error:'not_configured'},503,origin);
  const bodyLimit=pathname==='/v1/play-games/save'&&request.method==='PUT'?MAX_SAVE_BYTES:65536;
  if(Number(request.headers.get('content-length')||0)>bodyLimit)return reply({error:'too_large'},413,origin);
  if(pathname==='/v1/privacy/review/preflight'){
   // Disabled by default. This is a read-only preflight, not a deletion or
   // an endpoint for message/report contents. Never log its request body.
   if(env.PRIVACY_REVIEW_ENABLED!=='true')return reply({error:'not_found'},404,origin);
   if(request.method!=='POST')return reply({error:'method_not_allowed'},405,origin);
   const reviewer=await authorizePrivacyReviewer({request,env,verifySession:activeSession});
   if(!reviewer.allowed)return reply({error:reviewer.error},reviewer.status,origin);
   let input;try{const raw=await readSaveBody(request);if(new TextEncoder().encode(raw).length>8192)throw Error('too_large');input=JSON.parse(raw)}catch{return reply({error:'invalid_request'},400,origin)}
   if(!input||typeof input!=='object'||Array.isArray(input)||Object.keys(input).length!==1||typeof input.reference!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(input.reference))return reply({error:'invalid_request'},400,origin);
   try{
    const session=typeof env.DB.withSession==='function'?env.DB.withSession('first-primary'):env.DB;
    const pending=await session.prepare("SELECT player_id FROM privacy_deletion_requests WHERE request_id=? AND status='pending'").bind(input.reference).first();
    if(!pending?.player_id)return reply({error:'request_not_found'},404,origin);
    const review=await reviewFinalIdentity({db:session,accountId:pending.player_id,requestId:input.reference});
    return reply(review,200,origin);
   }catch{return reply({error:'service_unavailable'},503,origin)}
  }
  if(pathname==='/v1/privacy/deletion-request'){
   // Keep requests disabled until the full support and deletion process is ready.
   if(env.PRIVACY_DELETION_REQUESTS_ENABLED!=='true')return reply({error:'request_unavailable'},503,origin);
   if(request.method!=='POST')return reply({error:'method_not_allowed'},405,origin);
   const auth=await activeSession(request,env);if(auth.error)return reply({error:auth.error},auth.status,origin);const {playerId}=auth;
   try{return reply(await createDeletionRequest(env.DB,playerId),200,origin)}
   catch{return reply({error:'request_unavailable'},503,origin)}
  }
  if(pathname.startsWith('/v1/gifts/')){
   const auth=await activeSession(request,env);if(auth.error)return reply({error:auth.error},auth.status,origin);const {playerId}=auth;
   if(request.method==='POST'){
    let raw;try{raw=await readSaveBody(request)}catch{return reply({error:'too_large'},413,origin)}
    if(new TextEncoder().encode(raw).length>8192)return reply({error:'too_large'},413,origin);
    request=new Request(request.url,{method:'POST',headers:request.headers,body:raw});
   }
   const response=await giftRoute({request,env,playerId,path:pathname});
   return reply(response.body,response.status,origin);
  }
  if(pathname==='/v1/play-games/me'){
   if(request.method!=='GET')return reply({error:'method_not_allowed'},405,origin);
   const auth=await activeSession(request,env);if(auth.error)return reply({error:auth.error},auth.status,origin);
   return reply({authenticated:true,playerId:auth.playerId},200,origin);
  }
  if(pathname==='/v1/play-games/save'){
   if(!['GET','PUT'].includes(request.method))return reply({error:'method_not_allowed'},405,origin);
   const auth=await activeSession(request,env);if(auth.error)return reply({error:auth.error},auth.status,origin);const {playerId}=auth;
   try{
    if(request.method==='GET'){
     const saved=await env.DB.prepare('SELECT payload,revision,updated_at FROM player_saves WHERE player_id=?').bind(playerId).first();
     return reply({save:saved?{progress:JSON.parse(saved.payload),revision:saved.revision,updatedAt:saved.updated_at}:null},200,origin);
    }
    const raw=await readSaveBody(request);
    const input=JSON.parse(raw);
    if(!Number.isSafeInteger(input.revision)||input.revision<0||!input.progress||typeof input.progress!=='object'||Array.isArray(input.progress))return reply({error:'invalid_save'},400,origin);
    const payload=JSON.stringify(input.progress);
    const current=await env.DB.prepare('SELECT payload,revision FROM player_saves WHERE player_id=?').bind(playerId).first();
    if((current?.revision??0)!==input.revision)return reply({error:'revision_conflict',currentRevision:current?.revision??0},409,origin);
    // Older clients must not erase acknowledged gift receipts while retaining the reward.
    const stored=current?.payload?JSON.parse(current.payload):{};
    const existing=Array.isArray(stored.giftCodeReceipts)?stored.giftCodeReceipts:[];
    const incoming=Array.isArray(input.progress.giftCodeReceipts)?new Set(input.progress.giftCodeReceipts):new Set();
    if(existing.some(id=>!incoming.has(id)))return reply({error:'gift_history_conflict'},409,origin);
    // Check the hold again in the write itself: support may pause the account
    // after the request was authenticated but before the save is committed.
    const result=await env.DB.prepare(`INSERT INTO player_saves(player_id,save_version,revision,payload,updated_at)
     SELECT ?,1,1,?,CURRENT_TIMESTAMP WHERE EXISTS(SELECT 1 FROM players WHERE id=? AND NOT EXISTS(SELECT 1 FROM privacy_account_holds WHERE player_id=players.id))
     ON CONFLICT(player_id) DO UPDATE SET revision=revision+1,payload=excluded.payload,updated_at=CURRENT_TIMESTAMP
     WHERE revision=? AND NOT EXISTS(SELECT 1 FROM privacy_account_holds WHERE player_id=excluded.player_id)`).bind(playerId,payload,playerId,input.revision).run();
    if(result.meta?.changes!==1)return reply({error:'revision_conflict'},409,origin);
    return reply({stored:true,revision:input.revision+1},200,origin);
   }catch(error){return error.status===413?reply({error:'too_large'},413,origin):reply({error:'save_failed'},503,origin)}
  }
  if(request.method!=='POST')return reply({error:'method_not_allowed'},405,origin);
  let input;try{const raw=await request.text();if(raw.length>8192)throw Error('too_large');input=JSON.parse(raw)}catch{return reply({error:'invalid_json'},400,origin)}
  if(typeof input?.code!=='string'||input.code.length<8||input.code.length>4096)return reply({error:'invalid_code'},400,origin);
  try{
   const form=new URLSearchParams({code:input.code,client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,grant_type:'authorization_code'});
   const exchange=await fetch('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:form});
   if(!exchange.ok)return reply({error:'google_authorization_failed'},401,origin);
   const tokens=await exchange.json();
   if(!tokens.access_token)return reply({error:'google_authorization_failed'},401,origin);
   const players=await fetch('https://games.googleapis.com/games/v1/players/me',{headers:{authorization:'Bearer '+tokens.access_token}});
   if(!players.ok)return reply({error:'google_player_unavailable'},401,origin);
   const profile=await players.json();
   const subject=profile.playerId;
   if(typeof subject!=='string'||subject.length<1||subject.length>256)return reply({error:'invalid_player'},401,origin);
   const known=await env.DB.prepare('SELECT player_id FROM player_identities WHERE provider=? AND provider_subject=?').bind('google_play_games',subject).first();
   let playerId=known?.player_id;
   if(!playerId){
    const id=crypto.randomUUID();
    await env.DB.prepare('INSERT INTO players(id,display_name) VALUES(?,?)').bind(id,String(profile.displayName||'').slice(0,100)).run();
    await env.DB.prepare('INSERT OR IGNORE INTO player_identities(provider,provider_subject,player_id) VALUES(?,?,?)').bind('google_play_games',subject,id).run();
    const linked=await env.DB.prepare('SELECT player_id FROM player_identities WHERE provider=? AND provider_subject=?').bind('google_play_games',subject).first();
    playerId=linked?.player_id;
   }
   if(!playerId)return reply({error:'identity_unavailable'},503,origin);
   if(!await accountAvailable(env.DB,playerId))return reply({error:'account_unavailable'},403,origin);
   // Recheck the hold within the write: the account may have been paused after
   // the preceding lookup and before this profile update was submitted.
   const updated=await env.DB.prepare(`UPDATE players SET display_name=? WHERE id=? AND NOT EXISTS
    (SELECT 1 FROM privacy_account_holds WHERE player_id=players.id) RETURNING id`).bind(String(profile.displayName||'').slice(0,100),playerId).first();
   if(!updated)return reply({error:'account_unavailable'},403,origin);
   // A short-lived signed session authorizes save access; never trust client-supplied player IDs.
   const grants=(await env.DB.prepare('SELECT ship_id FROM account_ship_grants WHERE player_id=?').bind(playerId).all()).results.map(r=>r.ship_id);
   return reply({authenticated:true,grants,displayName:String(profile.displayName||'').slice(0,100),playerId,sessionToken:await createSession(env.SESSION_SIGNING_KEY,playerId),expiresIn:86400},200,origin);
  }catch{return reply({error:'service_unavailable'},503,origin)}
 }
};

