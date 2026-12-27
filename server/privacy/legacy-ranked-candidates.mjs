import {PVP_MODES,pvpRoomName} from '../pvp/pvp-teams.mjs';
const accountPattern=/^[a-f0-9-]{36}$/i,codePattern=/^[A-HJ-NP-Z2-9]{6}$/,idPattern=/^[a-f0-9]{64}$/i;
// This query returns room codes and modes only when the roster contains the
// requested account. It does not return other players, messages or profiles.
const matchQuery=`SELECT DISTINCT json_extract(m.value,'$.code') AS code, json_extract(m.value,'$.mode') AS mode FROM matchmaking_state s, json_each(s.data,'$.matches') m, json_each(m.value,'$.roster') p WHERE s.id=1 AND json_extract(p.value,'$.accountId')=? ORDER BY code,mode LIMIT ?`;
const invalidStateQuery=`SELECT COUNT(*) AS n FROM matchmaking_state WHERE id=1 AND CASE WHEN json_valid(data) THEN CASE WHEN json_type(data,'$.matches')='array' THEN 0 ELSE 1 END ELSE 1 END=1`;
const invalidRosterQuery=`SELECT COUNT(*) AS n FROM matchmaking_state s, json_each(s.data,'$.matches') m WHERE s.id=1 AND json_type(m.value,'$.roster') IS NOT 'array'`;
export function createRankedDirectoryReader({lobbies,rooms,queryObject}){
 if(typeof lobbies?.idFromName!=='function'||typeof rooms?.idFromName!=='function'||typeof queryObject!=='function')throw Error('invalid_ranked_directory_config');
 const directories=['normal','test'].map(realm=>({realm,id:String(lobbies.idFromName('ranked-directory-'+realm))}));
 if(directories.some(d=>!idPattern.test(d.id))||new Set(directories.map(d=>d.id)).size!==2)throw Error('invalid_ranked_directories');
 const allowed=new Set(directories.map(d=>d.id));
 return {directories,
  readMatches:async(id,accountId,limit)=>{
   if(!allowed.has(id)||!accountPattern.test(accountId||'')||!Number.isSafeInteger(limit)||limit<1||limit>1001)throw Error('invalid_ranked_query');
   for(const sql of [invalidStateQuery,invalidRosterQuery]){
    const rows=await queryObject('lobbies',id,sql,[]);
    if(!Array.isArray(rows)||rows.length!==1||!Number.isSafeInteger(rows[0]?.n)||rows[0].n!==0)throw Error('invalid_ranked_state');
   }
   return queryObject('lobbies',id,matchQuery,[accountId,limit]);
  },
  roomId:async(realm,mode,code)=>{
   if(!['normal','test'].includes(realm)||!Object.hasOwn(PVP_MODES,mode)||!codePattern.test(code||''))throw Error('invalid_ranked_candidate');
   const id=String(rooms.idFromName(pvpRoomName(realm,code,mode)));if(!idPattern.test(id))throw Error('invalid_room_id');return id;
  }
 };
}
// Ranked matches may be removed after settlement; this is always partial.
export async function discoverLegacyRankedRooms({accountId,reader,maxRowsPerDirectory=200}){
 if(!accountPattern.test(accountId||'')||!reader||!Array.isArray(reader.directories)||reader.directories.length!==2||typeof reader.readMatches!=='function'||typeof reader.roomId!=='function'||!Number.isSafeInteger(maxRowsPerDirectory)||maxRowsPerDirectory<1||maxRowsPerDirectory>1000)throw Error('invalid_ranked_discovery');
 const knownObjects=[],errors=[],seen=new Set(),realms=new Set(),ids=new Set();
 for(const d of reader.directories){
  if(!['normal','test'].includes(d?.realm)||!idPattern.test(d?.id||'')||realms.has(d.realm)||ids.has(d.id))throw Error('invalid_ranked_directories');realms.add(d.realm);ids.add(d.id);
  let rows;try{rows=await reader.readMatches(d.id,accountId,maxRowsPerDirectory+1);if(!Array.isArray(rows)||rows.length>maxRowsPerDirectory+1)throw Error('invalid_rows')}
  catch{errors.push({realm:d.realm,stage:'directory'});continue}
  if(rows.length>maxRowsPerDirectory)errors.push({realm:d.realm,stage:'row_limit'});
  for(const row of rows.slice(0,maxRowsPerDirectory)){
   if(!codePattern.test(row?.code||'')||!Object.hasOwn(PVP_MODES,row?.mode||'')){errors.push({realm:d.realm,stage:'invalid_match'});continue}
   try{const id=await reader.roomId(d.realm,row.mode,row.code);if(!idPattern.test(id||''))throw Error('invalid_id');if(!seen.has(id)){seen.add(id);knownObjects.push({namespace:'rooms',objectId:id})}}
   catch{errors.push({realm:d.realm,stage:'resolve_room'})}
  }
 }
 return {knownObjects,errors,coverageVerified:false};
}
