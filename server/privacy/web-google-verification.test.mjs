import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {verifyWebGoogleOwnership} from './web-google-verification.mjs';
import {createDeletionRequest} from './deletion-request.mjs';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const env={GOOGLE_CLIENT_ID:'client',GOOGLE_CLIENT_SECRET:'secret',PRIVACY_WEB_REDIRECT_URI:'https://example.com/privacy/callback'};
const verifier='v'.repeat(64);
function fixture(){
 const sql=new DatabaseSync(':memory:');
 sql.exec("CREATE TABLE players(id TEXT PRIMARY KEY);CREATE TABLE player_identities(provider TEXT,provider_subject TEXT,player_id TEXT);");
 for(const f of ['./0001-deletion-requests.sql','./0003-account-holds.sql'])sql.exec(readFileSync(new URL(f,import.meta.url),'utf8'));
 for(let n=1;n<=2;n++){
  sql.prepare('INSERT INTO players VALUES(?)').run(id(n));
  sql.prepare('INSERT INTO player_identities VALUES(?,?,?)').run('google_play_games','subject-'+n,id(n));
 }
 const db={prepare(q){return {bind(...a){return {async first(){return sql.prepare(q).get(...a)||null},async run(){return sql.prepare(q).run(...a)}}}}}};
 return {sql,db};
}
function provider(subject='subject-1'){
 const calls=[];const fetcher=async(url,options)=>{
  calls.push({url,options});
  if(url==='https://oauth2.googleapis.com/token')return new Response(JSON.stringify({access_token:'token-from-google'}),{status:200});
  if(url==='https://games.googleapis.com/games/v1/players/me')return new Response(JSON.stringify({playerId:subject}),{status:200});
  throw Error('unexpected_url');
 };
 return {calls,fetcher};
}
test('usa Google para identificar una cuenta vinculada y crea una solicitud solo para ella',async()=>{
 const {sql,db}=fixture(),{fetcher,calls}=provider();
 const proof=await verifyWebGoogleOwnership({db,code:'google-code',verifier,env,fetcher,accountId:id(2)});
 assert.deepEqual(proof,{playerId:id(1)});assert.equal(calls.length,2);
 assert.equal(calls[0].options.body.get('code_verifier'),verifier);assert.equal(calls[0].options.body.get('redirect_uri'),env.PRIVACY_WEB_REDIRECT_URI);
 assert.equal(calls[1].options.headers.Authorization,'Bearer token-from-google');
 const result=await createDeletionRequest(db,proof.playerId,{now:123,makeId:()=>id(10)});
 assert.equal(result.reference,id(10));assert.equal(sql.prepare('SELECT player_id FROM privacy_deletion_requests').get().player_id,id(1));
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM players').get().n,2);
});
test('no crea cuentas ni solicitudes si Google falla, la identidad no existe o está pausada',async()=>{
 const {sql,db}=fixture(),args={db,code:'google-code',verifier,env};
 await assert.rejects(verifyWebGoogleOwnership({...args,fetcher:provider('unknown-subject').fetcher}),/verification_unavailable/);
 await assert.rejects(verifyWebGoogleOwnership({...args,fetcher:async()=>new Response('',{status:401})}),/verification_unavailable/);
 sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(2),1);
 await assert.rejects(verifyWebGoogleOwnership({...args,fetcher:provider('subject-2').fetcher}),/verification_unavailable/);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM players').get().n,2);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM privacy_deletion_requests').get().n,0);
});
test('rechaza entradas inválidas y no expone errores que incluyan credenciales',async()=>{
 const {db}=fixture(),args={db,code:'google-code',verifier,env};
 await assert.rejects(verifyWebGoogleOwnership({...args,verifier:'short',fetcher:provider().fetcher}),/verification_unavailable/);
 await assert.rejects(verifyWebGoogleOwnership({...args,env:{...env,PRIVACY_WEB_REDIRECT_URI:'http://example.com'},fetcher:provider().fetcher}),/verification_unavailable/);
 await assert.rejects(verifyWebGoogleOwnership({...args,fetcher:async()=>{throw Error('secret google-code')}}),error=>error.message==='verification_unavailable');
});
