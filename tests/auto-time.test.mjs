import {test} from 'node:test';
import assert from 'node:assert/strict';
import {addAutoTime,consumeAutoTime,normalizeAutoTime,AUTO_TIME_LIMIT} from '../js/auto-time.js';
test('el tiempo de Auto y Auto Pro parte en cero y se suma por separado',()=>{
 assert.deepEqual(normalizeAutoTime(),{auto:0,autoPro:0});
 assert.deepEqual(addAutoTime({auto:60},{auto:120,autoPro:300}),{auto:180,autoPro:300});
});
test('se descuenta solo mientras funciona y no durante pausas',()=>{
 const initial={auto:3600,autoPro:300};
 assert.equal(consumeAutoTime(initial,'auto',20,{running:true}).remaining,3580);
 assert.equal(consumeAutoTime(initial,'auto',20,{running:false}).remaining,3600);
 assert.equal(consumeAutoTime(initial,'auto',20,{running:true,paused:true}).remaining,3600);
 assert.equal(consumeAutoTime(initial,'autoPro',500,{running:true}).remaining,0);
});
test('no permite importes negativos, modos desconocidos ni pérdida por superar el máximo',()=>{
 assert.throws(()=>addAutoTime({}, {auto:-1}));assert.throws(()=>addAutoTime({}, {admin:100}));
 assert.throws(()=>addAutoTime({auto:AUTO_TIME_LIMIT}, {auto:1}),/auto_time_capacity/);
});
