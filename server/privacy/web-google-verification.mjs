// Experimental internal helper. Not an HTTP endpoint or complete OAuth flow.
// Call only after the web flow has validated one-time state and retrieved the
// server-held PKCE verifier. Never accept a redirect URI or account ID from a
// browser. A live Google Play Games web integration still needs verification.
export async function verifyWebGoogleOwnership({db,code,verifier,env,fetcher=fetch}){
 if(!db||!env?.GOOGLE_CLIENT_ID||!env?.GOOGLE_CLIENT_SECRET||!env?.PRIVACY_WEB_REDIRECT_URI||
  typeof code!=='string'||code.length<1||code.length>4096||/[\u0000-\u001f\u007f]/.test(code)||
  typeof verifier!=='string'||!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)||typeof fetcher!=='function')throw Error('verification_unavailable');
 let redirect;
 try{redirect=new URL(env.PRIVACY_WEB_REDIRECT_URI)}catch{throw Error('verification_unavailable')}
 if(redirect.protocol!=='https:'||redirect.username||redirect.password||redirect.hash)throw Error('verification_unavailable');
 try{
  const form=new URLSearchParams({grant_type:'authorization_code',code,code_verifier:verifier,
   client_id:env.GOOGLE_CLIENT_ID,client_secret:env.GOOGLE_CLIENT_SECRET,redirect_uri:redirect.href});
  const exchange=await fetcher('https://oauth2.googleapis.com/token',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:form,signal:AbortSignal.timeout(10000)});
  if(!exchange.ok)throw Error('provider_error');
  const tokens=await exchange.json();
  if(typeof tokens?.access_token!=='string'||tokens.access_token.length<1||tokens.access_token.length>8192||/[\u0000-\u0020\u007f]/.test(tokens.access_token))throw Error('provider_error');
  const response=await fetcher('https://games.googleapis.com/games/v1/players/me',{headers:{Authorization:'Bearer '+tokens.access_token},signal:AbortSignal.timeout(10000)});
  if(!response.ok)throw Error('provider_error');
  const profile=await response.json();
  if(typeof profile?.playerId!=='string'||profile.playerId.length<1||profile.playerId.length>256)throw Error('provider_error');
  // Only an already-linked identity is eligible: never create a new player.
  const linked=await db.prepare(`SELECT i.player_id FROM player_identities i JOIN players p ON p.id=i.player_id
   WHERE i.provider='google_play_games' AND i.provider_subject=? AND NOT EXISTS
   (SELECT 1 FROM privacy_account_holds h WHERE h.player_id=p.id)`).bind(profile.playerId).first();
  if(!linked?.player_id||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(linked.player_id))throw Error('identity_unavailable');
  return {playerId:linked.player_id};
 }catch{throw Error('verification_unavailable')}
}
