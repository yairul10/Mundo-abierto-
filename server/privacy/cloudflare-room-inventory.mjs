// Read-only adapter for Cloudflare's Durable Objects inventory API. The caller
// supplies an authenticated request function and an explicit namespace map;
// never expose this adapter as a public endpoint.
export function cloudflareRoomInventory({accountId,namespaces,request}){
 if(!/^[a-f0-9]{32}$/i.test(accountId||'')||!namespaces||typeof namespaces!=='object'||typeof request!=='function')throw Error('invalid_cloudflare_inventory_config');
 function base(name){
  if(!Object.hasOwn(namespaces,name)||!/^[a-f0-9]{32}$/i.test(namespaces[name]||''))throw Error('invalid_namespace');
  return `/accounts/${accountId}/workers/durable_objects/namespaces/${namespaces[name]}`;
 }
 return {
  async listObjects(name,cursor){
   if(cursor!==null&&typeof cursor!=='string')throw Error('invalid_cursor');
   const query={limit:100};if(cursor)query.cursor=cursor;
   const r=await request({method:'GET',path:base(name)+'/objects',query});
   if(r?.success!==true||!Array.isArray(r.result)||!r.result_info||typeof r.result_info.cursor!=='string'||r.result_info.count!==r.result.length)throw Error('invalid_list_response');
   if(r.result.length&&!r.result_info.cursor)throw Error('missing_cursor');
   return {objects:r.result,cursor:r.result_info.cursor||null};
  },
  async queryObject(name,objectId,sql,params){
   if(!/^[a-f0-9]{64}$/i.test(objectId||'')||typeof sql!=='string'||!/^SELECT /i.test(sql)||/[;]|--|\/\*/.test(sql)||!Array.isArray(params)||params.some(v=>typeof v!=='string'&&typeof v!=='number'&&v!==null))throw Error('invalid_read_query');
   const r=await request({method:'POST',path:base(name)+'/query/v2',body:{durable_object_id:objectId,queries:[{sql,params}]}});
   const results=r?.result?.results;if(r?.success!==true||r.result.error||!Array.isArray(results)||results.length!==1)throw Error('query_failed');
   const rowset=results[0],columns=rowset?.columns,rows=rowset?.rows;
   if(!Array.isArray(columns)||new Set(columns).size!==columns.length||columns.some(c=>typeof c!=='string'||!c)||!Array.isArray(rows)||rowset.meta?.rows_written!==0||rows.some(row=>!Array.isArray(row)||row.length!==columns.length))throw Error('invalid_query_response');
   return rows.map(row=>Object.fromEntries(columns.map((col,i)=>[col,row[i]])));
  }
 };
}
