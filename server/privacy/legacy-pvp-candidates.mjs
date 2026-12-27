import {pvpRoomName,PVP_MODES} from '../pvp/pvp-teams.mjs';

const codePattern=/^[A-HJ-NP-Z2-9]{6}$/,idPattern=/^[a-f0-9]{64}$/i;
const realms=['normal','test'],modes=Object.keys(PVP_MODES);

// Read-only source of PvP room candidates. A directory entry does not prove
// that an account ever participated in that room. This is not deletion.
// Ranked and clan-war matches and lost or incomplete directories need other
// sources. Never infer complete coverage from an empty or successful scan.
export function createPvpDirectoryReader({lobbies,rooms,queryObject}){
 if(typeof lobbies?.idFromName!=='function'||typeof rooms?.idFromName!=='function'||typeof queryObject!=='function')throw Error('invalid_pvp_directory_config');
 const dirs=[];
 for(const realm of realms)for(const mode of modes){
  const name='pvp-directory-'+realm+(mode==='1v1'?'':'-'+mode);
  const id=String(lobbies.idFromName(name));if(!idPattern.test(id))throw Error('invalid_directory_id');
  dirs.push({realm,mode,id});
 }
 if(new Set(dirs.map(d=>d.id)).size!==dirs.length)throw Error('duplicate_directory_id');
 const allowed=new Set(dirs.map(d=>d.id));
 return {directories:dirs,
  readPage:async(id,after,limit)=>{
   if(!allowed.has(id)||(after!==''&&!codePattern.test(after||''))||!Number.isSafeInteger(limit)||limit<1||limit>101)throw Error('invalid_pvp_directory_query');
   return queryObject('lobbies',id,'SELECT code FROM pvp_rooms WHERE code > ? ORDER BY code LIMIT ?',[after,limit]);
  },
  roomId:async(realm,mode,code)=>{
   if(!realms.includes(realm)||!modes.includes(mode)||!codePattern.test(code||''))throw Error('invalid_pvp_candidate');
   const id=String(rooms.idFromName(pvpRoomName(realm,code,mode)));if(!idPattern.test(id))throw Error('invalid_room_id');return id;
  }
 };
}

export async function discoverLegacyPvpCandidates({reader,pageSize=100,maxPagesPerDirectory=10}){
 if(!reader||!Array.isArray(reader.directories)||reader.directories.length!==realms.length*modes.length||typeof reader.readPage!=='function'||typeof reader.roomId!=='function'||!Number.isSafeInteger(pageSize)||pageSize<1||pageSize>100||!Number.isSafeInteger(maxPagesPerDirectory)||maxPagesPerDirectory<1||maxPagesPerDirectory>100)throw Error('invalid_pvp_discovery_input');
 const seenDirs=new Set(),directoryIds=new Set(),seenIds=new Set(),knownObjects=[],errors=[];
 for(const d of reader.directories){
  const key=d?.realm+'\0'+d?.mode;
  if(!realms.includes(d?.realm)||!modes.includes(d?.mode)||!idPattern.test(d?.id||'')||seenDirs.has(key)||directoryIds.has(d.id))throw Error('invalid_pvp_directories');
  seenDirs.add(key);directoryIds.add(d.id);let after='';
  for(let page=0;page<maxPagesPerDirectory;page++){
   let rows;
   try{
    rows=await reader.readPage(d.id,after,pageSize+1);
    if(!Array.isArray(rows)||rows.length>pageSize+1)throw Error('invalid_page');
    let previous=after;for(const row of rows){if(!codePattern.test(row?.code||'')||row.code<=previous)throw Error('invalid_page');previous=row.code}
   }catch{errors.push({realm:d.realm,mode:d.mode,stage:'directory'});break}
   const pageRows=rows.slice(0,pageSize);
   for(const {code} of pageRows){
    try{const id=await reader.roomId(d.realm,d.mode,code);if(!idPattern.test(id||''))throw Error('invalid_id');if(!seenIds.has(id)){seenIds.add(id);knownObjects.push({namespace:'rooms',objectId:id})}}
    catch{errors.push({realm:d.realm,mode:d.mode,stage:'resolve_room'})}
   }
   if(rows.length<=pageSize)break;
   after=pageRows.at(-1).code;
   if(page+1===maxPagesPerDirectory)errors.push({realm:d.realm,mode:d.mode,stage:'page_limit'});
  }
 }
 return {knownObjects,errors,coverageVerified:false,ownershipVerified:false};
}
