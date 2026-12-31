import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
const A='00000000-0000-4000-8000-000000000001', B='00000000-0000-4000-8000-000000000002', R='00000000-0000-4000-8000-000000000011';
const read=path=>readFileSync(new URL(path,import.meta.url),'utf8');
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec('PRAGMA foreign_keys=ON');db.exec(read('./fixtures/privacy-d1-schema-20261230.sql'));
 for(const name of ['0001-deletion-requests','0002-clan-removal','0003-account-holds','0004-account-rooms','0005-gift-retired-uses','0006-clan-chat-authors','0007-private-data-step','0008-web-google-flow','0009-clan-mission-aggregate','0010-clan-invitation-guard','0011-clan-invitation-preserve','0012-clan-shared-records'])db.exec(read('../server/privacy/'+name+'.sql'));
 db.exec("CREATE TABLE privacy_fixture_marker(id TEXT PRIMARY KEY); INSERT INTO privacy_fixture_marker VALUES('isolated-fixture-only')");db.exec(read('./fixtures/privacy-final-d1-fixture.sql'));
 for(const id of [A,B]){db.prepare('INSERT INTO players(id,display_name) VALUES(?,?)').run(id,'fixture');db.prepare('INSERT INTO player_identities(provider,provider_subject,player_id) VALUES(?,?,?)').run('google_play_games','fixture-'+id,id)}
 db.prepare("INSERT INTO privacy_deletion_requests VALUES(?,?,1,'pending')").run(A,R);db.prepare('INSERT INTO privacy_account_holds VALUES(?,1)').run(A);
 db.prepare('INSERT INTO player_saves(player_id,revision,payload) VALUES(?,1,?)').run(B,'{"level":12}');
 return db;
}
const execute=(db,id=A,request=R)=>db.prepare('INSERT INTO privacy_fixture_final_command VALUES(?,?)').run(id,request);
const state=(db,id)=>({player:db.prepare('SELECT COUNT(*) n FROM players WHERE id=?').get(id).n,identity:db.prepare('SELECT COUNT(*) n FROM player_identities WHERE player_id=?').get(id).n,save:db.prepare('SELECT payload FROM player_saves WHERE player_id=?').get(id)?.payload});
test('operación SQL única elimina identidad ficticia y mantiene al otro jugador',()=>{
 const db=fixture();try{const before=state(db,B);execute(db);assert.deepEqual(state(db,A),{player:0,identity:0,save:undefined});assert.deepEqual(state(db,B),before);assert.equal(db.prepare('SELECT COUNT(*) n FROM privacy_account_holds').get().n,0);assert.equal(db.prepare('SELECT COUNT(*) n FROM privacy_fixture_final_command').get().n,0)}finally{db.close()}
});
test('se detiene con datos pendientes, sin pausa o si falta la marca de ensayo',()=>{
 const db=fixture();try{db.prepare('INSERT INTO player_saves(player_id,payload) VALUES(?,?)').run(A,'{}');assert.throws(()=>execute(db),/fixture_references_remaining:player_saves/);assert.equal(state(db,A).identity,1);db.prepare('DELETE FROM player_saves WHERE player_id=?').run(A);db.prepare('DELETE FROM privacy_account_holds WHERE player_id=?').run(A);assert.throws(()=>execute(db),/fixture_hold_or_request_missing/);db.prepare('INSERT INTO privacy_account_holds VALUES(?,1)').run(A);db.exec('DELETE FROM privacy_fixture_marker');assert.throws(()=>execute(db),/fixture_marker_missing/);assert.equal(state(db,B).save,'{"level":12}')}finally{db.close()}
});
test('un fallo al final revierte identidad, solicitud y pausa; solo permite IDs ficticios',()=>{
 const db=fixture();try{assert.throws(()=>execute(db,B,R),/fixture_ids_only/);db.exec("CREATE TRIGGER fixture_fail BEFORE DELETE ON players BEGIN SELECT RAISE(ABORT,'injected'); END");assert.throws(()=>execute(db),/injected/);assert.equal(state(db,A).identity,1);assert.equal(db.prepare('SELECT COUNT(*) n FROM privacy_account_holds WHERE player_id=?').get(A).n,1);assert.equal(db.prepare('SELECT COUNT(*) n FROM privacy_deletion_requests WHERE player_id=?').get(A).n,1);assert.equal(db.prepare('SELECT COUNT(*) n FROM privacy_fixture_final_command').get().n,0);db.exec('DROP TRIGGER fixture_fail');execute(db);assert.equal(state(db,A).player,0);assert.equal(state(db,B).identity,1)}finally{db.close()}
});
