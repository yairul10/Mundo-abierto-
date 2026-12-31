import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createHash} from 'node:crypto';
import {discoverLegacyCoopRooms} from './legacy-coop-rooms.mjs';
import {createPvpDirectoryReader,discoverLegacyPvpCandidates} from './legacy-pvp-candidates.mjs';
import {createRankedDirectoryReader,discoverLegacyRankedRooms} from './legacy-ranked-candidates.mjs';
import {createWarDirectoryReader,discoverLegacyWarCandidates} from './legacy-war-candidates.mjs';
import {discoverLegacySources} from './legacy-room-sources.mjs';
import {inventoryRooms} from './room-inventory.mjs';
import {pvpRoomName} from '../pvp/pvp-teams.mjs';

const A='abcdefab-cdef-4abc-8def-abcdefabcdef', B='12345678-1234-4234-8234-123456789abc', pilot='abcdefabcdefabcdefabcdef';
const id=name=>createHash('sha256').update(name).digest('hex');
const rooms={idFromName:name=>id('room:'+name)},lobbies={idFromName:name=>id('lobby:'+name)};
function fixture(){
 const directories=new Map(), roomDBs=new Map();
 const dir=name=>{const key=lobbies.idFromName(name);if(!directories.has(key)){const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE coop_members(account_id TEXT,code TEXT,seen_at INTEGER,PRIMARY KEY(account_id,code)); CREATE TABLE pvp_rooms(code TEXT PRIMARY KEY,visibility TEXT NOT NULL,created_at INTEGER NOT NULL,closed INTEGER NOT NULL); CREATE TABLE matchmaking_state(id INTEGER PRIMARY KEY,data TEXT); CREATE TABLE clan_wars(id TEXT PRIMARY KEY,data TEXT,created_at INTEGER)');directories.set(key,db)}return directories.get(key)};
 const room=name=>{const key=rooms.idFromName(name),db=new DatabaseSync(':memory:');db.exec('CREATE TABLE shared_world(data TEXT)');roomDBs.set(key,db);return db};
 const queryObject=async(ns,key,sql,args)=>{const db=(ns==='lobbies'?directories:roomDBs).get(key);if(!db)throw Error('unknown object');return db.prepare(sql).all(...args).map(row=>({...row}))};
 for(const realm of ['normal','test']){
  dir('coop-directory-'+realm);dir('ranked-directory-'+realm);dir('clan-war-'+realm);
  for(const mode of ['1v1','2v2','5v5','arena20'])dir('pvp-directory-'+realm+(mode==='1v1'?'':'-'+mode));
 }
 return {dir,room,roomDBs,queryObject,close(){for(const db of [...directories.values(),...roomDBs.values()])db.close()}};
}
async function discover(f){
 const readDirectory=async(name,account)=>f.dir(name).prepare('SELECT code FROM coop_members WHERE account_id=? ORDER BY code').all(account);
 const pvp=createPvpDirectoryReader({lobbies,rooms,queryObject:f.queryObject});
 const ranked=createRankedDirectoryReader({lobbies,rooms,queryObject:f.queryObject});
 const war=createWarDirectoryReader({lobbies,rooms,queryObject:f.queryObject});
 return discoverLegacySources({accountId:A,
  discoverCoop:()=>discoverLegacyCoopRooms({accountId:A,readDirectory,roomIdFromName:async name=>rooms.idFromName(name)}),
  discoverPvp:()=>discoverLegacyPvpCandidates({reader:pvp}),
  discoverRanked:()=>discoverLegacyRankedRooms({accountId:A,reader:ranked}),
  discoverWar:()=>discoverLegacyWarCandidates({accountId:A,reader:war})});
}
const seedWorld=(db,account)=>db.prepare('INSERT INTO shared_world VALUES(?)').run(JSON.stringify({players:[{accountId:account}]}));
test('combina cooperativo, candidatos PvP, ranked y guerra y revisa una sala histórica fuera de directorios',async()=>{
 const f=fixture();try{
  f.dir('coop-directory-normal').prepare('INSERT INTO coop_members VALUES(?,?,1)').run(A,'ABC234');
  f.dir('pvp-directory-normal').prepare("INSERT INTO pvp_rooms VALUES('DEF234','public',1,0)").run();
  f.dir('ranked-directory-normal').prepare('INSERT INTO matchmaking_state VALUES(1,?)').run(JSON.stringify({matches:[{code:'GHJ234',mode:'2v2',roster:[{accountId:A}]}]}));
  f.dir('clan-war-normal').prepare('INSERT INTO clan_wars VALUES(?,?,1)').run('war',JSON.stringify({realm:'normal',mode:'2v2',teams:[{clanId:'x',roster:[A]},{clanId:'y',roster:[B]}],matches:[{code:'KLM234',a:'x',b:'y'}]}));
  const names=['coop-normal-ABC234',pvpRoomName('normal','DEF234','1v1'),pvpRoomName('normal','GHJ234','2v2'),pvpRoomName('normal','KLM234','2v2')];
  for(const name of names)seedWorld(f.room(name),name.includes('DEF234')?B:A);
  const hidden=rooms.idFromName('historical-room-without-directory');seedWorld(f.room('historical-room-without-directory'),A);
  const candidates=await discover(f);
  assert.equal(candidates.errors.length,0);assert.equal(candidates.knownObjects.length,4);assert.equal(candidates.coverageVerified,false);assert.equal(candidates.ownershipVerified,false);
  const result=await inventoryRooms({namespaces:['rooms'],accountId:A,pilotId:pilot,knownObjects:candidates.knownObjects,queryObject:f.queryObject,listObjects:async()=>({objects:[...f.roomDBs.keys()].map(id=>({id})),cursor:null})});
  assert.equal(result.scanSucceeded,true);assert.equal(result.coverageVerified,false);
  assert.ok(result.locations.some(x=>x.objectId===hidden));assert.ok(!result.locations.some(x=>x.objectId===rooms.idFromName(names[1])));
 }finally{f.close()}
});
test('un directorio sin registros y una lista incompleta no prueban que falten salas antiguas',async()=>{
 const f=fixture();try{
  const hidden=rooms.idFromName('expired-war-room');seedWorld(f.room('expired-war-room'),A);
  const candidates=await discover(f);assert.deepEqual(candidates.knownObjects,[]);assert.equal(candidates.coverageVerified,false);
  const result=await inventoryRooms({namespaces:['rooms'],accountId:A,pilotId:pilot,queryObject:f.queryObject,listObjects:async()=>({objects:[],cursor:null})});
  assert.equal(result.scanSucceeded,true);assert.equal(result.coverageVerified,false);assert.deepEqual(result.locations,[]);assert.ok(f.roomDBs.has(hidden));
 }finally{f.close()}
});
test('marca error cuando falla una fuente y conserva las demás como parciales',async()=>{
 const r=await discoverLegacySources({accountId:A,discoverCoop:async()=>{throw Error('unavailable')},discoverPvp:async()=>({knownObjects:[{namespace:'rooms',objectId:'1'.repeat(64)}],errors:[]})});
 assert.equal(r.knownObjects.length,1);assert.ok(r.errors.some(e=>e.source==='coop'&&e.stage==='source_unavailable'));assert.equal(r.coverageVerified,false);
});
