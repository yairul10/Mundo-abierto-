import {test} from 'node:test';import assert from 'node:assert/strict';import {DatabaseSync} from 'node:sqlite';import {inventoryD1Account} from './d1-account-inventory.mjs';
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';
test('cuenta referencias sin mostrar contenido ni afectar a otra cuenta',async()=>{
 const sql=new DatabaseSync(':memory:');sql.exec('CREATE TABLE players(id TEXT);CREATE TABLE player_saves(player_id TEXT,payload TEXT);CREATE TABLE gift_codes(code TEXT);CREATE TABLE new_feature(account_id TEXT)');sql.prepare('INSERT INTO players VALUES(?),(?)').run(a,b);sql.prepare('INSERT INTO player_saves VALUES(?,?),(?,?)').run(a,'privado uno',b,'privado dos');
 const db={prepare(q){return {async all(){return {results:sql.prepare(q).all()}},bind(...p){return {async first(){return sql.prepare(q).get(...p)}}}}}};
 const report=await inventoryD1Account(db,a);assert.equal(report.counts.players,1);assert.equal(report.counts.player_saves,1);assert.ok(report.shared.includes('gift_codes'));assert.ok(report.unknown.includes('new_feature'));assert.equal(report.coverageVerified,false);assert.doesNotMatch(JSON.stringify(report),/privado/);assert.equal(sql.prepare('SELECT COUNT(*) n FROM players').get().n,2);
});
test('detecta comandos temporales y señala intentos web sin revelar verificadores',async()=>{
 const sql=new DatabaseSync(':memory:');sql.exec('CREATE TABLE privacy_clan_chat_commands(account_id TEXT);CREATE TABLE privacy_private_data_commands(account_id TEXT);CREATE TABLE privacy_clan_mission_commands(account_id TEXT);CREATE TABLE clan_retired_mission_events(event_id TEXT);CREATE TABLE privacy_web_google_flows(state_hash TEXT,browser_hash TEXT,verifier TEXT)');
 sql.prepare('INSERT INTO privacy_private_data_commands VALUES(?)').run(a);sql.prepare('INSERT INTO privacy_clan_mission_commands VALUES(?)').run(a);sql.prepare('INSERT INTO privacy_web_google_flows VALUES(?,?,?)').run('estado','navegador','verificador');
 const db={prepare(q){return {async all(){return {results:sql.prepare(q).all()}},bind(...p){return {async first(){return sql.prepare(q).get(...p)}}}}}};
 const report=await inventoryD1Account(db,a);assert.equal(report.counts.privacy_private_data_commands,1);assert.equal(report.counts.privacy_clan_mission_commands,1);assert.ok(report.shared.includes('privacy_web_google_flows'));assert.ok(report.shared.includes('clan_retired_mission_events'));assert.equal(report.coverageVerified,false);assert.doesNotMatch(JSON.stringify(report),/verificador/);
});
