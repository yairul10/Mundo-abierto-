import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {sweepHeldRoomSessions} from './room-session-sweep.mjs';
import {revokeHeldRoomSessions} from './room-session-revocation.mjs';
import {createRoomRevoker} from './room-revocation-adapter.mjs';
const accountId='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002',pilotId='a'.repeat(24),ids=['1'.repeat(64),'2'.repeat(64),'3'.repeat(64)];
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec('CREATE TABLE privacy_account_holds(player_id TEXT PRIMARY KEY)');sql.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(accountId);
 const db={prepare(q){return {bind(...args){return {async first(){return sql.prepare(q).get(...args)||null}}}}}};
 const rooms=ids.map((id,i)=>{
  const snap=new DatabaseSync(':memory:');snap.exec('CREATE TABLE shared_world(data TEXT)');snap.prepare('INSERT INTO shared_world VALUES(?)').run(JSON.stringify({players:i===0?[{id:pilotId,accountId}]:[]}));
  const world={players:[{id:pilotId,accountId,token:'a',connected:true},{id:'other',accountId:other,token:'b',connected:true}]};
  const sockets=world.players.map(p=>({id:p.id,closed:false,deserializeAttachment(){return {id:this.id}},close(){this.closed=true}}));
  return {id,snap,world,sockets};
 });
 const calls=[];
 return {sql,db,accountId,pilotId,namespaces:['rooms'],rooms,calls,
  async listObjects(ns,cursor){return cursor?{objects:[{id:ids[2],hasStoredData:false}],cursor:null}:{objects:[{id:ids[0]},{id:ids[1]}],cursor:'next'}},
  async queryObject(ns,id,q,args){return rooms.find(r=>r.id===id).snap.prepare(q).all(...args).map(x=>({...x}))},
  async revokeRoom(ns,id,account){const r=rooms.find(x=>x.id===id);calls.push(id);return revokeHeldRoomSessions({db,accountId:account,world:r.world,sockets:r.sockets,save(){},async disconnect(ws){r.world.players.find(p=>p.id===ws.id).connected=false}})}
 };
}
test('visita todas las salas listadas, incluso si el guardado no refleja la sesión abierta',async()=>{
 const f=fixture(),r=await sweepHeldRoomSessions(f);
 assert.equal(r.passSucceeded,true);assert.equal(r.needsReview,true);assert.equal(r.roomsAttempted,3);assert.equal(r.socketsClosed,3);assert.equal(r.inventory.locations.length,1);
 for(const room of f.rooms){assert.equal(room.sockets[0].closed,true);assert.equal(room.sockets[1].closed,false);assert.equal(room.world.players[1].connected,true)}
});
test('una cuenta sin pausa no inicia búsqueda ni cierre',async()=>{
 const f=fixture();f.sql.exec('DELETE FROM privacy_account_holds');await assert.rejects(sweepHeldRoomSessions(f),/account_not_held/);assert.equal(f.calls.length,0);
});
test('informa fallos parciales y continúa con otras salas conocidas',async()=>{
 const f=fixture(),original=f.revokeRoom;f.revokeRoom=async(ns,id,a)=>{if(id===ids[0])throw Error('fixture');return original(ns,id,a)};
 const r=await sweepHeldRoomSessions(f);assert.equal(r.passSucceeded,false);assert.equal(r.roomsAttempted,3);assert.equal(r.errors.length,1);assert.equal(f.rooms[1].sockets[0].closed,true);
});
test('una página inaccesible impide declarar exitosa la revisión',async()=>{
 const f=fixture(),original=f.listObjects;f.listObjects=async(ns,cursor)=>{if(cursor)throw Error('fixture');return original(ns,cursor)};
 const r=await sweepHeldRoomSessions(f);assert.equal(r.passSucceeded,false);assert.equal(r.roomsAttempted,2);assert.ok(r.inventory.errors.some(e=>e.stage==='list'));assert.equal(f.rooms[2].sockets[0].closed,false);
});
test('si se retira la pausa durante el recorrido informa error sin cerrar esa sala',async()=>{
 const f=fixture(),original=f.revokeRoom;f.revokeRoom=async(...args)=>{f.sql.exec('DELETE FROM privacy_account_holds');return original(...args)};
 const r=await sweepHeldRoomSessions(f);assert.equal(r.passSucceeded,false);assert.equal(r.errors.length,3);assert.equal(f.rooms[0].sockets[0].closed,false);
});
test('el adaptador dirige el cierre de cada objeto enumerado hacia su RPC interno',async()=>{
 const f=fixture(),original=f.revokeRoom;
 f.revokeRoom=createRoomRevoker({rooms:{idFromString(id){return id},get(id){return {revokeHeldAccount(account){return original('rooms',id,account)}}}}});
 const r=await sweepHeldRoomSessions(f);assert.equal(r.roomsAttempted,3);assert.equal(r.socketsClosed,3);assert.equal(r.passSucceeded,true);assert.deepEqual(f.calls,ids);
});
test('intenta cerrar una sala conocida aunque la API no la enumere',async()=>{
 const f=fixture();f.knownObjects=[{namespace:'rooms',objectId:ids[2]}];f.listObjects=async()=>({objects:[{id:ids[0]}],cursor:null});
 const r=await sweepHeldRoomSessions(f);assert.equal(r.passSucceeded,false);assert.equal(r.roomsAttempted,2);assert.equal(f.rooms[2].sockets[0].closed,true);assert.ok(r.inventory.errors.some(e=>e.stage==='known_object_not_listed'));
});
test('incluye las salas aportadas por el registro y se detiene si falla su consulta',async()=>{
 const f=fixture();f.loadIndexedRooms=async()=>[{namespace:'rooms',objectId:ids[2]}];f.listObjects=async()=>({objects:[{id:ids[0]}],cursor:null});
 const r=await sweepHeldRoomSessions(f);assert.equal(r.passSucceeded,false);assert.equal(f.rooms[2].sockets[0].closed,true);
 const g=fixture();g.loadIndexedRooms=async()=>{throw Error('offline')};await assert.rejects(sweepHeldRoomSessions(g),/offline/);assert.equal(g.calls.length,0);
});
