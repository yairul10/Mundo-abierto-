// The cooperative room owns this state; the caller must never accept a client
// supplied balance or operation ID. A grant authorizes at most one second.
const TIME_SLICE_MS=1000;
export function createAutoProSession({charge,makeId=()=>crypto.randomUUID(),clock=()=>Date.now()}){
 let generation=0,active=false,pending=false,allowedUntil=0,remaining=0;
 return {
  get active(){return active},get pending(){return pending},get remaining(){return remaining},
  allowed(now){return active&&Number.isFinite(now)&&now<allowedUntil},
  stop(){generation++;active=false;pending=false;allowedUntil=0},
  async buySecond(playerId,now){
   if(!Number.isFinite(now)||now<0)throw Error('invalid_time');
   if(pending)throw Error('auto_pro_pending');
   if(active&&now<allowedUntil)return {active:true,remaining,allowedUntil};
   pending=true;const current=generation,operationId=makeId();
   try{
    const result=await charge({playerId,operationId,seconds:1});
    if(current!==generation)return {active:false,remaining:result.remaining,cancelled:true,operationId};
    remaining=result.remaining;active=true;allowedUntil=Math.max(now,clock())+TIME_SLICE_MS;
    return {active:true,remaining,allowedUntil,operationId};
   }catch(error){if(current===generation){active=false;allowedUntil=0}throw error}
   finally{if(current===generation)pending=false}
  }
 };
}
