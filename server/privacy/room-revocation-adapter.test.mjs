import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRoomRevoker} from './room-revocation-adapter.mjs';
test('solo invoca el objeto y la cuenta elegidos en un espacio configurado',async()=>{
 const id='a'.repeat(64),calls=[];
 const revoke=createRoomRevoker({rooms:{idFromString(value){calls.push(['id',value]);return value},get(value){calls.push(['get',value]);return {async revokeHeldAccount(account){calls.push(['revoke',account]);return {held:true,socketsClosed:1,ticketsInvalidated:0}}}}}});
 assert.equal((await revoke('rooms',id,'fixture-account')).socketsClosed,1);assert.deepEqual(calls,[['id',id],['get',id],['revoke','fixture-account']]);
 await assert.rejects(revoke('unknown',id,'fixture-account'),/invalid_room_target/);await assert.rejects(revoke('rooms','bad','fixture-account'),/invalid_room_target/);assert.equal(calls.length,3);
});
