import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {removeHeldRoomPresence} from './room-presence-step.mjs';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002';
async function fixture(){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('google-play:'+A));
 const pilot=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('').slice(0,24);
 const dbsql=new DatabaseSync(':memory:'),room=new DatabaseSync(':memory:');
 dbsql.exec('CREATE TABLE privacy_account_holds(player_id TEXT PRIMARY KEY)');dbsql.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(A);
 room.exec('CREATE TABLE clan_mission_outbox(id TEXT PRIMARY KEY,event TEXT NOT NULL); CREATE TABLE shared_world(id INTEGER PRIMARY KEY,data TEXT NOT NULL)');
 let world={players:[{id:pilot,accountId:A,connected:false,token:null,profile:{ship:'a'}},{id:'b'.repeat(24),accountId:B,connected:true,token:'b',profile:{ship:'b'}}],duels:[],events:[]},sockets=[];
 room.prepare('INSERT INTO shared_world VALUES(1,?)').run(JSON.stringify(world));
 const db={prepare(q){return {bind(...args){return {async first(){return dbsql.prepare(q).get(...args)||null}}}}}};
 const ctx={storage:{sql:{exec(q,...args){const stmt=room.prepare(q),rows=stmt.all(...args);return {toArray:()=>rows}}}}};
 let writes=0;
 const persist=copy=>{room.exec('BEGIN');try{room.prepare('UPDATE shared_world SET data=? WHERE id=1').run(JSON.stringify(copy));room.exec('COMMIT');world=copy;writes++}catch(e){room.exec('ROLLBACK');throw e}};
 const run=()=>removeHeldRoomPresence({ctx,db,accountId:A,getWorld:()=>world,getSockets:()=>sockets,persist});
 return {dbsql,room,db,ctx,pilot,run,get world(){return world},get writes(){return writes},setSockets(v){sockets=v},close(){dbsql.close();room.close()}};
}
test('retira solo la presencia de A, conserva B y permite repetir',async()=>{
 const f=await fixture();try{
  const other=structuredClone(f.world.players[1]);f.room.prepare('INSERT INTO clan_mission_outbox VALUES(?,?)').run('b',JSON.stringify({accountId:B}));
  assert.deepEqual(await f.run(),{status:'presence_removed',removed:1,needsReview:true});
  assert.deepEqual(f.world.players,[other]);assert.equal(JSON.parse(f.room.prepare('SELECT data FROM shared_world').get().data).players.length,1);
  assert.ok(f.room.prepare("SELECT 1 FROM clan_mission_outbox WHERE id='b'").get());assert.equal(f.writes,1);
  assert.deepEqual(await f.run(),{status:'already_absent',removed:0,needsReview:true});assert.equal(f.writes,1);
 }finally{f.close()}
});
test('rechaza sesión abierta, ticket vigente, cola pendiente y eventos desconocidos',async()=>{
 const f=await fixture();try{
  f.setSockets([{readyState:1,deserializeAttachment:()=>({id:f.pilot})}]);assert.equal((await f.run()).reason,'session_active');f.setSockets([]);
  f.setSockets([{readyState:1,deserializeAttachment:()=>({})}]);assert.equal((await f.run()).reason,'unknown_session');f.setSockets([]);
  f.world.players[0].token='active';assert.equal((await f.run()).reason,'session_active');f.world.players[0].token=null;
  f.room.prepare('INSERT INTO clan_mission_outbox VALUES(?,?)').run('a',JSON.stringify({accountId:A}));assert.equal((await f.run()).reason,'pending_or_unknown_events');f.room.exec('DELETE FROM clan_mission_outbox');
  f.room.prepare('INSERT INTO clan_mission_outbox VALUES(?,?)').run('bad','not-json');assert.equal((await f.run()).reason,'pending_or_unknown_events');
  f.room.exec('DELETE FROM clan_mission_outbox');f.room.prepare('INSERT INTO clan_mission_outbox VALUES(?,?)').run('unknown',JSON.stringify({accountId:'malformed'}));assert.equal((await f.run()).reason,'pending_or_unknown_events');
  assert.equal(f.world.players.length,2);assert.equal(f.writes,0);
 }finally{f.close()}
});
test('no modifica el mundo si hay referencias compartidas o formatos ambiguos',async()=>{
 const f=await fixture();try{
  f.world.duels=[{attacker:f.pilot}];assert.equal((await f.run()).reason,'shared_references');f.world.duels=[];
  f.world.events=[{text:'reference '+A.toUpperCase()}];assert.equal((await f.run()).reason,'shared_references');f.world.events=[];
  f.world.extra={[f.pilot]:1};assert.equal((await f.run()).reason,'shared_references');delete f.world.extra;
  f.world.players.push({id:f.pilot,accountId:B});assert.equal((await f.run()).reason,'ambiguous_player');
  assert.equal(f.writes,0);assert.equal(JSON.parse(f.room.prepare('SELECT data FROM shared_world').get().data).players.length,2);
 }finally{f.close()}
});
test('si falla el guardado, conserva estado y reintenta sin tocar a B',async()=>{
 const f=await fixture();try{
  const before=JSON.stringify(f.world);f.room.exec("CREATE TRIGGER fail_save BEFORE UPDATE ON shared_world BEGIN SELECT RAISE(ABORT,'fixture_failure'); END");
  await assert.rejects(f.run(),/fixture_failure/);assert.equal(JSON.stringify(f.world),before);assert.equal(f.room.prepare('SELECT data FROM shared_world').get().data,before);
  f.room.exec('DROP TRIGGER fail_save');assert.equal((await f.run()).status,'presence_removed');assert.equal(f.world.players[0].accountId,B);
 }finally{f.close()}
});
test('exige la pausa y se detiene si se pierde antes de preparar el cambio',async()=>{
 const f=await fixture();try{
  f.dbsql.exec('DELETE FROM privacy_account_holds');await assert.rejects(f.run(),/account_not_paused/);
  let checks=0,readWorld=false;const db={prepare(){return {bind(){return {async first(){return ++checks===1?{player_id:A}:null}}}}}};
  await assert.rejects(removeHeldRoomPresence({ctx:f.ctx,db,accountId:A,getWorld:()=>{readWorld=true},getSockets:()=>[],persist:()=>{}}),/account_not_paused/);
  assert.equal(readWorld,false);assert.equal(f.writes,0);
 }finally{f.close()}
});
