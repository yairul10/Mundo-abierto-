import {createGlobalChatTargets,detachHeldGlobalChats} from './global-chat-sweep.mjs';
// Internal only: room IDs must come from independently verified inventory,
// never from a client request or unverified historical candidates.
export async function detachAccountChats({db,accountId,binding,verifiedRoomIds}){
 if(!db||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(accountId||'')||!Array.isArray(verifiedRoomIds)||verifiedRoomIds.some(id=>typeof id!=='string'||!/^[a-f0-9]{64}$/.test(id)))throw Error('invalid_chat_sweep');
 const {targets}=createGlobalChatTargets(binding);
 const globalIds=new Set(targets.map(t=>t.id));
 const ids=[...new Set(verifiedRoomIds)].filter(id=>!globalIds.has(id));
 const session=typeof db.withSession==='function'?db.withSession('first-primary'):db;
 const held=async()=>!!await session.prepare('SELECT player_id FROM privacy_account_holds WHERE player_id=?').bind(accountId).first();
 if(!await held())throw Error('account_not_paused');
 const report={global:null,rooms:[],errors:[],coverageVerified:false,readyForDeletion:false,manualTextReviewRequired:true};
 try{
  report.global=await detachHeldGlobalChats({db,accountId,binding});
  if(!report.global.passSucceeded)report.errors.push({stage:'global_chat'});
 }catch{report.errors.push({stage:'global_chat'})}
 for(const id of ids){
  try{
   if(!await held())throw Error('hold_lost');
   const room=binding.get(binding.idFromString(id));
   const result=await room.detachHeldRoomChat(accountId);
   if(result?.held!==true||!['messages','reports','ticketsInvalidated','socketsClosed'].every(k=>Number.isSafeInteger(result[k])&&result[k]>=0))throw Error('invalid_room_result');
   report.rooms.push({id,messages:result.messages,reports:result.reports,ticketsInvalidated:result.ticketsInvalidated,socketsClosed:result.socketsClosed});
  }catch{report.errors.push({stage:'room_chat',id})}
 }
 if(!await held())report.errors.push({stage:'hold_lost'});
 report.passSucceeded=report.errors.length===0;
 return report;
}
