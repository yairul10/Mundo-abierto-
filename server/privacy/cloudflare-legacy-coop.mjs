// Internal read-only adapter. Namespaces must be supplied explicitly; this
// adapter never enumerates a production account by itself.
export function cloudflareLegacyCoopDirectory({accountId,lobbyNamespaceId,request}){
 if(!/^[a-f0-9]{32}$/i.test(accountId||'')||!/^[a-f0-9]{32}$/i.test(lobbyNamespaceId||'')||typeof request!=='function')throw Error('invalid_directory_config');
 return async function readDirectory(directory,playerId){
  if(!/^coop-directory-(normal|test)$/.test(directory||'')||!/^[a-f0-9-]{36}$/i.test(playerId||''))throw Error('invalid_directory_request');
  const response=await request({method:'POST',path:`/accounts/${accountId}/workers/durable_objects/namespaces/${lobbyNamespaceId}/query/v2`,body:{durable_object_name:directory,jurisdiction:'none',queries:[{sql:'SELECT code FROM coop_members WHERE account_id=? ORDER BY code',params:[playerId]}]}});
  const result=response?.result,rows=result?.results;
  if(response?.success!==true||result.error||!Array.isArray(rows)||rows.length!==1||rows[0].meta?.rows_written!==0||rows[0].columns?.length!==1||rows[0].columns[0]!=='code'||!Array.isArray(rows[0].rows)||rows[0].rows.some(r=>!Array.isArray(r)||r.length!==1||typeof r[0]!=='string'))throw Error('directory_query_failed');
  return rows[0].rows.map(r=>({code:r[0]}));
 };
}
