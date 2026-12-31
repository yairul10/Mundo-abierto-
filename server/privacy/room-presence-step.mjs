// Experimental isolated-test step. This only removes the player's own entry
// from one already discovered room; it does not establish complete deletion.
// Never expose or use with real accounts before concurrency and storage review.
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
function hasIdentity(value,ids){
 if(typeof value==='string')return ids.some(id=>value.toLowerCase().includes(id.toLowerCase()));
 if(Array.isArray(value))return value.some(item=>hasIdentity(item,ids));
 if(value&&typeof value==='object')return Object.entries(value).some(([key,item])=>ids.some(id=>key.toLowerCase().includes(id.toLowerCase()))||hasIdentity(item,ids));
 return false;
}
export async function removeHeldRoomPresence({ctx,db,accountId,getWorld,getSockets,persist}){
 if(!ctx?.storage?.sql||!db||!uuid.test(accountId||'')||![getWorld,getSockets,persist].every(f=>typeof f==='function'))throw Error('invalid_presence_input');
 const session=typeof db.withSession==='function'?db.withSession('first-primary'):db;
 const held=async()=>!!await session.prepare('SELECT player_id FROM privacy_account_holds WHERE player_id=?').bind(accountId).first();
 if(!await held())throw Error('account_not_paused');
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('google-play:'+accountId));
 const pilotId=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('').slice(0,24);
 if(!await held())throw Error('account_not_paused');
 // From this point through persist there are no asynchronous operations. The
 // caller must supply a synchronous, transactional checkpoint and must not
 // update in-memory state until that checkpoint succeeds.
 const world=getWorld(),sockets=getSockets();
 if(!world||!Array.isArray(world.players)||!Array.isArray(sockets))throw Error('invalid_room_state');
 const safeEvent="CASE WHEN json_valid(event) THEN event ELSE '{}' END";
 const eventAccount=`json_extract(${safeEvent},'$.accountId')`;
 const pending=ctx.storage.sql.exec(`SELECT COUNT(*) AS n FROM clan_mission_outbox WHERE NOT json_valid(event) OR json_type(${safeEvent},'$.accountId') IS NOT 'text' OR length(${eventAccount})<>36 OR substr(${eventAccount},9,1)<>'-' OR substr(${eventAccount},14,1)<>'-' OR substr(${eventAccount},19,1)<>'-' OR substr(${eventAccount},24,1)<>'-' OR length(replace(${eventAccount},'-',''))<>32 OR replace(${eventAccount},'-','') GLOB '*[^0-9a-fA-F]*' OR lower(${eventAccount})=lower(?)`,accountId).toArray()[0]?.n;
 if(!Number.isSafeInteger(pending)||pending<0)throw Error('outbox_unavailable');
 if(pending)return {status:'blocked',reason:'pending_or_unknown_events',needsReview:true};
 if(world.players.some(p=>!p||typeof p!=='object'||Array.isArray(p)))return {status:'blocked',reason:'unknown_player_format',needsReview:true};
 const matches=world.players.filter(p=>p.accountId===accountId);
 if(matches.length>1||matches.some(p=>p.id!==pilotId)||world.players.some(p=>p&&p.accountId!==accountId&&p.id===pilotId))return {status:'blocked',reason:'ambiguous_player',needsReview:true};
 for(const ws of sockets){let attachment;try{attachment=ws.deserializeAttachment()}catch{throw Error('socket_unavailable')}
  const active=ws.readyState===0||ws.readyState===1||ws.readyState===undefined;
  if(active&&typeof attachment?.id!=='string')return {status:'blocked',reason:'unknown_session',needsReview:true};
  if(active&&attachment.id===pilotId)return {status:'blocked',reason:'session_active',needsReview:true};
 }
 if(matches.some(p=>p.connected||p.token))return {status:'blocked',reason:'session_active',needsReview:true};
 const copy=structuredClone(world);copy.players=copy.players.filter(p=>p?.accountId!==accountId);
 if(hasIdentity(copy,[accountId,pilotId]))return {status:'blocked',reason:'shared_references',needsReview:true};
 if(!matches.length)return {status:'already_absent',removed:0,needsReview:true};
 const result=persist(copy);if(result&&typeof result.then==='function')throw Error('checkpoint_must_be_synchronous');
 return {status:'presence_removed',removed:1,needsReview:true};
}
