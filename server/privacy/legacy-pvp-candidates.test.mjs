import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createPvpDirectoryReader,discoverLegacyPvpCandidates} from './legacy-pvp-candidates.mjs';
import {discoverLegacySources} from './legacy-room-sources.mjs';
import {reviewAccountData} from './account-review.mjs';
const account='00000000-0000-4000-8000-000000000001',pilot='a'.repeat(24);
function fixture(){
 const names=new Map(),dbs=new Map(),calls=[];let next=1;
 const idFor=name=>{if(!names.has(name))names.set(name,(next++).toString(16).padStart(64,'0'));return names.get(name)};
 const lobbies={idFromName:idFor},rooms={idFromName:idFor};
 const queryObject=async(ns,id,sql,params)=>{assert.equal(ns,'lobbies');assert.equal(sql,'SELECT code FROM pvp_rooms WHERE code > ? ORDER BY code LIMIT ?');calls.push({id,params});return dbs.get(id).prepare(sql).all(...params)};
 const reader=createPvpDirectoryReader({lobbies,rooms,queryObject});
 for(const d of reader.directories){const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE pvp_rooms(code TEXT PRIMARY KEY,visibility TEXT NOT NULL,created_at INTEGER NOT NULL,closed INTEGER NOT NULL)');dbs.set(d.id,db)}
 const insert=(realm,mode,code,closed=0)=>dbs.get(reader.directories.find(d=>d.realm===realm&&d.mode===mode).id).prepare('INSERT INTO pvp_rooms VALUES(?,?,?,?)').run(code,'private',1,closed);
 return {reader,insert,names,calls,dbs,idFor};
}
test('descubre candidatos de los ocho directorios, incluidos cerrados y todas las páginas',async()=>{
 const f=fixture();f.insert('normal','1v1','ABC234');f.insert('normal','1v1','ABC235',1);f.insert('normal','1v1','ABC236');f.insert('test','arena20','XYZ789');
 const result=await discoverLegacyPvpCandidates({reader:f.reader,pageSize:2});
 assert.deepEqual(result.errors,[]);assert.equal(result.knownObjects.length,4);assert.equal(result.coverageVerified,false);assert.equal(result.ownershipVerified,false);
 for(const name of ['arena-1v1-normal-ABC234','arena-1v1-normal-ABC235','arena-1v1-normal-ABC236','arena-arena20-test-XYZ789'])assert.ok(result.knownObjects.some(o=>o.objectId===f.names.get(name)));
 assert.equal(f.calls.length,9);assert.deepEqual(f.calls[1].params,['ABC235',3]);
});
test('limita el recorrido, informa resultados parciales y no inventa atribuciones',async()=>{
 const f=fixture();for(const c of ['ABC234','ABC235','ABC236'])f.insert('normal','1v1',c);
 const result=await discoverLegacyPvpCandidates({reader:f.reader,pageSize:2,maxPagesPerDirectory:1});
 assert.equal(result.knownObjects.length,2);assert.deepEqual(result.errors,[{realm:'normal',mode:'1v1',stage:'page_limit'}]);assert.equal(result.ownershipVerified,false);
});
test('señala fallos, resultados inválidos y directorios incompletos sin ocultar candidatos de otros',async()=>{
 const f=fixture();f.insert('normal','2v2','ABC234');const original=f.reader.readPage;
 f.reader.readPage=async(id,...args)=>{const d=f.reader.directories.find(x=>x.id===id);if(d.realm==='test'&&d.mode==='1v1')throw Error('unavailable');if(d.realm==='test'&&d.mode==='2v2')return [{code:'ABC234'},{code:'ABC234'}];return original(id,...args)};
 const result=await discoverLegacyPvpCandidates({reader:f.reader});assert.equal(result.knownObjects.length,1);assert.equal(result.errors.length,2);assert.ok(result.errors.every(e=>e.stage==='directory'));
});
test('el lector solo admite directorios y modos conocidos',async()=>{
 const f=fixture();await assert.rejects(f.reader.readPage('f'.repeat(64),'',2),/invalid_pvp_directory_query/);await assert.rejects(f.reader.roomId('normal','otro','ABC234'),/invalid_pvp_candidate/);
 const copy={...f.reader,directories:f.reader.directories.map(x=>({...x}))};copy.directories[1].id=copy.directories[0].id;
 await assert.rejects(discoverLegacyPvpCandidates({reader:copy}),/invalid_pvp_directories/);
});
test('combina fuentes parciales para la revisión sin habilitar borrados',async()=>{
 const f=fixture();f.insert('normal','2v2','ABC234');const coop={namespace:'rooms',objectId:'f'.repeat(64)};
 const discover=()=>discoverLegacySources({accountId:account,discoverCoop:async()=>({knownObjects:[coop],errors:[]}),discoverPvp:()=>discoverLegacyPvpCandidates({reader:f.reader})});
 let input;const report=await reviewAccountData({db:{prepare(){return{bind(){return{async first(){return{player_id:account}}}}}}},accountId:account,pilotId:pilot,namespaces:['rooms'],loadIndexedRooms:async()=>[],discoverLegacy:discover,inventoryD1:async()=>({errors:[],missing:[],unknown:[]}),inventoryRooms:async args=>{input=args;return {scanSucceeded:true}},listObjects:async()=>({objects:[]}),queryObject:async()=>[]});
 assert.equal(input.knownObjects.length,2);assert.equal(report.legacy.candidateRooms,2);assert.equal(report.legacy.ownershipVerified,false);assert.equal(report.readyForDeletion,false);assert.equal(report.coverageVerified,false);
 const incomplete=await discoverLegacySources({accountId:account,discoverCoop:async()=>{throw Error('offline')},discoverPvp:()=>discoverLegacyPvpCandidates({reader:f.reader})});assert.equal(incomplete.knownObjects.length,1);assert.deepEqual(incomplete.errors,[{source:'coop',stage:'source_unavailable'}]);
});
