import {test} from 'node:test';
import assert from 'node:assert/strict';
import worker from '../server/cloud-save/composed-worker.mjs';
const env={DB:{},GOOGLE_CLIENT_ID:'fixture',GOOGLE_CLIENT_SECRET:'fixture',SESSION_SIGNING_KEY:'fixture'};
test('routing preserves guest backup and protects Google and gift endpoints',async()=>{
 const call=path=>worker.fetch(new Request('https://example.invalid'+path),env,{});
 assert.equal((await call('/v1/light-backup-test')).status,401);
 assert.equal((await call('/v1/play-games/me')).status,401);
 assert.equal((await call('/v1/gifts/claims')).status,401);
 assert.equal((await call('/not-found')).status,404);
});
test('CORS preflight supports guest and gift clients',async()=>{
 for(const path of ['/v1/light-backup-test','/v1/gifts/redeem']){
  const response=await worker.fetch(new Request('https://example.invalid'+path,{method:'OPTIONS',headers:{origin:'capacitor://localhost'}}),env,{});
  assert.equal(response.status,204);assert.equal(response.headers.get('access-control-allow-origin'),'capacitor://localhost');
 }
});
