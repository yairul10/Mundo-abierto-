import {test} from 'node:test';
import assert from 'node:assert/strict';
import {knownPrivacyObjects} from './known-privacy-objects.mjs';
import {reviewAccountData} from './account-review.mjs';
test('separa salas de juego, chats y directorios históricos de ambos ámbitos',()=>{
 const names=[],ids=new Map();let n=1;const binding={idFromName(name){names.push(name);if(!ids.has(name))ids.set(name,(n++).toString(16).padStart(64,'0'));return ids.get(name)}};
 const r=knownPrivacyObjects({rooms:binding,lobbies:binding});
 assert.equal(r.gameRooms.length,2);assert.equal(r.globalChats.length,2);assert.equal(r.directories.length,14);
 for(const name of ['shared-cemetery-v1','shared-cemetery-test-v1','global-chat-normal','global-chat-test','coop-directory-normal','ranked-directory-test','clan-war-normal','pvp-directory-normal','pvp-directory-test-arena20'])assert.ok(names.includes(name));
 assert.ok(r.gameRooms.every(x=>x.namespace==='rooms'));assert.ok(r.globalChats.every(x=>x.namespace==='rooms'));assert.ok(r.directories.every(x=>x.namespace==='lobbies'));
});
test('rechaza identificadores inválidos o repetidos',()=>{
 assert.throws(()=>knownPrivacyObjects({rooms:{idFromName:()=>undefined},lobbies:{idFromName:()=>undefined}}),/invalid_known_object/);
 assert.throws(()=>knownPrivacyObjects({rooms:{idFromName:()=> 'a'.repeat(64)},lobbies:{idFromName:()=> 'b'.repeat(64)}}),/invalid_known_object/);
});
test('el informe solo de lectura recibe los objetos fijos sin marcar la eliminación como lista',async()=>{
 const account='00000000-0000-4000-8000-000000000001',pilot='a'.repeat(24),fixed={namespace:'lobbies',objectId:'b'.repeat(64)};let input;
 const r=await reviewAccountData({db:{prepare(){return{bind(){return{async first(){return {player_id:account}}}}}}},accountId:account,pilotId:pilot,namespaces:['rooms','lobbies'],knownObjects:[fixed],loadIndexedRooms:async()=>[],discoverLegacy:async()=>({knownObjects:[],errors:[]}),inventoryD1:async()=>({errors:[],missing:[],unknown:[]}),inventoryRooms:async x=>{input=x;return{scanSucceeded:true}},listObjects:async()=>({objects:[]}),queryObject:async()=>[]});
 assert.deepEqual(input.knownObjects,[fixed]);assert.equal(r.readyForDeletion,false);assert.equal(r.coverageVerified,false);
});
