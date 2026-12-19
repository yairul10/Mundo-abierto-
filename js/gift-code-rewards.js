import {addAutoTime} from './auto-time.js?v=1';
// Apply the reward and its receipt to one save object. The caller must persist
// the returned save atomically, and keep receipts with every cloud backup.
const MATERIALS=new Set(['chatarra','aleacion','nucleo','reliquia','nucleoNexo']);
const BOOSTERS=new Set(['damage2','damage3','precision']);
const amount=(n,max)=>Number.isSafeInteger(n)&&n>=0&&n<=max;
const record=x=>x&&typeof x==='object'&&!Array.isArray(x);
function checkedAmounts(value,allowed,max){
 if(!record(value))throw Error('invalid_gift');
 for(const [k,v] of Object.entries(value))if(!allowed.has(k)||!amount(v,max))throw Error('invalid_gift');
 return value;
}
export function applyGiftReceipt(source,receipt){
 if(!record(source)||!record(receipt)||typeof receipt.id!=='string'||!/^[A-Z0-9][A-Z0-9_-]{2,31}$/.test(receipt.id))throw Error('invalid_gift');
 const reward=receipt.rewards;
 if(!record(reward)||!amount(reward.credits,1000000000))throw Error('invalid_gift');
 const materials=checkedAmounts(reward.materials,MATERIALS,1000000),boosters=checkedAmounts(reward.boosters,BOOSTERS,86400);
 const cosmetics=reward.cosmetics??[];if(!Array.isArray(cosmetics)||cosmetics.some(x=>x!=='espectro-lava')||new Set(cosmetics).size!==cosmetics.length)throw Error('invalid_gift');
 const copy=JSON.parse(JSON.stringify(source)),seen=copy.giftCodeReceipts??[];
 if(!Array.isArray(seen))throw Error('invalid_gift_history');
 if(seen.includes(receipt.id)){
  const existing=Array.isArray(copy.ownedCosmetics)?copy.ownedCosmetics:[];
  const missing=cosmetics.filter(id=>!existing.includes(id));
  if(!missing.length)return {pilot:copy,applied:false};
  copy.ownedCosmetics=[...new Set([...existing,...missing])];return {pilot:copy,applied:true};
 }
 if(!amount(copy.gold??0,Number.MAX_SAFE_INTEGER-reward.credits))throw Error('invalid_balance');
 copy.gold=(copy.gold??0)+reward.credits;copy.loot=copy.loot||{};copy.boosters=copy.boosters||{};
 for(const [key,value] of Object.entries(materials)){
  if(!amount(copy.loot[key]??0,Number.MAX_SAFE_INTEGER-value))throw Error('invalid_balance');
  copy.loot[key]=(copy.loot[key]??0)+value;
 }
 for(const [key,value] of Object.entries(boosters)){
  const current=copy.boosters[key]??0;
  if(typeof current!=='number'||!Number.isFinite(current)||current<0||current+value>86400)throw Error('booster_capacity');
  copy.boosters[key]=current+value;
 }
 // Auto Pro is accounted by the server ledger, not by a reusable device balance.
 copy.autoTime=addAutoTime(copy.autoTime,{auto:reward.autoTime?.auto??0});
 if(cosmetics.length){const existing=Array.isArray(copy.ownedCosmetics)?copy.ownedCosmetics:[];copy.ownedCosmetics=[...new Set([...existing,...cosmetics])];}
 copy.giftCodeReceipts=[...seen,receipt.id];
 return {pilot:copy,applied:true};
}

