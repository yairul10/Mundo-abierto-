import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {autoProBalance,chargeAutoPro} from './ledger.mjs';
const id='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002',op='00000000-0000-4000-8000-000000000003';
function fixture(){
 const sql=new DatabaseSync(':memory:');for(const f of ['../gift-codes/0001-gift-codes.sql','./0002-auto-pro-ledger.sql'])sql.exec(readFileSync(new URL(f,import.meta.url),'utf8'));
 const db={prepare(query){return {bind(...args){return {async first(){return sql.prepare(query).get(...args)||null},async run(){return sql.prepare(query).run(...args)}}}}}};return {db,sql};
}
test('el canje acredita una vez y el reintento de consumo no descuenta dos veces',async()=>{
 const {db,sql}=fixture(),reward=JSON.stringify({credits:0,materials:{},boosters:{},autoTime:{autoPro:20}});
 sql.prepare('INSERT INTO gift_codes VALUES(?,?,NULL,NULL,1,1)').run('AUTOPRO',reward);
 sql.prepare('INSERT INTO gift_code_claims VALUES(?,?,?,?)').run('AUTOPRO',id,reward,2);
 assert.equal(await autoProBalance(db,id),20);
 assert.deepEqual(await chargeAutoPro(db,{playerId:id,operationId:op,seconds:10,now:3}),{charged:true,remaining:10});
 assert.deepEqual(await chargeAutoPro(db,{playerId:id,operationId:op,seconds:10,now:4}),{charged:false,remaining:10});
 await assert.rejects(chargeAutoPro(db,{playerId:other,operationId:op,seconds:10,now:4}),/operation_conflict/);
 await assert.rejects(chargeAutoPro(db,{playerId:id,operationId:'00000000-0000-4000-8000-000000000004',seconds:11,now:4}),/auto_pro_insufficient/);
 assert.equal(await autoProBalance(db,id),10);
});
test('una cuenta sin canje no tiene tiempo',async()=>{const {db}=fixture();assert.equal(await autoProBalance(db,id),0)});
test('dos salas no pueden gastar más tiempo que el disponible',async()=>{
 const {db,sql}=fixture();sql.prepare('INSERT INTO auto_pro_balances VALUES(?,?,?)').run(id,1,0);
 const ops=['00000000-0000-4000-8000-000000000011','00000000-0000-4000-8000-000000000012'];
 const results=await Promise.allSettled(ops.map(operationId=>chargeAutoPro(db,{playerId:id,operationId,seconds:1,now:5})));
 assert.equal(results.filter(x=>x.status==='fulfilled').length,1);
 assert.equal(results.filter(x=>x.status==='rejected').length,1);
 assert.equal(await autoProBalance(db,id),0);
});
