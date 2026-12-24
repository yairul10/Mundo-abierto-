import {normalizeCode,validateGiftDefinition} from './validation.mjs';
async function isAdmin(playerId,env){
 const allowed=String(env.CHAT_ADMIN_IDS||'').split(',').map(s=>s.trim());
 const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('google-play:'+playerId)));
 const pilot=Array.from(digest,n=>n.toString(16).padStart(2,'0')).join('').slice(0,24);
 return allowed.includes(playerId)||allowed.includes(pilot);
}
const result=(status,body)=>({status,body});
export async function giftRoute({request,env,playerId,path}){
 const admin=await isAdmin(playerId,env);
 try{
  if(path==='/v1/gifts/admin'){
   if(!admin)return result(403,{error:'admin_required'});
   if(request.method==='GET'){
    const rows=(await env.DB.prepare('SELECT code,rewards,max_uses,expires_at,active,created_at,(SELECT COUNT(*) FROM gift_code_claims c WHERE c.code=g.code)+COALESCE((SELECT uses FROM gift_code_retired_uses r WHERE r.code=g.code),0) AS uses FROM gift_codes g ORDER BY created_at DESC LIMIT 100').all()).results;
    return result(200,{codes:rows.map(r=>({...r,rewards:JSON.parse(r.rewards)}))});
   }
   if(request.method!=='POST')return result(405,{error:'method_not_allowed'});
   let data;try{data=await request.json()}catch{return result(400,{error:'invalid_json'})}
   if(data?.action==='deactivate'){
    let code;try{code=normalizeCode(data.code)}catch{return result(400,{error:'invalid_code'})}
    const changed=await env.DB.prepare('UPDATE gift_codes SET active=0 WHERE code=?').bind(code).run();
    return changed.meta?.changes?result(200,{deactivated:true}):result(404,{error:'not_found'});
   }
   let def;try{def=validateGiftDefinition(data)}catch(e){return result(400,{error:e.message})}
   try{await env.DB.prepare('INSERT INTO gift_codes(code,rewards,max_uses,expires_at,active,created_at) VALUES(?,?,?,?,1,?)').bind(def.code,JSON.stringify(def.rewards),def.maxUses,def.expiresAt,Date.now()).run()}
   catch(e){if(/unique|constraint/i.test(String(e)))return result(409,{error:'code_exists'});throw e}
   return result(201,{created:true,code:def.code});
  }
  if(path==='/v1/gifts/claims'){
   if(request.method!=='GET')return result(405,{error:'method_not_allowed'});
   const claims=(await env.DB.prepare('SELECT code,rewards FROM gift_code_claims WHERE player_id=? ORDER BY claimed_at,code').bind(playerId).all()).results;
   return result(200,{claims:claims.map(x=>({id:x.code,rewards:JSON.parse(x.rewards)})),admin});
  }
  if(path==='/v1/gifts/redeem'){
   if(request.method!=='POST')return result(405,{error:'method_not_allowed'});
   const now=Date.now(),windowStart=now-60000;
   const limit=await env.DB.prepare(`INSERT INTO gift_code_attempts(player_id,window_start,attempts)
    SELECT ?,?,1 WHERE EXISTS(SELECT 1 FROM players p WHERE p.id=? AND NOT EXISTS
     (SELECT 1 FROM privacy_account_holds h WHERE h.player_id=p.id))
    ON CONFLICT(player_id) DO UPDATE SET
     window_start=CASE WHEN window_start<=? THEN excluded.window_start ELSE window_start END,
     attempts=CASE WHEN window_start<=? THEN 1 ELSE attempts+1 END
    WHERE EXISTS(SELECT 1 FROM players p WHERE p.id=excluded.player_id AND NOT EXISTS
     (SELECT 1 FROM privacy_account_holds h WHERE h.player_id=p.id))
    RETURNING attempts`).bind(playerId,now,playerId,windowStart,windowStart).first();
   if(!limit)return result(401,{error:'unauthorized'});
   if(limit.attempts>15)return result(429,{error:'rate_limit'});
   let data,code;try{data=await request.json();code=normalizeCode(data?.code)}catch{return result(400,{error:'invalid_code'})}
   const previous=await env.DB.prepare('SELECT code,rewards FROM gift_code_claims WHERE code=? AND player_id=?').bind(code,playerId).first();
   if(previous)return result(200,{receipt:{id:previous.code,rewards:JSON.parse(previous.rewards)},alreadyClaimed:true});
   try{
    const claim=await env.DB.prepare('INSERT INTO gift_code_claims(code,player_id,rewards,claimed_at) SELECT code,?,rewards,? FROM gift_codes WHERE code=?').bind(playerId,Date.now(),code).run();
    if(!claim.meta?.changes)return result(404,{error:'gift_unavailable'});
   }catch(e){
    // Concurrent retries can collide; return the original receipt for recovery.
    const saved=await env.DB.prepare('SELECT code,rewards FROM gift_code_claims WHERE code=? AND player_id=?').bind(code,playerId).first();
    if(saved)return result(200,{receipt:{id:saved.code,rewards:JSON.parse(saved.rewards)},alreadyClaimed:true});
    if(/gift_unavailable/i.test(String(e)))return result(409,{error:'gift_unavailable'});
    throw e;
   }
   const saved=await env.DB.prepare('SELECT code,rewards FROM gift_code_claims WHERE code=? AND player_id=?').bind(code,playerId).first();
   return result(200,{receipt:{id:saved.code,rewards:JSON.parse(saved.rewards)},alreadyClaimed:false});
  }
  return result(404,{error:'not_found'});
 }catch{return result(503,{error:'gifts_unavailable'})}
}
