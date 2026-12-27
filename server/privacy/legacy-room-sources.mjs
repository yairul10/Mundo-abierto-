// Combine independent, partial read-only sources for account-review. PvP
// directory candidates are not claims that the account used those rooms.
export async function discoverLegacySources({accountId,discoverCoop,discoverPvp,discoverRanked=null,discoverWar=null}){
 if(!/^[a-f0-9-]{36}$/i.test(accountId||'')||typeof discoverCoop!=='function'||typeof discoverPvp!=='function'||(discoverRanked!==null&&typeof discoverRanked!=='function')||(discoverWar!==null&&typeof discoverWar!=='function'))throw Error('invalid_legacy_sources');
 const knownObjects=[],errors=[],seen=new Set();
 const sources=[['coop',discoverCoop],['pvp_candidates',discoverPvp]];if(discoverRanked)sources.push(['ranked',discoverRanked]);if(discoverWar)sources.push(['war_candidates',discoverWar]);
 for(const [source,load] of sources){
  let result;
  try{
   result=await load(accountId);
   if(!Array.isArray(result?.knownObjects)||!Array.isArray(result?.errors)||result.knownObjects.some(o=>o?.namespace!=='rooms'||!/^[a-f0-9]{64}$/i.test(o?.objectId||'')))throw Error('invalid_source');
  }catch{errors.push({source,stage:'source_unavailable'});continue}
  for(const obj of result.knownObjects)if(!seen.has(obj.objectId)){seen.add(obj.objectId);knownObjects.push(obj)}
  // Keep source errors but never include directory contents or account IDs.
  if(result.errors.length)errors.push({source,stage:'source_incomplete',count:result.errors.length});
 }
 return {knownObjects,errors,coverageVerified:false,ownershipVerified:false};
}
