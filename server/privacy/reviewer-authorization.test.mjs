import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {authorizePrivacyReviewer} from './reviewer-authorization.mjs';
const A='abcdefab-cdef-4abc-8def-abcdefabcdef', B='12345678-1234-4234-8234-123456789abc';
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec('CREATE TABLE players(id TEXT PRIMARY KEY); CREATE TABLE privacy_account_holds(player_id TEXT PRIMARY KEY)');sql.prepare('INSERT INTO players VALUES(?),(?)').run(A,B);
 let firstPrimary=false;const session={prepare(q){return {bind(...args){return {async first(){return sql.prepare(q).get(...args)||null}}}}}};
 return {sql,db:{withSession(mode){firstPrimary=mode==='first-primary';return session}},usedPrimary:()=>firstPrimary};
}
const request=new Request('https://identity.invalid/internal', {headers:{'x-player-id':A}});
test('solo una sesión verificada en la lista específica y activa pasa',async()=>{
 const f=fixture();try{
  const env={DB:f.db,PRIVACY_REVIEWER_IDS:A.toUpperCase()};
  const accepted=await authorizePrivacyReviewer({request,env,verifySession:async()=>({playerId:A})});assert.deepEqual(accepted,{allowed:true,reviewerId:A});assert.equal(f.usedPrimary(),true);
  assert.equal((await authorizePrivacyReviewer({request,env,verifySession:async()=>({playerId:B})})).allowed,false);
  assert.equal((await authorizePrivacyReviewer({request,env,verifySession:async()=>null})).allowed,false);
  assert.equal((await authorizePrivacyReviewer({request,env,verifySession:async()=>({playerId:A,testGuest:true})})).allowed,false);
 }finally{f.sql.close()}
});
test('sin configuración válida no concede acceso aunque exista el permiso de códigos',async()=>{
 const f=fixture();try{
  const verifySession=async()=>({playerId:A});
  for(const config of [undefined,'','not-a-uuid',A+',']){
   const r=await authorizePrivacyReviewer({request,env:{DB:f.db,CHAT_ADMIN_IDS:A,PRIVACY_REVIEWER_IDS:config},verifySession});assert.equal(r.allowed,false);
  }
  assert.equal((await authorizePrivacyReviewer({request,env:{DB:f.db,PRIVACY_REVIEWER_IDS:A}})).allowed,false);
 }finally{f.sql.close()}
});
test('una cuenta pausada o eliminada y una base inaccesible no obtienen acceso',async()=>{
 const f=fixture();try{
  const env={DB:f.db,PRIVACY_REVIEWER_IDS:A},verifySession=async()=>({playerId:A});
  f.sql.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(A);assert.equal((await authorizePrivacyReviewer({request,env,verifySession})).allowed,false);
  f.sql.prepare('DELETE FROM privacy_account_holds WHERE player_id=?').run(A);f.sql.prepare('DELETE FROM players WHERE id=?').run(A);assert.equal((await authorizePrivacyReviewer({request,env,verifySession})).allowed,false);
  const failed=await authorizePrivacyReviewer({request,env:{...env,DB:{withSession(){throw Error('unavailable')}}},verifySession});assert.deepEqual(failed,{allowed:false,error:'service_unavailable',status:503});
 }finally{f.sql.close()}
});
