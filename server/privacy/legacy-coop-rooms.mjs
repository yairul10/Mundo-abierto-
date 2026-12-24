const accountPattern=/^[a-f0-9-]{36}$/i,codePattern=/^[A-HJ-NP-Z2-9]{6}$/,idPattern=/^[a-f0-9]{64}$/i;
// Best-effort historical recovery from the existing coop directory. This is
// only one source: old PvP, missing/deleted directory entries and other
// namespaces must be reviewed separately. No results do not prove completeness.
export async function discoverLegacyCoopRooms({accountId,readDirectory,roomIdFromName}){
 if(!accountPattern.test(accountId||'')||typeof readDirectory!=='function'||typeof roomIdFromName!=='function')throw Error('invalid_legacy_input');
 const knownObjects=[],errors=[];const seen=new Set();
 for(const realm of ['normal','test']){
  let rows;try{rows=await readDirectory('coop-directory-'+realm,accountId);if(!Array.isArray(rows))throw Error('invalid_rows')}
  catch{errors.push({realm,stage:'directory'});continue}
  for(const row of rows){
   if(typeof row?.code!=='string'||!codePattern.test(row.code)){errors.push({realm,stage:'invalid_code'});continue}
   try{const id=await roomIdFromName('coop-'+realm+'-'+row.code);if(!idPattern.test(id||''))throw Error('invalid_id');if(!seen.has(id)){seen.add(id);knownObjects.push({namespace:'rooms',objectId:id})}}
   catch{errors.push({realm,stage:'resolve_room'})}
  }
 }
 return {knownObjects,errors,coverageVerified:false};
}
