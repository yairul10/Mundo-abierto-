import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {inventoryRooms} from './room-inventory.mjs';

const accountId='abcdefab-cdef-4abc-8def-abcdefabcdef', pilotId='abcdefabcdefabcdefabcdef';
const one='1'.repeat(64),two='2'.repeat(64);
function setup(){
 const db=new DatabaseSync(':memory:');
 db.exec('CREATE TABLE shared_world(data TEXT); CREATE TABLE boss_rewards(player_id TEXT)');
 return {db,queryObject:async(_namespace,_id,sql,params)=>db.prepare(sql).all(...params).map(row=>({...row}))};
}
const list=async()=>({objects:[{id:one}],cursor:null});
test('detecta identificadores dentro de claves, valores y columnas sin distinguir mayúsculas',async()=>{
 const {db,queryObject}=setup();try{
  db.prepare('INSERT INTO shared_world VALUES(?)').run(JSON.stringify({['participant:'+accountId.toUpperCase()]:{label:'pilot/'+pilotId.toUpperCase()}}));
  db.prepare('INSERT INTO boss_rewards VALUES(?)').run('owner:'+accountId.toUpperCase());
  const r=await inventoryRooms({namespaces:['rooms'],accountId,pilotId,listObjects:list,queryObject});
  assert.equal(r.scanSucceeded,true);assert.equal(r.coverageVerified,false);
  assert.deepEqual(r.locations.map(x=>x.table).sort(),['boss_rewards','shared_world']);
 }finally{db.close()}
});
test('detecta JSON inválido y no presenta un inventario incompleto como exitoso',async()=>{
 const {db,queryObject}=setup();try{
  db.prepare('INSERT INTO shared_world VALUES(?)').run('{');
  const r=await inventoryRooms({namespaces:['rooms'],accountId,pilotId,listObjects:list,queryObject});
  assert.equal(r.scanSucceeded,false);assert.ok(r.errors.some(e=>e.stage==='invalid_json'));
 }finally{db.close()}
});
test('limita la paginación e inspecciona objetos conocidos omitidos sin declarar éxito',async()=>{
 const {db,queryObject}=setup();try{
  db.prepare('INSERT INTO shared_world VALUES(?)').run(JSON.stringify({player:accountId}));
  const r=await inventoryRooms({namespaces:['rooms'],accountId,pilotId,maxPagesPerNamespace:1,knownObjects:[{namespace:'rooms',objectId:two}],listObjects:async()=>({objects:[{id:one}],cursor:'more'}),queryObject});
  assert.equal(r.scanSucceeded,false);assert.equal(r.coverageVerified,false);
  assert.ok(r.errors.some(e=>e.stage==='page_limit'));assert.ok(r.errors.some(e=>e.stage==='known_object_not_listed'));
  assert.deepEqual(r.locations.filter(x=>x.table==='shared_world').map(x=>x.objectId).sort(),[one,two]);
 }finally{db.close()}
});
test('no presenta como revisada una sala sin datos persistidos',async()=>{
 let queries=0;
 const r=await inventoryRooms({namespaces:['rooms'],accountId,pilotId,listObjects:async()=>({objects:[{id:one,hasStoredData:false}],cursor:null}),queryObject:async()=>{queries++;throw Error('unexpected')}});
 assert.equal(queries,0);assert.equal(r.scanSucceeded,false);assert.equal(r.coverageVerified,false);
 assert.ok(r.errors.some(e=>e.objectId===one&&e.stage==='volatile_object_not_inspected'));
});
test('marca el almacenamiento KV oculto como no clasificado sin intentar leerlo con SQL',async()=>{
 for(const name of ['__cf_kv','_cf_KV']){
  let queries=0;
  const r=await inventoryRooms({namespaces:['rooms'],accountId,pilotId,listObjects:list,queryObject:async(_ns,_id,sql)=>{
   queries++;assert.equal(sql,"SELECT name FROM sqlite_master WHERE type='table'");return [{name}];
  }});
  assert.equal(queries,1);assert.equal(r.coverageVerified,false);
  assert.ok(r.unclassified.some(e=>e.objectId===one&&e.table===name));
 }
});
test('detecta identificadores incrustados en mensajes, reportes y traducciones sin revelar texto',async()=>{
 const {db,queryObject}=setup();try{
  db.exec('CREATE TABLE chat_messages(author TEXT,name TEXT,text TEXT); CREATE TABLE chat_reports(reporter TEXT,reason TEXT); CREATE TABLE chat_originals(message_id TEXT,name TEXT,text TEXT); CREATE TABLE chat_translations(message_id TEXT,language TEXT,text TEXT)');
  db.prepare('INSERT INTO chat_messages VALUES(?,?,?)').run('otro','nombre','referencia:'+accountId.toUpperCase());
  db.prepare('INSERT INTO chat_reports VALUES(?,?)').run('otro','piloto:'+pilotId);
  db.prepare('INSERT INTO chat_originals VALUES(?,?,?)').run('m','nombre','original:'+accountId);
  db.prepare('INSERT INTO chat_translations VALUES(?,?,?)').run('m','es','traduccion:'+pilotId);
  const r=await inventoryRooms({namespaces:['rooms'],accountId,pilotId,listObjects:list,queryObject});
  assert.equal(r.scanSucceeded,true);assert.equal(r.coverageVerified,false);
  for(const table of ['chat_messages','chat_reports','chat_originals','chat_translations'])assert.ok(r.locations.some(x=>x.table===table),table);
  assert.ok(r.related.some(x=>x.table==='chat_originals'));assert.ok(r.related.some(x=>x.table==='chat_translations'));
  assert.doesNotMatch(JSON.stringify(r),/referencia:|traduccion:|original:/);
 }finally{db.close()}
});
test('una columna histórica faltante produce error en vez de considerarla limpia',async()=>{
 const {db,queryObject}=setup();try{
  db.exec('CREATE TABLE chat_messages(author TEXT)');
  const r=await inventoryRooms({namespaces:['rooms'],accountId,pilotId,listObjects:list,queryObject});
  assert.equal(r.scanSucceeded,false);assert.ok(r.errors.some(x=>x.objectId===one&&x.stage==='query'));assert.equal(r.coverageVerified,false);
 }finally{db.close()}
});
