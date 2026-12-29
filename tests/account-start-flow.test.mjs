import test from 'node:test';import assert from 'node:assert/strict';
import {startAccount,startCloudSync} from '../js/account-start.js';
import {createCloudSave} from '../js/cloud-save-client.js';
import {WORKING_SAVE,ensureProfiles,checkpointProfile,activeProfile,playProfile,profileKey,switchProfile} from '../js/account-storage.js';
class Storage{map=new Map();get length(){return this.map.size}key(i){return [...this.map.keys()][i]??null}getItem(k){return this.map.get(k)??null}setItem(k,v){this.map.set(k,String(v))}removeItem(k){this.map.delete(k)}}
const progress=level=>({name:'Pilot',level,xp:level,gold:level,ownedShips:{aurora:true,azote:level>100},shipId:level>100?'azote':'aurora',loot:{},quests:{},maxHp:100,maxEnergy:100,attack:10,defense:5,speed:220});
let native,requests,puts,dialogs,remote;
function setup({pvp=false,online=true}={}){
 const storage=new Storage();globalThis.localStorage=storage;dialogs=[];const all=[];
 class Element{constructor(tag){this.tag=tag;this.children=[];this.style={};this.classList={add(){}};all.push(this)}append(...xs){for(const x of xs){this.children.push(x);x.parent=this}}appendChild(x){this.append(x)}insertBefore(x){this.append(x)}setAttribute(){}addEventListener(){}showModal(){dialogs.push(this)}close(){}remove(){dialogs=dialogs.filter(x=>x!==this)}get textContent(){return this.text||''}set textContent(v){this.text=v}}
 const ids=new Map(['accountActions','accountMessage','worldLoading','startGuest','startGoogle','characterPanel','saveBtn'].map(id=>{const e=new Element('div');e.id=id;return [id,e]}));globalThis.document={hidden:false,body:new Element('body'),getElementById:id=>all.find(x=>x.id===id)||null,createElement:tag=>new Element(tag)};document.getElementById('characterPanel').append(document.getElementById('saveBtn'));
 const events=new EventTarget();globalThis.window=events;window.MUNDO_PLAY_MODE={mode:'normal'};globalThis.addEventListener=events.addEventListener.bind(events);globalThis.location={search:pvp?'?pvp=1':'',href:'index.html',reload(){}};Object.defineProperty(globalThis,'navigator',{value:{onLine:online},configurable:true});
 native='a';requests=puts=0;remote=new Map([['a',{revision:1,progress:progress(71)}],['b',{revision:1,progress:progress(1)}]]);
 globalThis.Capacitor={Plugins:{CosmosPlayGames:{status:async()=>({authenticated:true,playerId:native,displayName:'Account '+native}),serverAuthCode:async()=>({code:'code-'+native})}}};
 globalThis.fetch=async(url,o={})=>{requests++;if(!navigator.onLine)throw Error('offline');if(url.endsWith('/session'))return Response.json({authenticated:true,playerId:native,displayName:'Account '+native,sessionToken:'token-'+native,expiresIn:86400,grants:[]});const id=o.headers.authorization.slice('Bearer token-'.length);if(o.method==='PUT'){puts++;const p=JSON.parse(o.body),revision=p.revision+1;remote.set(id,{revision,progress:p.progress});return Response.json({revision})}return Response.json({save:remote.get(id)||null})};return storage;
}
async function choose(label){for(let i=0;i<50;i++){const b=dialogs.at(-1)?.children.find(x=>x.tag==='button'&&x.textContent===label);if(b){b.onclick();return}await new Promise(r=>setTimeout(r,1))}throw Error('Missing dialog option '+label+'; dialogs: '+dialogs.map(d=>d.children.map(x=>x.textContent).join('|')).join(';'))}
test('Actual PvP boot binds only after confirmation, returns a cloud client, and uploads the chosen legacy progress',async()=>{
 setup({pvp:true});localStorage.setItem(WORKING_SAVE,JSON.stringify(progress(171)));const boot=startAccount({mode:'normal'});await choose('Vincular este progreso a esta cuenta');await choose('Conservar el progreso de este dispositivo');const client=await boot;assert(client.active);assert.equal(activeProfile(localStorage),playProfile('a'));assert.equal(JSON.parse(localStorage.getItem(WORKING_SAVE)).level,171);assert.equal(puts,0);const controller=await startCloudSync(client);try{assert.equal(remote.get('a').progress.level,171);assert.equal(remote.get('b').progress.level,1)}finally{controller.stop()}
});
test('A linked PvE account opens offline with its existing progress and reconnects on the online event',async()=>{
 setup();ensureProfiles(localStorage);switchProfile(localStorage,playProfile('a'));localStorage.setItem(WORKING_SAVE,JSON.stringify(progress(71)));const seed=createCloudSave({apiUrl:'https://fixture.invalid',serverClientId:'fixture.apps.googleusercontent.com',manageProfiles:true,onIdentity:async()=>{}});await seed.connect();
 localStorage.setItem(WORKING_SAVE,JSON.stringify(progress(171)));checkpointProfile(localStorage);localStorage.setItem('cosmosLegacy.accountChoice.v1','google');navigator.onLine=false;requests=0;const client=await startAccount({mode:'normal'});assert(client);assert.equal(requests,0);assert.equal(dialogs.length,0);assert.equal(JSON.parse(localStorage.getItem(WORKING_SAVE)).level,171);const controller=await startCloudSync(client);try{assert.equal(puts,0);navigator.onLine=true;window.dispatchEvent(new Event('online'));for(let i=0;i<50&&remote.get('a').progress.level!==171;i++)await new Promise(r=>setTimeout(r,1));assert.equal(remote.get('a').progress.level,171)}finally{controller.stop()}
});
test('Switching Google profiles at startup loads the other cloud save without inheriting local ships or modifying the first cloud',async()=>{
 setup();ensureProfiles(localStorage);switchProfile(localStorage,playProfile('a'));const raw=JSON.stringify(progress(171));localStorage.setItem(WORKING_SAVE,raw);checkpointProfile(localStorage);localStorage.setItem('cosmosLegacy.accountChoice.v1','google');native='b';const boot=startAccount({mode:'normal'});await choose('Restaurar la copia de la nube');const client=await boot;assert(client.active);assert.equal(activeProfile(localStorage),playProfile('b'));assert.equal(JSON.parse(localStorage.getItem(WORKING_SAVE)).level,1);assert.equal(JSON.parse(localStorage.getItem(WORKING_SAVE)).ownedShips.azote,false);assert.equal(localStorage.getItem(profileKey(playProfile('a'))),raw);assert.equal(remote.get('a').progress.level,71);assert.equal(puts,0);
});
test('Offline guest starts without Google or network and QA remains separate',async()=>{
 setup({online:false});localStorage.setItem('cosmosLegacy.accountChoice.v1','guest');localStorage.setItem(WORKING_SAVE,JSON.stringify(progress(171)));assert.equal(await startAccount({mode:'normal'}),null);assert(activeProfile(localStorage).startsWith('guest:'));assert.equal(requests,0);const owner=activeProfile(localStorage);assert.equal(await startAccount({mode:'test'}),null);assert.equal(activeProfile(localStorage),owner);
});

test('restoring a lower-level cloud copy requires a second explicit choice and can preserve the newer local save',async()=>{
 setup();ensureProfiles(localStorage);switchProfile(localStorage,playProfile('a'));localStorage.setItem(WORKING_SAVE,JSON.stringify(progress(180)));checkpointProfile(localStorage);localStorage.setItem('cosmosLegacy.accountChoice.v1','google');
 const boot=startAccount({mode:'normal'});await choose('Restaurar la copia de la nube');await choose('Conservar el progreso de este dispositivo');const client=await boot;assert.equal(client.active,true);assert.equal(JSON.parse(localStorage.getItem(WORKING_SAVE)).level,180);assert.equal(puts,0);assert.equal(localStorage.getItem('cosmosLegacy.beforeCloudRestore.v1'),null);
});

test('permite borrar solo una copia local inactiva después de elegirla y confirmarla',async()=>{
 setup();ensureProfiles(localStorage);const old=playProfile('old'),current=playProfile('new');
 switchProfile(localStorage,old,{meta:{displayName:'Piloto anterior'}});localStorage.setItem(WORKING_SAVE,JSON.stringify(progress(42)));checkpointProfile(localStorage);
 switchProfile(localStorage,current,{meta:{displayName:'Piloto actual'}});localStorage.setItem(WORKING_SAVE,JSON.stringify(progress(1)));checkpointProfile(localStorage);
 localStorage.setItem('cosmosLegacy.accountChoice.v1','guest');await startAccount({mode:'normal'});
 const run=()=>document.getElementById('accountSettingsBtn').onclick();
 let action=run();await choose('Eliminar una copia local inactiva');await choose('Piloto anterior · Nivel 42 · XP 42 · 42 créditos · ID play:old');await choose('Cancelar');await action;
 assert.notEqual(localStorage.getItem(profileKey(old)),null);
 action=run();await choose('Eliminar una copia local inactiva');await choose('Piloto anterior · Nivel 42 · XP 42 · 42 créditos · ID play:old');await choose('Eliminar copia local');await choose('Cerrar');await action;
 assert.equal(localStorage.getItem(profileKey(old)),null);assert.equal(activeProfile(localStorage),current);
 assert.equal(JSON.parse(localStorage.getItem(WORKING_SAVE)).level,1);assert.equal(JSON.parse(localStorage.getItem(profileKey(current))).level,1);assert.equal(puts,0);
});

