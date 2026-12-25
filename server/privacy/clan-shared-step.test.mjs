import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {preserveClanSharedRecords} from './clan-shared-step.mjs';
import {clanAdmin} from '../clans/admin.mjs';
import {createClan} from '../clans/write.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec('CREATE TABLE players(id TEXT PRIMARY KEY);CREATE TABLE player_saves(player_id TEXT PRIMARY KEY,revision INTEGER);');
 for(const f of ['../clans/migrations/0001-clans.sql','./0001-deletion-requests.sql','./0003-account-holds.sql'])sql.exec(readFileSync(new URL(f,import.meta.url),'utf8'));
 sql.exec(`CREATE TABLE clan_admin_actions(realm TEXT,operation_id TEXT,clan_id TEXT,actor_id TEXT,target_id TEXT,action TEXT,created_at INTEGER,PRIMARY KEY(realm,operation_id));
 CREATE TABLE clan_creation_payments(realm TEXT,operation_id TEXT,account_id TEXT,expected_revision INTEGER,PRIMARY KEY(realm,operation_id));`);
 sql.exec(readFileSync(new URL('./0012-clan-shared-records.sql',import.meta.url),'utf8'));
 for(const n of [1,2]){sql.prepare('INSERT INTO players VALUES(?)').run(id(n));sql.prepare('INSERT INTO player_saves VALUES(?,?)').run(id(n),1)}
 sql.prepare("INSERT INTO clans(realm,id,name,name_key,tag,created_at) VALUES('normal','one','Test Clan','test clan','TEST',1)").run();
 sql.prepare("INSERT INTO clan_admin_actions VALUES('normal',?,'one',?,?,'kick',1),('normal',?,'one',?,?,'promote',2)").run(id(20),id(2),id(1),id(21),id(1),id(2));
 sql.prepare("INSERT INTO clan_creation_payments VALUES('normal',?,?,1)").run(id(22),id(1));
 sql.prepare("INSERT INTO clan_creation_receipts VALUES('normal',?,?,'one',200000,1)").run(id(22),id(1));
 sql.prepare("INSERT INTO privacy_deletion_requests VALUES(?,?,?,'pending')").run(id(1),id(11),1);
 const db={prepare(q){return {bind(...args){return {async first(){return sql.prepare(q).get(...args)||null},async all(){return {results:sql.prepare(q).all(...args)}},async run(){const r=sql.prepare(q).run(...args);return {meta:{changes:r.changes}}}}}}},async batch(stmts){return Promise.all(stmts.map(s=>s.all()))}};
 return {sql,db};
}
test('desvincula identificadores y conserva acciones y recibos sin repetir operaciones',async()=>{
 const {sql,db}=fixture();sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1);
 assert.deepEqual(await preserveClanSharedRecords(db,id(1),id(11)),{status:'shared_step_applied',accountDeleted:false});
 assert.deepEqual({...sql.prepare('SELECT actor_id,target_id,action FROM clan_admin_actions WHERE operation_id=?').get(id(20))},{actor_id:id(2),target_id:'deleted-account',action:'kick'});
 assert.deepEqual({...sql.prepare('SELECT actor_id,target_id,action FROM clan_admin_actions WHERE operation_id=?').get(id(21))},{actor_id:'deleted-account',target_id:id(2),action:'promote'});
 for(const table of ['clan_creation_payments','clan_creation_receipts'])assert.equal(sql.prepare(`SELECT account_id FROM ${table} WHERE operation_id=?`).get(id(22)).account_id,'deleted-account');
 assert.ok(sql.prepare("SELECT 1 FROM clans WHERE id='one'").get());
 await assert.rejects(clanAdmin(db,'normal',id(2),{action:'kick',clanId:'one',targetId:id(1),operationId:id(20)}),/operation_conflict/);
 await assert.rejects(createClan(db,'normal',id(2),{operationId:id(22),revision:1}),/operation_conflict/);
 await preserveClanSharedRecords(db,id(1),id(11));assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_creation_receipts').get().n,1);
});
test('rechaza estados no verificados, membresías y registros dudosos',async()=>{
 const {sql,db}=fixture();await assert.rejects(preserveClanSharedRecords(db,id(1),id(11)),/request_or_hold_missing/);
 sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1);
 sql.prepare("INSERT INTO clan_members VALUES('normal',?,'one','leader',1)").run(id(1));
 await assert.rejects(preserveClanSharedRecords(db,id(1),id(11)),/membership_remaining/);sql.prepare('DELETE FROM clan_members').run();
 sql.prepare('UPDATE clan_admin_actions SET operation_id=? WHERE operation_id=?').run('legacy-private',id(20));
 await assert.rejects(preserveClanSharedRecords(db,id(1),id(11)),/shared_identifier_requires_review/);
 sql.prepare('UPDATE clan_admin_actions SET operation_id=? WHERE operation_id=?').run(id(20),'legacy-private');
 sql.prepare('UPDATE clan_creation_payments SET account_id=? WHERE operation_id=?').run(id(2),id(22));
 await assert.rejects(preserveClanSharedRecords(db,id(1),id(11)),/clan_receipt_requires_review/);
 assert.equal(sql.prepare('SELECT account_id FROM clan_creation_receipts WHERE operation_id=?').get(id(22)).account_id,id(1));
});
test('revierte todas las modificaciones si falla la actualización de un comprobante',async()=>{
 const {sql,db}=fixture();sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1);
 sql.exec("CREATE TRIGGER fail_shared BEFORE UPDATE ON clan_creation_receipts BEGIN SELECT RAISE(ABORT,'failure'); END;");
 await assert.rejects(preserveClanSharedRecords(db,id(1),id(11)),/failure/);
 assert.equal(sql.prepare('SELECT target_id FROM clan_admin_actions WHERE operation_id=?').get(id(20)).target_id,id(1));
 assert.equal(sql.prepare('SELECT account_id FROM clan_creation_payments WHERE operation_id=?').get(id(22)).account_id,id(1));
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM privacy_clan_shared_commands').get().n,0);
});
