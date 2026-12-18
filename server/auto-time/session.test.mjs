import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createAutoProSession} from './session.mjs';
test('solo autoriza el tiempo pagado y evita cobrar dos veces en la misma ventana',async()=>{
 let charges=0;const s=createAutoProSession({makeId:()=>String(++charges),clock:()=>100,charge:async()=>({remaining:5})});
 assert.equal(s.allowed(0),false);await s.buySecond('pilot',100);
 assert.equal(s.allowed(1099),true);assert.equal(s.allowed(1100),false);
 await s.buySecond('pilot',500);assert.equal(charges,1);
 await s.buySecond('pilot',1100);assert.equal(charges,2);
 s.stop();assert.equal(s.allowed(1101),false);
});
test('fallo de cobro o respuesta tardía no reactivan el Auto',async()=>{
 const failed=createAutoProSession({charge:async()=>{throw Error('no_balance')}});
 await assert.rejects(failed.buySecond('pilot',0),/no_balance/);assert.equal(failed.allowed(1),false);
 let resolve;const delayed=createAutoProSession({charge:()=>new Promise(r=>resolve=r)});
 const pending=delayed.buySecond('pilot',0);delayed.stop();resolve({remaining:5});
 assert.equal((await pending).cancelled,true);assert.equal(delayed.allowed(1),false);
});
test('un cobro pendiente no se procesa dos veces en paralelo',async()=>{
 let resolve;const s=createAutoProSession({charge:()=>new Promise(r=>resolve=r)});
 const first=s.buySecond('pilot',0);await assert.rejects(s.buySecond('pilot',1),/auto_pro_pending/);
 resolve({remaining:1});await first;
});
