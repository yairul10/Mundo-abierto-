import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {giftRoute as previousGiftRoute} from './fixtures/gift-routes-before-privacy.mjs';
import {giftRoute as currentGiftRoute} from '../server/gift-codes/routes.mjs';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002',C='00000000-0000-4000-8000-000000000003';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');sql.exec(read('./fixtures/privacy-d1-schema-20261230.sql'));
 sql.prepare('INSERT INTO players(id,display_name) VALUES(?,?),(?,?),(?,?)').run(A,'A',B,'B',C,'C');
 sql.prepare('INSERT INTO gift_codes VALUES(?,?,?,NULL,1,1),(?,?,?,NULL,1,1)').run('CODE','{"credits":1}',2,'OPEN','{"credits":1}',10);
 sql.prepare('INSERT INTO gift_code_claims VALUES(?,?,?,?)').run('CODE',A,'{"credits":1}',1);
 const DB={prepare(q){return {async all(){return {results:sql.prepare(q).all()}},bind(...p){return {async first(){return sql.prepare(q).get(...p)||null},async all(){return {results:sql.prepare(q).all(...p)}},async run(){return {meta:{changes:Number(sql.prepare(q).run(...p).changes)}}}}}}}};
 const env={DB,CHAT_ADMIN_IDS:A};return {sql,env,migrate(){sql.exec(read('../server/privacy/0003-account-holds.sql'));sql.exec(read('../server/privacy/0005-gift-retired-uses.sql'))}};
}
const redeem=(route,env,playerId,code)=>route({request:new Request('https://fixture.invalid',{method:'POST',body:JSON.stringify({code})}),env,playerId,path:'/v1/gifts/redeem'});
const list=async(route,env)=>(await route({request:new Request('https://fixture.invalid'),env,playerId:A,path:'/v1/gifts/admin'})).body.codes.find(x=>x.code==='CODE');
test('la migración preserva canjes existentes y permite que otra cuenta canjee',async()=>{
 const f=fixture();try{
  const before=await list(previousGiftRoute,f.env);assert.equal(before.uses,1);f.migrate();
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM gift_code_claims WHERE code='CODE'").get().n,1);
  assert.equal((await redeem(previousGiftRoute,f.env,B,'CODE')).status,200);
  assert.equal((await redeem(previousGiftRoute,f.env,C,'CODE')).status,409);
  assert.equal((await list(currentGiftRoute,f.env)).uses,2);
 }finally{f.sql.close()}
});
test('una cuenta pausada no consume un nuevo código y otra sí',async()=>{
 const f=fixture();try{f.migrate();f.sql.prepare('INSERT INTO privacy_account_holds VALUES(?,1)').run(C);
  assert.notEqual((await redeem(previousGiftRoute,f.env,C,'OPEN')).status,200);
  assert.equal(f.sql.prepare("SELECT COUNT(*) n FROM gift_code_claims WHERE code='OPEN' AND player_id=?").get(C).n,0);
  assert.equal((await redeem(currentGiftRoute,f.env,B,'OPEN')).status,200);
 }finally{f.sql.close()}
});
test('tras retirar un canje, el panel anterior subcuenta; el actualizado conserva el cupo',async()=>{
 const f=fixture();try{f.migrate();assert.equal((await redeem(previousGiftRoute,f.env,B,'CODE')).status,200);
  f.sql.prepare("DELETE FROM gift_code_claims WHERE code='CODE' AND player_id=?").run(A);
  assert.equal((await list(previousGiftRoute,f.env)).uses,1);assert.equal((await list(currentGiftRoute,f.env)).uses,2);
  assert.equal((await redeem(currentGiftRoute,f.env,C,'CODE')).status,409);
 }finally{f.sql.close()}
});
