import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cloudflareLegacyCoopDirectory} from './cloudflare-legacy-coop.mjs';
const account='a'.repeat(32),namespace='b'.repeat(32),player='00000000-0000-4000-8000-000000000001';
test('consulta el directorio y limita la búsqueda al jugador',async()=>{
 let received;const read=cloudflareLegacyCoopDirectory({accountId:account,lobbyNamespaceId:namespace,request:async r=>{received=r;return {success:true,result:{results:[{columns:['code'],rows:[['ABC234'],['DEF567']],meta:{rows_written:0}}]}}}});
 assert.deepEqual(await read('coop-directory-normal',player),[{code:'ABC234'},{code:'DEF567'}]);assert.deepEqual(received.body.queries[0].params,[player]);assert.equal(received.body.durable_object_name,'coop-directory-normal');
});
test('rechaza otros nombres, respuestas rotas y fallas SQL',async()=>{
 let calls=0;const read=cloudflareLegacyCoopDirectory({accountId:account,lobbyNamespaceId:namespace,request:async()=>{calls++;return {success:true,result:{error:'fixture',results:[]}}}});
 await assert.rejects(read('otra-sala',player),/invalid_directory_request/);assert.equal(calls,0);await assert.rejects(read('coop-directory-test',player),/directory_query_failed/);
});
