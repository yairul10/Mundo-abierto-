import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createCloudSave} from '../js/cloud-save-client.js';
import {cloudSafetyCopy,restoreCloudSafetyCopy} from '../js/cloud-safety-copy.js';
import {WORKING_SAVE,ensureProfiles,activeProfile,playProfile,profileKey,checkpointProfile,switchProfile,setProfileMeta} from '../js/account-storage.js';
class Storage{map=new Map();getItem(k){return this.map.get(k)??null}setItem(k,v){this.map.set(k,String(v))}removeItem(k){this.map.delete(k)}}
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
