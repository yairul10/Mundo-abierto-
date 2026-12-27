// Internal, read-only preflight for test environments. It never performs or
// authorizes deletion; every source is partial and needs independent review.
export async function reviewAccountData({db,accountId,pilotId,loadIndexedRooms,discoverLegacy,inventoryD1,inventoryRooms,namespaces,listObjects,queryObject,knownObjects=[]}){
 if(!db||!/^[a-f0-9-]{36}$/i.test(accountId||'')||!/^[a-f0-9]{24}$/i.test(pilotId||'')||!Array.isArray(knownObjects)||![loadIndexedRooms,discoverLegacy,inventoryD1,inventoryRooms,listObjects,queryObject].every(x=>typeof x==='function'))throw Error('invalid_review_input');
 const report={held:null,d1:null,legacy:null,rooms:null,errors:[],coverageVerified:false,readyForDeletion:false};let indexed=[],legacy=[];
 try{report.held=!!await db.prepare('SELECT player_id FROM privacy_account_holds WHERE player_id=?').bind(accountId).first()}catch{report.errors.push('hold_unavailable')}
 try{indexed=await loadIndexedRooms(db,accountId);if(!Array.isArray(indexed))throw Error('bad_index')}catch{indexed=[];report.errors.push('index_unavailable')}
 try{const result=await discoverLegacy(accountId);if(!result||!Array.isArray(result.knownObjects)||!Array.isArray(result.errors))throw Error('bad_legacy');report.legacy={candidateRooms:result.knownObjects.length,errors:result.errors,ownershipVerified:false,coverageVerified:false};legacy=result.knownObjects;if(result.errors.length)report.errors.push('legacy_incomplete')}catch{report.errors.push('legacy_unavailable')}
 try{report.d1=await inventoryD1(db,accountId);if(!report.d1||report.d1.errors?.length||report.d1.unknown?.length||report.d1.missing?.length)report.errors.push('d1_incomplete')}catch{report.errors.push('d1_unavailable')}
 try{report.rooms=await inventoryRooms({namespaces,accountId,pilotId,listObjects,queryObject,knownObjects:[...indexed,...legacy,...knownObjects]});if(!report.rooms?.scanSucceeded)report.errors.push('rooms_incomplete')}catch{report.errors.push('rooms_unavailable')}
 return report;
}
