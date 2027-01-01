import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {stageHeldRoomChat} from './room-chat-manifest.mjs';
import {detachHeldRoomChat} from './room-chat-detachment.mjs';
import {initChat,detachChatIdentity} from '../pvp/chat.mjs';
import {inventoryRooms} from './room-inventory.mjs';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002',R='00000000-0000-4000-8000-000000000011',room='a'.repeat(64);
function fixture(){
 const sql=new DatabaseSync(':memory:');
 const ctx={storage:{sql:{exec(q,...args){const stmt=sql.prepare(q);if(stmt.columns().length){const rows=stmt.all(...args);return {toArray:()=>rows}}stmt.run(...args);return {toArray:()=>[]}}},transactionSync(fn){sql.exec('BEGIN');try{const result=fn();sql.exec('COMMIT');return result}catch(error){sql.exec('ROLLBACK');throw error}}}};
 initChat(ctx);
 sql.prepare('INSERT INTO chat_messages(id,author,name,text,time) VALUES(?,?,?,?,?),(?,?,?,?,?)').run('a',A,'A','mensaje A',1,'b',B,'B','mensaje B',2);
 sql.prepare('INSERT INTO chat_reports(id,reporter,message_id,reason,created_at) VALUES(?,?,?,?,?),(?,?,?,?,?),(?,?,?,?,?)').run('r1',B,'a','reporte B',1,'r2',A,'b','reporte A',2,'r3',B,'b','otro',3);
 let held=true;
 const db={prepare(){return {bind(account,request){return {async first(){return held&&account===A&&(request===undefined||request===R)?{one:1}:null}}}}}};
 const opts={ctx,db,accountId:A,requestId:R,getWorld:()=>({players:[{accountId:B,id:'b',connected:true}]}),getSockets:()=>[]};
 return {sql,ctx,opts,hold(value){held=value}};
}
test('registra solo referencias de A y reportes vinculados; conserva todos los textos',async()=>{
 const f=fixture();try{
  const beforeMessages=f.sql.prepare('SELECT * FROM chat_messages ORDER BY id').all(),beforeReports=f.sql.prepare('SELECT * FROM chat_reports ORDER BY id').all();
  const r=await stageHeldRoomChat(f.opts);assert.deepEqual(r,{status:'staged',messages:1,reports:2,needsReview:true,coverageVerified:false});
  assert.deepEqual(f.sql.prepare('SELECT kind,item_id FROM privacy_room_chat_manifest ORDER BY kind,item_id').all().map(x=>({...x})),[{kind:'message',item_id:'a'},{kind:'report',item_id:'r1'},{kind:'report',item_id:'r2'}]);
  assert.deepEqual(f.sql.prepare('SELECT * FROM chat_messages ORDER BY id').all(),beforeMessages);assert.deepEqual(f.sql.prepare('SELECT * FROM chat_reports ORDER BY id').all(),beforeReports);
  assert.doesNotMatch(JSON.stringify(r),/mensaje|reporte/);
  detachChatIdentity(f.ctx,A);const retry=await stageHeldRoomChat(f.opts);assert.equal(retry.messages,1);assert.equal(retry.reports,2);
  assert.equal(f.sql.prepare("SELECT author FROM chat_messages WHERE id='b'").get().author,B);
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('google-play:'+A)),pilot=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('').slice(0,24);
  const report=await inventoryRooms({accountId:A,pilotId:pilot,namespaces:['rooms'],listObjects:async()=>({objects:[{id:room}],cursor:null}),queryObject:async(_ns,_id,q,args)=>f.sql.prepare(q).all(...args).map(x=>({...x}))});
  assert.ok(report.related.some(x=>x.table==='privacy_room_chat_manifest'&&x.count===3));
 }finally{f.sql.close()}
});
test('rechaza solicitud sin pausa y sesión activa antes de crear el registro',async()=>{
 const f=fixture();try{
  f.hold(false);await assert.rejects(stageHeldRoomChat(f.opts),/request_or_hold_missing/);f.hold(true);
  const r=await stageHeldRoomChat({...f.opts,getWorld:()=>({players:[{accountId:A,id:'other',connected:true}]})});assert.equal(r.reason,'session_active');
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE type='table' AND name='privacy_room_chat_manifest'").get().n,0);
 }finally{f.sql.close()}
});
test('un fallo al registrar reportes revierte todo y no altera mensajes',async()=>{
 const f=fixture();try{
  f.sql.exec("CREATE TABLE privacy_room_chat_manifest(request_id TEXT,kind TEXT,item_id TEXT,PRIMARY KEY(request_id,kind,item_id)); CREATE TRIGGER fixture_fail BEFORE INSERT ON privacy_room_chat_manifest WHEN NEW.kind='report' BEGIN SELECT RAISE(ABORT,'fixture'); END");
  await assert.rejects(stageHeldRoomChat(f.opts),/fixture/);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM privacy_room_chat_manifest').get().n,0);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM chat_messages').get().n,2);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM chat_reports').get().n,3);
 }finally{f.sql.close()}
});
test('el cierre identifica referencias antes de anonimizar y no altera contenido de B',async()=>{
 const f=fixture();try{
  const world={players:[{accountId:B,id:'b',connected:true}]},options={ctx:f.ctx,db:f.opts.db,accountId:A,world,sockets:[],save(){},async disconnect(){}};
  const before=f.sql.prepare("SELECT * FROM chat_messages WHERE id='b'").get(),reportB=f.sql.prepare("SELECT * FROM chat_reports WHERE id='r1'").get();
  const result=await detachHeldRoomChat({...options,beforeDetach:()=>stageHeldRoomChat({...f.opts,getWorld:()=>world})});
  assert.equal(result.review.status,'staged');assert.equal(result.review.messages,1);assert.equal(result.review.reports,2);
  assert.equal(f.sql.prepare("SELECT author FROM chat_messages WHERE id='a'").get().author,'deleted-message:a');
  assert.deepEqual(f.sql.prepare("SELECT * FROM chat_messages WHERE id='b'").get(),before);
  assert.deepEqual(f.sql.prepare("SELECT * FROM chat_reports WHERE id='r1'").get(),reportB);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM privacy_room_chat_manifest').get().n,3);
 }finally{f.sql.close()}
});
test('si falla la identificación no anonimiza el mensaje',async()=>{
 const f=fixture();try{
  await assert.rejects(detachHeldRoomChat({ctx:f.ctx,db:f.opts.db,accountId:A,world:{players:[]},sockets:[],save(){},async disconnect(){},beforeDetach:async()=>{throw Error('manifest_failed')}}),/manifest_failed/);
  assert.equal(f.sql.prepare("SELECT author FROM chat_messages WHERE id='a'").get().author,A);
  assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM chat_reports').get().n,3);
 }finally{f.sql.close()}
});
