import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createWarDirectoryReader,discoverLegacyWarCandidates} from './legacy-war-candidates.mjs';
import {discoverLegacySources} from './legacy-room-sources.mjs';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002';
function fixture(){
 const names=new Map(),dbs=new Map(),calls=[];let i=1;
 const idFor=name=>{if(!names.has(name))names.set(name,(i++).toString(16).padStart(64,'0'));return names.get(name)};
 const binding={idFromName:idFor},reader=createWarDirectoryReader({lobbies:binding,rooms:binding,queryObject:async(ns,id,sql,params)=>{assert.equal(ns,'lobbies');assert.match(sql,/^SELECT /);calls.push({sql,params});return dbs.get(id).prepare(sql).all(...params)}});
 for(const dir of reader.directories){const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE clan_wars(id TEXT PRIMARY KEY,data TEXT NOT NULL,created_at INTEGER NOT NULL)');dbs.set(dir.realm,db);dbs.set(dir.id,db)}
 const seed=(realm,id,event)=>dbs.get(realm).prepare('INSERT INTO clan_wars VALUES(?,?,?)').run(id,JSON.stringify(event),1);
 return {reader,seed,names,calls,dbs};
}
test('detecta asignaciones y salas candidatas por inscripción sin devolver datos de terceros',async()=>{
 const f=fixture();f.seed('normal','1',{realm:'normal',mode:'2v2',teams:[{clanId:'c1',roster:[A]},{clanId:'c2',roster:[B]},{clanId:'c3',roster:[B]},{clanId:'c4',roster:[B]}],matches:[{code:'ABC234',a:'c1',b:'c2',status:'scheduled'},{code:'ABC235',a:'c3',b:'c4',allowed:[{accountId:B}]}]});
 f.seed('test','2',{realm:'test',mode:'5v5',teams:[{clanId:'x',roster:[B]},{clanId:'y',roster:[B]}],matches:[{code:'DEF567',a:'x',b:'y',allowed:[{accountId:A},{accountId:B}]}]});
 const r=await discoverLegacyWarCandidates({accountId:A,reader:f.reader});assert.equal(r.knownObjects.length,2);assert.deepEqual(r.errors,[]);assert.equal(r.coverageVerified,false);assert.equal(r.ownershipVerified,false);
 assert.ok(r.knownObjects.some(x=>x.objectId===f.names.get('arena-2v2-normal-ABC234')));assert.ok(r.knownObjects.some(x=>x.objectId===f.names.get('arena-5v5-test-DEF567')));assert.equal(f.names.has('arena-2v2-normal-ABC235'),false);
 assert.ok(f.calls.filter(c=>c.sql.startsWith('SELECT DISTINCT')).every(c=>c.params[0]===A&&c.params[1]===A));
});
test('detecta formatos desconocidos sin ocultar resultados del otro ámbito',async()=>{
 const f=fixture();f.seed('normal','1',{realm:'normal',mode:'2v2',teams:[{clanId:'c1',roster:[A]}],matches:[{code:'ABC234',a:'c1',b:'c2'}]});
 f.seed('test','2',{realm:'test',mode:'5v5',teams:[{clanId:'x',roster:'desconocido'}],matches:[]});const r=await discoverLegacyWarCandidates({accountId:A,reader:f.reader});
 assert.equal(r.knownObjects.length,1);assert.deepEqual(r.errors,[{realm:'test',stage:'directory'}]);
});
test('limita resultados y rechaza códigos y modos inválidos',async()=>{
 const f=fixture();f.seed('normal','1',{realm:'normal',mode:'2v2',teams:[{clanId:'c1',roster:[A]}],matches:[{code:'ABC234',a:'c1',b:'c2'},{code:'ABC235',a:'c1',b:'c2'}]});
 const r=await discoverLegacyWarCandidates({accountId:A,reader:f.reader,maxRowsPerDirectory:1});assert.equal(r.knownObjects.length,1);assert.ok(r.errors.some(x=>x.stage==='row_limit'));
 await assert.rejects(f.reader.roomId('normal','1v1','ABC234'),/invalid_war_candidate/);await assert.rejects(f.reader.readMatches('f'.repeat(64),A,2),/invalid_war_query/);
});
test('la combinación mantiene la fuente de guerras como candidata y parcial',async()=>{
 const f=fixture();f.seed('normal','1',{realm:'normal',mode:'2v2',teams:[{clanId:'c1',roster:[A]}],matches:[{code:'ABC234',a:'c1',b:'c2'}]});
 const r=await discoverLegacySources({accountId:A,discoverCoop:async()=>({knownObjects:[],errors:[]}),discoverPvp:async()=>({knownObjects:[],errors:[]}),discoverWar:id=>discoverLegacyWarCandidates({accountId:id,reader:f.reader})});assert.equal(r.knownObjects.length,1);assert.deepEqual(r.errors,[]);assert.equal(r.ownershipVerified,false);
});
