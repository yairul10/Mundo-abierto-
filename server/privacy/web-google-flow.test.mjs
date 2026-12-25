import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {startWebDeletionVerification,completeWebDeletionVerification} from './web-google-flow.mjs';
import {runWebFlowCleanup} from './clan-chat-cron.mjs';
const id='00000000-0000-4000-8000-000000000001';
const env={GOOGLE_CLIENT_ID:'client',GOOGLE_CLIENT_SECRET:'secret',PRIVACY_WEB_REDIRECT_URI:'https://example.com/privacy/callback'};
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec("CREATE TABLE players(id TEXT PRIMARY KEY);CREATE TABLE player_identities(provider TEXT,provider_subject TEXT,player_id TEXT); INSERT INTO players VALUES('"+id+"'); INSERT INTO player_identities VALUES('google_play_games','subject','"+id+"');");
 for(const f of ['./0001-deletion-requests.sql','./0003-account-holds.sql','./0008-web-google-flow.sql'])sql.exec(readFileSync(new URL(f,import.meta.url),'utf8'));
 const db={prepare(q){return {bind(...a){return {async first(){return sql.prepare(q).get(...a)||null},async run(){return sql.prepare(q).run(...a)}}}}}};
 return {sql,db};
}
const fakeGoogle=async url=>url==='https://oauth2.googleapis.com/token'?Response.json({access_token:'google-token'}):Response.json({playerId:'subject'});
test('vincula el navegador al intento, usa PKCE y permite una sola solicitud',async()=>{
 const {sql,db}=fixture(),start=await startWebDeletionVerification({db,env,now:1000}),url=new URL(start.authorizationUrl),state=url.searchParams.get('state');
 assert.equal(url.origin,'https://accounts.google.com');assert.equal(url.searchParams.get('code_challenge_method'),'S256');
 assert.equal(url.searchParams.get('scope'),'https://www.googleapis.com/auth/games_lite');
 const stored=sql.prepare('SELECT * FROM privacy_web_google_flows').get();
 assert.notEqual(stored.state_hash,state);assert.notEqual(stored.browser_hash,start.browserSecret);
 const expected=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(stored.verifier))).toString('base64url');
 assert.equal(url.searchParams.get('code_challenge'),expected);
 const args={db,env,state,browserSecret:start.browserSecret,code:'code',now:1001,fetcher:fakeGoogle};
 await assert.rejects(completeWebDeletionVerification({...args,browserSecret:'A'.repeat(43)}),/verification_unavailable/);
 const result=await completeWebDeletionVerification(args);assert.ok(result.reference);assert.equal(sql.prepare('SELECT player_id FROM privacy_deletion_requests').get().player_id,id);
 await assert.rejects(completeWebDeletionVerification(args),/verification_unavailable/);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM privacy_web_google_flows').get().n,0);
});
test('caducidad, fallos de Google y solicitudes simultáneas no generan verificaciones duplicadas',async()=>{
 const {sql,db}=fixture(),first=await startWebDeletionVerification({db,env,now:1000}),firstState=new URL(first.authorizationUrl).searchParams.get('state');
 await assert.rejects(completeWebDeletionVerification({db,env,state:firstState,browserSecret:first.browserSecret,code:'code',now:601000,fetcher:fakeGoogle}),/verification_unavailable/);
 const second=await startWebDeletionVerification({db,env,now:601000}),state=new URL(second.authorizationUrl).searchParams.get('state');
 const args={db,env,state,browserSecret:second.browserSecret,code:'code',now:601001,fetcher:fakeGoogle};
 const results=await Promise.allSettled([completeWebDeletionVerification(args),completeWebDeletionVerification(args)]);
 assert.deepEqual(results.map(x=>x.status).sort(),['fulfilled','rejected']);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM privacy_deletion_requests').get().n,1);
 const third=await startWebDeletionVerification({db,env,now:601002}),thirdState=new URL(third.authorizationUrl).searchParams.get('state');
 await assert.rejects(completeWebDeletionVerification({db,env,state:thirdState,browserSecret:third.browserSecret,code:'code',now:601003,fetcher:async()=>new Response('',{status:401})}),/verification_unavailable/);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM privacy_deletion_requests').get().n,1);
});
test('limpia por lotes intentos vencidos y conserva los que siguen activos',async()=>{
 const {sql,db}=fixture(),insert=sql.prepare('INSERT INTO privacy_web_google_flows VALUES(?,?,?,?)');
 for(let n=0;n<2501;n++)insert.run('old-'+n,'browser','verifier',1000);
 insert.run('active','browser','verifier',1001);
 assert.deepEqual(await runWebFlowCleanup(db,1000),{deleted:2500,backlogPossible:true});
 assert.deepEqual(await runWebFlowCleanup(db,1000),{deleted:1,backlogPossible:false});
 assert.ok(sql.prepare("SELECT 1 FROM privacy_web_google_flows WHERE state_hash='active'").get());
 assert.deepEqual(await runWebFlowCleanup(db,1001),{deleted:1,backlogPossible:false});
});
