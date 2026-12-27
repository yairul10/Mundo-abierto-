// TEST ONLY: bind exclusively to a disposable fake D1 database and isolated Durable Object namespace.
// Never deploy this fixture with production bindings or data. Remove test resources after use.
import {SharedWorld} from '../../../server/pvp/shared-world.mjs';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002';
const assert=(v,name)=>{if(!v)throw Error('assertion_failed:'+name)};
const body=id=>({accountId:id,realm:'normal',shipId:'aurora',clientVersion:5,name:id===A?'Uno':'Dos'});
export class GameRoom extends SharedWorld{
 constructor(ctx,env){super(ctx,env);this.testBoot=crypto.randomUUID()}
 async testEnter(b){try{return await super.enter(b)}catch(e){return {failure:String(e?.stack||e)}}}
 async testRevoke(id){try{return {ok:true,result:await super.revokeHeldAccount(id)}}catch(e){return {ok:false,error:String(e?.message||e)}}}
 failWrites(){this.ctx.storage.sql.exec("CREATE TRIGGER test_write_failure BEFORE UPDATE ON shared_world BEGIN SELECT RAISE(ABORT,'test_checkpoint_failure'); END");return true}
 resumeWrites(){this.ctx.storage.sql.exec('DROP TRIGGER IF EXISTS test_write_failure');return true}
 inspect(){const stored=JSON.parse(this.ctx.storage.sql.exec('SELECT data FROM shared_world WHERE id=1').one().data);const live=this.worldLoad();const view=s=>s.players.map(p=>({accountId:p.accountId,hasToken:!!p.token}));return {boot:this.testBoot,stored:view(stored),live:view(live)}}
}
export default {async fetch(req,env){
 const url=new URL(req.url);if(url.pathname!==env.TEST_PATH)return new Response('Not found',{status:404});
 try{
  const db=env.CLANS_DB;
  if(url.searchParams.get('phase')==='prepare'){
   for(const q of ['CREATE TABLE IF NOT EXISTS players(id TEXT PRIMARY KEY)','CREATE TABLE IF NOT EXISTS privacy_account_holds(player_id TEXT PRIMARY KEY)','CREATE TABLE IF NOT EXISTS privacy_account_rooms(account_id TEXT NOT NULL,room_id TEXT NOT NULL,PRIMARY KEY(account_id,room_id))','CREATE TABLE IF NOT EXISTS test_state(id INTEGER PRIMARY KEY,data TEXT NOT NULL)'])await db.prepare(q).run();
   await db.prepare('INSERT OR IGNORE INTO players VALUES(?),(?)').bind(A,B).run();
   const cold=[];for(let i=0;i<6;i++){const r=env.ROOMS.getByName('cold-'+i);const x=await r.testEnter(body(A));cold.push(x.token?'ok':String(x.failure||x.error||'unknown'))}
   const room=()=>env.ROOMS.getByName('write-failure'),after=()=>env.ROOMS.getByName('restart-after-failure');
   for(const r of [room(),after()]){assert((await r.testEnter(body(A))).token,'entry_a');assert((await r.testEnter(body(B))).token,'entry_b')}
   await db.prepare('INSERT OR IGNORE INTO privacy_account_holds VALUES(?)').bind(A).run();
   await room().failWrites();const first=await room().testRevoke(A);assert(!first.ok&&first.error.includes('test_checkpoint_failure'),'write_failed');
   const failed=await room().inspect();assert(!failed.live.find(p=>p.accountId===A).hasToken&&failed.stored.find(p=>p.accountId===A).hasToken,'failed_write_rolled_back');
   await room().resumeWrites();const retry=await room().testRevoke(A);assert(retry.ok,'retry_success');const committed=await room().inspect();
   assert(committed.boot===failed.boot&&!committed.stored.find(p=>p.accountId===A).hasToken&&committed.stored.find(p=>p.accountId===B).hasToken,'retry_persisted_other_intact');
   await after().failWrites();const interrupted=await after().testRevoke(A);assert(!interrupted.ok,'restart_failure');const before=await after().inspect();
   assert(before.stored.find(p=>p.accountId===A).hasToken,'restart_uncommitted');
   await db.prepare('INSERT OR REPLACE INTO test_state VALUES(1,?)').bind(JSON.stringify({boot:before.boot})).run();
   return Response.json({ok:true,phase:'prepare',cold,writeFailureObserved:true,rollback:true,sameInstanceRetryPersisted:true,otherPreserved:true,restartPrepared:true});
  }
  if(url.searchParams.get('phase')==='restart'){
   const state=JSON.parse((await db.prepare('SELECT data FROM test_state WHERE id=1').first()).data),room=()=>env.ROOMS.getByName('restart-after-failure');
   const before=await room().inspect();assert(before.boot!==state.boot,'new_instance');assert(before.stored.find(p=>p.accountId===A).hasToken,'old_state_retained');
   assert((await room().testEnter(body(A))).error==='account_unavailable','held_after_restart');
   await room().resumeWrites();const retry=await room().testRevoke(A);assert(retry.ok,'retry_after_restart');
   const after=await room().inspect();assert(!after.stored.find(p=>p.accountId===A).hasToken&&after.stored.find(p=>p.accountId===B).hasToken,'retry_persisted_other_intact');
   return Response.json({ok:true,phase:'restart',newInstance:true,rollbackPersisted:true,heldBlocked:true,retryPersisted:true,otherPreserved:true});
  }
  return new Response('Bad phase',{status:400});
 }catch(e){return Response.json({ok:false,error:String(e?.stack||e)},{status:500})}
}};
