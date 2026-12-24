import {test} from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {inventoryD1Account} from './d1-account-inventory.mjs';
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';
test('cuenta referencias sin mostrar contenido ni afectar a otra cuenta',async()=>{
 const sql=new DatabaseSync(':memory:');sql.exec('CREATE TABLE players(id TEXT);CREATE TABLE player_saves(player_id TEXT,payload TEXT);CREATE TABLE gift_codes(code TEXT);CREATE TABLE new_feature(account_id TEXT)');sql.prepare('INSERT INTO players VALUES(?),(?)').run(a,b);sql.prepare('INSERT INTO player_saves VALUES(?,?),(?,?)').run(a,'privado uno',b,'privado dos');
 const db={prepare(q){return {async all(){return {results:sql.prepare(q).all()}},bind(...p){return {async first(){return sql.prepare(q).get(...p)}}}}}};
 const report=await inventoryD1Account(db,a);assert.equal(report.counts.players,1);assert.equal(report.counts.player_saves,1);assert.ok(report.shared.includes('gift_codes'));assert.ok(report.unknown.includes('new_feature'));assert.equal(report.coverageVerified,false);assert.doesNotMatch(JSON.stringify(report),/privado/);assert.equal(sql.prepare('SELECT COUNT(*) n FROM players').get().n,2);
});
