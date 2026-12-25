import {inventoryRooms} from './room-inventory.mjs';

// Experimental coordinator. Inventory is a checkpoint, not a list of active
// connections: visit every listed room, even one without stored data or a
// matching persisted snapshot. Adapters must only address SharedWorld objects.
export async function sweepHeldRoomSessions({db,accountId,pilotId,namespaces,listObjects,queryObject,revokeRoom,drainRoom=null,knownObjects=[],loadIndexedRooms=null}){
 if(!db||typeof revokeRoom!=='function'||(drainRoom!==null&&typeof drainRoom!=='function'))throw Error('invalid_sweep_input');
 const held=await db.prepare('SELECT player_id FROM privacy_account_holds WHERE player_id=?').bind(accountId).first();
 if(!held)throw Error('account_not_held');
 if(loadIndexedRooms!==null){if(typeof loadIndexedRooms!=='function')throw Error('invalid_room_index_loader');const indexed=await loadIndexedRooms(db,accountId);if(!Array.isArray(indexed))throw Error('invalid_room_index');knownObjects=[...knownObjects,...indexed]}
 const objects=[],seen=new Set();
 const inventory=await inventoryRooms({accountId,pilotId,namespaces,knownObjects,queryObject,listObjects:async(namespace,cursor)=>{
  const page=await listObjects(namespace,cursor);
  if(Array.isArray(page?.objects))for(const obj of page.objects){
   if(!/^[a-f0-9]{64}$/i.test(obj?.id||''))continue;
   const key=namespace+'\0'+obj.id;if(!seen.has(key)){seen.add(key);objects.push({namespace,objectId:obj.id})}
  }
  return page;
 }});
 for(const {namespace,objectId} of knownObjects){const key=namespace+'\0'+objectId;if(!seen.has(key)){seen.add(key);objects.push({namespace,objectId})}}
 const report={inventory,roomsAttempted:0,socketsClosed:0,ticketsInvalidated:0,errors:[],needsReview:true};
 if(drainRoom)report.missions={roomsAttempted:0,saved:0,pending:0,unresolved:0,unclassified:0};
 for(const {namespace,objectId} of objects){
  report.roomsAttempted++;
  try{
   const result=await revokeRoom(namespace,objectId,accountId);
   if(result?.held!==true||!Number.isSafeInteger(result.socketsClosed)||result.socketsClosed<0||!Number.isSafeInteger(result.ticketsInvalidated)||result.ticketsInvalidated<0)throw Error('invalid_result');
   report.socketsClosed+=result.socketsClosed;report.ticketsInvalidated+=result.ticketsInvalidated;
  }catch{report.errors.push({namespace,objectId,stage:'revoke'});continue}
  if(drainRoom){
   report.missions.roomsAttempted++;
   try{
    const result=await drainRoom(namespace,objectId,accountId);
    if(result?.holdLost!==false||result.needsReview!==true||!['saved','pending','unresolved','unclassified'].every(key=>Number.isSafeInteger(result[key])&&result[key]>=0))throw Error('invalid_drain_result');
    for(const key of ['saved','pending','unresolved','unclassified'])report.missions[key]+=result[key];
    if(result.pending||result.unresolved||result.unclassified)report.errors.push({namespace,objectId,stage:'missions_pending'});
   }catch{report.errors.push({namespace,objectId,stage:'missions_unavailable'})}
  }
 }
 // Even a successful pass cannot exclude rooms created during enumeration,
 // in-flight operations, unlisted namespaces, or incomplete storage coverage.
 report.passSucceeded=inventory.scanSucceeded&&report.errors.length===0;
 return report;
}
