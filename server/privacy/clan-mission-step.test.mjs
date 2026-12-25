import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {clanWeek,clanMissions,clanRanking} from '../clans/missions.mjs';
import {removeClanMembership} from './clan-removal.mjs';
import {preserveClanMissionTotals} from './clan-mission-step.mjs';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const now=1000000000,week=clanWeek(now);
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON;CREATE TABLE players(id TEXT PRIMARY KEY);');
 for(const path of ['../clans/migrations/0001-clans.sql','./0001-deletion-requests.sql','./0002-clan-removal.sql','./0003-account-holds.sql','./0010-clan-invitation-guard.sql'])sql.exec(readFileSync(new URL(path,import.meta.url),'utf8'));
 sql.exec(`CREATE TABLE clan_mission_events(realm TEXT NOT NULL,event_id TEXT NOT NULL,account_id TEXT NOT NULL,clan_id TEXT NOT NULL,week INTEGER NOT NULL,kind TEXT NOT NULL,occurred_at INTEGER NOT NULL,PRIMARY KEY(realm,event_id,account_id),FOREIGN KEY(realm,clan_id) REFERENCES clans(realm,id) ON DELETE CASCADE);
 CREATE TABLE clan_war_points(realm TEXT,clan_id TEXT,week INTEGER,points INTEGER);`);
 sql.exec(readFileSync(new URL('./0009-clan-mission-aggregate.sql',import.meta.url),'utf8'));
 for(const n of [1,2,3])sql.prepare('INSERT INTO players VALUES(?)').run(id(n));
 sql.prepare("INSERT INTO clans(realm,id,name,name_key,tag,created_at) VALUES('normal','one','Clan One','clan one','ONE',1),('normal','two','Clan Two','clan two','TWO',1)").run();
 sql.prepare("INSERT INTO clan_members VALUES('normal',?,'one','leader',1),('normal',?,'one','officer',2),('normal',?,'two','leader',1)").run(id(1),id(2),id(3));
 const add=sql.prepare('INSERT INTO clan_mission_events VALUES(?,?,?,?,?,?,?)');
 add.run('normal',id(20),id(1),'one',week,'colossusPro',now);add.run('normal',id(20),id(2),'one',week,'colossusPro',now);
 add.run('normal',id(21),id(1),'one',week,'nexo',now);add.run('normal',id(22),id(2),'one',week,'infernoPro',now);
 add.run('normal',id(23),id(3),'two',week,'raider',now);
 sql.prepare("INSERT INTO privacy_deletion_requests VALUES(?,?,?,'pending')").run(id(1),id(11),now);
 const db={prepare(q){return {bind(...a){return {async first(){return sql.prepare(q).get(...a)||null},async run(){return sql.prepare(q).run(...a)},async all(){return {results:sql.prepare(q).all(...a).map(x=>({...x}))}}}}}},async batch(statements){return Promise.all(statements.map(s=>s.all()))}};
 return {sql,db};
}
test('conserva los puntos y evita contar dos veces la misma victoria compartida',async()=>{
 const {sql,db}=fixture();const beforeRank=await clanRanking(db,'normal',now),before=await clanMissions(db,'normal',id(2),now);
 sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),now);
 await removeClanMembership(db,'normal',id(1));await preserveClanMissionTotals(db,id(1),id(11));
 const afterRank=await clanRanking(db,'normal',now),after=await clanMissions(db,'normal',id(2),now);
 assert.deepEqual(afterRank.ranking,beforeRank.ranking);assert.deepEqual(after.missions,before.missions);
 assert.deepEqual(after.contributors.find(x=>x.account_id===id(2)),before.contributors.find(x=>x.account_id===id(2)));
 assert.ok(!after.contributors.some(x=>x.account_id===id(1)));
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_mission_events WHERE account_id=?').get(id(1)).n,0);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_retired_mission_events').get().n,2);
 assert.equal(sql.prepare('SELECT role FROM clan_members WHERE account_id=?').get(id(2)).role,'leader');
 await preserveClanMissionTotals(db,id(1),id(11));assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_retired_mission_events').get().n,2);
});
test('rechaza eventos históricos desconocidos y revierte errores sin perder progreso',async()=>{
 const {sql,db}=fixture();sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),now);
 await assert.rejects(preserveClanMissionTotals(db,id(1),id(11)),/membership_remaining/);
 await removeClanMembership(db,'normal',id(1));
 sql.prepare("INSERT INTO clan_mission_events VALUES('normal','legacy-private',?,'one',?,'nexo',?)").run(id(1),week,now);
 await assert.rejects(preserveClanMissionTotals(db,id(1),id(11)),/mission_event_requires_review/);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_retired_mission_events').get().n,0);
 sql.prepare("DELETE FROM clan_mission_events WHERE event_id='legacy-private'").run();
 sql.exec("CREATE TRIGGER fail_mission_step BEFORE DELETE ON clan_mission_events WHEN OLD.account_id='"+id(1)+"' BEGIN SELECT RAISE(ABORT,'failure'); END;");
 await assert.rejects(preserveClanMissionTotals(db,id(1),id(11)),/failure/);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_retired_mission_events').get().n,0);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_mission_events WHERE account_id=?').get(id(1)).n,2);
});
test('al retirar dos participantes conserva una sola victoria compartida y a los demás miembros',async()=>{
 const {sql,db}=fixture();sql.prepare('INSERT INTO players VALUES(?)').run(id(4));
 sql.prepare("INSERT INTO clan_members VALUES('normal',?,'one','member',3)").run(id(4));
 sql.prepare("INSERT INTO privacy_deletion_requests VALUES(?,?,?,'pending')").run(id(2),id(12),now);
 const before=(await clanRanking(db,'normal',now)).ranking;
 for(const n of [1,2]){
  sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(n),now);
  await removeClanMembership(db,'normal',id(n));await preserveClanMissionTotals(db,id(n),id(n+10));
 }
 assert.deepEqual((await clanRanking(db,'normal',now)).ranking,before);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_retired_mission_events WHERE event_id=?').get(id(20)).n,1);
 assert.equal(sql.prepare('SELECT role FROM clan_members WHERE account_id=?').get(id(4)).role,'leader');
});
