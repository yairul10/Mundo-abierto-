import {verifyWebGoogleOwnership} from './web-google-verification.mjs';
import {createDeletionRequest} from './deletion-request.mjs';

// Isolated-test flow only. Before exposing this through HTTP, the browserSecret
// must be placed in a Secure, HttpOnly, SameSite=Lax cookie and matched on the
// callback. The route needs rate limiting, no-store/referrer policy and a fixed
// trusted redirect URI; Google integration must be verified with real accounts.
const tokenPattern=/^[A-Za-z0-9_-]{43}$/;
const encode=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const random=()=>encode(crypto.getRandomValues(new Uint8Array(32)));
const digest=async text=>encode(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))));
function checkClock(now){if(!Number.isSafeInteger(now)||now<0||now>Number.MAX_SAFE_INTEGER-600000)throw Error('verification_unavailable')}
export async function pruneExpiredWebVerificationFlows(db,now=Date.now(),limit=500){
 checkClock(now);if(!db||!Number.isInteger(limit)||limit<1||limit>500)throw Error('verification_unavailable');
 const result=await db.prepare('DELETE FROM privacy_web_google_flows WHERE state_hash IN (SELECT state_hash FROM privacy_web_google_flows WHERE expires_at<=? ORDER BY expires_at LIMIT ?)').bind(now,limit).run();
 const changes=result?.meta?.changes??result?.changes;
 if(result?.success===false||!Number.isInteger(changes)||changes<0||changes>limit)throw Error('verification_unavailable');
 return {deleted:changes};
}
export async function startWebDeletionVerification({db,env,now=Date.now()}){
 checkClock(now);
 if(!db||typeof env?.GOOGLE_CLIENT_ID!=='string'||!env.GOOGLE_CLIENT_ID||typeof env.PRIVACY_WEB_REDIRECT_URI!=='string')throw Error('verification_unavailable');
 let redirect;try{redirect=new URL(env.PRIVACY_WEB_REDIRECT_URI)}catch{throw Error('verification_unavailable')}
 if(redirect.protocol!=='https:'||redirect.username||redirect.password||redirect.hash)throw Error('verification_unavailable');
 const state=random(),browserSecret=random(),verifier=random(),stateHash=await digest(state),browserHash=await digest(browserSecret),challenge=await digest(verifier);
 // Bound routine cleanup, so expired flows do not persist forever when active.
 await pruneExpiredWebVerificationFlows(db,now);
 await db.prepare('INSERT INTO privacy_web_google_flows(state_hash,browser_hash,verifier,expires_at) VALUES(?,?,?,?)').bind(stateHash,browserHash,verifier,now+600000).run();
 const url=new URL('https://accounts.google.com/o/oauth2/v2/auth');
 for(const [key,value] of Object.entries({client_id:env.GOOGLE_CLIENT_ID,redirect_uri:redirect.href,response_type:'code',scope:'https://www.googleapis.com/auth/games_lite',state,code_challenge:challenge,code_challenge_method:'S256'}))url.searchParams.set(key,value);
 return {authorizationUrl:url.href,browserSecret};
}
export async function completeWebDeletionVerification({db,env,state,browserSecret,code,now=Date.now(),fetcher=fetch}){
 checkClock(now);
 if(!db||typeof state!=='string'||!tokenPattern.test(state)||typeof browserSecret!=='string'||!tokenPattern.test(browserSecret))throw Error('verification_unavailable');
 try{
  const stateHash=await digest(state),browserHash=await digest(browserSecret);
  // One atomic consume makes retries/replays and other browsers fail closed.
  const flow=await db.prepare('DELETE FROM privacy_web_google_flows WHERE state_hash=? AND browser_hash=? AND expires_at>? RETURNING verifier').bind(stateHash,browserHash,now).first();
  if(!flow?.verifier)throw Error('flow_unavailable');
  const proof=await verifyWebGoogleOwnership({db,code,verifier:flow.verifier,env,fetcher});
  return await createDeletionRequest(db,proof.playerId,{now});
 }catch{throw Error('verification_unavailable')}
}
