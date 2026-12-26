import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {inventoryRooms} from './room-inventory.mjs';
const account='00000000-0000-4000-8000-000000000001',pilot='a'.repeat(24),other='b'.repeat(24),obj='1'.repeat(64),obj2='2'.repeat(64);
test('encuentra solo ubicaciones y recorre todas las páginas sin revelar mensajes',async()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE shared_world(data TEXT);CREATE TABLE chat_messages(author TEXT,text TEXT);CREATE TABLE chat_originals(message_id TEXT,text TEXT);');
 db.prepare('INSERT INTO shared_world VALUES(?)').run(JSON.stringify({players:[{id:pilot,accountId:account}]}));
 db.prepare('INSERT INTO chat_messages VALUES(?,?)').run(other,'privado de otra persona');db.prepare('INSERT INTO chat_messages VALUES(?,?)').run(pilot,'privado del jugador');
 let reads=0;const report=await inventoryRooms({namespaces:['rooms'],accountId:account,pilotId:pilot,
  listObjects:async(_,cursor)=>cursor?{objects:[{id:obj2,hasStoredData:false}],cursor:null}:{objects:[{id:obj,hasStoredData:true}],cursor:'next'},
  queryObject:async(_,id,sql,args)=>{assert.equal(id,obj);assert.match(sql,/^SELECT /);reads++;return db.prepare(sql).all(...args).map(x=>({...x}))}
 });
 assert.equal(report.scanSucceeded,true);assert.equal(report.objectsChecked,1);assert.ok(reads>1);
 assert.deepEqual(report.locations.map(x=>[x.table,x.count]).sort(),[['chat_messages',1],['shared_world',1]]);
 assert.equal(report.related[0].table,'chat_originals');assert.doesNotMatch(JSON.stringify(report),/privado/);
});
test('no oculta tablas desconocidas, errores ni bucles de paginación',async()=>{
 const unknown=await inventoryRooms({namespaces:['rooms'],accountId:account,pilotId:pilot,listObjects:async()=>({objects:[{id:obj}],cursor:null}),queryObject:async()=>[{name:'new_schema'}]});
 assert.equal(unknown.scanSucceeded,true);assert.equal(unknown.unclassified[0].table,'new_schema');
 const failed=await inventoryRooms({namespaces:['rooms'],accountId:account,pilotId:pilot,listObjects:async()=>({objects:[{id:obj}],cursor:'same'}),queryObject:async()=>{throw Error('no access')}});
 assert.equal(failed.scanSucceeded,false);assert.ok(failed.errors.some(e=>e.stage==='query'));assert.ok(failed.errors.some(e=>e.stage==='pagination'));
});
test('rechaza identificadores que no corresponden a una cuenta y piloto',async()=>{
 await assert.rejects(inventoryRooms({namespaces:['rooms'],accountId:'bad',pilotId:pilot,listObjects:()=>{},queryObject:()=>{}}),/invalid_inventory_input/);
});
test('informa datos JSON ilegibles en lugar de presentarlos como limpios',async()=>{
 const db=new DatabaseSync(':memory:');db.exec("CREATE TABLE shared_world(data TEXT);INSERT INTO shared_world VALUES('invalid-json')");
 const report=await inventoryRooms({namespaces:['rooms'],accountId:account,pilotId:pilot,listObjects:async()=>({objects:[{id:obj}],cursor:null}),queryObject:async(_,id,sql,args)=>db.prepare(sql).all(...args).map(x=>({...x}))});
 assert.equal(report.scanSucceeded,false);assert.ok(report.errors.some(x=>x.stage==='invalid_json'));
});
test('encuentra identificadores usados solo como claves de presencia y contribuciones',async()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE shared_world(data TEXT);CREATE TABLE matchmaking_state(data TEXT)');
 db.prepare('INSERT INTO shared_world VALUES(?)').run(JSON.stringify({boss:{contributions:{[pilot]:42,[other]:7}}}));
 db.prepare('INSERT INTO matchmaking_state VALUES(?)').run(JSON.stringify({presence:{[account]:1000},other:'secreto de otra cuenta'}));
 db.prepare('INSERT INTO matchmaking_state VALUES(?)').run(JSON.stringify({presence:{[other]:1000},note:'prefix-'+account}));
 const report=await inventoryRooms({namespaces:['rooms'],accountId:account,pilotId:pilot,listObjects:async()=>({objects:[{id:obj}],cursor:null}),queryObject:async(_,room,sql,args)=>db.prepare(sql).all(...args).map(x=>({...x}))});
 assert.equal(report.scanSucceeded,true);assert.equal(report.coverageVerified,false);
 assert.deepEqual(report.locations.map(x=>[x.table,x.count]).sort(),[['matchmaking_state',1],['shared_world',1]]);
 assert.doesNotMatch(JSON.stringify(report),/secreto|prefix-/);
});
test('localiza presencia y referencias de guerra sin mostrar datos de otros jugadores',async()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE clan_wars(data TEXT);CREATE TABLE war_presence(account_id TEXT)');
 db.prepare('INSERT INTO clan_wars VALUES(?)').run(JSON.stringify({teams:[{roster:[account,'otro-jugador']}]}));db.prepare('INSERT INTO war_presence VALUES(?)').run(account);
 const report=await inventoryRooms({namespaces:['wars'],accountId:account,pilotId:pilot,listObjects:async()=>({objects:[{id:obj}],cursor:null}),queryObject:async(_,id,sql,args)=>db.prepare(sql).all(...args).map(x=>({...x}))});
 assert.deepEqual(report.locations.map(x=>x.table).sort(),['clan_wars','war_presence']);assert.doesNotMatch(JSON.stringify(report),/otro-jugador/);
});
test('consulta salas conocidas omitidas por la lista y marca el recorrido incompleto',async()=>{
 const db=new DatabaseSync(':memory:');db.exec('CREATE TABLE boss_rewards(player_id TEXT)');db.prepare('INSERT INTO boss_rewards VALUES(?)').run(pilot);
 const report=await inventoryRooms({namespaces:['rooms'],accountId:account,pilotId:pilot,knownObjects:[{namespace:'rooms',objectId:obj}],listObjects:async()=>({objects:[],cursor:null}),queryObject:async(_,id,sql,args)=>db.prepare(sql).all(...args).map(x=>({...x}))});
 assert.equal(report.scanSucceeded,false);assert.equal(report.coverageVerified,false);assert.equal(report.locations[0].objectId,obj);assert.equal(report.errors[0].stage,'known_object_not_listed');
});
