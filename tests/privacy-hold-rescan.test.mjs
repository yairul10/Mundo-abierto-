import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {roomAdmissionStatus} from '../server/privacy/room-admission.mjs';
import {registerAccountRoom} from '../server/privacy/account-rooms.mjs';
import {inventoryRooms} from '../server/privacy/room-inventory.mjs';

const A='abcdefab-cdef-4abc-8def-abcdefabcdef', B='12345678-1234-4234-8234-123456789abc', pilot='abcdefabcdefabcdefabcdef', room='a'.repeat(64);
function fixture(){
 const db=new DatabaseSync(':memory:'), world=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE players(id TEXT PRIMARY KEY); CREATE TABLE privacy_account_holds(player_id TEXT PRIMARY KEY); CREATE TABLE privacy_account_rooms(account_id TEXT,room_id TEXT,PRIMARY KEY(account_id,room_id))');
 db.prepare('INSERT INTO players VALUES(?),(?)').run(A,B);
 world.exec('CREATE TABLE shared_world(id INTEGER PRIMARY KEY,data TEXT)');
 const d1={prepare(sql){return {bind(...params){return {async first(){return db.prepare(sql).get(...params)||null}}}}}};
 const scan=()=>inventoryRooms({namespaces:['rooms'],accountId:A,pilotId:pilot,listObjects:async()=>({objects:[{id:room,hasStoredData:true}],cursor:null}),queryObject:async(_namespace,_room,sql,params)=>world.prepare(sql).all(...params).map(x=>({...x}))});
 return {db,world,d1,scan,close(){db.close();world.close()}};
}
test('la pausa bloquea nuevas admisiones y registros de A pero conserva B',async()=>{
 const f=fixture();try{
  assert.equal((await roomAdmissionStatus(f.d1,A)).allowed,true);
  f.db.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(A);
  assert.deepEqual(await roomAdmissionStatus(f.d1,A),{allowed:false,error:'account_unavailable',status:403});
  assert.equal(await registerAccountRoom(f.d1,A,room),false);
  assert.equal((await roomAdmissionStatus(f.d1,B)).allowed,true);
  assert.equal(await registerAccountRoom(f.d1,B,room),true);
 }finally{f.close()}
});
test('una segunda revisión detecta una escritura antigua que terminó después de la primera',async()=>{
 const f=fixture();try{
  // An old write is simulated here; the test does not claim that the pause
  // prevents a request that had already passed admission from completing.
  f.db.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(A);
  f.world.prepare('INSERT INTO shared_world VALUES(1,?)').run(JSON.stringify({players:[{accountId:B}]}));
  const first=await f.scan();assert.equal(first.scanSucceeded,true);assert.deepEqual(first.locations,[]);assert.equal(first.coverageVerified,false);
  f.world.prepare('UPDATE shared_world SET data=? WHERE id=1').run(JSON.stringify({players:[{accountId:A},{accountId:B}]}));
  const second=await f.scan();assert.equal(second.scanSucceeded,true);assert.ok(second.locations.some(x=>x.objectId===room&&x.table==='shared_world'));assert.equal(second.coverageVerified,false);
  assert.equal((await roomAdmissionStatus(f.d1,A)).allowed,false);assert.equal((await roomAdmissionStatus(f.d1,B)).allowed,true);
 }finally{f.close()}
});
