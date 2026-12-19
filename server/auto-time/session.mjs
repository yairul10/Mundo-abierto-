// The cooperative room owns this state; the caller must never accept a client
// supplied balance or operation ID. Small prepaid slices bound unused time.
const SLICE_SECONDS=2, RENEW_BEFORE_MS=1000;
export function createAutoProSession({charge,makeId=()=>crypto.randomUUID(),clock=()=>Date.now()}){
 let generation=0,active=false,pending=false,allowedUntil=0,remaining=0;
 return {
  get active(){return active},get pending(){return pending},get remaining(){return remaining},
  allowed(now){return active&&Number.isFinite(now)&&now<allowedUntil},
  needsRenewal(now){return !active||allowedUntil-now<=RENEW_BEFORE_MS},
  stop(){generation++;active=false;pending=false;allowedUntil=0},
  async buySecond(playerId,now,available=SLICE_SECONDS){
   if(!Number.isFinite(now)||now<0)throw Error('invalid_time');
   if(pending)throw Error('auto_pro_pending');
   if(active&&allowedUntil-now>RENEW_BEFORE_MS)return {active:true,remaining,allowedUntil};
   const seconds=Math.min(SLICE_SECONDS,Math.max(1,Math.floor(available)));
   pending=true;const current=generation,operationId=makeId();
   try{
    const result=await charge({playerId,operationId,seconds});
    if(current!==generation)return {active:false,remaining:result.remaining,cancelled:true,operationId};
    remaining=result.remaining;active=true;allowedUntil=Math.max(allowedUntil,now,clock())+seconds*1000;
    return {active:true,remaining,allowedUntil,operationId};
   }finally{if(current===generation)pending=false}
  }
 };
}
