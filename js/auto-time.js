// Time is granted by gift receipts; absence of a balance never grants access.
export const AUTO_TIME_LIMIT=30*24*60*60;
const modes=new Set(['auto','autoPro']);
export function normalizeAutoTime(raw={}){
 return Object.fromEntries([...modes].map(mode=>{
  const n=Number(raw?.[mode]);return [mode,Number.isFinite(n)&&n>0?Math.min(AUTO_TIME_LIMIT,n):0];
 }));
}
export function addAutoTime(raw,grant){
 const result=normalizeAutoTime(raw);
 if(!grant||typeof grant!=='object'||Array.isArray(grant))throw Error('invalid_auto_time');
 for(const [mode,seconds] of Object.entries(grant)){
  if(!modes.has(mode)||!Number.isSafeInteger(seconds)||seconds<0||seconds>AUTO_TIME_LIMIT)throw Error('invalid_auto_time');
  if(result[mode]+seconds>AUTO_TIME_LIMIT)throw Error('auto_time_capacity');
  result[mode]+=seconds;
 }
 return result;
}
export function consumeAutoTime(raw,mode,seconds,{running=false,paused=false}={}){
 if(!modes.has(mode)||!Number.isFinite(seconds)||seconds<0)throw Error('invalid_auto_time');
 const result=normalizeAutoTime(raw);
 if(running&&!paused)result[mode]=Math.max(0,result[mode]-seconds);
 return {balances:result,remaining:result[mode],expired:result[mode]===0};
}
