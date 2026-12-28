import {test} from 'node:test';
import assert from 'node:assert/strict';
import {detachAccountChats} from './chat-detachment-sweep.mjs';
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const N='1'.repeat(64),T='2'.repeat(64),R='3'.repeat(64),S='4'.repeat(64);
function fixture(){
 let paused=true;const calls=[],fail=new Set(),processed=new Set();
 const db={prepare(){return {bind(id){assert.equal(id,A);return {async first(){return paused?{player_id:A}:null}}}}}};
 const run=(id,account,global)=>{assert.equal(account,A);calls.push(id);if(fail.has(id))throw Error('unavailable');const n=processed.has(id)?0:1;processed.add(id);return {held:true,messages:n,reports:n,...(global?{sessionsCleared:n}:{ticketsInvalidated:n,socketsClosed:n})}};
 const binding={idFromName:n=>n.endsWith('-test')?T:N,idFromString:id=>id,get:id=>({detachHeldGlobalChat:a=>run(id,a,true),detachHeldRoomChat:a=>run(id,a,false)})};
 return {db,binding,calls,fail,pause:v=>paused=v};
}
test('deduplicates room IDs and never certifies full deletion',async()=>{
 const f=fixture();const result=await detachAccountChats({...f,accountId:A,verifiedRoomIds:[N,R,R,S,T]});
 assert.deepEqual(f.calls,[N,T,R,S]);assert.equal(result.passSucceeded,true);assert.equal(result.coverageVerified,false);assert.equal(result.readyForDeletion,false);assert.equal(result.manualTextReviewRequired,true);
});
test('continues after a failed room and retries without duplicate changes',async()=>{
 const f=fixture();f.fail.add(R);const args={...f,accountId:A,verifiedRoomIds:[R,S]};
 const first=await detachAccountChats(args);assert.equal(first.passSucceeded,false);assert.deepEqual(first.errors,[{stage:'room_chat',id:R}]);assert.equal(first.rooms[0].id,S);
 f.fail.clear();const retry=await detachAccountChats(args);assert.equal(retry.passSucceeded,true);assert.equal(retry.global.messages,0);assert.equal(retry.rooms[0].messages,1);assert.equal(retry.rooms[1].messages,0);
});
test('refuses unpaused accounts and malformed room IDs before RPC',async()=>{
 const f=fixture();f.pause(false);await assert.rejects(detachAccountChats({...f,accountId:A,verifiedRoomIds:[R]}),/account_not_paused/);
 await assert.rejects(detachAccountChats({...f,accountId:A,verifiedRoomIds:['invalid']}),/invalid_chat_sweep/);assert.deepEqual(f.calls,[]);
});
test('global chat failure is recorded while verified rooms continue',async()=>{
 const f=fixture();f.fail.add(N);const result=await detachAccountChats({...f,accountId:A,verifiedRoomIds:[R]});
 assert.equal(result.passSucceeded,false);assert.deepEqual(result.errors,[{stage:'global_chat'}]);assert.deepEqual(f.calls,[N,T,R]);
});
