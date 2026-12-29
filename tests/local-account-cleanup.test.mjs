import {test} from 'node:test';import assert from 'node:assert/strict';
import {WORKING_SAVE,ensureProfiles,playProfile,profileKey,switchProfile,checkpointProfile} from '../js/account-storage.js';
import {cleanupInactivePlayProfile,inactivePlayProfiles} from '../js/local-account-cleanup.js';
class Storage{map=new Map();get length(){return this.map.size}key(i){return [...this.map.keys()][i]??null}getItem(k){return this.map.get(k)??null}setItem(k,v){this.map.set(k,String(v))}removeItem(k){this.map.delete(k)}}
function fixture(){const storage=new Storage();ensureProfiles(storage);const old=playProfile('old'),next=playProfile('new');switchProfile(storage,old,{meta:{kind:'play'}});storage.setItem(WORKING_SAVE,'old-data');checkpointProfile(storage);storage.setItem(profileKey(old)+'.beforeCloudRestore','old-backup');storage.setItem(profileKey(old)+'.beforeGuestImport.fixture','old-import');switchProfile(storage,next);storage.setItem(WORKING_SAVE,'new-data');checkpointProfile(storage);return {storage,old,next}}
test('retira solo las copias de la cuenta seleccionada y preserva el perfil activo',()=>{
 const {storage,old,next}=fixture();const shadow=profileKey(playProfile('old-extra'));storage.setItem(shadow,'other-account');storage.setItem('cosmosLegacy.beforeCloudRestore.v1',JSON.stringify({owner:old,raw:'old-data'}));
 const result=cleanupInactivePlayProfile(storage,old);assert.equal(result.removed,5);assert.equal(result.needsReview,false);assert.equal(storage.getItem(profileKey(old)),null);assert.equal(storage.getItem('cosmosLegacy.beforeCloudRestore.v1'),null);assert.equal(storage.getItem(shadow),'other-account');assert.equal(storage.getItem(WORKING_SAVE),'new-data');assert.equal(storage.getItem(profileKey(next)),'new-data');assert.equal(cleanupInactivePlayProfile(storage,old).removed,0);
});
test('rechaza la cuenta activa y deja las copias sin dueño para revisión',()=>{
 const {storage,old,next}=fixture();assert.throws(()=>cleanupInactivePlayProfile(storage,next),/Cambia primero/);storage.setItem('cosmosLegacy.beforeCloudRestore.v1',JSON.stringify({raw:'unknown'}));storage.setItem('cosmosLegacy.unassignedProgress.v2','unknown');
 const result=cleanupInactivePlayProfile(storage,old);assert.equal(result.needsReview,true);assert.equal(result.flags.unassignedBackup,true);assert.equal(result.flags.unassignedLegacy,true);assert.notEqual(storage.getItem('cosmosLegacy.beforeCloudRestore.v1'),null);
});
test('detecta almacenamiento que no eliminó los datos',()=>{
 const {storage,old}=fixture(),remove=storage.removeItem.bind(storage);storage.removeItem=key=>{if(key!==profileKey(old))remove(key)};assert.throws(()=>cleanupInactivePlayProfile(storage,old),/verificar/);assert.equal(storage.getItem(WORKING_SAVE),'new-data');
});
test('lista solo perfiles Play inactivos válidos y no incluye respaldos sin dueño',()=>{
 const {storage,old,next}=fixture();storage.setItem('cosmosLegacy.profile.v2.play:old-extra.beforeCloudRestore','backup');storage.setItem('cosmosLegacy.unassignedProgress.v2','unknown');
 assert.deepEqual(inactivePlayProfiles(storage).map(x=>x.owner),[old]);assert.notEqual(old,next);
});

