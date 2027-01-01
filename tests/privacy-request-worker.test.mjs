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
 const sql=new DatabaseSync(':memory:');sql.exec('CREATE TABLE players(id TEXT PRIMARY KEY,display_name TEXT)');sql.exec(readFileSync(new URL('../server/privacy/0001-deletion-requests.sql',import.meta.url),'utf8'));sql.exec(readFileSync(new URL('../server/privacy/0003-account-holds.sql',import.meta.url),'utf8'));sql.prepare('INSERT INTO players(id) VALUES(?)').run(player);
 const DB={prepare(q){return {bind(...args){return {async run(){return sql.prepare(q).run(...args)},async first(){return sql.prepare(q).get(...args)||null}}}}}};
 return {sql,env:{DB,GOOGLE_CLIENT_ID:'test',GOOGLE_CLIENT_SECRET:'test',SESSION_SIGNING_KEY:secret,PRIVACY_DELETION_REQUESTS_ENABLED:'true'}};
}
test('solicitudes desactivadas por defecto no escriben datos',async()=>{
 const {sql,env}=fixture(),url='https://test.invalid/v1/privacy/deletion-request';
 const call=()=>worker.fetch(new Request(url,{method:'POST',headers:{authorization:'Bearer '+token}}),env);
 const token=await tokenFor(player);
 for(const flag of [undefined,'false','TRUE']){
  env.PRIVACY_DELETION_REQUESTS_ENABLED=flag;
  const response=await call();assert.equal(response.status,503);assert.equal((await response.json()).error,'request_unavailable');
  assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM privacy_deletion_requests').get().n,0);
 }
 env.PRIVACY_DELETION_REQUESTS_ENABLED='true';assert.equal((await call()).status,200);
 assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM privacy_deletion_requests').get().n,1);
});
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
test('una cuenta en pausa o eliminada no puede reutilizar una sesión anterior',async()=>{
 const {sql,env}=fixture(),other='00000000-0000-4000-8000-000000000002';sql.prepare('INSERT INTO players(id) VALUES(?)').run(other);
 const one=await tokenFor(player),two=await tokenFor(other);
 const call=(token,path,method='GET')=>worker.fetch(new Request('https://test.invalid'+path,{method,headers:{authorization:'Bearer '+token}}),env);
 assert.equal((await call(one,'/v1/play-games/me')).status,200);
 sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(player,1);
 assert.equal((await call(one,'/v1/play-games/me')).status,401);
 assert.equal((await call(one,'/v1/play-games/save','PUT')).status,401);
 assert.equal((await call(one,'/v1/privacy/deletion-request','POST')).status,401);
 assert.equal((await call(two,'/v1/play-games/me')).status,200);
 sql.prepare('DELETE FROM players WHERE id=?').run(player);sql.prepare('DELETE FROM privacy_account_holds WHERE player_id=?').run(player);
 assert.equal((await call(one,'/v1/play-games/me')).status,401);
 assert.equal((await call(two,'/v1/play-games/me')).status,200);
});
test('un inicio de sesión nuevo tampoco reactiva una cuenta pausada',async()=>{
 const {sql,env}=fixture();sql.exec('CREATE TABLE player_identities(provider TEXT,provider_subject TEXT,player_id TEXT);CREATE TABLE account_ship_grants(player_id TEXT,ship_id TEXT)');
 sql.prepare('INSERT INTO player_identities VALUES(?,?,?)').run('google_play_games','fixture-subject',player);sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(player,1);
 const previous=globalThis.fetch;globalThis.fetch=async url=>String(url).includes('oauth2.googleapis.com')?Response.json({access_token:'fixture'}):Response.json({playerId:'fixture-subject',displayName:'Test'});
 try{const response=await worker.fetch(new Request('https://test.invalid/v1/play-games/session',{method:'POST',body:JSON.stringify({code:'test-code-fixture'})}),env);assert.equal(response.status,403);assert.equal((await response.json()).error,'account_unavailable');assert.equal(sql.prepare('SELECT COUNT(*) n FROM players').get().n,1)}finally{globalThis.fetch=previous}
});
test('una pausa durante el inicio de sesión impide actualizar el perfil',async()=>{
 const {sql,env}=fixture();sql.exec('CREATE TABLE player_identities(provider TEXT,provider_subject TEXT,player_id TEXT);CREATE TABLE account_ship_grants(player_id TEXT,ship_id TEXT)');sql.prepare('INSERT INTO player_identities VALUES(?,?,?)').run('google_play_games','fixture-subject',player);sql.prepare('UPDATE players SET display_name=? WHERE id=?').run('original',player);
 const base=env.DB;let injected=false;env.DB={prepare(q){const p=base.prepare(q);return {bind(...args){const s=p.bind(...args);if(q.startsWith('UPDATE players SET display_name='))return {async first(){if(!injected){sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(player,1);injected=true}return s.first()}};return s}}}};
 const previous=globalThis.fetch;globalThis.fetch=async url=>String(url).includes('oauth2.googleapis.com')?Response.json({access_token:'fixture'}):Response.json({playerId:'fixture-subject',displayName:'Nombre nuevo'});
 try{const response=await worker.fetch(new Request('https://test.invalid/v1/play-games/session',{method:'POST',body:JSON.stringify({code:'test-code-fixture'})}),env);assert.equal(response.status,403);assert.equal(sql.prepare('SELECT display_name FROM players WHERE id=?').get(player).display_name,'original')}finally{globalThis.fetch=previous}
});
test('una cuenta activa puede iniciar sesión y actualizar su perfil',async()=>{
 const {sql,env}=fixture();sql.exec('CREATE TABLE player_identities(provider TEXT,provider_subject TEXT,player_id TEXT);CREATE TABLE account_ship_grants(player_id TEXT,ship_id TEXT)');sql.prepare('INSERT INTO player_identities VALUES(?,?,?)').run('google_play_games','fixture-subject',player);
 env.DB={prepare(q){return {bind(...args){return {async first(){return sql.prepare(q).get(...args)||null},async all(){return {results:sql.prepare(q).all(...args)}},async run(){return sql.prepare(q).run(...args)}}}}}};
 const previous=globalThis.fetch;globalThis.fetch=async url=>String(url).includes('oauth2.googleapis.com')?Response.json({access_token:'fixture'}):Response.json({playerId:'fixture-subject',displayName:'Nombre activo'});
 try{const response=await worker.fetch(new Request('https://test.invalid/v1/play-games/session',{method:'POST',body:JSON.stringify({code:'test-code-fixture'})}),env);assert.equal(response.status,200);assert.equal(sql.prepare('SELECT display_name FROM players WHERE id=?').get(player).display_name,'Nombre activo');assert.equal((await response.json()).playerId,player)}finally{globalThis.fetch=previous}
});
test('documenta que un acceso posterior sin identidad crea otra cuenta',async()=>{
 const {sql,env}=fixture();sql.exec('CREATE TABLE player_identities(provider TEXT,provider_subject TEXT,player_id TEXT,PRIMARY KEY(provider,provider_subject));CREATE TABLE account_ship_grants(player_id TEXT,ship_id TEXT)');sql.prepare('INSERT INTO player_identities VALUES(?,?,?)').run('google_play_games','subject-sin-vinculo',player);sql.prepare('DELETE FROM player_identities WHERE player_id=?').run(player);sql.prepare('DELETE FROM players WHERE id=?').run(player);
 env.DB={prepare(q){return {bind(...args){return {async first(){return sql.prepare(q).get(...args)||null},async all(){return {results:sql.prepare(q).all(...args)}},async run(){return sql.prepare(q).run(...args)}}}}}};
 const previous=globalThis.fetch;globalThis.fetch=async url=>String(url).includes('oauth2.googleapis.com')?Response.json({access_token:'fixture'}):Response.json({playerId:'subject-sin-vinculo',displayName:'Cuenta nueva'});
 try{const response=await worker.fetch(new Request('https://test.invalid/v1/play-games/session',{method:'POST',body:JSON.stringify({code:'test-code-fixture'})}),env);const result=await response.json();assert.equal(response.status,200);assert.notEqual(result.playerId,player);assert.ok(sql.prepare('SELECT id FROM players WHERE id=?').get(result.playerId))}finally{globalThis.fetch=previous}
});
test('un guardado iniciado antes de la pausa no se escribe después de ella',async()=>{
 const {sql,env}=fixture();sql.exec('CREATE TABLE player_saves(player_id TEXT PRIMARY KEY REFERENCES players(id),save_version INTEGER,revision INTEGER,payload TEXT,updated_at TEXT)');
 let injected=false;
 env.DB={prepare(q){return {bind(...args){return {
  async first(){const result=sql.prepare(q).get(...args)||null;if(q.startsWith('SELECT payload,revision')&&!injected){sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(player,1);injected=true}return result},
  async run(){const result=sql.prepare(q).run(...args);return {meta:{changes:Number(result.changes)}}}
 }}}}};
 const res=await worker.fetch(new Request('https://test.invalid/v1/play-games/save',{method:'PUT',headers:{authorization:'Bearer '+await tokenFor(player),'content-type':'application/json'},body:JSON.stringify({revision:0,progress:{level:1}})}),env);
 assert.equal(res.status,409);assert.equal(sql.prepare('SELECT COUNT(*) AS n FROM player_saves').get().n,0);
});
test('una cuenta activa puede crear y actualizar su guardado en SQLite',async()=>{
 const {sql,env}=fixture();sql.exec('CREATE TABLE player_saves(player_id TEXT PRIMARY KEY REFERENCES players(id),save_version INTEGER,revision INTEGER,payload TEXT,updated_at TEXT)');
 env.DB={prepare(q){return {bind(...args){return {async first(){return sql.prepare(q).get(...args)||null},async run(){const result=sql.prepare(q).run(...args);return {meta:{changes:Number(result.changes)}}}}}}}};
 const token=await tokenFor(player),save=(revision,level)=>worker.fetch(new Request('https://test.invalid/v1/play-games/save',{method:'PUT',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({revision,progress:{level}})}),env);
 assert.equal((await save(0,1)).status,200);assert.equal((await save(1,2)).status,200);
 const stored=sql.prepare('SELECT revision,payload FROM player_saves WHERE player_id=?').get(player);assert.equal(stored.revision,2);assert.equal(JSON.parse(stored.payload).level,2);
 sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(player,1);assert.equal((await save(2,3)).status,401);assert.equal(sql.prepare('SELECT revision FROM player_saves WHERE player_id=?').get(player).revision,2);
});

