import {activeProfile,profileKey,profileMeta} from './account-storage.js?v=344';

// Explicit device-only operation. The caller must have already verified the
// target and obtained the player's confirmation. It does not delete cloud
// data and must not be called as a consequence of merely creating a request.
export function cleanupInactivePlayProfile(storage,owner){
 if(typeof owner!=='string'||!owner.startsWith('play:'))throw Error('Cuenta local inválida');
 const base=profileKey(owner),active=activeProfile(storage);
 if(!active)throw Error('No se pudo identificar la partida activa');
 if(active===owner)throw Error('Cambia primero a otra partida para proteger la partida activa');
 const meta=profileMeta(storage,owner),globalKey='cosmosLegacy.beforeCloudRestore.v1',legacyKey='cosmosLegacy.unassignedProgress.v2';
 const flags={linkedGuest:!!meta.linkedGuest,unassignedBackup:false,unassignedLegacy:storage.getItem(legacyKey)!==null};
 let globalOwned=false;const globalRaw=storage.getItem(globalKey);
 if(globalRaw!==null){try{const backup=JSON.parse(globalRaw);if(!backup||typeof backup!=='object'||!backup.owner)flags.unassignedBackup=true;else globalOwned=backup.owner===owner}catch{flags.unassignedBackup=true}}
 const keys=[];for(let i=0;i<storage.length;i++){const key=storage.key(i);if(typeof key==='string'&&(key===base||key.startsWith(base+'.')))keys.push(key)}
 if(globalOwned)keys.push(globalKey);
 for(const key of keys){storage.removeItem(key);if(storage.getItem(key)!==null)throw Error('No se pudo verificar la eliminación local; reintenta');}
 return {removed:keys.length,needsReview:flags.linkedGuest||flags.unassignedBackup||flags.unassignedLegacy,flags};
}
