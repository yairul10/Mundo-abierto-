// Read-only inventory prototype. It must not be used as proof of complete
// deletion: historic schemas and unclassified tables require review.
const direct={
 boss_rewards:['player_id'],chat_messages:['author','name','text'],chat_reports:['reporter','reason'],
 chat_originals:['name','text'],chat_translations:['text'],
 chat_blocks:['owner','target'],chat_sanctions:['target','reason'],chat_audit:['actor','target'],
 global_chat_sessions:['id'],pvp_results:['winner','victim'],pvp_ranking:['player_id'],
 legacy_account_links:['legacy_id','account_player_id'],arena_points:['account_id'],war_presence:['account_id'],
 arena_receipts:['account_id'],coop_members:['account_id']
};
const jsonTables={shared_world:'data',matchmaking_state:'data',clan_mission_outbox:'event',clan_wars:'data'};
// These tables can contain content linked indirectly to another table. Any
// retained rows require review even if no direct identifier is found.
const related=new Set(['chat_originals','chat_translations','privacy_room_chat_manifest']);
const neutral=new Set(['chat_translation_budget','pvp_rooms','coop_rooms','sqlite_sequence']);
const objectPattern=/^[a-f0-9]{64}$/i;
const identityPattern=/^[a-f0-9-]{36}$/i,pilotPattern=/^[a-f0-9]{24}$/i;
export async function inventoryRooms({namespaces,accountId,pilotId,listObjects,queryObject,knownObjects=[],maxPagesPerNamespace=1000}){
 if(!Array.isArray(namespaces)||!namespaces.length||new Set(namespaces).size!==namespaces.length||
    !identityPattern.test(accountId||'')||!pilotPattern.test(pilotId||'')||typeof listObjects!=='function'||typeof queryObject!=='function'||!Array.isArray(knownObjects)||!Number.isSafeInteger(maxPagesPerNamespace)||maxPagesPerNamespace<1||maxPagesPerNamespace>10000||knownObjects.some(o=>!namespaces.includes(o?.namespace)||!objectPattern.test(o?.objectId||'')))throw Error('invalid_inventory_input');
 const report={locations:[],unclassified:[],related:[],errors:[],objectsChecked:0};
 const listed=new Set();
 for(const namespace of namespaces){
  let cursor=null,pages=0;const seenCursors=new Set(),seenObjects=new Set();
  for(;;){
   if(pages++>=maxPagesPerNamespace){report.errors.push({namespace,stage:'page_limit'});break}
   let page;try{page=await listObjects(namespace,cursor)}catch{report.errors.push({namespace,stage:'list'});break}
   if(!page||!Array.isArray(page.objects)){report.errors.push({namespace,stage:'invalid_page'});break}
   for(const obj of page.objects){
    const objectId=obj.id;if(!objectPattern.test(objectId||'')){report.errors.push({namespace,stage:'invalid_object'});continue}
    if(seenObjects.has(objectId)){report.errors.push({namespace,stage:'duplicate_object'});continue}seenObjects.add(objectId);listed.add(namespace+'\0'+objectId);
    // A room without persisted data may still have in-memory state or sockets.
    // The storage inventory cannot establish that it is safe to skip.
    if(obj.hasStoredData===false){report.errors.push({namespace,objectId,stage:'volatile_object_not_inspected'});continue}
    try{
     const schema=await queryObject(namespace,objectId,"SELECT name FROM sqlite_master WHERE type='table'",[]);
     if(!Array.isArray(schema))throw Error('invalid_schema');
     const names=schema.map(r=>r.name);if(names.some(n=>typeof n!=='string'))throw Error('invalid_schema');
     for(const name of names){
      // Cloudflare's hidden KV storage cannot be inspected using SQL. Do not
      // silently classify it as empty or neutral even if sqlite_master lists it.
      if(name.toLowerCase()==='__cf_kv'||name.toLowerCase()==='_cf_kv'){report.unclassified.push({namespace,objectId,table:name});continue}
      if(related.has(name)){
       const rows=await queryObject(namespace,objectId,`SELECT COUNT(*) AS n FROM "${name}"`,[]);
       if(!Array.isArray(rows)||rows.length!==1||!Number.isSafeInteger(rows[0]?.n)||rows[0].n<0)throw Error('invalid_count');
       if(rows[0].n)report.related.push({namespace,objectId,table:name,count:rows[0].n});
       if(!Object.hasOwn(direct,name))continue;
      }
      if(neutral.has(name)||name.startsWith('sqlite_')||name.startsWith('_cf_'))continue;
      let sql,params;
      if(Object.hasOwn(direct,name)){
       // Qualify columns: in some SQLite versions an unknown unqualified
       // quoted name is interpreted as a string literal, not an error.
       const cols=direct[name];sql=`SELECT COUNT(*) AS n FROM "${name}" WHERE `+cols.map(c=>`(instr(lower(CAST("${name}"."${c}" AS TEXT)),lower(?))>0 OR instr(lower(CAST("${name}"."${c}" AS TEXT)),lower(?))>0)`).join(' OR ');params=cols.flatMap(()=>[accountId,pilotId]);
      }else if(Object.hasOwn(jsonTables,name)){
       const col=jsonTables[name];
       const invalid=await queryObject(namespace,objectId,`SELECT COUNT(*) AS n FROM "${name}" WHERE NOT json_valid("${name}"."${col}")`,[]);
       if(!Array.isArray(invalid)||invalid.length!==1||!Number.isSafeInteger(invalid[0].n)||invalid[0].n<0)throw Error('invalid_count');
       if(invalid[0].n){report.errors.push({namespace,objectId,table:name,stage:'invalid_json'});continue}
       // Identifiers can be JSON property names as well as values: for example,
       // contribution and presence maps use the player ID as an object key.
       sql=`SELECT COUNT(*) AS n FROM "${name}" WHERE json_valid("${name}"."${col}") AND EXISTS (SELECT 1 FROM json_tree("${name}"."${col}") WHERE (type='text' AND (instr(lower(value),lower(?))>0 OR instr(lower(value),lower(?))>0)) OR (typeof(key)='text' AND (instr(lower(key),lower(?))>0 OR instr(lower(key),lower(?))>0)))`;params=[accountId,pilotId,accountId,pilotId];
      }else{report.unclassified.push({namespace,objectId,table:name});continue}
      const rows=await queryObject(namespace,objectId,sql,params);
      if(!Array.isArray(rows)||rows.length!==1||!Number.isSafeInteger(rows[0].n)||rows[0].n<0)throw Error('invalid_count');
      if(rows[0].n)report.locations.push({namespace,objectId,table:name,count:rows[0].n});
     }
     report.objectsChecked++;
    }catch{report.errors.push({namespace,objectId,stage:'query'})}
   }
   const next=page.cursor||null;if(next===null)break;
   if(typeof next!=='string'||seenCursors.has(next)){report.errors.push({namespace,stage:'pagination'});break}
   seenCursors.add(next);cursor=next;
  }
 }
 // An API page may omit known objects. Still inspect them directly, but never
 // report the enumeration as successful when this discrepancy is observed.
 const missing=[...new Map(knownObjects.filter(o=>!listed.has(o.namespace+'\0'+o.objectId)).map(o=>[o.namespace+'\0'+o.objectId,o])).values()];
 if(missing.length){
  for(const o of missing)report.errors.push({...o,stage:'known_object_not_listed'});
  const fallback=await inventoryRooms({namespaces:[...new Set(missing.map(o=>o.namespace))],accountId,pilotId,queryObject,
   listObjects:async namespace=>({objects:missing.filter(o=>o.namespace===namespace).map(o=>({id:o.objectId})),cursor:null})});
  for(const key of ['locations','unclassified','related','errors'])report[key].push(...fallback[key]);report.objectsChecked+=fallback.objectsChecked;
 }
 report.scanSucceeded=report.errors.length===0;report.coverageVerified=false;
 // Unknown tables and indirect references mean a successful scan is not proof
 // that every piece of personal data has been located.
 return report;
}

