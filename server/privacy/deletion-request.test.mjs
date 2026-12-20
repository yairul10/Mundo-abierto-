import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {createDeletionRequest} from './deletion-request.mjs';
const alice='00000000-0000-4000-8000-000000000001',bob='00000000-0000-4000-8000-000000000002';
function fixture(){const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('./0001-deletion-requests.sql',import.meta.url),'utf8'));return {sql,db:{prepare(q){return {bind(...a){return {async run(){return sql.prepare(q).run(...a)},async first(){return sql.prepare(q).get(...a)||null}}}}}}}}
test('vincula la solicitud a la cuenta y reutiliza el número pendiente',async()=>{
 const {db,sql}=fixture();const a=await createDeletionRequest(db,alice,{now:10,makeId:()=> 'ref-a'});
 const retry=await createDeletionRequest(db,alice,{now:20,makeId:()=> 'ref-b'});
 const b=await createDeletionRequest(db,bob,{now:30,makeId:()=> 'ref-c'});
 assert.deepEqual(a,{reference:'ref-a',requestedAt:10});assert.deepEqual(retry,a);assert.equal(b.reference,'ref-c');
 assert.deepEqual(sql.prepare('SELECT player_id FROM privacy_deletion_requests WHERE request_id=?').get('ref-a').player_id,alice);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM privacy_deletion_requests').get().n,2);
});
test('una solicitud nueva no borra datos y rechaza identidad inválida',async()=>{
 const {db,sql}=fixture();await assert.rejects(createDeletionRequest(db,'invalid'),/invalid_account/);
 await createDeletionRequest(db,alice,{now:10,makeId:()=> 'first'});sql.prepare("UPDATE privacy_deletion_requests SET status='completed' WHERE player_id=?").run(alice);
 assert.equal((await createDeletionRequest(db,alice,{now:20,makeId:()=> 'second'})).reference,'second');
});
