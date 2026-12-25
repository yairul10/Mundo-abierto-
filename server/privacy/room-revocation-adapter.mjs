// A private Worker with explicitly configured SharedWorld namespace bindings
// can pass this adapter to sweepHeldRoomSessions. Do not expose an HTTP route.
export function createRoomRevoker(bindings){
 if(!bindings||typeof bindings!=='object')throw Error('invalid_room_bindings');
 return async(namespace,objectId,accountId)=>{
  if(!Object.hasOwn(bindings,namespace)||!/^[a-f0-9]{64}$/i.test(objectId||''))throw Error('invalid_room_target');
  const binding=bindings[namespace];
  if(!binding||typeof binding.idFromString!=='function'||typeof binding.get!=='function')throw Error('invalid_room_binding');
  const room=binding.get(binding.idFromString(objectId));
  if(typeof room?.revokeHeldAccount!=='function')throw Error('room_rpc_unavailable');
  return room.revokeHeldAccount(accountId);
 };
}
// This drains only an explicitly bound known room and never certifies coverage.
export function createRoomOutboxDrainer(bindings){
 if(!bindings||typeof bindings!=='object')throw Error('invalid_room_bindings');
 return async(namespace,objectId,accountId)=>{
  if(!Object.hasOwn(bindings,namespace)||!/^[a-f0-9]{64}$/i.test(objectId||''))throw Error('invalid_room_target');
  const binding=bindings[namespace];
  if(!binding||typeof binding.idFromString!=='function'||typeof binding.get!=='function')throw Error('invalid_room_binding');
  const room=binding.get(binding.idFromString(objectId));
  if(typeof room?.drainHeldClanOutbox!=='function')throw Error('room_rpc_unavailable');
  return room.drainHeldClanOutbox(accountId);
 };
}
