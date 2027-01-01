// Staged candidate based on the deployed guest backup Worker; not deployed.
import {activeGuest,primarySession,saveGuestBackup} from './guest-backup-guard.mjs';
const base={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'};
const origins=new Set(['https://yairul10.github.io','http://localhost','https://localhost','capacitor://localhost']);
const hex=x=>Array.from(x,b=>b.toString(16).padStart(2,'0')).join('');
const digest=async s=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))));
function response(obj,status,origin){const headers={...base};if(origins.has(origin)){headers['access-control-allow-origin']=origin;headers['vary']='Origin'}return new Response(JSON.stringify(obj),{status,headers})}
async function identity(req,db){const a=req.headers.get('authorization')||'';if(!/^Bearer [a-f0-9]{64}$/.test(a))return null;const tokenHash=await digest(a.slice(7)),record=await activeGuest(db,tokenHash);return record?{...record,tokenHash}:null}
export default {async fetch(req,env){
 const u=new URL(req.url),origin=req.headers.get('origin')||'';
 if(req.method==='OPTIONS'&&origins.has(origin))return new Response(null,{status:204,headers:{'access-control-allow-origin':origin,'access-control-allow-methods':'GET, POST, OPTIONS','access-control-allow-headers':'Authorization, Content-Type','access-control-max-age':'600','vary':'Origin'}});
 const out=(data,status=200)=>response(data,status,origin);
 if(u.pathname==='/health'&&req.method==='GET'){try{const r=await env.DB.prepare('SELECT 1 AS ok').first();return out({service:'cosmos-legacy-api',status:r?.ok===1?'ready':'degraded',database:r?.ok===1?'connected':'unavailable',cloud_saves:'test_only'},r?.ok===1?200:503)}catch{return out({status:'degraded',database:'unavailable'},503)}}
 if(u.pathname==='/v1/guest/register'&&req.method==='POST'){
  if(origin&&!origins.has(origin))return out({error:'origin_not_allowed'},403);
  const ip=req.headers.get('cf-connecting-ip');if(!ip)return out({error:'registration_unavailable'},503);
  try{const limit=await env.DB.prepare('INSERT INTO guest_registration_limits(ip_hash,window_start,attempts) VALUES(?,?,1) ON CONFLICT(ip_hash,window_start) DO UPDATE SET attempts=attempts+1 RETURNING attempts').bind(await digest(ip),Math.floor(Date.now()/3600000)).first();
   if(!limit||limit.attempts>5)return out({error:'rate_limited'},429);
   const playerId=crypto.randomUUID(),token=hex(crypto.getRandomValues(new Uint8Array(32)));
   await env.DB.batch([env.DB.prepare('INSERT INTO players(id) VALUES(?)').bind(playerId),env.DB.prepare('INSERT INTO guest_credentials(token_hash,player_id) VALUES(?,?)').bind(await digest(token),playerId)]);
   return out({player_id:playerId,guest_token:token},201);
  }catch{return out({error:'service_unavailable'},503)}
 }
 if(u.pathname==='/v1/me'&&req.method==='GET'){try{const db=primarySession(env.DB),id=await identity(req,db);if(!id)return out({error:'unauthorized'},401);const p=await db.prepare('SELECT id,display_name,created_at FROM players WHERE id=?').bind(id.player_id).first();return out({player:p})}catch{return out({error:'service_unavailable'},503)}}
 if(u.pathname==='/v1/backup-test'&&(req.method==='POST'||req.method==='GET')){
  if(origin&&!origins.has(origin))return out({error:'origin_not_allowed'},403);
  try{const db=primarySession(env.DB),id=await identity(req,db);if(!id)return out({error:'unauthorized'},401);
   if(req.method==='GET'){const v=await db.prepare('SELECT bytes,updated_at FROM player_backup_tests WHERE player_id=?').bind(id.player_id).first();return out({backup:v||null,restore_enabled:false})}
   if(Number(req.headers.get('content-length')||0)>131072)return out({error:'payload_too_large'},413);
   const raw=await req.text();if(new TextEncoder().encode(raw).length>131072)return out({error:'payload_too_large'},413);
   let payload;try{payload=JSON.parse(raw)}catch{return out({error:'invalid_json'},400)}
   if(!payload||typeof payload!=='object'||Array.isArray(payload)||payload.kind!=='cosmos-local-backup-test'||typeof payload.save!=='object'||!payload.save||Array.isArray(payload.save))return out({error:'invalid_backup'},400);
   const stored=await saveGuestBackup(db,{table:'player_backup_tests',playerId:id.player_id,tokenHash:id.tokenHash,payload:raw,bytes:new TextEncoder().encode(raw).length});if(!stored)return out({error:'unauthorized'},401);
   return out({stored:true,restore_enabled:false,bytes:new TextEncoder().encode(raw).length});
  }catch{return out({error:'service_unavailable'},503)}
 }
 return out({error:'not_found'},404);
}}
