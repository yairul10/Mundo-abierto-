import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {registerAccountRoom,indexedAccountRooms} from './account-rooms.mjs';
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002',one='1'.repeat(64),two='2'.repeat(64);
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec('CREATE TABLE players(id TEXT PRIMARY KEY);CREATE TABLE privacy_account_holds(player_id TEXT PRIMARY KEY)');sql.exec(readFileSync(new URL('./0004-account-rooms.sql',import.meta.url),'utf8'));sql.prepare('INSERT INTO players VALUES(?),(?)').run(a,b);
 const db={prepare(q){return {bind(...args){return {async first(){return sql.prepare(q).get(...args)||null},async all(){return {results:sql.prepare(q).all(...args)}}}}}}};return {sql,db};
}
test('registra cada sala una vez y aísla los jugadores',async()=>{
 const {db}=fixture();assert.equal(await registerAccountRoom(db,a,one),true);assert.equal(await registerAccountRoom(db,a,one),true);assert.equal(await registerAccountRoom(db,a,two),true);await registerAccountRoom(db,b,two);
 assert.deepEqual(await indexedAccountRooms(db,a),[{namespace:'rooms',objectId:one},{namespace:'rooms',objectId:two}]);assert.deepEqual(await indexedAccountRooms(db,b),[{namespace:'rooms',objectId:two}]);
});
test('una pausa o cuenta inexistente impide registrar sin alterar las salas ya conocidas',async()=>{
 const {sql,db}=fixture();await registerAccountRoom(db,a,one);sql.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(a);
 assert.equal(await registerAccountRoom(db,a,two),false);assert.equal(await registerAccountRoom(db,a,one),false);assert.deepEqual(await indexedAccountRooms(db,a),[{namespace:'rooms',objectId:one}]);
 sql.prepare('DELETE FROM players WHERE id=?').run(b);assert.equal(await registerAccountRoom(db,b,two),false);
});
test('rechaza datos inválidos y propaga errores de la base',async()=>{
 const {db}=fixture();await assert.rejects(registerAccountRoom(db,a,'bad'),/invalid_room_registration/);await assert.rejects(registerAccountRoom({prepare(){throw Error('offline')}},a,one),/offline/);
});
