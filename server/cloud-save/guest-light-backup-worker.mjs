// Existing guest-backup route recovered from the deployed Worker. The privacy
// hold table must exist before deploying this version.
import {activeGuest,primarySession,saveGuestBackup} from './guest-backup-guard.mjs';
const base={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'};
const allowed=new Set(['https://yairul10.github.io','http://localhost','https://localhost','capacitor://localhost']);
const hex=a=>Array.from(a,b=>b.toString(16).padStart(2,'0')).join('');
const hash=async s=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))));
const guestWorker={async fetch(req,env){
 const url=new URL(req.url),origin=req.headers.get('origin')||'';
 const out=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{...base,...(allowed.has(origin)?{'access-control-allow-origin':origin,'vary':'Origin'}:{})}});
 if(req.method==='OPTIONS'&&allowed.has(origin))return new Response(null,{status:204,headers:{'access-control-allow-origin':origin,'access-control-allow-methods':'POST, GET, OPTIONS','access-control-allow-headers':'Authorization, Content-Type','access-control-max-age':'600','vary':'Origin'}});
 if(url.pathname!=='/v1/light-backup-test'||!['POST','GET'].includes(req.method))return out({error:'not_found'},404);
 if(origin&&!allowed.has(origin))return out({error:'origin_not_allowed'},403);
 const auth=req.headers.get('authorization')||'';if(!/^Bearer [a-f0-9]{64}$/.test(auth))return out({error:'unauthorized'},401);
 try{
  const db=primarySession(env.DB),tokenHash=await hash(auth.slice(7)),record=await activeGuest(db,tokenHash);
  if(!record)return out({error:'unauthorized'},401);
  if(req.method==='GET'){
   const b=await db.prepare('SELECT payload,bytes,updated_at FROM player_light_backup_tests WHERE player_id=?').bind(record.player_id).first();
   if(!b)return out({backup:null,restore_enabled:false});let parsed;try{parsed=JSON.parse(b.payload)}catch{return out({error:'corrupt_backup'},500)}
   return out({backup:{bytes:b.bytes,updated_at:b.updated_at,schema:parsed.schema,progress:parsed.progress},restore_enabled:false});
  }
  if(Number(req.headers.get('content-length')||0)>65536)return out({error:'too_large'},413);
  const raw=await req.text(),bytes=new TextEncoder().encode(raw).length;if(bytes>65536)return out({error:'too_large'},413);
  let value;try{value=JSON.parse(raw)}catch{return out({error:'invalid_json'},400)}
  if(value?.kind!=='cosmos-light-backup-test'||value.schema!==1||!value.progress||typeof value.progress!=='object'||Array.isArray(value.progress))return out({error:'invalid_payload'},400);
  const saved=await saveGuestBackup(db,{table:'player_light_backup_tests',playerId:record.player_id,tokenHash,payload:raw,bytes});
  if(!saved)return out({error:'unauthorized'},401);
  return out({stored:true,bytes,restore_enabled:false});
 }catch{return out({error:'service_unavailable'},503)}
}};
export default guestWorker;
