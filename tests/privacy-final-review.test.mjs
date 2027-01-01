import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {reviewFinalIdentity} from '../server/privacy/final-identity-review.mjs';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002',R='00000000-0000-4000-8000-000000000011';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');sql.exec(read('./fixtures/privacy-d1-schema-20261230.sql'));
 for(const name of ['0001-deletion-requests','0002-clan-removal','0003-account-holds','0004-account-rooms','0005-gift-retired-uses','0006-clan-chat-authors','0007-private-data-step','0008-web-google-flow','0009-clan-mission-aggregate','0010-clan-invitation-guard','0011-clan-invitation-preserve','0012-clan-shared-records'])sql.exec(read('../server/privacy/'+name+'.sql'));
 sql.prepare('INSERT INTO players(id,display_name) VALUES(?,?),(?,?)').run(A,'A',B,'B');
 sql.prepare("INSERT INTO privacy_deletion_requests VALUES(?,?,1,'pending')").run(A,R);sql.prepare('INSERT INTO privacy_account_holds VALUES(?,1)').run(A);
 const db={prepare(q){return {bind(...args){return {async first(){return sql.prepare(q).get(...args)||null},async all(){return {results:sql.prepare(q).all(...args)}}}},async all(){return {results:sql.prepare(q).all()}}}}};
 return {sql,db};
}
test('la revisión señala datos pendientes de A sin exponer ni modificar datos de B',async()=>{
 const {sql,db}=fixture();try{
  sql.prepare('INSERT INTO player_saves(player_id,payload) VALUES(?,?),(?,?)').run(A,'{"level":11}',B,'{"level":12}');
  const before=sql.prepare('SELECT player_id,payload FROM player_saves ORDER BY player_id').all();
  const report=await reviewFinalIdentity({db,accountId:A,requestId:R});
  assert.equal(report.readyForDeletion,false);assert.ok(report.blockers.some(x=>x.code==='account_records_remaining'&&x.table==='player_saves'&&x.count===1));
  assert.ok(report.blockers.some(x=>x.code==='external_coverage_and_inflight_review_required'));assert.ok(!JSON.stringify(report).includes(B));
  assert.deepEqual(sql.prepare('SELECT player_id,payload FROM player_saves ORDER BY player_id').all(),before);
 }finally{sql.close()}
});
test('faltantes, tablas desconocidas y solicitudes inválidas detienen la revisión',async()=>{
 const {sql,db}=fixture();try{
  sql.exec('CREATE TABLE new_unclassified_data(data TEXT); DROP TABLE privacy_account_rooms');
  const r=await reviewFinalIdentity({db,accountId:A,requestId:B});
  assert.ok(r.blockers.some(x=>x.code==='active_request_and_hold_not_confirmed'));assert.ok(r.blockers.some(x=>x.code==='missing_table'&&x.table==='privacy_account_rooms'));
  assert.ok(r.blockers.some(x=>x.code==='unknown_table'&&x.table==='new_unclassified_data'));assert.equal(r.status,'blocked');
 }finally{sql.close()}
});
test('aunque D1 esté limpio no autoriza la eliminación sin cobertura externa',async()=>{
 const {sql,db}=fixture();try{
  const r=await reviewFinalIdentity({db,accountId:A,requestId:R});
  assert.equal(r.readyForDeletion,false);assert.ok(r.blockers.some(x=>x.code==='external_coverage_and_inflight_review_required'));
  assert.ok(!r.blockers.some(x=>x.code==='unknown_table'&&x.table==='privacy_clan_removals'));
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM players WHERE id=?').get(A).n,1);
 }finally{sql.close()}
});
