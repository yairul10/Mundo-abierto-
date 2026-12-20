import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../server/cloud-save/play-games-identity-worker.mjs';
const secret='fixture-only-secret',player='00000000-0000-4000-8000-000000000001';
async function tokenFor(id){
 const payload=Buffer.from(JSON.stringify({sub:id,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url');
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const signed=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(payload));return payload+'.'+Buffer.from(signed).toString('base64url');
}
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('../server/privacy/0001-deletion-requests.sql',import.meta.url),'utf8'));
 const DB={prepare(q){return {bind(...args){return {async run(){return sql.prepare(q).run(...args)},async first(){return sql.prepare(q).get(...args)||null}}}}}};
 return {sql,env:{DB,GOOGLE_CLIENT_ID:'test',GOOGLE_CLIENT_SECRET:'test',SESSION_SIGNING_KEY:secret}};
}
test('solo la sesión autenticada determina la cuenta que solicita',async()=>{
 const {sql,env}=fixture(),valid=await tokenFor(player),url='https://test.invalid/v1/privacy/deletion-request';
 const send=(token,body)=>worker.fetch(new Request(url,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(body)}),env);
 assert.equal((await send('invalid',{})).status,401);
 const response=await send(valid,{playerId:'00000000-0000-4000-8000-000000000099'});assert.equal(response.status,200);
 const result=await response.json();assert.match(result.reference,/^[a-f0-9-]{36}$/i);
 assert.equal(sql.prepare('SELECT player_id FROM privacy_deletion_requests WHERE request_id=?').get(result.reference).player_id,player);
 const retry=await send(valid,{});assert.equal((await retry.json()).reference,result.reference);
});
test('un error de almacenamiento no informa éxito',async()=>{
 const {env}=fixture();env.DB={prepare(){throw Error('unavailable')}};
 const response=await worker.fetch(new Request('https://test.invalid/v1/privacy/deletion-request',{method:'POST',headers:{authorization:'Bearer '+await tokenFor(player)}}),env);
 assert.equal(response.status,503);
});
