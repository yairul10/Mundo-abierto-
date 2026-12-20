import {syncShield} from './shield-system.js?v=364';
import {activeProfile,playProfile,checkpointProfile,profileMeta,setProfileMeta,profileKey} from './account-storage.js?v=344';
// Cosmos Legacy cloud-save client. Does not run until configured by the Android boot path.
// A server session is held in memory only. Do not persist OAuth codes or session tokens.
import {playGamesStatus,playGamesSignIn,getPlayGamesServerAuthCode} from './play-games-auth.js';
export const PERSISTENT_FIELDS=Object.freeze(['name','classId','level','xp','gold','loot','ownedShips','shipId','shipSpecializations','shipBaseStats','droneCount','explorerDrone','explorerRangeLevel','repairRobot','repairRobotLevel','upgrades','formations','droneFormation','boosters','autoTime','quests','pvpBossReceipts','giftCodeReceipts','ownedCosmetics','espectroSkin','pvpRespawnReceipts','pendingPvpDeath','pendingPvpTransfer','clanPurchases','maxHp','maxEnergy','attack','defense','speed']);
const SAVE_KEY='mundoAbierto.player';
function progressOf(save){const result={};for(const key of PERSISTENT_FIELDS)if(Object.hasOwn(save,key))result[key]=save[key];return result}
function localSave(){try{const data=JSON.parse(localStorage.getItem(SAVE_KEY)||'null');return data&&typeof data==='object'&&!Array.isArray(data)?data:null}catch{return null}}
export function createCloudSave({apiUrl,serverClientId,onConflict,onIdentity,manageProfiles=true}={}){
 if(!/^https:\/\//.test(apiUrl||''))throw Error('Cloud save requiere una URL HTTPS');
 let commerce=false,syncPromise=null;
 let token=null,revision=0,lastSent='',inFlight=false,active=false,pending=null,identity=null,owner=null,generation=0,expiresAt=0;
 const ordered=value=>Array.isArray(value)?value.map(ordered):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,ordered(value[key])])):value;
 const signature=progress=>JSON.stringify(ordered(progressOf(progress)));
 const guard=()=>{if(manageProfiles&&activeProfile(localStorage)!==owner){active=false;throw Object.assign(Error('La cuenta cambió. Reinicia para cargar su partida.'),{accountChanged:true})}};
 function ownPending(receipt,progress,remoteRevision){return !!receipt&&[receipt,...(Array.isArray(receipt.previous)?receipt.previous:[])].some(write=>write&&Number.isSafeInteger(write.revision)&&write.revision+1===remoteRevision&&write.signature===signature(progress))}
 function confirmed(progress){if(manageProfiles)setProfileMeta(localStorage,owner,{cloudBase:{revision,signature:signature(progress)},cloudConfirmedAt:Date.now(),cloudPending:null})}
 const endpoint=apiUrl.replace(/\/$/,'');
 async function request(path,options={}){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),12000);
  try{
   const response=await fetch(endpoint+path,{...options,signal:controller.signal,cache:'no-store',headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{}),...options.headers}});
   const data=await response.json();
   if(!response.ok)throw Object.assign(Error(data.error||'HTTP '+response.status),{status:response.status,data});
   return data;
  }finally{clearTimeout(timer)}
 }
 async function connect({interactive=true}={}){
  active=false;token=null;pending=null;const attempt=++generation;
  let status=await playGamesStatus();
  if(!status.available)return {status:'unavailable'};
  if(!status.authenticated){if(!interactive)return {status:'offline'};status=await playGamesSignIn()}
  const code=await getPlayGamesServerAuthCode(serverClientId);
  identity=await request('/v1/play-games/session',{method:'POST',body:JSON.stringify({code})});
  if(!identity.authenticated||typeof identity.sessionToken!=='string'||!identity.sessionToken)throw Error('Sesión de Google Play inválida');
  if(attempt!==generation)throw Error('Se reinició la conexión de cuenta');
  identity={...identity,nativeId:status.playerId||null};token=identity.sessionToken;expiresAt=Date.now()+(Number(identity.expiresIn)||3600)*1000;
  const remote=await request('/v1/play-games/save');
  if(attempt!==generation)throw Error('Se reinició la conexión de cuenta');
  if(remote.save)validateProgress(remote.save.progress);
  if(manageProfiles){if(typeof onIdentity!=='function')throw Error('Falta preparar la partida de esta cuenta');await onIdentity(identity,remote.save);owner=playProfile(identity.playerId);guard();checkpointProfile(localStorage,owner)}
  revision=remote.save?.revision??0;
  if(!Number.isSafeInteger(revision)||revision<0)throw Error('Revisión de nube inválida');
  if(remote.save){
   const local=localSave();
   const cloud=remote.save.progress;
   validateProgress(cloud);
   pending={cloud,identity};
   if(!local){active=false;return {status:'restore_required',cloud,identity}};
   const meta=manageProfiles?profileMeta(localStorage,owner):{},base=meta.cloudBase,ownWrite=ownPending(meta.cloudPending,cloud,revision);
   const different=signature(local)!==signature(cloud);
   if(different&&(base?.signature===signature(cloud)||base?.revision===revision||ownWrite)){lastSent=signature(cloud);confirmed(cloud);pending=null;active=true;return {status:'ready',identity,offlineChanges:true}}
   if(different){active=false;onConflict?.({local:progressOf(local),cloud,identity});return {status:'conflict',local:progressOf(local),cloud,identity}}
  }
  if(remote.save){lastSent=signature(remote.save.progress);confirmed(remote.save.progress)}else lastSent='';
  pending=null;active=true;
  return {status:'ready',identity};
 }
 function resolveConflict(choice){
  guard();if(!pending)throw Error('No hay una partida nube pendiente');
  if(!['cloud','local'].includes(choice))throw Error('Elección de partida inválida');
  if(choice==='cloud'){
   const raw=localStorage.getItem(SAVE_KEY);
   // Preserve an exact, verified safety copy before replacing local progress.
   if(raw!==null){
    const snapshot=JSON.stringify({schema:2,owner:manageProfiles?owner:null,playerId:identity?.playerId||null,createdAt:new Date().toISOString(),raw});
    if(manageProfiles){const key=profileKey(owner)+'.beforeCloudRestore';localStorage.setItem(key,snapshot);if(localStorage.getItem(key)!==snapshot)throw Error('No se pudo verificar el respaldo de esta cuenta');}
    localStorage.setItem('cosmosLegacy.beforeCloudRestore.v1',snapshot);
    if(localStorage.getItem('cosmosLegacy.beforeCloudRestore.v1')!==snapshot)throw Error('No se pudo verificar el respaldo local');
   }
   const progress=progressOf(pending.cloud);
   // Temporary world/boss state belongs to the device. Restore at the safe Aurora spawn.
   const restored={...progress,x:0,y:0,z:0,yaw:0,pitch:0,sector:'aurora',hp:progress.maxHp,energy:progress.maxEnergy};syncShield(restored,{fill:true});
   const serialized=JSON.stringify(restored);
   try{localStorage.setItem(SAVE_KEY,serialized);if(localStorage.getItem(SAVE_KEY)!==serialized)throw Error('No se pudo verificar la restauración')}
   catch(error){try{if(raw===null)localStorage.removeItem(SAVE_KEY);else localStorage.setItem(SAVE_KEY,raw)}catch{}throw error}
   lastSent=signature(progress);
  }else{
   if(!localSave())throw Error('No hay partida local para conservar');
   lastSent='';
  }
  if(manageProfiles){checkpointProfile(localStorage,owner);confirmed(pending.cloud)}
  pending=null;active=true;return {status:'ready'};
 }
 async function syncOnce(){
  if(!active||!token||inFlight)return {status:'paused'};
  inFlight=true;const attempt=generation;
  try{
   guard();
   if(manageProfiles){
    let native;try{native=await playGamesStatus()}catch{return {status:'offline'}}
    if(!native.authenticated)return {status:'offline'};
    if(identity.nativeId&&native.playerId!==identity.nativeId){active=false;throw Object.assign(Error('Cambió la cuenta de Play Games. Reinicia para abrir su partida.'),{accountChanged:true})}
    guard();checkpointProfile(localStorage,owner);
   }
   if(attempt!==generation)throw Error('Cambió la sesión durante el respaldo');
   const local=localSave();if(!local)return {status:'no_save'};
   const progress=progressOf(local),serialized=signature(progress);validateProgress(progress);
   if(serialized===lastSent)return {status:'unchanged'};
   // Persist the attempted write before sending it: a committed PUT may lose its
   // response during navigation. Only an exact payload + next revision can be rebased.
   if(manageProfiles){const old=profileMeta(localStorage,owner).cloudPending,previous=old?[{revision:old.revision,signature:old.signature},...(Array.isArray(old.previous)?old.previous:[])].filter(p=>p.revision===revision&&p.signature!==serialized).slice(0,3):[];setProfileMeta(localStorage,owner,{cloudPending:{revision,signature:serialized,previous}})}
   const result=await request('/v1/play-games/save',{method:'PUT',body:JSON.stringify({revision,progress})});
   if(result.revision!==revision+1)throw Error('Confirmación de nube inválida');
   if(attempt!==generation)throw Error('Cambió la sesión durante el respaldo');
   guard();revision=result.revision;lastSent=serialized;confirmed(progress);return {status:'stored',revision};
  }catch(e){
   if(e.status===409&&manageProfiles&&attempt===generation){
    try{guard();const receipt=profileMeta(localStorage,owner).cloudPending,remote=await request('/v1/play-games/save');guard();
     if(attempt===generation&&receipt&&remote.save&&ownPending(receipt,validateProgress(remote.save.progress),remote.save.revision)){revision=remote.save.revision;lastSent=signature(remote.save.progress);confirmed(remote.save.progress);active=true;return {status:'stored',revision,recovered:true}}
    }catch{} // A different cloud value still requires explicit conflict resolution.
   }
   if(e.status===409||e.status===401||e.accountChanged){active=false;onConflict?.({reason:e.message,status:e.status,accountChanged:!!e.accountChanged})}throw e}
  finally{inFlight=false}
 }
 async function sync(){if(commerce)return {status:'paused'};if(syncPromise)return {status:'paused'};syncPromise=syncOnce();try{return await syncPromise}finally{syncPromise=null}}
 async function prepareClanPayment({resume=false}={}){
  if(commerce)throw Error('Ya hay una operación de clan en curso.');commerce=true;
  try{if(syncPromise)await syncPromise;guard();if(!token)throw Error('Conecta tu cuenta de Google y su respaldo antes de crear el clan.');
   if(!resume){if(!active)throw Error('Resuelve el respaldo en Cuenta y guardado antes de crear el clan.');const result=await syncOnce();if(!['stored','unchanged'].includes(result.status))throw Error('No se pudo confirmar el respaldo. Inténtalo de nuevo.');}
   return {revision};
  }catch(error){commerce=false;throw error}
 }
 function finishClanPayment(result){guard();if(!commerce||result.currentRevision!==result.revision)throw Error('El clan se creó, pero la partida cambió en otro dispositivo. Reinicia y carga la nube antes de continuar.');revision=result.revision;lastSent='';active=true;pending=null;confirmed(localSave());commerce=false;}
 function releaseClanPayment(){commerce=false}
 async function requestDataDeletion(){guard();if(!active||!token)throw Error('Conecta primero tu cuenta de Google Play y su respaldo.');return request('/v1/privacy/deletion-request',{method:'POST',body:'{}'});}
 return {connect,sync,resolveConflict,prepareClanPayment,finishClanPayment,releaseClanPayment,requestDataDeletion,get identity(){return identity},get session(){return active?{...identity,expiresAt}:null},get connected(){return Boolean(token)},get active(){return active}};
}
export function validateProgress(progress){
 if(!progress||typeof progress!=='object'||Array.isArray(progress))throw Error('Copia nube inválida');
 for(const key of ['level','xp','gold','maxHp','maxEnergy','attack','defense','speed']){
  if(typeof progress[key]!=='number'||!Number.isFinite(progress[key])||progress[key]<0)throw Error('Copia nube incompleta: '+key);
 }
 if(!Number.isInteger(progress.level)||progress.level<1||progress.maxHp<=0||progress.maxEnergy<=0)throw Error('Estadísticas de nube inválidas');
 if(!progress.quests||typeof progress.quests!=='object'||Array.isArray(progress.quests))throw Error('Misiones de nube inválidas');
 return progress;
}



