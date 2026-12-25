import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {drainKnownClanOutbox} from './clan-outbox-step.mjs';
import {recordClanMissionEvents} from '../clans/missions.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
function fixture(){
 const sql=new DatabaseSync(':memory:'),room=new DatabaseSync(':memory:');
 sql.exec('CREATE TABLE privacy_account_holds(player_id TEXT PRIMARY KEY);CREATE TABLE clan_members(realm TEXT,account_id TEXT,clan_id TEXT,joined_at INTEGER);CREATE TABLE clan_mission_events(realm TEXT,event_id TEXT,account_id TEXT,clan_id TEXT,week INTEGER,kind TEXT,occurred_at INTEGER,PRIMARY KEY(realm,event_id,account_id));');
 sql.prepare("INSERT INTO clan_members VALUES('normal',?,'one',1),('normal',?,'one',1)").run(id(1),id(2));
 room.exec('CREATE TABLE clan_mission_outbox(id TEXT PRIMARY KEY,event TEXT NOT NULL)');
 const db={prepare(q){return {bind(...a){return {async first(){return sql.prepare(q).get(...a)||null},async run(){return sql.prepare(q).run(...a)}}}}},async batch(statements){return Promise.all(statements.map(s=>s.run()))}};
 const ctx={storage:{sql:{exec(q,...a){const s=room.prepare(q);if(s.columns().length){const result=s.all(...a);return {toArray:()=>result,rowsWritten:0}}const result=s.run(...a);return {toArray:()=>[],rowsWritten:result.changes}}}}};
 const event=(n,account=id(1))=>({realm:'normal',accountId:account,eventId:id(n),kind:'nexo',time:1000});
 const add=(key,value)=>room.prepare('INSERT INTO clan_mission_outbox VALUES(?,?)').run(key,typeof value==='string'?value:JSON.stringify(value));
 return {sql,room,db,ctx,event,add};
}
test('guarda misiones pendientes de la cuenta pausada y conserva las de otros jugadores',async()=>{
 const f=fixture();f.sql.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(id(1));f.add('a',f.event(11));f.add('b',f.event(12));f.add('other',f.event(13,id(2)));f.add('bad','not-json');
 f.db.withSession=mode=>{assert.equal(mode,'first-primary');return f.db};
 const result=await drainKnownClanOutbox({ctx:f.ctx,db:f.db,accountId:id(1)});
 assert.deepEqual(result,{inspected:2,saved:2,unresolved:0,pending:0,unclassified:1,holdLost:false,needsReview:true});
 assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM clan_mission_events WHERE account_id=?').get(id(1)).n,2);
 assert.ok(f.room.prepare("SELECT 1 FROM clan_mission_outbox WHERE id='other'").get());
 assert.ok(f.room.prepare("SELECT 1 FROM clan_mission_outbox WHERE id='bad'").get());
 assert.doesNotMatch(JSON.stringify(result),/not-json|00000000/);
});
test('sin pausa o sin membresía no descarta el evento',async()=>{
 const f=fixture();f.add('a',f.event(11));
 await assert.rejects(drainKnownClanOutbox({ctx:f.ctx,db:f.db,accountId:id(1)}),/account_not_paused/);
 f.sql.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(id(1));f.sql.prepare('DELETE FROM clan_members WHERE account_id=?').run(id(1));
 const result=await drainKnownClanOutbox({ctx:f.ctx,db:f.db,accountId:id(1)});
 assert.equal(result.saved,0);assert.equal(result.unresolved,1);assert.equal(result.pending,1);
 assert.ok(f.room.prepare("SELECT 1 FROM clan_mission_outbox WHERE id='a'").get());
});
test('si se retira la pausa durante la escritura conserva el evento y permite reintentar',async()=>{
 const f=fixture();f.sql.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(id(1));f.add('a',f.event(11));
 const record=async(db,events)=>{await recordClanMissionEvents(db,events);f.sql.prepare('DELETE FROM privacy_account_holds WHERE player_id=?').run(id(1))};
 const result=await drainKnownClanOutbox({ctx:f.ctx,db:f.db,accountId:id(1),record});
 assert.equal(result.holdLost,true);assert.ok(f.room.prepare("SELECT 1 FROM clan_mission_outbox WHERE id='a'").get());
 f.sql.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(id(1));
 const retry=await drainKnownClanOutbox({ctx:f.ctx,db:f.db,accountId:id(1)});
 assert.equal(retry.saved,1);assert.equal(f.sql.prepare('SELECT COUNT(*) n FROM clan_mission_events').get().n,1);
});
test('conserva eventos cambiados durante la espera y rechaza los incompatibles',async()=>{
 const f=fixture();f.sql.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(id(1));f.add('a',f.event(11));f.add('invalid',{...f.event(12),kind:'unknown'});
 const record=async(db,events)=>{await recordClanMissionEvents(db,events);f.room.prepare("UPDATE clan_mission_outbox SET event=? WHERE id='a'").run(JSON.stringify({...f.event(11),time:1001}))};
 const result=await drainKnownClanOutbox({ctx:f.ctx,db:f.db,accountId:id(1),record});
 assert.equal(result.saved,0);assert.equal(result.unresolved,2);assert.equal(result.pending,2);
 assert.equal(f.room.prepare('SELECT COUNT(*) n FROM clan_mission_outbox').get().n,2);
});
test('si falla la base conserva el evento para reintentar',async()=>{
 const f=fixture();f.sql.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(id(1));f.add('a',f.event(11));
 await assert.rejects(drainKnownClanOutbox({ctx:f.ctx,db:f.db,accountId:id(1),record:async()=>{throw Error('unavailable')}}),/unavailable/);
 assert.ok(f.room.prepare("SELECT 1 FROM clan_mission_outbox WHERE id='a'").get());
 assert.equal((await drainKnownClanOutbox({ctx:f.ctx,db:f.db,accountId:id(1)})).saved,1);
});
test('el método interno usa el almacén y la base de la sala correspondiente',async()=>{
 const source=readFileSync(new URL('../pvp/shared-world.mjs',import.meta.url),'utf8').replace(/^import .*;\s*$/gm,'').replace('export class SharedWorld','class SharedWorld');
 class Base{constructor(ctx){this.ctx=ctx}}
 let received;const stub=async args=>{received=args;return {needsReview:true}};
 const SharedWorld=new Function('DurableObject','drainKnownClanOutbox',source+'\nreturn SharedWorld;')(Base,stub);
 const ctx={blockConcurrencyWhile(){}},db={},room=new SharedWorld(ctx,{CLANS_DB:db});
 assert.deepEqual(await room.drainHeldClanOutbox(id(1)),{needsReview:true});
 assert.equal(received.ctx,ctx);assert.equal(received.db,db);assert.equal(received.accountId,id(1));
});
