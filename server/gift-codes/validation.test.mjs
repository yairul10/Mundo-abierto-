import {test} from 'node:test';
import assert from 'node:assert/strict';
import {normalizeCode,validateGiftDefinition} from './validation.mjs';
test('normaliza códigos y valida premios múltiples',()=>{
 assert.equal(normalizeCode(' regalo_2026 '),'REGALO_2026');
 assert.deepEqual(validateGiftDefinition({code:'regalo',credits:100000,materials:{chatarra:25},boosters:{damage3:300},maxUses:100,expiresAt:2000},1000),{code:'REGALO',rewards:{credits:100000,materials:{chatarra:25},boosters:{damage3:300}},maxUses:100,expiresAt:2000});
});
test('rechaza códigos, premios, fechas y límites inválidos',()=>{
 for(const x of ['', 'a', 'hola mundo', 'ábc','x'.repeat(33)])assert.throws(()=>normalizeCode(x));
 for(const x of [{code:'ABC'},{code:'ABC',credits:-1},{code:'ABC',credits:1.5},{code:'ABC',materials:{desconocido:1}},{code:'ABC',boosters:{damage3:86401}},{code:'ABC',credits:1,maxUses:0},{code:'ABC',credits:1,expiresAt:999}])assert.throws(()=>validateGiftDefinition(x,1000));
});
