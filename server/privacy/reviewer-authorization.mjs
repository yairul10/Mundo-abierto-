import {accountAvailable} from './account-availability.mjs';

// Experimental guard for a future operator-only route. The caller MUST
// supply the server's trusted session verifier, never a request body or a
// client-provided identity. No production route calls this function yet.
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const denied=()=>({allowed:false,error:'unauthorized',status:403});
const unavailable=()=>({allowed:false,error:'service_unavailable',status:503});
export async function authorizePrivacyReviewer({request,env,verifySession}){
 if(!request||!env||typeof verifySession!=='function')return denied();
 const config=env.PRIVACY_REVIEWER_IDS;
 if(typeof config!=='string'||!config.trim())return denied();
 const reviewers=config.split(',').map(x=>x.trim());
 if(reviewers.some(id=>!uuid.test(id)))return denied();
 let identity;try{identity=await verifySession(request,env)}catch{return denied()}
 if(!identity||identity.error||!uuid.test(identity.playerId||'')||identity.testGuest===true)return denied();
 if(!reviewers.some(id=>id.toLowerCase()===identity.playerId.toLowerCase()))return denied();
 if(!env.DB)return unavailable();
 try{
  const session=typeof env.DB.withSession==='function'?env.DB.withSession('first-primary'):env.DB;
  if(!await accountAvailable(session,identity.playerId))return denied();
 }catch{return unavailable()}
 return {allowed:true,reviewerId:identity.playerId};
}
