import {test} from 'node:test';
import assert from 'node:assert/strict';
import {cloudflareRoomInventory} from './cloudflare-room-inventory.mjs';
const account='a'.repeat(32),ns='b'.repeat(32),id='c'.repeat(64);
test('traduce cursores y columnas de la API sin alterar los parámetros',async()=>{
 const calls=[];const api=cloudflareRoomInventory({accountId:account,namespaces:{rooms:ns},request:async r=>{calls.push(r);return r.method==='GET'?{success:true,result:[{id}],result_info:{count:1,cursor:'next'}}:{success:true,result:{results:[{columns:['n'],rows:[[2]],meta:{rows_written:0}}]}}}});
 assert.deepEqual(await api.listObjects('rooms',null),{objects:[{id}],cursor:'next'});
 assert.deepEqual(await api.queryObject('rooms',id,'SELECT COUNT(*) AS n FROM x WHERE id=?',['fixture']),[{n:2}]);
 assert.equal(calls[1].body.queries[0].params[0],'fixture');assert.match(calls[1].path,/query\/v2$/);
});
test('rechaza namespaces ajenos, escrituras y respuestas incompletas',async()=>{
 let calls=0;const api=cloudflareRoomInventory({accountId:account,namespaces:{rooms:ns},request:async()=>{calls++;return {success:true,result:[],result_info:{count:0}}}});
 await assert.rejects(api.listObjects('other',null),/invalid_namespace/);await assert.rejects(api.queryObject('rooms',id,'DELETE FROM x',[]),/invalid_read_query/);assert.equal(calls,0);
 await assert.rejects(api.listObjects('rooms',null),/invalid_list_response/);
 const bad=cloudflareRoomInventory({accountId:account,namespaces:{rooms:ns},request:async()=>({success:true,result:{error:'fixture',results:[]}})});
 await assert.rejects(bad.queryObject('rooms',id,'SELECT 1',[]),/query_failed/);
});
test('la última página vacía termina el recorrido',async()=>{
 const api=cloudflareRoomInventory({accountId:account,namespaces:{rooms:ns},request:async()=>({success:true,result:[],result_info:{count:0,cursor:''}})});
 assert.deepEqual(await api.listObjects('rooms','last'),{objects:[],cursor:null});
});
