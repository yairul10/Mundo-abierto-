// TEST ONLY: bind exclusively to disposable fake D1 and isolated Durable Object namespaces.
// This fixture resets test tables. Never use production bindings or real accounts.
import {DurableObject} from 'cloudflare:workers';
import {cloudflareRoomInventory} from '../../../server/privacy/cloudflare-room-inventory.mjs';
import {cloudflareLegacyCoopDirectory} from '../../../server/privacy/cloudflare-legacy-coop.mjs';
import {discoverLegacyCoopRooms} from '../../../server/privacy/legacy-coop-rooms.mjs';
import {createPvpDirectoryReader,discoverLegacyPvpCandidates} from '../../../server/privacy/legacy-pvp-candidates.mjs';
import {createRankedDirectoryReader,discoverLegacyRankedRooms} from '../../../server/privacy/legacy-ranked-candidates.mjs';
import {createWarDirectoryReader,discoverLegacyWarCandidates} from '../../../server/privacy/legacy-war-candidates.mjs';
import {discoverLegacySources} from '../../../server/privacy/legacy-room-sources.mjs';
import {knownPrivacyObjects} from '../../../server/privacy/known-privacy-objects.mjs';
import {inventoryRooms} from '../../../server/privacy/room-inventory.mjs';
import {inventoryD1Account} from '../../../server/privacy/d1-account-inventory.mjs';
import {indexedAccountRooms} from '../../../server/privacy/account-rooms.mjs';
import {reviewAccountData} from '../../../server/privacy/account-review.mjs';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002',pilot='a'.repeat(24),cfAccount='a'.repeat(32),roomNs='b'.repeat(32),lobbyNs='c'.repeat(32);
const assert=(v,n)=>{if(!v)throw Error('assertion_failed:'+n)};
export class FixtureRoom extends DurableObject{
 seed(kind,realm){const sql=this.ctx.storage.sql;
  if(kind==='game-a'||kind==='game-b'){sql.exec('CREATE TABLE IF NOT EXISTS shared_world(data TEXT)');sql.exec('DELETE FROM shared_world');sql.exec('INSERT INTO shared_world VALUES(?)',JSON.stringify({players:[{accountId:kind==='game-a'?A:B,id:kind==='game-a'?pilot:'b'.repeat(24),name:'jugador ficticio'}]}))}
  if(kind==='coop'){sql.exec('CREATE TABLE IF NOT EXISTS coop_members(account_id TEXT,code TEXT,seen_at INTEGER)');sql.exec('DELETE FROM coop_members');if(realm==='normal')sql.exec('INSERT INTO coop_members VALUES(?,?,?)',A,'ABC234',1)}
  if(kind==='pvp'){sql.exec('CREATE TABLE IF NOT EXISTS pvp_rooms(code TEXT PRIMARY KEY)');sql.exec('DELETE FROM pvp_rooms');if(realm==='normal')sql.exec('INSERT INTO pvp_rooms VALUES(?)','XYZ234')}
  if(kind==='ranked'){sql.exec('CREATE TABLE IF NOT EXISTS matchmaking_state(id INTEGER PRIMARY KEY,data TEXT)');sql.exec('INSERT OR REPLACE INTO matchmaking_state VALUES(1,?)',JSON.stringify({matches:realm==='normal'?[{code:'DEF567',mode:'2v2',roster:[{accountId:A},{accountId:B}]}]:[]}))}
  if(kind==='war'){sql.exec('CREATE TABLE IF NOT EXISTS clan_wars(id TEXT PRIMARY KEY,data TEXT,created_at INTEGER)');sql.exec('DELETE FROM clan_wars');if(realm==='normal')sql.exec('INSERT INTO clan_wars VALUES(?,?,?)','event',JSON.stringify({realm:'normal',mode:'5v5',teams:[{clanId:'red',roster:[A]},{clanId:'blue',roster:[B]}],matches:[{code:'JKL678',a:'red',b:'blue'}]}),1)}
  return true;
 }
 query(sql,params){if(typeof sql!=='string'||!/^SELECT /i.test(sql)||/[;]|--|\/\*/.test(sql)||!Array.isArray(params))throw Error('test_query_rejected');const cursor=this.ctx.storage.sql.exec(sql,...params),columns=Array.from(cursor.columnNames),rows=cursor.toArray().map(r=>columns.map(c=>r[c]));return {columns,rows,meta:{rows_written:cursor.rowsWritten}}}
}
export class FixtureLobby extends FixtureRoom{}
export default {async fetch(request,env){if(env.ALLOW_FAKE_HISTORICAL_FIXTURE!=='yes')return new Response('Test disabled',{status:503});const url=new URL(request.url);if(url.pathname!==env.TEST_PATH)return new Response('Not found',{status:404});try{
 for(const q of ['CREATE TABLE IF NOT EXISTS players(id TEXT PRIMARY KEY)','CREATE TABLE IF NOT EXISTS privacy_account_holds(player_id TEXT PRIMARY KEY)','CREATE TABLE IF NOT EXISTS privacy_account_rooms(account_id TEXT,room_id TEXT)'])await env.CLANS_DB.prepare(q).run();
 await env.CLANS_DB.prepare('INSERT OR IGNORE INTO players VALUES(?)').bind(A).run();await env.CLANS_DB.prepare('INSERT OR IGNORE INTO privacy_account_holds VALUES(?)').bind(A).run();
 const phase=url.searchParams.get('phase'),known=knownPrivacyObjects({rooms:env.ROOMS,lobbies:env.LOBBIES}),warId=String(env.LOBBIES.idFromName('clan-war-normal'));
 const add=async(ns,name,kind,realm)=>{const binding=ns==='rooms'?env.ROOMS:env.LOBBIES;await binding.getByName(name).seed(kind,realm)};
 if(phase==='seed-normal'||phase==='seed-test'){
  const realm=phase==='seed-normal'?'normal':'test';
  await add('rooms',realm==='normal'?'shared-cemetery-v1':'shared-cemetery-test-v1','blank',realm);await add('rooms','global-chat-'+realm,'blank',realm);
  await add('lobbies','coop-directory-'+realm,'coop',realm);await add('lobbies','ranked-directory-'+realm,'ranked',realm);await add('lobbies','clan-war-'+realm,'war',realm);
  for(const mode of ['1v1','2v2','5v5','arena20'])await add('lobbies','pvp-directory-'+realm+(mode==='1v1'?'':'-'+mode),'pvp',mode==='1v1'&&realm==='normal'?'normal':'none');
  return Response.json({ok:true,phase});
 }
 if(phase==='seed-rooms'){
  for(const [name,kind] of [['coop-normal-ABC234','game-a'],['arena-1v1-normal-XYZ234','game-b'],['arena-2v2-normal-DEF567','game-a'],['arena-5v5-normal-JKL678','game-a']])await add('rooms',name,kind,'normal');
  return Response.json({ok:true,phase});
 }
 const coop=String(env.ROOMS.idFromName('coop-normal-ABC234')),other=String(env.ROOMS.idFromName('arena-1v1-normal-XYZ234')),rankedRoom=String(env.ROOMS.idFromName('arena-2v2-normal-DEF567')),warRoom=String(env.ROOMS.idFromName('arena-5v5-normal-JKL678'));
 const roomObjects=[...known.gameRooms,...known.globalChats].map(x=>x.objectId).concat([coop,other,rankedRoom,warRoom]),lobbyObjects=known.directories.map(x=>x.objectId);
 async function review(failWar){
  const call=async({method,path,query,body})=>{const ns=path.includes('/'+roomNs+'/')?'rooms':path.includes('/'+lobbyNs+'/')?'lobbies':null;assert(ns,'namespace');const binding=ns==='rooms'?env.ROOMS:env.LOBBIES,objects=ns==='rooms'?roomObjects:lobbyObjects;
   if(method==='GET'){const start=query.cursor?Number(query.cursor):0,page=objects.slice(start,start+4).map(id=>({id,hasStoredData:true}));return {success:true,result:page,result_info:{count:page.length,cursor:page.length?String(start+page.length):''}}}
   assert(method==='POST'&&body.queries.length===1,'read_request');const id=body.durable_object_id||String(binding.idFromName(body.durable_object_name));if(failWar&&id===warId)throw Error('simulated_unavailable');const {sql,params}=body.queries[0];const result=await binding.get(binding.idFromString(id)).query(sql,params);return {success:true,result:{results:[result]}};
  };
  const api=cloudflareRoomInventory({accountId:cfAccount,namespaces:{rooms:roomNs,lobbies:lobbyNs},request:call}),coopRead=cloudflareLegacyCoopDirectory({accountId:cfAccount,lobbyNamespaceId:lobbyNs,request:call});
  const pvp=createPvpDirectoryReader({rooms:env.ROOMS,lobbies:env.LOBBIES,queryObject:api.queryObject}),ranked=createRankedDirectoryReader({rooms:env.ROOMS,lobbies:env.LOBBIES,queryObject:api.queryObject}),war=createWarDirectoryReader({rooms:env.ROOMS,lobbies:env.LOBBIES,queryObject:api.queryObject});
  const discoverLegacy=id=>discoverLegacySources({accountId:id,discoverCoop:accountId=>discoverLegacyCoopRooms({accountId,readDirectory:coopRead,roomIdFromName:async name=>String(env.ROOMS.idFromName(name))}),discoverPvp:()=>discoverLegacyPvpCandidates({reader:pvp,pageSize:2}),discoverRanked:accountId=>discoverLegacyRankedRooms({accountId,reader:ranked}),discoverWar:accountId=>discoverLegacyWarCandidates({accountId,reader:war})});
  return reviewAccountData({db:env.CLANS_DB,accountId:A,pilotId:pilot,namespaces:['rooms','lobbies'],knownObjects:[...known.gameRooms,...known.globalChats,...known.directories],loadIndexedRooms:indexedAccountRooms,discoverLegacy,inventoryD1:inventoryD1Account,inventoryRooms,listObjects:api.listObjects,queryObject:api.queryObject});
 }
 if(phase==='review'){
  const r=await review(false);assert(r.held&&r.legacy.candidateRooms===4&&!r.legacy.ownershipVerified&&r.rooms.scanSucceeded&&!r.readyForDeletion&&!r.coverageVerified,'combined_summary:'+JSON.stringify({errors:r.errors,legacy:r.legacy,rooms:r.rooms?.errors}));
  for(const id of [coop,rankedRoom,warRoom])assert(r.rooms.locations.some(x=>x.objectId===id),'account_location');assert(!r.rooms.locations.some(x=>x.objectId===other),'other_not_attributed');assert(!JSON.stringify(r).includes('jugador ficticio'),'no_other_content');
  return Response.json({ok:true,actualD1AndDurableObjects:true,fourSources:true,paginatedInventory:true,otherNotAttributed:true,apiEnvelopeSimulated:true});
 }
 if(phase==='review-fail'){const bad=await review(true);assert(bad.errors.includes('legacy_incomplete')&&!bad.rooms.scanSucceeded&&!bad.readyForDeletion,'partial_error');return Response.json({ok:true,partialErrorReported:true,apiEnvelopeSimulated:true})}
 return new Response('Bad phase',{status:400});
 }catch(e){return Response.json({ok:false,error:String(e?.stack||e)},{status:500})}}};
