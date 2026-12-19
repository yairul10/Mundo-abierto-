// Shared server-side validation. This module alone does not authorize or redeem codes.
const MATERIALS=new Set(['chatarra','aleacion','nucleo','reliquia','nucleoNexo']);
const BOOSTERS=new Set(['damage2','damage3','precision']);
const AUTOMATION=new Set(['auto','autoPro']);
const LIMITS={credits:1000000000,material:1000000,booster:86400,maxUses:10000000};
const integer=(value,max)=>Number.isSafeInteger(value)&&value>=0&&value<=max;
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&Object.getPrototypeOf(value)===Object.prototype;
export function normalizeCode(value){
 if(typeof value!=='string')throw Error('invalid_code');
 const code=value.trim().toUpperCase();
 if(!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(code))throw Error('invalid_code');
 return code;
}
function amounts(value,allowed,max){
 if(value===undefined)return {};
 if(!plain(value))throw Error('invalid_reward');
 const result={};
 for(const [key,n] of Object.entries(value)){
  if(!allowed.has(key)||!integer(n,max))throw Error('invalid_reward');
  if(n)result[key]=n;
 }
 return result;
}
export function validateGiftDefinition(input,now=Date.now()){
 if(!plain(input))throw Error('invalid_definition');
 const code=normalizeCode(input.code);
 const credits=input.credits===undefined?0:input.credits;
 if(!integer(credits,LIMITS.credits))throw Error('invalid_reward');
 const materials=amounts(input.materials,MATERIALS,LIMITS.material);
 const boosters=amounts(input.boosters,BOOSTERS,LIMITS.booster);
 const autoTime=amounts(input.autoTime,AUTOMATION,30*24*60*60);
 const cosmetics=input.cosmetics===undefined?[]:input.cosmetics;
 if(!Array.isArray(cosmetics)||cosmetics.some(x=>x!=='espectro-lava')||new Set(cosmetics).size!==cosmetics.length)throw Error('invalid_reward');
 if(!credits&&!Object.keys(materials).length&&!Object.keys(boosters).length&&!Object.keys(autoTime).length&&!cosmetics.length)throw Error('empty_reward');
 const maxUses=input.maxUses??null;
 if(maxUses!==null&&(!integer(maxUses,LIMITS.maxUses)||maxUses===0))throw Error('invalid_limit');
 const expiresAt=input.expiresAt??null;
 if(expiresAt!==null&&(!Number.isSafeInteger(expiresAt)||expiresAt<=now))throw Error('invalid_expiration');
 return {code,rewards:{credits,materials,boosters,autoTime,...(cosmetics.length?{cosmetics}:{})},maxUses,expiresAt};
}

