// Disposable D1 and fixed fake accounts only. No production credentials.
import {giftRoute as oldRoute} from '../gift-routes-before-privacy.mjs';
import {giftRoute as newRoute} from '../../../server/gift-codes/routes.mjs';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002',C='00000000-0000-4000-8000-000000000003';
const assert=(value,label)=>{if(!value)throw Error('fixture_assertion:'+label)};
const redeem=(route,env,playerId,code)=>route({request:new Request('https://fixture.invalid',{method:'POST',body:JSON.stringify({code})}),env,playerId,path:'/v1/gifts/redeem'});
const list=async(route,env)=>{const r=await route({request:new Request('https://fixture.invalid'),env,playerId:A,path:'/v1/gifts/admin'});assert(r.status===200,'admin_list');return r.body.codes.find(x=>x.code==='CODE')};
export default {async fetch(request,env){
 if(env.FIXTURE_ONLY!=='yes'||new URL(request.url).pathname!==env.TEST_PATH)return new Response('not found',{status:404});
 let stage='start';try{
  const db=env.DB,marker=await db.prepare("SELECT value FROM privacy_fixture_marker WHERE name='scope'").first();assert(marker?.value==='fake-only','marker');
  const envForTest={DB:db,CHAT_ADMIN_IDS:A};
  stage='existing_claim';assert((await list(oldRoute,envForTest)).uses===1,'old_claim_present');
  stage='old_redeem';assert((await redeem(oldRoute,envForTest,B,'CODE')).status===200,'old_route_redeems');assert((await redeem(oldRoute,envForTest,C,'CODE')).status===409,'limit_held');
  stage='hold';await db.prepare('INSERT INTO privacy_account_holds VALUES(?,1)').bind(C).run();assert((await redeem(oldRoute,envForTest,C,'OPEN')).status!==200,'held_old_denied');assert((await redeem(newRoute,envForTest,B,'OPEN')).status===200,'other_player_redeems');
  stage='retire_claim';await db.prepare("DELETE FROM gift_code_claims WHERE code='CODE' AND player_id=?").bind(A).run();const oldCount=(await list(oldRoute,envForTest)).uses,newCount=(await list(newRoute,envForTest)).uses;assert(oldCount===1&&newCount===2,'count_difference');
  await db.prepare('DELETE FROM privacy_account_holds WHERE player_id=?').bind(C).run();assert((await redeem(newRoute,envForTest,C,'CODE')).status===409,'retired_slot_preserved');
  return Response.json({ok:true,existingClaimPreserved:true,oldRouteWorksWithMigration:true,heldAccountDenied:true,otherPlayerRedeems:true,oldPanelUndercount:true,newPanelAccurate:true,retiredSlotPreserved:true,productionReady:false});
 }catch(e){return Response.json({ok:false,stage,error:String(e?.stack||e)},{status:500})}
}};
