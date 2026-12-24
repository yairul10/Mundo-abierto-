import {test} from 'node:test';
import assert from 'node:assert/strict';
import {discoverLegacyCoopRooms} from './legacy-coop-rooms.mjs';
const account='00000000-0000-4000-8000-000000000001',a='a'.repeat(64),b='b'.repeat(64);
test('encuentra salas de ambos ámbitos y elimina duplicados',async()=>{
 const names=[];const report=await discoverLegacyCoopRooms({accountId:account,readDirectory:async name=>name.endsWith('normal')?[{code:'ABC234'},{code:'ABC234'}]:[{code:'DEF567'}],roomIdFromName:async name=>{names.push(name);return name.includes('normal')?a:b}});
 assert.deepEqual(report.knownObjects,[{namespace:'rooms',objectId:a},{namespace:'rooms',objectId:b}]);assert.deepEqual(names,['coop-normal-ABC234','coop-normal-ABC234','coop-test-DEF567']);assert.equal(report.coverageVerified,false);assert.deepEqual(report.errors,[]);
});
test('reporta directorios inaccesibles o códigos inválidos sin ocultar el resultado parcial',async()=>{
 const report=await discoverLegacyCoopRooms({accountId:account,readDirectory:async name=>{if(name.endsWith('test'))throw Error('offline');return [{code:'INVALID'},{code:'ABC234'}]},roomIdFromName:async()=>a});
 assert.equal(report.knownObjects.length,1);assert.ok(report.errors.some(e=>e.stage==='invalid_code'));assert.ok(report.errors.some(e=>e.stage==='directory'));assert.equal(report.coverageVerified,false);
});
