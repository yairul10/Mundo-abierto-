import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../server/cloud-save/play-games-identity-worker.mjs';
const reviewer='00000000-0000-4000-8000-000000000001',player='00000000-0000-4000-8000-000000000002',ref='00000000-0000-4000-8000-000000000011',other='00000000-0000-4000-8000-000000000099',secret='fixture-only-secret';
async function tokenFor(id){const payload=Buffer.from(JSON.stringify({sub:id,exp:Math.floor(Date.now()/1000)+3600})).toString('base64url');const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);return payload+'.'+Buffer.from(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(payload))).toString('base64url')}
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(readFileSync(new URL('./fixtures/privacy-d1-schema-20261230.sql',import.meta.url),'utf8'));
 for(const name of ['0001-deletion-requests','0002-clan-removal','0003-account-holds','0004-account-rooms','0005-gift-retired-uses','0006-clan-chat-authors','0007-private-data-step','0008-web-google-flow','0009-clan-mission-aggregate','0010-clan-invitation-guard','0011-clan-invitation-preserve','0012-clan-shared-records'])sql.exec(readFileSync(new URL('../server/privacy/'+name+'.sql',import.meta.url),'utf8'));
 sql.prepare('INSERT INTO players(id,display_name) VALUES(?,?),(?,?)').run(reviewer,'Reviewer',player,'Player');
 sql.prepare("INSERT INTO privacy_deletion_requests VALUES(?,?,1,'pending')").run(player,ref);sql.prepare('INSERT INTO privacy_account_holds VALUES(?,1)').run(player);
 sql.prepare('INSERT INTO player_saves(player_id,revision,payload) VALUES(?,1,?)').run(player,'{"secret":"private fixture"}');
 let reads=0;const session={prepare(q){return {bind(...args){return {async first(){reads++;return sql.prepare(q).get(...args)||null},async all(){reads++;return {results:sql.prepare(q).all(...args)}}}},async all(){reads++;return {results:sql.prepare(q).all()}}}}};const DB={...session,withSession(){return session}};
 return {sql,env:{DB,GOOGLE_CLIENT_ID:'test',GOOGLE_CLIENT_SECRET:'test',SESSION_SIGNING_KEY:secret,PRIVACY_REVIEW_ENABLED:'true',PRIVACY_REVIEWER_IDS:reviewer},reads:()=>reads};
}
const call=(env,token,body={reference:ref},method='POST')=>worker.fetch(new Request('https://test.invalid/v1/privacy/review/preflight',{method,headers:{authorization:'Bearer '+token,'content-type':'application/json','x-player-id':reviewer},...(method==='POST'?{body:JSON.stringify(body)}:{})}),env);
test('consulta deshabilitada por defecto y cerrada a sesiones sin permiso',async()=>{
 const f=fixture();try{
  const admin=await tokenFor(reviewer),normal=await tokenFor(player);let before=f.reads();
  assert.equal((await call({...f.env,PRIVACY_REVIEW_ENABLED:undefined},admin)).status,404);assert.equal(f.reads(),before);
  assert.equal((await call(f.env,'invalid')).status,403);assert.equal((await call(f.env,normal)).status,403);
  assert.equal((await call({...f.env,PRIVACY_REVIEWER_IDS:''},admin)).status,403);
  f.sql.prepare('INSERT INTO privacy_account_holds VALUES(?,1)').run(reviewer);assert.equal((await call(f.env,admin)).status,403);
 }finally{f.sql.close()}
});
test('revisor autorizado ve solo bloqueos y no cambia datos ni obtiene el contenido',async()=>{
 const f=fixture();try{
  const before=f.sql.prepare('SELECT player_id,payload FROM player_saves').all();const response=await call(f.env,await tokenFor(reviewer));const data=await response.json();
  assert.equal(response.status,200);assert.equal(response.headers.get('cache-control'),'no-store');assert.equal(data.readyForDeletion,false);
  assert.ok(data.blockers.some(x=>x.code==='account_records_remaining'&&x.table==='player_saves'&&x.count===1));assert.ok(data.blockers.some(x=>x.code==='external_coverage_and_inflight_review_required'));
  assert.doesNotMatch(JSON.stringify(data),/private fixture|00000000-0000-4000-8000-/);assert.deepEqual(f.sql.prepare('SELECT player_id,payload FROM player_saves').all(),before);
 }finally{f.sql.close()}
});
test('rechaza métodos, datos ajenos, referencias no existentes y fallos de consulta',async()=>{
 const f=fixture();try{
  const token=await tokenFor(reviewer);assert.equal((await call(f.env,token,{},'GET')).status,405);
  assert.equal((await call(f.env,token,{reference:ref,playerId:player})).status,400);assert.equal((await call(f.env,token,{reference:'invalid'})).status,400);
  assert.equal((await call(f.env,token,{reference:other})).status,404);
  f.sql.exec('DROP TABLE privacy_deletion_requests');assert.equal((await call(f.env,token)).status,503);
 }finally{f.sql.close()}
});
