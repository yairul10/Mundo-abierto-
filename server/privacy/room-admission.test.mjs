import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {roomAdmissionStatus} from './room-admission.mjs';
import {registerAccountRoom} from './account-rooms.mjs';
import {trackedRoomAdmission} from './room-chat-detachment.mjs';
const account='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002';
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec('CREATE TABLE players(id TEXT PRIMARY KEY);CREATE TABLE privacy_account_holds(player_id TEXT PRIMARY KEY)');sql.exec(readFileSync(new URL('./0004-account-rooms.sql',import.meta.url),'utf8'));sql.prepare('INSERT INTO players VALUES(?)').run(account);sql.prepare('INSERT INTO players VALUES(?)').run(other);
 const db={prepare(q){return {bind(...args){return {async first(){return sql.prepare(q).get(...args)||null}}}}}};return {sql,db};
}
test('una cuenta pausada o eliminada no recibe permiso de entrada; las demás sí',async()=>{
 const {sql,db}=fixture();assert.equal((await roomAdmissionStatus(db,account)).allowed,true);sql.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(account);
 assert.equal((await roomAdmissionStatus(db,account)).error,'account_unavailable');assert.equal((await roomAdmissionStatus(db,other)).allowed,true);
 sql.prepare('DELETE FROM players WHERE id=?').run(account);assert.equal((await roomAdmissionStatus(db,account)).allowed,false);
 assert.equal((await roomAdmissionStatus(null,other)).status,503);assert.equal((await roomAdmissionStatus({prepare(){throw Error('fixture')}},other)).status,503);
});
test('una pausa durante la preparación rechaza la entrada antes de crear el ticket',async()=>{
 const {sql,db}=fixture();let release,started;const waiting=new Promise(r=>release=r),began=new Promise(r=>started=r);let saved=0;
 const code=readFileSync(new URL('../pvp/shared-world.mjs',import.meta.url),'utf8').replace(/^import .*;\s*$/gm,'').replace('export class SharedWorld','class SharedWorld');
 class Base{constructor(ctx){this.ctx=ctx}}
 const SharedWorld=new Function('DurableObject','roomAdmissionStatus','registerAccountRoom','migrateGuestRewards','autoProBalance','testServerEnabled','trackedRoomAdmission',code+'\nreturn SharedWorld;')(Base,roomAdmissionStatus,registerAccountRoom,async()=>{},async()=>{started();await waiting;return 0},()=>true,trackedRoomAdmission);
 const ctx={id:{toString:()=>'1'.repeat(64)},blockConcurrencyWhile(){},storage:{}};const room=new SharedWorld(ctx,{CLANS_DB:db});room.worldSave=()=>{saved++};
 const entry=room.enter({accountId:account,realm:'normal'});await began;sql.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(account);release();
 assert.deepEqual(await entry,{error:'account_unavailable'});assert.equal(saved,0);assert.equal(sql.prepare('SELECT COUNT(*) n FROM privacy_account_rooms').get().n,1);
});
test('si no se puede registrar la sala, la entrada no realiza la migración de recompensas',async()=>{
 const {db}=fixture();let migrations=0;const code=readFileSync(new URL('../pvp/shared-world.mjs',import.meta.url),'utf8').replace(/^import .*;\s*$/gm,'').replace('export class SharedWorld','class SharedWorld');
 class Base{constructor(ctx){this.ctx=ctx}}
 const SharedWorld=new Function('DurableObject','roomAdmissionStatus','registerAccountRoom','migrateGuestRewards','trackedRoomAdmission',code+'\nreturn SharedWorld;')(Base,roomAdmissionStatus,async()=>{throw Error('offline')},async()=>{migrations++},trackedRoomAdmission);
 const room=new SharedWorld({id:{toString:()=>'1'.repeat(64)},blockConcurrencyWhile(){},storage:{}},{CLANS_DB:db});
 assert.deepEqual(await room.enter({accountId:account,realm:'normal'}),{error:'identity_unavailable'});assert.equal(migrations,0);
});
test('un ticket invalidado mientras se consulta la cuenta no abre un WebSocket',async()=>{
 const {db}=fixture();let release,started;const waiting=new Promise(r=>release=r),began=new Promise(r=>started=r);
 const check=async(...args)=>{started();await waiting;return roomAdmissionStatus(...args)};
 const code=readFileSync(new URL('../pvp/shared-world.mjs',import.meta.url),'utf8').replace(/^import .*;\s*$/gm,'').replace('export class SharedWorld','class SharedWorld');
 class Base{constructor(ctx){this.ctx=ctx}}
 const SharedWorld=new Function('DurableObject','roomAdmissionStatus','compatiblePvpClient',code+'\nreturn SharedWorld;')(Base,check,()=>true);
 let accepted=0;const ctx={blockConcurrencyWhile(){},acceptWebSocket(){accepted++},storage:{}};const room=new SharedWorld(ctx,{CLANS_DB:db});
 const p={accountId:account,token:'ticket',lastSeen:Date.now(),connected:false};room.worldLoad=()=>({players:[p]});
 const pending=room.fetch(new Request('https://test.invalid/',{headers:{Upgrade:'websocket','Sec-WebSocket-Protocol':'mundo-world-v1,ticket'}}));await began;p.token=null;release();
 assert.equal((await pending).status,403);assert.equal(accepted,0);
});

