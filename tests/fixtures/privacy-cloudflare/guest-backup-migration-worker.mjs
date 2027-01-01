// Disposable D1 and fictional tokens only. Never bind to the live database.
import light from '../../../server/cloud-save/guest-light-backup-worker.mjs';
import legacy from '../../../server/cloud-save/guest-backup-worker.mjs';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002',tokens={a:'a'.repeat(64),b:'b'.repeat(64)};
const hash=async s=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),n=>n.toString(16).padStart(2,'0')).join('');
const assert=(condition,label)=>{if(!condition)throw Error('fixture_assertion:'+label)};
const paths=[{name:'light',worker:light,path:'/v1/light-backup-test',table:'player_light_backup_tests',body:level=>({kind:'cosmos-light-backup-test',schema:1,progress:{level}})},{name:'legacy',worker:legacy,path:'/v1/backup-test',table:'player_backup_tests',body:level=>({kind:'cosmos-local-backup-test',save:{level}})}];
const send=(p,env,token,level)=>p.worker.fetch(new Request('https://fixture.invalid'+p.path,{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify(p.body(level))}),env);
function raceDb(db,accountId){let inject=true;return {withSession(){const s=db.withSession('first-primary');return {prepare(q){return {bind(...args){const bound=s.prepare(q).bind(...args);return {async first(){if(inject&&q.startsWith('INSERT INTO "')){inject=false;await db.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').bind(accountId,Date.now()).run()}return bound.first()}}}}}}}}}
export default {async fetch(request,env){
 if(env.FIXTURE_ONLY!=='yes'||new URL(request.url).pathname!==env.TEST_PATH)return new Response('not found',{status:404});let stage='marker';
 try{
  const db=env.DB,mark=await db.prepare("SELECT value FROM privacy_fixture_marker WHERE name='scope'").first();assert(mark?.value==='fake-only','marker');
  stage='seed';await db.batch([db.prepare('INSERT INTO players(id,display_name) VALUES(?,?),(?,?)').bind(A,'A',B,'B'),db.prepare('INSERT INTO guest_credentials(token_hash,player_id) VALUES(?,?),(?,?)').bind(await hash(tokens.a),A,await hash(tokens.b),B)]);
  for(const p of paths){stage=p.name+':initial';assert((await send(p,{DB:db},tokens.a,1)).status===200,'a_initial');assert((await send(p,{DB:db},tokens.b,9)).status===200,'b_initial');
   const before=await db.prepare(`SELECT player_id,payload FROM ${p.table} ORDER BY player_id`).all();
   stage=p.name+':race';assert((await send(p,{DB:raceDb(db,A)},tokens.a,5)).status===401,'paused_write_denied');
   const after=await db.prepare(`SELECT player_id,payload FROM ${p.table} ORDER BY player_id`).all();assert(JSON.stringify(before.results)===JSON.stringify(after.results),'backups_unchanged');
   assert((await send(p,{DB:db},tokens.b,10)).status===200,'b_can_update');await db.prepare('DELETE FROM privacy_account_holds WHERE player_id=?').bind(A).run();
  }
  return Response.json({ok:true,realD1:true,lightAndLegacy:true,latePauseBlocked:true,otherPlayerPreserved:true,otherPlayerCanSave:true,productionReady:false});
 }catch(e){return Response.json({ok:false,stage,error:String(e?.stack||e)},{status:500})}
}};
