import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createRankedDirectoryReader,discoverLegacyRankedRooms} from './legacy-ranked-candidates.mjs';
import {discoverLegacySources} from './legacy-room-sources.mjs';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002';
function fixture(){
 const names=new Map(),dbs=new Map(),calls=[];let i=1;
 const idFor=name=>{if(!names.has(name))names.set(name,(i++).toString(16).padStart(64,'0'));return names.get(name)};
 const binding={idFromName:idFor},reader=createRankedDirectoryReader({lobbies:binding,rooms:binding,queryObject:async(ns,id,sql,params)=>{assert.equal(ns,'lobbies');assert.match(sql,/^SELECT /);calls.push({sql,params});return dbs.get(id).prepare(sql).all(...params)}});
 for(const dir of reader.directories){const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE matchmaking_state(id INTEGER PRIMARY KEY,data TEXT NOT NULL)');dbs.set(dir.realm,db);dbs.set(dir.id,db)}
 const seed=(realm,matches)=>dbs.get(realm).prepare('INSERT OR REPLACE INTO matchmaking_state VALUES(1,?)').run(JSON.stringify({matches}));
 return {reader,seed,names,calls,dbs};
}
test('encuentra solo partidas cuyo equipo incluye la cuenta solicitada',async()=>{
 const f=fixture();f.seed('normal',[{code:'ABC234',mode:'2v2',roster:[{accountId:A},{accountId:B,name:'otro'}]},{code:'ABC235',mode:'arena20',roster:[{accountId:B}]}]);f.seed('test',[{code:'DEF567',mode:'1v1',roster:[{accountId:A}]}]);
 const r=await discoverLegacyRankedRooms({accountId:A,reader:f.reader});assert.equal(r.knownObjects.length,2);assert.deepEqual(r.errors,[]);assert.equal(r.coverageVerified,false);assert.ok(r.knownObjects.some(x=>x.objectId===f.names.get('arena-2v2-normal-ABC234')));assert.equal(f.names.has('arena-arena20-normal-ABC235'),false);assert.ok(f.calls.filter(c=>c.sql.startsWith('SELECT DISTINCT')).every(c=>c.params[0]===A));
});
test('advierte si excede el límite y omite partidos inválidos',async()=>{
 const f=fixture();f.seed('normal',[{code:'ABC234',mode:'2v2',roster:[{accountId:A}]},{code:'ABC235',mode:'2v2',roster:[{accountId:A}]}]);f.seed('test',[{code:'incorrecto',mode:'1v1',roster:[{accountId:A}]}]);
 const r=await discoverLegacyRankedRooms({accountId:A,reader:f.reader,maxRowsPerDirectory:1});assert.equal(r.knownObjects.length,1);assert.ok(r.errors.some(e=>e.stage==='row_limit'));assert.ok(r.errors.some(e=>e.stage==='invalid_match'));
});
test('si hay datos incomprensibles o el directorio falla no se presenta como completo',async()=>{
 const f=fixture();f.seed('normal',[{code:'ABC234',mode:'1v1',roster:[{accountId:A}]}]);f.seed('test',[{code:'ABC235',mode:'1v1',roster:'datos inválidos'}]);const r=await discoverLegacyRankedRooms({accountId:A,reader:f.reader});assert.equal(r.knownObjects.length,1);assert.ok(r.errors.some(e=>e.realm==='test'&&e.stage==='directory'));
});
test('un formato sin lista de partidas se señala para revisión',async()=>{
 const f=fixture();f.seed('normal',[]);f.dbs.get('test').prepare('INSERT INTO matchmaking_state VALUES(1,?)').run('{"otro":[]}');
 const r=await discoverLegacyRankedRooms({accountId:A,reader:f.reader});assert.deepEqual(r.errors,[{realm:'test',stage:'directory'}]);
});
test('el informe combinado incorpora la fuente clasificatoria y conserva errores',async()=>{
 const f=fixture();f.seed('normal',[{code:'ABC234',mode:'1v1',roster:[{accountId:A}]}]);f.seed('test',[]);
 const r=await discoverLegacySources({accountId:A,discoverCoop:async()=>({knownObjects:[],errors:[]}),discoverPvp:async()=>({knownObjects:[],errors:[]}),discoverRanked:id=>discoverLegacyRankedRooms({accountId:id,reader:f.reader})});assert.equal(r.knownObjects.length,1);assert.deepEqual(r.errors,[]);assert.equal(r.coverageVerified,false);
});
