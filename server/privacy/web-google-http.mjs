import {startWebDeletionVerification,completeWebDeletionVerification} from './web-google-flow.mjs';

// Experimental, disabled unless explicitly configured. Before public use,
// configure and verify the limiter, safe log handling, flow cleanup and the
// real Google Play Games client and callback configuration.
const cookieName='__Host-cosmos-privacy';
const headers={'content-type':'text/html; charset=utf-8','cache-control':'no-store, private','referrer-policy':'no-referrer','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};
const html=body=>'<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Solicitud de eliminación | Cosmos Legacy</title></head><body><main><h1>Solicitud de eliminación de Cosmos Legacy</h1>'+body+'</main></body></html>';
const clearCookie=cookieName+'=; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=0';
const result=(body,status,extra={})=>new Response(html(body),{status,headers:{...headers,...extra}});
const fail=()=>result('<p>No fue posible verificar la cuenta. Inténtalo de nuevo o escribe a <a href="mailto:Yairulpk@gmail.com">Yairulpk@gmail.com</a>.</p>',400,{'set-cookie':clearCookie});
function browserCookie(request){
 const matches=(request.headers.get('cookie')||'').split(';').map(x=>x.trim()).filter(x=>x.startsWith(cookieName+'='));
 return matches.length===1?matches[0].slice(cookieName.length+1):'';
}
function configuredOrigin(request,env){
 try{const url=new URL(request.url),redirect=new URL(env.PRIVACY_WEB_REDIRECT_URI);return url.protocol==='https:'&&redirect.origin===url.origin&&redirect.pathname==='/v1/privacy/web/callback'&&!redirect.search&&!redirect.hash&&!redirect.username&&!redirect.password}catch{return false}
}
async function rateStatus(request,env,route){
 const ip=request.headers.get('cf-connecting-ip')||'';
 if(!/^[0-9a-f:.]{2,64}$/i.test(ip)||typeof env.PRIVACY_WEB_LIMITER?.limit!=='function')return 'unavailable';
 try{return (await env.PRIVACY_WEB_LIMITER.limit({key:'privacy-web:'+route+':'+ip})).success===true?'ok':'limited'}catch{return 'unavailable'}
}
const unavailable=()=>result('<p>La verificación web no está disponible. Puedes escribir a <a href="mailto:Yairulpk@gmail.com">Yairulpk@gmail.com</a>.</p>',503);
const limited=()=>result('<p>Hay demasiados intentos. Espera un momento o escribe a <a href="mailto:Yairulpk@gmail.com">Yairulpk@gmail.com</a>.</p>',429);
export async function webDeletionHttp(request,env){
 if(env?.PRIVACY_WEB_VERIFICATION_ENABLED!=='true')return result('<p>La verificación web aún no está disponible. Puedes escribir a <a href="mailto:Yairulpk@gmail.com">Yairulpk@gmail.com</a>.</p>',503);
 if(!env.DB||!configuredOrigin(request,env))return fail();
 const url=new URL(request.url);
 if(url.pathname==='/v1/privacy/web/start'){
  if(request.method!=='POST'||request.headers.get('origin')!=='https://yairul10.github.io')return fail();
  const rate=await rateStatus(request,env,'start');if(rate!=='ok')return rate==='limited'?limited():unavailable();
  try{
   const flow=await startWebDeletionVerification({db:env.DB,env});
   return new Response(null,{status:303,headers:{'location':flow.authorizationUrl,'set-cookie':cookieName+'='+flow.browserSecret+'; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=600','cache-control':'no-store, private','referrer-policy':'no-referrer','x-content-type-options':'nosniff'}});
  }catch{return fail()}
 }
 if(url.pathname==='/v1/privacy/web/callback'){
  if(request.method!=='GET'||url.searchParams.getAll('state').length!==1||url.searchParams.getAll('code').length!==1)return fail();
  const rate=await rateStatus(request,env,'callback');if(rate!=='ok')return rate==='limited'?limited():unavailable();
  try{
   const data=await completeWebDeletionVerification({db:env.DB,env,state:url.searchParams.get('state'),browserSecret:browserCookie(request),code:url.searchParams.get('code')});
   if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(data.reference))return fail();
   const subject=encodeURIComponent('Cosmos Legacy - Solicitud de eliminación de cuenta');
   const body=encodeURIComponent('Referencia de solicitud: '+data.reference);
   return result('<p>Tu solicitud se registró. Conserva esta referencia: <strong>'+data.reference+'</strong>.</p><p>Para contactar a soporte, <a href="mailto:Yairulpk@gmail.com?subject='+subject+'&amp;body='+body+'">envía un correo con la referencia</a>. El correo no se envía automáticamente.</p>',200,{'set-cookie':clearCookie});
  }catch{return fail()}
 }
 return result('<p>Dirección no encontrada.</p>',404);
}
