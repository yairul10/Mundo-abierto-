import {test} from 'node:test';
import assert from 'node:assert/strict';
import {applyGiftReceipt} from '../js/gift-code-rewards.js';
const receipt={id:'REGALO',rewards:{credits:100000,materials:{chatarra:5},boosters:{damage3:300}}};
test('entrega y recibo se aplican juntos y un reintento no duplica',()=>{
 const original={gold:3,loot:{chatarra:4},boosters:{damage3:60}};
 const first=applyGiftReceipt(original,receipt);
 assert.equal(first.pilot.gold,100003);assert.equal(first.pilot.loot.chatarra,9);assert.equal(first.pilot.boosters.damage3,360);
 assert.deepEqual(first.pilot.giftCodeReceipts,['REGALO']);assert.deepEqual(original,{gold:3,loot:{chatarra:4},boosters:{damage3:60}});
 const next=applyGiftReceipt(first.pilot,receipt);assert.equal(next.applied,false);assert.deepEqual(next.pilot,first.pilot);
});
test('un potenciador lleno no entrega parcialmente otros premios',()=>{
 const original={gold:3,boosters:{damage3:86300}};assert.throws(()=>applyGiftReceipt(original,receipt),/booster_capacity/);assert.equal(original.gold,3);
});
test('códigos acumulan tiempo separado sin duplicarse en un reintento',()=>{
 const gift={id:'TIEMPO',rewards:{credits:0,materials:{},boosters:{},autoTime:{auto:3600,autoPro:1200}}};
 const first=applyGiftReceipt({gold:1,autoTime:{auto:60,autoPro:0}},gift);
 assert.deepEqual(first.pilot.autoTime,{auto:3660,autoPro:0});
 assert.deepEqual(applyGiftReceipt(first.pilot,gift).pilot.autoTime,{auto:3660,autoPro:0});
});
