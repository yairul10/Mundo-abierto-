// Experimental internal step: call only in an isolated test after draining the
// account's room sessions and chat. No production route uses this function.
// A manifest is itself linkable personal data and needs controlled cleanup.
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export async function stageHeldRoomChat({ctx,db,accountId,requestId,getWorld,getSockets}){
 if(!ctx?.storage?.sql||typeof ctx.storage.transactionSync!=='function'||!db||!uuid.test(accountId||'')||!uuid.test(requestId||'')||typeof getWorld!=='function'||typeof getSockets!=='function')throw Error('invalid_manifest_input');
 const session=typeof db.withSession==='function'?db.withSession('first-primary'):db;
 const active=async()=>!!await session.prepare("SELECT 1 FROM players p JOIN privacy_account_holds h ON h.player_id=p.id JOIN privacy_deletion_requests r ON r.player_id=p.id WHERE p.id=? AND r.request_id=? AND r.status='pending'").bind(accountId,requestId).first();
 if(!await active())throw Error('request_or_hold_missing');
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('google-play:'+accountId));
 const pilotId=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('').slice(0,24);
 if(!await active())throw Error('request_or_hold_missing');
 const world=getWorld(),sockets=getSockets();
 if(!world||!Array.isArray(world.players)||!Array.isArray(sockets))throw Error('invalid_room_state');
 if(world.players.some(p=>!p||typeof p!=='object'||Array.isArray(p)))return {status:'blocked',reason:'unknown_player_format',needsReview:true};
 if(world.players.some(p=>p.id===pilotId&&p.accountId!==accountId))return {status:'blocked',reason:'ambiguous_player',needsReview:true};
 if(world.players.some(p=>(p.accountId===accountId||p.id===pilotId)&&(p.connected||p.token)))return {status:'blocked',reason:'session_active',needsReview:true};
 for(const socket of sockets){let attachment;try{attachment=socket.deserializeAttachment()}catch{throw Error('socket_unavailable')}
  const open=socket.readyState===0||socket.readyState===1||socket.readyState===undefined;
  if(open&&typeof attachment?.id!=='string')return {status:'blocked',reason:'unknown_session',needsReview:true};
  if(open&&attachment.id===pilotId)return {status:'blocked',reason:'session_active',needsReview:true};
 }
 const sql=ctx.storage.sql;
 const result=ctx.storage.transactionSync(()=>{
  sql.exec("CREATE TABLE IF NOT EXISTS privacy_room_chat_manifest(request_id TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('message','report')),item_id TEXT NOT NULL,PRIMARY KEY(request_id,kind,item_id))");
  sql.exec("INSERT OR IGNORE INTO privacy_room_chat_manifest SELECT ?,'message',id FROM chat_messages WHERE author IN (?,?)",requestId,accountId,pilotId);
  sql.exec("INSERT OR IGNORE INTO privacy_room_chat_manifest SELECT ?,'report',id FROM chat_reports WHERE reporter IN (?,?) OR message_id IN (SELECT item_id FROM privacy_room_chat_manifest WHERE request_id=? AND kind='message')",requestId,accountId,pilotId,requestId);
  const rows=sql.exec('SELECT kind,COUNT(*) AS n FROM privacy_room_chat_manifest WHERE request_id=? GROUP BY kind',requestId).toArray();
  if(!Array.isArray(rows)||rows.some(x=>!['message','report'].includes(x.kind)||!Number.isSafeInteger(x.n)||x.n<0))throw Error('invalid_manifest_count');
  return {messages:rows.find(x=>x.kind==='message')?.n||0,reports:rows.find(x=>x.kind==='report')?.n||0};
 });
 // Earlier anonymized messages, unrelated text that names this person, and
 // operations still in flight are not attributable from this snapshot alone.
 return {status:'staged',...result,needsReview:true,coverageVerified:false};
}
