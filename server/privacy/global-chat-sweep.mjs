// Only the two named global-chat objects are addressed. This is an internal
// experimental step and does not establish complete room or data coverage.
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function createGlobalChatTargets(binding){
 if(!binding||typeof binding.idFromName!=='function'||typeof binding.idFromString!=='function'||typeof binding.get!=='function')throw Error('invalid_chat_binding');
 const targets=['global-chat-normal','global-chat-test'].map(name=>({realm:name.endsWith('-test')?'test':'normal',id:String(binding.idFromName(name))}));
 if(targets.some(x=>!/^[a-f0-9]{64}$/i.test(x.id))||new Set(targets.map(x=>x.id)).size!==2)throw Error('invalid_chat_targets');
 const allowed=new Set(targets.map(x=>x.id));
 return {targets,revoke:async(objectId,accountId)=>{
  if(!allowed.has(objectId)||!uuid.test(accountId||''))throw Error('invalid_chat_target');
  const room=binding.get(binding.idFromString(objectId));
  if(typeof room?.revokeHeldGlobalChat!=='function')throw Error('chat_rpc_unavailable');
  return room.revokeHeldGlobalChat(accountId);
 }};
}
export async function sweepHeldGlobalChat({db,accountId,targets,revoke}){
 if(!db||!uuid.test(accountId||'')||!Array.isArray(targets)||targets.length!==2||new Set(targets.map(x=>x?.realm)).size!==2||new Set(targets.map(x=>x?.id)).size!==2||targets.some(x=>!['normal','test'].includes(x.realm)||!/^[a-f0-9]{64}$/i.test(x.id||''))||typeof revoke!=='function')throw Error('invalid_chat_sweep');
 const session=typeof db.withSession==='function'?db.withSession('first-primary'):db;
 const held=async()=>!!await session.prepare('SELECT player_id FROM privacy_account_holds WHERE player_id=?').bind(accountId).first();
 if(!await held())throw Error('account_not_paused');
 const report={roomsAttempted:0,sessionsCleared:0,errors:[],needsReview:true};
 for(const target of targets){
  report.roomsAttempted++;
  try{
   if(!await held())throw Error('hold_lost');
   const result=await revoke(target.id,accountId);
   if(result?.held!==true||!Number.isSafeInteger(result.sessionsCleared)||result.sessionsCleared<0||result.sessionsCleared>1)throw Error('revocation_failed');
   report.sessionsCleared+=result.sessionsCleared;
  }catch{report.errors.push({realm:target.realm,stage:'chat_revocation'})}
 }
 report.passSucceeded=report.errors.length===0;
 return report;
}

// Separate destructive step: only the two fixed global chat objects, while held.
export async function detachHeldGlobalChats({db,accountId,binding}){
 const {targets}=createGlobalChatTargets(binding);
 const counts={messages:0,reports:0};
 const result=await sweepHeldGlobalChat({db,accountId,targets,revoke:async(id,account)=>{
  const room=binding.get(binding.idFromString(id));
  if(typeof room?.detachHeldGlobalChat!=='function')throw Error('chat_rpc_unavailable');
  const value=await room.detachHeldGlobalChat(account);
  if(value?.held!==true||!Number.isSafeInteger(value.sessionsCleared)||value.sessionsCleared<0||value.sessionsCleared>1||!['messages','reports'].every(k=>Number.isSafeInteger(value[k])&&value[k]>=0))throw Error('chat_detachment_failed');
  counts.messages+=value.messages;counts.reports+=value.reports;
  return value;
 }});
 return {...result,...counts,coverageVerified:false};
}
