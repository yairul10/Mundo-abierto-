import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCloudSave} from '../js/cloud-save-client.js';
import {cloudSafetyCopy,restoreCloudSafetyCopy} from '../js/cloud-safety-copy.js';
import {WORKING_SAVE,ensureProfiles,activeProfile,playProfile,profileKey,checkpointProfile,switchProfile,setProfileMeta} from '../js/account-storage.js';
import {DatabaseSync} from 'node:sqlite';
import worker from '../server/cloud-save/play-games-identity-worker.mjs';
import {cleanupInactivePlayProfile} from '../js/local-account-cleanup.js';
class Storage{map=new Map();get length(){return this.map.size}key(i){return [...this.map.keys()][i]??null}getItem(k){return this.map.get(k)??null}setItem(k,v){this.map.set(k,String(v))}removeItem(k){this.map.delete(k)}}
const oldId='00000000-0000-4000-8000-000000000001',newId='00000000-0000-4000-8000-000000000002';
const save=level=>({name:'Piloto',level,xp:0,gold:100,quests:{},maxHp:100,maxEnergy:100,attack:10,defense:5,speed:220});
test('una cuenta nueva con el mismo Google no sube automáticamente la partida de la cuenta anterior',async()=>{
 const previous={localStorage:globalThis.localStorage,fetch:globalThis.fetch,Capacitor:globalThis.Capacitor},storage=new Storage(),writes=[];
 globalThis.localStorage=storage;globalThis.Capacitor={Plugins:{CosmosPlayGames:{status:async()=>({authenticated:true,playerId:'google-fixture'}),serverAuthCode:async()=>({code:'fixture'})}}};
 globalThis.fetch=async(url,options={})=>{if(url.endsWith('/session'))return Response.json({authenticated:true,sessionToken:'fixture-token',playerId:newId,displayName:'Piloto'});if(options.method==='PUT'){writes.push(JSON.parse(options.body));return Response.json({stored:true,revision:1})}return Response.json({save:null})};
 try{
  ensureProfiles(storage);const old=playProfile(oldId);switchProfile(storage,old,{meta:{kind:'play',playerId:oldId,nativeId:'google-fixture'}});const oldRaw=JSON.stringify(save(42));storage.setItem(WORKING_SAVE,oldRaw);checkpointProfile(storage,old);
  storage.setItem(profileKey(old)+'.beforeCloudRestore',JSON.stringify({owner:old,raw:oldRaw}));
  const client=createCloudSave({apiUrl:'https://example.test',serverClientId:'fixture.apps.googleusercontent.com',onIdentity:async identity=>{const target=playProfile(identity.playerId);if(activeProfile(storage)!==target)switchProfile(storage,target,{meta:{kind:'play',playerId:identity.playerId,nativeId:identity.nativeId}});setProfileMeta(storage,target,{nativeId:identity.nativeId})}});
  assert.equal((await client.connect()).status,'ready');assert.equal(activeProfile(storage),playProfile(newId));assert.equal(storage.getItem(WORKING_SAVE),null);assert.equal((await client.sync()).status,'no_save');assert.equal(writes.length,0);assert.equal(cloudSafetyCopy(storage,playProfile(newId)),null);
  assert.equal(storage.getItem(profileKey(old)),oldRaw);storage.setItem(WORKING_SAVE,JSON.stringify(save(1)));assert.equal((await client.sync()).status,'stored');assert.equal(writes[0].progress.level,1);assert.equal(storage.getItem(profileKey(old)),oldRaw);
 }finally{globalThis.localStorage=previous.localStorage;globalThis.fetch=previous.fetch;globalThis.Capacitor=previous.Capacitor}
});
test('una copia antigua sin dueño no se recupera sin confirmación',()=>{
 const storage=new Storage();ensureProfiles(storage);const owner=playProfile(newId);switchProfile(storage,owner);const raw=JSON.stringify(save(42));storage.setItem('cosmosLegacy.beforeCloudRestore.v1',JSON.stringify({raw}));
 const backup=cloudSafetyCopy(storage,owner);assert.equal(backup.unassigned,true);assert.throws(()=>restoreCloudSafetyCopy(storage,owner),/Confirma/);assert.equal(storage.getItem(WORKING_SAVE),null);
});

test('cliente y servidor: tras una eliminación simulada la partida anterior no se sincroniza sola',async()=>{
 const previous={localStorage:globalThis.localStorage,fetch:globalThis.fetch,Capacitor:globalThis.Capacitor};
 const storage=new Storage(),sql=new DatabaseSync(':memory:'),other=newId;let oldToken=null;
 sql.exec(`CREATE TABLE players(id TEXT PRIMARY KEY,display_name TEXT);
 CREATE TABLE player_identities(provider TEXT,provider_subject TEXT,player_id TEXT,PRIMARY KEY(provider,provider_subject));
 CREATE TABLE privacy_account_holds(player_id TEXT PRIMARY KEY,created_at INTEGER);
 CREATE TABLE account_ship_grants(player_id TEXT,ship_id TEXT);
 CREATE TABLE player_saves(player_id TEXT PRIMARY KEY,save_version INTEGER,revision INTEGER,payload TEXT,updated_at TEXT);`);
 sql.prepare('INSERT INTO players VALUES(?,?),(?,?)').run(oldId,'A',other,'B');
 sql.prepare('INSERT INTO player_identities VALUES(?,?,?)').run('google_play_games','google-fixture',oldId);
 const oldRaw=JSON.stringify(save(42)),otherRaw=JSON.stringify(save(77));
 sql.prepare("INSERT INTO player_saves VALUES(?,1,1,?,'test'),(?,1,1,?,'test')").run(oldId,oldRaw,other,otherRaw);
 const DB={prepare(q){return {bind(...args){return {async first(){return sql.prepare(q).get(...args)||null},async all(){return {results:sql.prepare(q).all(...args)}},async run(){const result=sql.prepare(q).run(...args);return {meta:{changes:Number(result.changes)}}}}}}}};
 const env={DB,GOOGLE_CLIENT_ID:'fixture',GOOGLE_CLIENT_SECRET:'fixture',SESSION_SIGNING_KEY:'fixture-only-secret'};
 globalThis.localStorage=storage;globalThis.Capacitor={Plugins:{CosmosPlayGames:{status:async()=>({authenticated:true,playerId:'google-fixture'}),serverAuthCode:async()=>({code:'fixture-code'})}}};
 globalThis.fetch=async(url,options={})=>{
  const address=String(url);if(address==='https://oauth2.googleapis.com/token')return Response.json({access_token:'fixture-token'});
  if(address==='https://games.googleapis.com/games/v1/players/me')return Response.json({playerId:'google-fixture',displayName:'Piloto'});
  if(address.startsWith('https://example.test/')){if(!oldToken&&options.headers?.authorization)oldToken=options.headers.authorization;return worker.fetch(new Request(address,options),env)}
  throw Error('unexpected_fixture_request');
 };
 const onIdentity=async identity=>{const target=playProfile(identity.playerId);if(activeProfile(storage)!==target)switchProfile(storage,target,{meta:{kind:'play',playerId:identity.playerId,nativeId:identity.nativeId}});setProfileMeta(storage,target,{nativeId:identity.nativeId})};
 const client=()=>createCloudSave({apiUrl:'https://example.test',serverClientId:'fixture.apps.googleusercontent.com',onIdentity});
 try{
  ensureProfiles(storage);const old=playProfile(oldId);switchProfile(storage,old,{meta:{kind:'play',playerId:oldId,nativeId:'google-fixture'}});
  storage.setItem(WORKING_SAVE,oldRaw);checkpointProfile(storage,old);
  const oldClient=client();assert.equal((await oldClient.connect()).status,'ready');assert.ok(oldToken);
  sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(oldId,1);
  storage.setItem(WORKING_SAVE,JSON.stringify(save(43)));await assert.rejects(oldClient.sync(),e=>e.status===401);
  assert.equal(sql.prepare('SELECT payload FROM player_saves WHERE player_id=?').get(oldId).payload,oldRaw);
  // Modela el resultado de una eliminación; no implementa ni valida el borrado integral.
  sql.prepare('DELETE FROM player_saves WHERE player_id=?').run(oldId);sql.prepare('DELETE FROM player_identities WHERE player_id=?').run(oldId);
  sql.prepare('DELETE FROM privacy_account_holds WHERE player_id=?').run(oldId);sql.prepare('DELETE FROM players WHERE id=?').run(oldId);
  const newClient=client();assert.equal((await newClient.connect()).status,'ready');const replacement=newClient.identity.playerId;
  assert.notEqual(replacement,oldId);assert.notEqual(replacement,other);assert.equal(activeProfile(storage),playProfile(replacement));
  assert.equal(storage.getItem(WORKING_SAVE),null);assert.equal((await newClient.sync()).status,'no_save');
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM player_saves WHERE player_id=?').get(replacement).n,0);
  assert.equal((await worker.fetch(new Request('https://example.test/v1/play-games/me',{headers:{authorization:oldToken}}),env)).status,401);
  const staleSave=await worker.fetch(new Request('https://example.test/v1/play-games/save',{method:'PUT',headers:{authorization:oldToken,'content-type':'application/json'},body:JSON.stringify({revision:1,progress:save(43)})}),env);
  assert.equal(staleSave.status,401);assert.equal(sql.prepare('SELECT COUNT(*) n FROM player_saves WHERE player_id=?').get(oldId).n,0);
  storage.setItem(WORKING_SAVE,JSON.stringify(save(1)));assert.equal((await newClient.sync()).status,'stored');
  assert.equal(JSON.parse(sql.prepare('SELECT payload FROM player_saves WHERE player_id=?').get(replacement).payload).level,1);
  assert.equal(sql.prepare('SELECT payload FROM player_saves WHERE player_id=?').get(other).payload,otherRaw);
  assert.equal(JSON.parse(storage.getItem(profileKey(old))).level,43);
  storage.setItem(profileKey(old)+'.beforeCloudRestore',JSON.stringify({owner:old,raw:oldRaw}));
  storage.setItem('cosmosLegacy.beforeCloudRestore.v1',JSON.stringify({owner:old,raw:oldRaw}));
  storage.setItem(profileKey(playProfile(other)),otherRaw);
  const localResult=cleanupInactivePlayProfile(storage,old);assert.equal(localResult.needsReview,false);
  assert.equal(storage.getItem(profileKey(old)),null);assert.equal(storage.getItem(profileKey(old)+'.beforeCloudRestore'),null);
  assert.equal(storage.getItem('cosmosLegacy.beforeCloudRestore.v1'),null);assert.equal(storage.getItem(profileKey(playProfile(other))),otherRaw);
  ensureProfiles(storage);assert.equal(activeProfile(storage),playProfile(replacement));assert.equal(JSON.parse(storage.getItem(WORKING_SAVE)).level,1);
  assert.equal((await newClient.sync()).status,'unchanged');assert.equal(storage.getItem(profileKey(old)),null);
 }finally{globalThis.localStorage=previous.localStorage;globalThis.fetch=previous.fetch;globalThis.Capacitor=previous.Capacitor;sql.close()}
});


