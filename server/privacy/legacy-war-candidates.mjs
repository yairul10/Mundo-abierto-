import {pvpRoomName} from '../pvp/pvp-teams.mjs';
const accountPattern=/^[a-f0-9-]{36}$/i,codePattern=/^[A-HJ-NP-Z2-9]{6}$/,idPattern=/^[a-f0-9]{64}$/i;
const invalidEventQuery=`SELECT COUNT(*) AS n FROM clan_wars WHERE CASE WHEN json_valid(data) THEN CASE WHEN json_type(data,'$.teams')='array' AND json_type(data,'$.matches')='array' AND json_extract(data,'$.realm')=? AND json_extract(data,'$.mode') IN ('2v2','5v5') THEN 0 ELSE 1 END ELSE 1 END=1`;
const invalidTeamQuery=`SELECT COUNT(*) AS n FROM clan_wars w, json_each(w.data,'$.teams') t WHERE json_type(t.value,'$.roster') IS NOT 'array' OR json_type(t.value,'$.clanId') IS NOT 'text'`;
const invalidMatchQuery=`SELECT COUNT(*) AS n FROM clan_wars w, json_each(w.data,'$.matches') m WHERE (json_type(m.value,'$.allowed') IS NOT NULL AND json_type(m.value,'$.allowed') IS NOT 'array') OR json_type(m.value,'$.a') IS NOT 'text' OR json_type(m.value,'$.b') IS NOT 'text'`;
// Return only code and mode. Registered players can be absent from a match,
// so these are candidates and must not be represented as confirmed visits.
const matchQuery=`SELECT DISTINCT json_extract(m.value,'$.code') AS code, json_extract(w.data,'$.mode') AS mode FROM clan_wars w, json_each(w.data,'$.matches') m WHERE EXISTS (SELECT 1 FROM json_each(m.value,'$.allowed') a WHERE json_extract(a.value,'$.accountId')=?) OR EXISTS (SELECT 1 FROM json_each(w.data,'$.teams') t, json_each(t.value,'$.roster') p WHERE p.value=? AND json_extract(t.value,'$.clanId') IN (json_extract(m.value,'$.a'),json_extract(m.value,'$.b'))) ORDER BY code,mode LIMIT ?`;
export function createWarDirectoryReader({lobbies,rooms,queryObject}){
 if(typeof lobbies?.idFromName!=='function'||typeof rooms?.idFromName!=='function'||typeof queryObject!=='function')throw Error('invalid_war_directory_config');
 const directories=['normal','test'].map(realm=>({realm,id:String(lobbies.idFromName('clan-war-'+realm))}));
 if(directories.some(d=>!idPattern.test(d.id))||new Set(directories.map(d=>d.id)).size!==2)throw Error('invalid_war_directories');
 const allowed=new Map(directories.map(d=>[d.id,d.realm]));
 return {directories,
  readMatches:async(id,accountId,limit)=>{
   if(!allowed.has(id)||!accountPattern.test(accountId||'')||!Number.isSafeInteger(limit)||limit<1||limit>1001)throw Error('invalid_war_query');
   for(const [sql,params] of [[invalidEventQuery,[allowed.get(id)]],[invalidTeamQuery,[]],[invalidMatchQuery,[]]]){
    const rows=await queryObject('lobbies',id,sql,params);
    if(!Array.isArray(rows)||rows.length!==1||!Number.isSafeInteger(rows[0]?.n)||rows[0].n!==0)throw Error('invalid_war_state');
   }
   return queryObject('lobbies',id,matchQuery,[accountId,accountId,limit]);
  },
  roomId:async(realm,mode,code)=>{
   if(!['normal','test'].includes(realm)||!['2v2','5v5'].includes(mode)||!codePattern.test(code||''))throw Error('invalid_war_candidate');
   const id=String(rooms.idFromName(pvpRoomName(realm,code,mode)));if(!idPattern.test(id))throw Error('invalid_room_id');return id;
  }
 };
}
// Only the retained events can be searched. A closed event may have been
// purged or changed its room code; absence is not proof of complete coverage.
export async function discoverLegacyWarCandidates({accountId,reader,maxRowsPerDirectory=200}){
 if(!accountPattern.test(accountId||'')||!reader||!Array.isArray(reader.directories)||reader.directories.length!==2||typeof reader.readMatches!=='function'||typeof reader.roomId!=='function'||!Number.isSafeInteger(maxRowsPerDirectory)||maxRowsPerDirectory<1||maxRowsPerDirectory>1000)throw Error('invalid_war_discovery');
 const knownObjects=[],errors=[],seen=new Set(),realms=new Set(),ids=new Set();
 for(const d of reader.directories){
  if(!['normal','test'].includes(d?.realm)||!idPattern.test(d?.id||'')||realms.has(d.realm)||ids.has(d.id))throw Error('invalid_war_directories');realms.add(d.realm);ids.add(d.id);
  let rows;try{rows=await reader.readMatches(d.id,accountId,maxRowsPerDirectory+1);if(!Array.isArray(rows)||rows.length>maxRowsPerDirectory+1)throw Error('invalid_rows')}
  catch{errors.push({realm:d.realm,stage:'directory'});continue}
  if(rows.length>maxRowsPerDirectory)errors.push({realm:d.realm,stage:'row_limit'});
  for(const row of rows.slice(0,maxRowsPerDirectory)){
   if(!codePattern.test(row?.code||'')||!['2v2','5v5'].includes(row?.mode)){errors.push({realm:d.realm,stage:'invalid_match'});continue}
   try{const id=await reader.roomId(d.realm,row.mode,row.code);if(!idPattern.test(id||''))throw Error('invalid_id');if(!seen.has(id)){seen.add(id);knownObjects.push({namespace:'rooms',objectId:id})}}
   catch{errors.push({realm:d.realm,stage:'resolve_room'})}
  }
 }
 return {knownObjects,errors,coverageVerified:false,ownershipVerified:false};
}
