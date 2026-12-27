import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {cloudflareRoomInventory} from './cloudflare-room-inventory.mjs';
import {cloudflareLegacyCoopDirectory} from './cloudflare-legacy-coop.mjs';
import {discoverLegacyCoopRooms} from './legacy-coop-rooms.mjs';
import {createPvpDirectoryReader,discoverLegacyPvpCandidates} from './legacy-pvp-candidates.mjs';
import {createRankedDirectoryReader,discoverLegacyRankedRooms} from './legacy-ranked-candidates.mjs';
import {createWarDirectoryReader,discoverLegacyWarCandidates} from './legacy-war-candidates.mjs';
import {discoverLegacySources} from './legacy-room-sources.mjs';
import {knownPrivacyObjects} from './known-privacy-objects.mjs';
import {inventoryRooms} from './room-inventory.mjs';
import {inventoryD1Account} from './d1-account-inventory.mjs';
import {indexedAccountRooms} from './account-rooms.mjs';
import {reviewAccountData} from './account-review.mjs';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002',pilot='a'.repeat(24);
const cfAccount='a'.repeat(32),roomNs='b'.repeat(32),lobbyNs='c'.repeat(32);
function fixture(){
 const ids=new Map(),stores={rooms:new Map(),lobbies:new Map()},calls=[];let i=1;
 const binding=namespace=>({idFromName(name){const key=namespace+':'+name;if(!ids.has(key))ids.set(key,(i++).toString(16).padStart(64,'0'));return ids.get(key)}});
 const rooms=binding('rooms'),lobbies=binding('lobbies'),known=knownPrivacyObjects({rooms,lobbies});
 const ensure=(namespace,name)=>{const b=namespace==='rooms'?rooms:lobbies,id=String(b.idFromName(name));if(!stores[namespace].has(id))stores[namespace].set(id,new DatabaseSync(':memory:'));return {id,db:stores[namespace].get(id)}};
 for(const realm of ['normal','test']){
  ensure('rooms',realm==='normal'?'shared-cemetery-v1':'shared-cemetery-test-v1');ensure('rooms','global-chat-'+realm);
  for(const name of ['coop-directory-'+realm,'ranked-directory-'+realm,'clan-war-'+realm])ensure('lobbies',name);
  for(const mode of ['1v1','2v2','5v5','arena20'])ensure('lobbies','pvp-directory-'+realm+(mode==='1v1'?'':'-'+mode));
  const coop=ensure('lobbies','coop-directory-'+realm).db;coop.exec('CREATE TABLE coop_members(account_id TEXT,code TEXT,seen_at INTEGER)');
  const ranked=ensure('lobbies','ranked-directory-'+realm).db;ranked.exec('CREATE TABLE matchmaking_state(id INTEGER PRIMARY KEY,data TEXT)');ranked.prepare('INSERT INTO matchmaking_state VALUES(1,?)').run(JSON.stringify({matches:realm==='normal'?[{code:'DEF567',mode:'2v2',roster:[{accountId:A},{accountId:B}]}]:[]}));
  const war=ensure('lobbies','clan-war-'+realm).db;war.exec('CREATE TABLE clan_wars(id TEXT PRIMARY KEY,data TEXT,created_at INTEGER)');if(realm==='normal')war.prepare('INSERT INTO clan_wars VALUES(?,?,?)').run('event',JSON.stringify({realm:'normal',mode:'5v5',teams:[{clanId:'red',roster:[A]},{clanId:'blue',roster:[B]}],matches:[{code:'JKL678',a:'red',b:'blue'}]}),1);
  for(const mode of ['1v1','2v2','5v5','arena20'])ensure('lobbies','pvp-directory-'+realm+(mode==='1v1'?'':'-'+mode)).db.exec('CREATE TABLE pvp_rooms(code TEXT PRIMARY KEY)');
 }
 ensure('lobbies','coop-directory-normal').db.prepare('INSERT INTO coop_members VALUES(?,?,?)').run(A,'ABC234',1);
 ensure('lobbies','pvp-directory-normal').db.prepare('INSERT INTO pvp_rooms VALUES(?)').run('XYZ234');
 const codes=[['coop-normal-ABC234',A],['arena-1v1-normal-XYZ234',B],['arena-2v2-normal-DEF567',A],['arena-5v5-normal-JKL678',A]];
 for(const [name,account] of codes){const room=ensure('rooms',name);room.db.exec('CREATE TABLE shared_world(data TEXT)');room.db.prepare('INSERT INTO shared_world VALUES(?)').run(JSON.stringify({players:[{accountId:account,id:account===A?pilot:'b'.repeat(24),name:'otro jugador ficticio'}]}))}
 const d1sql=new DatabaseSync(':memory:');d1sql.exec('CREATE TABLE players(id TEXT);CREATE TABLE privacy_account_holds(player_id TEXT);CREATE TABLE privacy_account_rooms(account_id TEXT,room_id TEXT)');d1sql.prepare('INSERT INTO players VALUES(?)').run(A);d1sql.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(A);
 const d1={prepare(sql){const stmt=d1sql.prepare(sql);return {all:async()=>({results:stmt.all().map(x=>({...x}))}),bind(...args){return {first:async()=>stmt.get(...args)||null,all:async()=>({results:stmt.all(...args).map(x=>({...x}))})}}}}};
 let failObject=null;
 const request=async({method,path,query,body})=>{
  const namespace=path.includes('/'+roomNs+'/')?'rooms':path.includes('/'+lobbyNs+'/')?'lobbies':null;assert.ok(namespace);
  if(method==='GET'){
   const rows=[...stores[namespace].keys()].sort(),start=query.cursor?Number(query.cursor):0,end=Math.min(rows.length,start+4),page=rows.slice(start,end).map(id=>({id,hasStoredData:true}));
   return {success:true,result:page,result_info:{count:page.length,cursor:page.length?String(end):''}};
  }
  assert.equal(method,'POST');assert.equal(body.queries.length,1);const id=body.durable_object_id||String(lobbies.idFromName(body.durable_object_name));
  if(id===failObject)throw Error('fixture_inaccessible');const db=stores[namespace].get(id);if(!db)throw Error('missing_test_object');
  const {sql,params}=body.queries[0];assert.match(sql,/^SELECT /);calls.push({namespace,id,sql});const stmt=db.prepare(sql),columns=stmt.columns().map(c=>c.name),rows=stmt.all(...params).map(row=>columns.map(c=>row[c]));
  return {success:true,result:{results:[{columns,rows,meta:{rows_written:0}}]}};
 };
 const api=cloudflareRoomInventory({accountId:cfAccount,namespaces:{rooms:roomNs,lobbies:lobbyNs},request});
 const coopRead=cloudflareLegacyCoopDirectory({accountId:cfAccount,lobbyNamespaceId:lobbyNs,request});
 const pvp=createPvpDirectoryReader({rooms,lobbies,queryObject:api.queryObject}),ranked=createRankedDirectoryReader({rooms,lobbies,queryObject:api.queryObject}),war=createWarDirectoryReader({rooms,lobbies,queryObject:api.queryObject});
 const discoverLegacy=id=>discoverLegacySources({accountId:id,discoverCoop:accountId=>discoverLegacyCoopRooms({accountId,readDirectory:coopRead,roomIdFromName:async name=>String(rooms.idFromName(name))}),discoverPvp:()=>discoverLegacyPvpCandidates({reader:pvp,pageSize:2}),discoverRanked:accountId=>discoverLegacyRankedRooms({accountId,reader:ranked}),discoverWar:accountId=>discoverLegacyWarCandidates({accountId,reader:war})});
 const run=()=>reviewAccountData({db:d1,accountId:A,pilotId:pilot,namespaces:['rooms','lobbies'],knownObjects:[...known.gameRooms,...known.globalChats,...known.directories],loadIndexedRooms:indexedAccountRooms,discoverLegacy,inventoryD1:inventoryD1Account,inventoryRooms,listObjects:api.listObjects,queryObject:api.queryObject});
 return {run,ids,calls,failWar(){failObject=String(lobbies.idFromName('clan-war-normal'))}};
}
test('combina fuentes históricas e inventario sin atribuir la sala ajena ni exponer sus datos',async()=>{
 const f=fixture(),r=await f.run();assert.equal(r.held,true);assert.equal(r.legacy.candidateRooms,4);assert.equal(r.legacy.ownershipVerified,false);assert.equal(r.rooms.scanSucceeded,true);assert.equal(r.coverageVerified,false);assert.equal(r.readyForDeletion,false);
 for(const name of ['coop-normal-ABC234','arena-2v2-normal-DEF567','arena-5v5-normal-JKL678'])assert.ok(r.rooms.locations.some(x=>x.objectId===f.ids.get('rooms:'+name)));
 assert.ok(!r.rooms.locations.some(x=>x.objectId===f.ids.get('rooms:arena-1v1-normal-XYZ234')));assert.doesNotMatch(JSON.stringify(r),/otro jugador ficticio/);assert.ok(f.calls.length>4);
});
test('si una fuente falla el informe conserva lo demás y señala la revisión incompleta',async()=>{
 const f=fixture();f.failWar();const r=await f.run();assert.ok(r.errors.includes('legacy_incomplete'));assert.equal(r.readyForDeletion,false);assert.ok(r.rooms.locations.some(x=>x.objectId===f.ids.get('rooms:coop-normal-ABC234')));assert.equal(r.rooms.scanSucceeded,false);
});
