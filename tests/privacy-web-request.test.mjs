import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import worker from '../server/cloud-save/play-games-identity-worker.mjs';
const owner='00000000-0000-4000-8000-000000000001';
const base='https://identity.example';
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec("CREATE TABLE players(id TEXT PRIMARY KEY);CREATE TABLE player_identities(provider TEXT,provider_subject TEXT,player_id TEXT); INSERT INTO players VALUES('"+owner+"'); INSERT INTO player_identities VALUES('google_play_games','known-subject','"+owner+"');");
 for(const file of ['../server/privacy/0001-deletion-requests.sql','../server/privacy/0003-account-holds.sql','../server/privacy/0008-web-google-flow.sql'])sql.exec(readFileSync(new URL(file,import.meta.url),'utf8'));
 const db={prepare(q){return {bind(...a){return {async first(){return sql.prepare(q).get(...a)||null},async run(){return sql.prepare(q).run(...a)}}}}}};
 return {sql,env:{DB:db,GOOGLE_CLIENT_ID:'test-client',GOOGLE_CLIENT_SECRET:'test-secret',PRIVACY_WEB_REDIRECT_URI:base+'/v1/privacy/web/callback',PRIVACY_WEB_VERIFICATION_ENABLED:'true',PRIVACY_WEB_LIMITER:{async limit(){return {success:true}}}}};
}
const ip={'cf-connecting-ip':'203.0.113.1'};
test('flujo web exige origen, cookie y Google; registra solo la cuenta verificada',async()=>{
 const {sql,env}=fixture(),savedFetch=globalThis.fetch;
 globalThis.fetch=async url=>url==='https://oauth2.googleapis.com/token'?Response.json({access_token:'test-token'}):Response.json({playerId:'known-subject'});
 try{
  const wrong=await worker.fetch(new Request(base+'/v1/privacy/web/start',{method:'POST',headers:{origin:'https://untrusted.example'}}),env);
  assert.equal(wrong.status,400);assert.equal(sql.prepare('SELECT COUNT(*) n FROM privacy_web_google_flows').get().n,0);
  const start=await worker.fetch(new Request(base+'/v1/privacy/web/start',{method:'POST',headers:{...ip,origin:'https://yairul10.github.io'}}),env);
  assert.equal(start.status,303);const auth=new URL(start.headers.get('location'));assert.equal(auth.origin,'https://accounts.google.com');
  const cookie=start.headers.get('set-cookie');assert.match(cookie,/Secure; HttpOnly; SameSite=Lax/);
  const callback=base+'/v1/privacy/web/callback?state='+encodeURIComponent(auth.searchParams.get('state'))+'&code=test-code';
  const mismatch=await worker.fetch(new Request(callback,{headers:{...ip,cookie:'__Host-cosmos-privacy='+('A'.repeat(43))}}),env);assert.equal(mismatch.status,400);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM privacy_deletion_requests').get().n,0);
  const success=await worker.fetch(new Request(callback,{headers:{...ip,cookie:cookie.split(';')[0]}}),env);assert.equal(success.status,200);
  const text=await success.text();assert.match(text,/solicitud se registró/i);assert.match(text,/no se envía automáticamente/i);
  assert.doesNotMatch(text,/test-token|test-secret|known-subject|00000000-0000/);
  assert.match(success.headers.get('cache-control'),/no-store/);assert.equal(success.headers.get('referrer-policy'),'no-referrer');assert.match(success.headers.get('set-cookie'),/Max-Age=0/);
  assert.equal(sql.prepare('SELECT player_id FROM privacy_deletion_requests').get().player_id,owner);
  const replay=await worker.fetch(new Request(callback,{headers:{...ip,cookie:cookie.split(';')[0]}}),env);assert.equal(replay.status,400);
 }finally{globalThis.fetch=savedFetch}
});
test('está desactivado por defecto y rechaza configuraciones o callbacks inválidos',async()=>{
 const {sql,env}=fixture();
 assert.equal((await worker.fetch(new Request(base+'/v1/privacy/web/start',{method:'POST'}),{...env,PRIVACY_WEB_VERIFICATION_ENABLED:'false'})).status,503);
 assert.equal((await worker.fetch(new Request(base+'/v1/privacy/web/start',{method:'GET',headers:{origin:'https://yairul10.github.io'}}),env)).status,400);
 assert.equal((await worker.fetch(new Request(base+'/v1/privacy/web/start',{method:'POST',headers:{origin:'https://yairul10.github.io'}}),{...env,PRIVACY_WEB_REDIRECT_URI:'https://other.example/v1/privacy/web/callback'})).status,400);
 assert.equal((await worker.fetch(new Request(base+'/v1/privacy/web/callback?state=a&state=b&code=x'),env)).status,400);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM privacy_deletion_requests').get().n,0);
});
test('una cuenta Google no vinculada no crea usuarios ni solicitudes',async()=>{
 const {sql,env}=fixture(),savedFetch=globalThis.fetch;
 globalThis.fetch=async url=>url==='https://oauth2.googleapis.com/token'?Response.json({access_token:'test-token'}):Response.json({playerId:'unknown'});
 try{
  const start=await worker.fetch(new Request(base+'/v1/privacy/web/start',{method:'POST',headers:{...ip,origin:'https://yairul10.github.io'}}),env);
  const state=new URL(start.headers.get('location')).searchParams.get('state'),cookie=start.headers.get('set-cookie').split(';')[0];
  const response=await worker.fetch(new Request(base+'/v1/privacy/web/callback?state='+state+'&code=test-code',{headers:{...ip,cookie}}),env);
  assert.equal(response.status,400);assert.doesNotMatch(await response.text(),/unknown|test-token|test-secret/);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM players').get().n,1);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM privacy_deletion_requests').get().n,0);
 }finally{globalThis.fetch=savedFetch}
});
test('falla cerrado si no hay limitador y conserva el correo como alternativa',async()=>{
 const {sql,env}=fixture(),request=()=>new Request(base+'/v1/privacy/web/start',{method:'POST',headers:{...ip,origin:'https://yairul10.github.io'}});
 const unavailable=await worker.fetch(request(),{...env,PRIVACY_WEB_LIMITER:undefined});assert.equal(unavailable.status,503);assert.match(await unavailable.text(),/Yairulpk@gmail.com/);
 const limited=await worker.fetch(request(),{...env,PRIVACY_WEB_LIMITER:{async limit(){return {success:false}}}});assert.equal(limited.status,429);
 const missingIp=await worker.fetch(new Request(base+'/v1/privacy/web/start',{method:'POST',headers:{origin:'https://yairul10.github.io'}}),env);assert.equal(missingIp.status,503);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM privacy_web_google_flows').get().n,0);
});
test('un límite temporal en el regreso permite reintentar sin perder la solicitud',async()=>{
 const {sql,env}=fixture(),savedFetch=globalThis.fetch;let blockCallback=true;
 env.PRIVACY_WEB_LIMITER={async limit({key}){return {success:!(blockCallback&&key.startsWith('privacy-web:callback:'))}}};
 globalThis.fetch=async url=>url==='https://oauth2.googleapis.com/token'?Response.json({access_token:'test-token'}):Response.json({playerId:'known-subject'});
 try{
  const start=await worker.fetch(new Request(base+'/v1/privacy/web/start',{method:'POST',headers:{...ip,origin:'https://yairul10.github.io'}}),env);
  const state=new URL(start.headers.get('location')).searchParams.get('state'),cookie=start.headers.get('set-cookie').split(';')[0];
  const callback=()=>new Request(base+'/v1/privacy/web/callback?state='+state+'&code=test-code',{headers:{...ip,cookie}});
  const blocked=await worker.fetch(callback(),env);assert.equal(blocked.status,429);assert.equal(blocked.headers.get('set-cookie'),null);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM privacy_deletion_requests').get().n,0);
  blockCallback=false;assert.equal((await worker.fetch(callback(),env)).status,200);
  assert.equal(sql.prepare('SELECT COUNT(*) n FROM privacy_deletion_requests').get().n,1);
 }finally{globalThis.fetch=savedFetch}
});
