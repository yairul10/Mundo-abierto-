import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {trackedRoomAdmission,detachHeldRoomChat} from './room-chat-detachment.mjs';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002';
function makeContext(){
 const sql=new DatabaseSync(':memory:');
 const ctx={storage:{sql:{exec(q,...params){const s=sql.prepare(q);if(s.columns().length){const rows=s.all(...params);return {toArray:()=>rows}}s.run(...params);return {toArray:()=>[]}}},transactionSync(work){sql.exec('BEGIN');try{const v=work();sql.exec('COMMIT');return v}catch(e){sql.exec('ROLLBACK');throw e}}}};
 return {ctx,sql};
}
test('espera la entrada en curso y revoca el ticket y socket creados al terminar',async()=>{
 const {ctx,sql}=makeContext();try{
  let release,firstSave;const waiting=new Promise(r=>release=r),first=new Promise(r=>firstSave=r);
  const a={id:'a',accountId:A,token:'old',connected:false},b={id:'b',accountId:B,token:'keep',connected:true};let world={players:[a,b]};const sockets=[];
  const admission=trackedRoomAdmission(ctx,A,async()=>{await waiting;a.token='late';a.connected=true;sockets.push({closed:false,deserializeAttachment(){return {id:'a'}},close(){this.closed=true}});return 'done'});
  const db={prepare(){return {bind(){return {async first(){return {player_id:A}}}}}}};
  const revoke=detachHeldRoomChat({ctx,db,accountId:A,world,getWorld:()=>world,sockets:[],getSockets:()=>sockets,save(){firstSave()},async disconnect(ws){a.connected=false;ws.closed=true}});
  await first;assert.deepEqual(await trackedRoomAdmission(ctx,A,async()=>{throw Error('must not run')}),{error:'account_unavailable'});
  assert.equal(await trackedRoomAdmission(ctx,B,async()=> 'other works'),'other works');
  release();assert.equal(await admission,'done');const result=await revoke;
  assert.equal(result.held,true);assert.equal(result.ticketsInvalidated,2);assert.equal(result.socketsClosed,1);assert.equal(a.token,null);assert.equal(sockets[0].closed,true);assert.equal(b.token,'keep');assert.equal(b.connected,true);
 }finally{sql.close()}
});
test('si la entrada no termina a tiempo, el cierre falla sin declarar éxito',async()=>{
 const {ctx,sql}=makeContext();let release;const waiting=new Promise(r=>release=r);
 try{const pending=trackedRoomAdmission(ctx,A,async()=>{await waiting});const db={prepare(){return {bind(){return {async first(){return {player_id:A}}}}}}};
  await assert.rejects(detachHeldRoomChat({ctx,db,accountId:A,world:{players:[]},sockets:[],save(){},async disconnect(){},timeoutMs:5}),/chat_drain_timeout/);
  release();await pending;
 }finally{release();sql.close()}
});
