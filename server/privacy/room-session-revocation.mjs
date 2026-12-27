// Internal maintenance primitive: call only after a verified hold has been set.
// This does not remove room data or establish that every room has been visited.
export async function revokeHeldRoomSessions({db,accountId,world,sockets,disconnect,save}){
 if(!/^[a-f0-9-]{36}$/i.test(accountId||'')||!db||!world||!Array.isArray(world.players)||!Array.isArray(sockets)||typeof disconnect!=='function'||typeof save!=='function')throw Error('invalid_revocation_input');
 const held=await db.prepare('SELECT player_id FROM privacy_account_holds WHERE player_id=?').bind(accountId).first();
 if(!held)return {held:false,ticketsInvalidated:0,socketsClosed:0};
 const targets=world.players.filter(p=>p.accountId===accountId&&p.testGuest!==true);
 const ids=new Set(targets.map(p=>p.id));
 let ticketsInvalidated=0,socketsClosed=0;
 for(const p of targets)if(p.token){p.token=null;ticketsInvalidated++}
 // Always checkpoint known targets, including when a previous save failed
 // after clearing the in-memory ticket. A retry must not report success with
 // the old ticket still present in persistent storage.
 if(targets.length)save(world,true);
 const matching=[];let failures=0;
 for(const ws of sockets){
  let id;try{id=ws.deserializeAttachment()?.id}catch{continue}
  if(!ids.has(id))continue;
  try{ws.close(1008,'account_unavailable')}catch{failures++}
  matching.push(ws);
 }
 for(const ws of matching){try{await disconnect(ws);socketsClosed++}catch{failures++}}
 if(failures)throw Error('room_disconnect_incomplete');
 return {held:true,ticketsInvalidated,socketsClosed};
}
