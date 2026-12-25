import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {removeClanMembership} from './clan-removal.mjs';
import {preserveClanInvitations} from './clan-invitation-step.mjs';
import {clanMembership} from '../clans/membership.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON;CREATE TABLE players(id TEXT PRIMARY KEY);');
 for(const path of ['../clans/migrations/0001-clans.sql','./0001-deletion-requests.sql','./0002-clan-removal.sql','./0003-account-holds.sql','./0010-clan-invitation-guard.sql','./0011-clan-invitation-preserve.sql'])sql.exec(readFileSync(new URL(path,import.meta.url),'utf8'));
 for(const n of [1,2,3,4])sql.prepare('INSERT INTO players VALUES(?)').run(id(n));
 sql.prepare("INSERT INTO clans(realm,id,name,name_key,tag,created_at) VALUES('normal','one','Test Clan','test clan','TEST',1)").run();
 sql.prepare("INSERT INTO clan_members VALUES('normal',?,'one','leader',1),('normal',?,'one','officer',2)").run(id(1),id(2));
 sql.prepare("INSERT INTO clan_invitations VALUES('normal','one',?,?,1,1000)").run(id(3),id(1));
 sql.prepare("INSERT INTO privacy_deletion_requests VALUES(?,?,?,'pending')").run(id(1),id(11),1);
 const db={prepare(q){return {bind(...a){return {async first(){return sql.prepare(q).get(...a)||null},async run(){const r=sql.prepare(q).run(...a);return {meta:{changes:r.changes}}},async all(){return {results:sql.prepare(q).all(...a).map(x=>({...x}))}}}}}},async batch(statements){return Promise.all(statements.map(s=>s.all()))}};
 return {sql,db};
}
test('conserva la invitación sin atribuirla a otro jugador y permite aceptarla tras la sucesión',async()=>{
 const {sql,db}=fixture();sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1);
 await assert.rejects(removeClanMembership(db,'normal',id(1)),/sent_invitations_require_review/);
 await preserveClanInvitations(db,id(1),id(11));
 assert.equal(sql.prepare('SELECT invited_by FROM clan_invitations WHERE account_id=?').get(id(3)).invited_by,'deleted-account');
 await removeClanMembership(db,'normal',id(1));
 await assert.rejects(clanMembership(db,'normal',id(4),{action:'acceptInvite',clanId:'one'},100),/clan_unavailable/);
 assert.deepEqual(await clanMembership(db,'normal',id(3),{action:'acceptInvite',clanId:'one'},100),{joined:true});
 assert.equal(sql.prepare('SELECT role FROM clan_members WHERE account_id=?').get(id(2)).role,'leader');
 assert.equal(sql.prepare('SELECT clan_id FROM clan_members WHERE account_id=?').get(id(3)).clan_id,'one');
 await preserveClanInvitations(db,id(1),id(11));
});
test('no permite aceptar invitaciones vencidas ni revive invitaciones de un miembro degradado',async()=>{
 const {sql,db}=fixture();sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1);
 sql.prepare("INSERT INTO clans(realm,id,name,name_key,tag,created_at) VALUES('test','two','Other Clan','other clan','OTHR',1)").run();
 sql.prepare("INSERT INTO clan_members VALUES('test',?,'two','member',1),('test',?,'two','leader',2)").run(id(1),id(2));
 sql.prepare("INSERT INTO clan_invitations VALUES('test','two',?,?,1,1000)").run(id(4),id(1));
 await assert.rejects(preserveClanInvitations(db,id(1),id(11)),/invitation_requires_review/);
 assert.equal(sql.prepare("SELECT invited_by FROM clan_invitations WHERE realm='normal'").get().invited_by,id(1));
 sql.prepare("DELETE FROM clan_invitations WHERE realm='test'").run();await preserveClanInvitations(db,id(1),id(11));
 await removeClanMembership(db,'normal',id(1));
 await assert.rejects(clanMembership(db,'normal',id(3),{action:'acceptInvite',clanId:'one'},1000),/clan_unavailable/);
});
test('sin pausa no modifica invitaciones y un fallo revierte todas las operaciones',async()=>{
 const {sql,db}=fixture();await assert.rejects(preserveClanInvitations(db,id(1),id(11)),/request_or_hold_missing/);
 sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1);
 sql.prepare("INSERT INTO clan_invitations VALUES('normal','one',?,?,1,1000)").run(id(1),id(2));
 sql.exec("CREATE TRIGGER fail_invitation BEFORE UPDATE ON clan_invitations BEGIN SELECT RAISE(ABORT,'failure'); END;");
 await assert.rejects(preserveClanInvitations(db,id(1),id(11)),/failure/);
 assert.ok(sql.prepare('SELECT 1 FROM clan_invitations WHERE account_id=?').get(id(1)));
 assert.equal(sql.prepare('SELECT invited_by FROM clan_invitations WHERE account_id=?').get(id(3)).invited_by,id(1));
});
test('el nuevo líder puede cancelar la invitación conservada',async()=>{
 const {sql,db}=fixture();sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1);
 await preserveClanInvitations(db,id(1),id(11));await removeClanMembership(db,'normal',id(1));
 assert.deepEqual(await clanMembership(db,'normal',id(2),{action:'cancelInvite',clanId:'one',targetId:id(3)},100),{cancelled:true});
 await assert.rejects(clanMembership(db,'normal',id(3),{action:'acceptInvite',clanId:'one'},100),/clan_unavailable/);
});
test('si la cuenta era el último miembro, el clan y sus invitaciones se eliminan como se acordó',async()=>{
 const {sql,db}=fixture();sql.prepare('DELETE FROM clan_members WHERE account_id=?').run(id(2));sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1);
 await preserveClanInvitations(db,id(1),id(11));
 assert.equal(sql.prepare('SELECT invited_by FROM clan_invitations WHERE account_id=?').get(id(3)).invited_by,id(1));
 await removeClanMembership(db,'normal',id(1));
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM clans').get().n,0);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_invitations').get().n,0);
});
