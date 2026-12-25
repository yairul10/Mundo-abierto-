import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {removeClanMembership} from './clan-removal.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
 for(const f of ['../clans/migrations/0001-clans.sql','../clans/migrations/0005-clan-chat.sql','./0002-clan-removal.sql','./0010-clan-invitation-guard.sql'])sql.exec(readFileSync(new URL(f,import.meta.url),'utf8'));
 const db={prepare(q){return {bind(...a){return {async run(){return sql.prepare(q).run(...a)},async first(){return sql.prepare(q).get(...a)||null}}}}}};
 function clan(realm='normal',name='one'){sql.prepare('INSERT INTO clans(realm,id,name,name_key,tag,created_at) VALUES(?,?,?,?,?,?)').run(realm,name,name,name, name.toUpperCase(),1)}
 function add(n,role,time,realm='normal',clanId='one'){sql.prepare('INSERT INTO clan_members VALUES(?,?,?,?,?)').run(realm,id(n),clanId,role,time)}
 return {sql,db,clan,add};
}
test('transfiere al oficial más antiguo y conserva miembros, historial y otro clan',async()=>{
 const f=fixture();f.clan();f.clan('normal','two');f.add(1,'leader',1);f.add(2,'member',2);f.add(3,'officer',7);f.add(4,'officer',4);f.add(5,'leader',1,'normal','two');
 f.sql.prepare('INSERT INTO clan_chat_messages VALUES(?,?,?,?,?,?)').run('normal','one','msg',id(2),'hola',1);
 assert.deepEqual(await removeClanMembership(f.db,'normal',id(1)),{status:'removed',clanId:'one'});
 assert.equal(f.sql.prepare('SELECT role FROM clan_members WHERE account_id=?').get(id(4)).role,'leader');
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM clan_members').get().n,4);
 assert.equal(f.sql.prepare('SELECT text FROM clan_chat_messages WHERE id=?').get('msg').text,'hola');
 assert.equal(f.sql.prepare('SELECT role FROM clan_members WHERE account_id=?').get(id(5)).role,'leader');
 assert.equal(f.sql.prepare('SELECT revision FROM clans WHERE id=?').get('one').revision,2);
 assert.deepEqual(await removeClanMembership(f.db,'normal',id(1)),{status:'no_membership'});
});
test('elige miembro más antiguo, desempata por ID y mantiene otros ámbitos',async()=>{
 const f=fixture();f.clan();f.clan('test');f.add(1,'leader',1);f.add(3,'member',4);f.add(2,'member',4);f.add(1,'leader',1,'test');
 await removeClanMembership(f.db,'normal',id(1));
 assert.equal(f.sql.prepare("SELECT role FROM clan_members WHERE realm='normal' AND account_id=?").get(id(2)).role,'leader');
 assert.equal(f.sql.prepare("SELECT role FROM clan_members WHERE realm='test' AND account_id=?").get(id(1)).role,'leader');
});
test('único líder elimina el clan vacío; miembro común no altera al líder',async()=>{
 const f=fixture();f.clan();f.clan('normal','two');f.add(1,'leader',1);f.add(2,'leader',1,'normal','two');f.add(3,'member',2,'normal','two');
 await removeClanMembership(f.db,'normal',id(3));assert.equal(f.sql.prepare('SELECT role FROM clan_members WHERE account_id=?').get(id(2)).role,'leader');
 await removeClanMembership(f.db,'normal',id(1));assert.equal(f.sql.prepare('SELECT id FROM clans WHERE id=?').get('one'),undefined);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM clans').get().n,1);
});
test('si la membresía cambia tras la lectura, rechaza la operación sin modificar el clan',async()=>{
 const f=fixture();f.clan();f.add(1,'leader',1);f.add(2,'member',2);
 // Simulate a stale leadership snapshot by having the concurrent change affect the target.
 const race={prepare(q){const p=f.db.prepare(q);return {bind(...args){const bound=p.bind(...args);if(q.startsWith('SELECT clan_id'))return {async first(){const row=await bound.first();f.sql.prepare("UPDATE clan_members SET role='member' WHERE account_id=?").run(id(1));f.sql.prepare("UPDATE clan_members SET role='leader' WHERE account_id=?").run(id(2));return row}};return bound}}}};
 await assert.rejects(removeClanMembership(race,'normal',id(1)),/membership_changed/);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM clan_members').get().n,2);
 assert.equal(f.sql.prepare('SELECT role FROM clan_members WHERE account_id=?').get(id(2)).role,'leader');
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM privacy_clan_removals').get().n,0);
});
test('un fallo al transferir revierte también la salida del líder',async()=>{
 const f=fixture();f.clan();f.add(1,'leader',1);f.add(2,'member',2);
 f.sql.exec("CREATE TRIGGER fail_transfer BEFORE UPDATE OF role ON clan_members WHEN NEW.role='leader' BEGIN SELECT RAISE(ABORT,'simulated_failure'); END;");
 await assert.rejects(removeClanMembership(f.db,'normal',id(1)),/simulated_failure/);
 assert.equal(f.sql.prepare('SELECT role FROM clan_members WHERE account_id=?').get(id(1)).role,'leader');
 assert.equal(f.sql.prepare('SELECT role FROM clan_members WHERE account_id=?').get(id(2)).role,'member');
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM privacy_clan_removals').get().n,0);
});
test('detiene la salida si invalidaría una invitación ajena, pero permite borrar el clan vacío',async()=>{
 const f=fixture();f.clan();f.add(1,'leader',1);f.add(2,'officer',2);
 f.sql.prepare('INSERT INTO clan_invitations VALUES(?,?,?,?,?,?)').run('normal','one',id(3),id(1),1,1000);
 await assert.rejects(removeClanMembership(f.db,'normal',id(1)),/sent_invitations_require_review/);
 assert.equal(f.sql.prepare('SELECT role FROM clan_members WHERE account_id=?').get(id(1)).role,'leader');
 assert.equal(f.sql.prepare('SELECT role FROM clan_members WHERE account_id=?').get(id(2)).role,'officer');
 assert.ok(f.sql.prepare('SELECT 1 FROM clan_invitations WHERE account_id=?').get(id(3)));
 f.sql.prepare('DELETE FROM clan_members WHERE account_id=?').run(id(2));
 await removeClanMembership(f.db,'normal',id(1));
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM clans').get().n,0);
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM clan_invitations').get().n,0);
});
