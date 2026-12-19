import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAutoProSession} from './session.mjs';

test('renueva antes del vencimiento sin interrumpir ni cobrar dos veces',async()=>{
 let now=100, balance=5, charges=0;
 const s=createAutoProSession({clock:()=>now,makeId:()=>String(++charges),charge:async({seconds})=>({remaining:balance-=seconds})});
 let grant=await s.buySecond('pilot',now,balance);
 assert.equal(grant.allowedUntil,2100);assert.equal(balance,3);
 now=750;await s.buySecond('pilot',now,balance);assert.equal(charges,1);
 now=1400;assert.equal(s.needsRenewal(now),true);
 grant=await s.buySecond('pilot',now,balance);
 assert.equal(grant.allowedUntil,4100);assert.equal(balance,1);
 assert.equal(s.allowed(2100),true);
 now=3350;grant=await s.buySecond('pilot',now,balance);
 assert.equal(grant.allowedUntil,5100);assert.equal(balance,0);
 assert.equal(s.allowed(5099),true);assert.equal(s.allowed(5100),false);
 s.stop();assert.equal(s.allowed(3350),false);
});
test('un fallo al renovar conserva el tiempo ya pagado',async()=>{
 let now=0, calls=0;
 const s=createAutoProSession({clock:()=>now,charge:async()=>{if(++calls>1)throw Error('network');return {remaining:4}}});
 await s.buySecond('pilot',now,6);now=1300;
 await assert.rejects(s.buySecond('pilot',now,4),/network/);
 assert.equal(s.allowed(1999),true);assert.equal(s.allowed(2000),false);
});
test('una respuesta tardía y los cobros paralelos no reactivan el Auto',async()=>{
 let resolve;const s=createAutoProSession({charge:()=>new Promise(r=>resolve=r)});
 const pending=s.buySecond('pilot',0);await assert.rejects(s.buySecond('pilot',1),/auto_pro_pending/);
 s.stop();resolve({remaining:5});assert.equal((await pending).cancelled,true);assert.equal(s.allowed(1),false);
});
