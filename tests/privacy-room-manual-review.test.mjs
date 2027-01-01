import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {initChat,detachChatIdentity} from '../server/pvp/chat.mjs';
import {stageHeldRoomChat} from '../server/privacy/room-chat-manifest.mjs';
import {inspectFixtureChatReview,completeFixtureChatReview} from './fixtures/privacy-room-manual-review.mjs';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002',R='00000000-0000-4000-8000-000000000011';
async function fixture(){
 const sql=new DatabaseSync(':memory:');const ctx={storage:{sql:{exec(q,...p){const s=sql.prepare(q);if(s.columns().length){const r=s.all(...p);return {toArray:()=>r}}s.run(...p);return {toArray:()=>[]}}},transactionSync(fn){sql.exec('BEGIN');try{const x=fn();sql.exec('COMMIT');return x}catch(e){sql.exec('ROLLBACK');throw e}}}};initChat(ctx);
 sql.exec("CREATE TABLE privacy_fixture_marker(id TEXT PRIMARY KEY); INSERT INTO privacy_fixture_marker VALUES('isolated-fixture-only'); CREATE TABLE privacy_account_holds(player_id TEXT PRIMARY KEY); CREATE TABLE privacy_deletion_requests(player_id TEXT,request_id TEXT,status TEXT)");
 sql.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(A);sql.prepare("INSERT INTO privacy_deletion_requests VALUES(?,?,'pending')").run(A,R);
 sql.prepare('INSERT INTO chat_messages(id,author,name,text,time) VALUES(?,?,?,?,?),(?,?,?,?,?)').run('a',A,'A','mensaje A',1,'b',B,'B','mensaje B',2);
 sql.prepare('INSERT INTO chat_originals VALUES(?,?,?),(?,?,?)').run('a','original A','A','b','original B','B');
 sql.prepare('INSERT INTO chat_translations VALUES(?,?,?)').run('a','en','translation A');
 sql.prepare('INSERT INTO chat_reports(id,reporter,message_id,reason,created_at) VALUES(?,?,?,?,?),(?,?,?,?,?),(?,?,?,?,?)').run('r1',B,'a','reporte B',1,'r2',A,'b','reporte A',2,'r3',B,'b','otro',3);
 const db={prepare(){return {bind(a,r){return {async first(){return a===A&&r===R?{one:1}:null}}}}}};
 await stageHeldRoomChat({ctx,db,accountId:A,requestId:R,getWorld:()=>({players:[]}),getSockets:()=>[]});detachChatIdentity(ctx,A);
 return {sql};
}
const approve=review=>review.items.map(({kind,id})=>({kind,id,decision:'preserve'}));
test('revisión individual simulada elimina solo el registro temporal y conserva evidencia',async()=>{
 const {sql}=await fixture();try{
  const messages=sql.prepare('SELECT * FROM chat_messages ORDER BY id').all(),reports=sql.prepare('SELECT * FROM chat_reports ORDER BY id').all(),originals=sql.prepare('SELECT * FROM chat_originals ORDER BY message_id').all(),translations=sql.prepare('SELECT * FROM chat_translations').all();
  const review=inspectFixtureChatReview(sql);assert.equal(review.items.length,3);assert.equal(review.items.find(x=>x.kind==='message').translations.length,1);
  assert.deepEqual(completeFixtureChatReview(sql,review,approve(review)),{status:'fixture_review_completed',referencesRemoved:3,fixtureOnly:true});
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM privacy_room_chat_manifest').get().n,0);
  assert.deepEqual(sql.prepare('SELECT * FROM chat_messages ORDER BY id').all(),messages);assert.deepEqual(sql.prepare('SELECT * FROM chat_reports ORDER BY id').all(),reports);assert.deepEqual(sql.prepare('SELECT * FROM chat_originals ORDER BY message_id').all(),originals);assert.deepEqual(sql.prepare('SELECT * FROM chat_translations').all(),translations);
 }finally{sql.close()}
});
test('faltan decisiones o cambia el contenido: no retira las referencias',async()=>{
 const {sql}=await fixture();try{
  const review=inspectFixtureChatReview(sql);assert.throws(()=>completeFixtureChatReview(sql,review,approve(review).slice(1)),/fixture_decisions_incomplete/);assert.equal(sql.prepare('SELECT COUNT(*) n FROM privacy_room_chat_manifest').get().n,3);
  sql.prepare('UPDATE chat_reports SET reason=? WHERE id=?').run('cambiado','r1');assert.throws(()=>completeFixtureChatReview(sql,review,approve(review)),/fixture_review_stale/);assert.equal(sql.prepare('SELECT COUNT(*) n FROM privacy_room_chat_manifest').get().n,3);
 }finally{sql.close()}
});
test('no permite terminar sin pausa ni si falta una evidencia',async()=>{
 const {sql}=await fixture();try{
  const review=inspectFixtureChatReview(sql);sql.prepare('DELETE FROM chat_reports WHERE id=?').run('r1');assert.throws(()=>completeFixtureChatReview(sql,review,approve(review)),/fixture_item_missing/);assert.equal(sql.prepare('SELECT COUNT(*) n FROM privacy_room_chat_manifest').get().n,3);
  sql.prepare('DELETE FROM privacy_account_holds WHERE player_id=?').run(A);assert.throws(()=>inspectFixtureChatReview(sql),/fixture_hold_or_request_missing/);
 }finally{sql.close()}
});
