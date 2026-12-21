import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {giftRoute} from './routes.mjs';
function fixture(){
 const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('./0001-gift-codes.sql',import.meta.url),'utf8'));
 const env={CHAT_ADMIN_IDS:'admin',DB:{prepare(sql){return {bind(...values){return {async first(){return db.prepare(sql).get(...values)||null},async all(){return {results:db.prepare(sql).all(...values)}},async run(){return {meta:{changes:Number(db.prepare(sql).run(...values).changes)}}}}},async all(){return {results:db.prepare(sql).all()}}}}}};
 const call=(actor,path,method='GET',body)=>giftRoute({env,playerId:actor,path,request:new Request('https://example.invalid'+path,{method,...(body?{body:JSON.stringify(body)}:{})})});
 return {call,db};
}
test('solo administrador crea y desactiva; límite, unicidad y recuperación de recibo',async()=>{
 const {call}=fixture();const definition={code:'regalo',credits:100,materials:{chatarra:2},boosters:{damage3:300},maxUses:1};
 assert.equal((await call('other','/v1/gifts/admin','POST',definition)).status,403);
 assert.equal((await call('admin','/v1/gifts/admin','POST',definition)).status,201);
 assert.equal((await call('admin','/v1/gifts/admin','POST',definition)).status,409);
 const a=await call('a','/v1/gifts/redeem','POST',{code:'regalo'});assert.equal(a.status,200);assert.equal(a.body.receipt.rewards.boosters.damage3,300);
 assert.equal((await call('b','/v1/gifts/redeem','POST',{code:'REGALO'})).status,409);
 const again=await call('a','/v1/gifts/redeem','POST',{code:'REGALO'});assert.equal(again.body.alreadyClaimed,true);
 assert.equal((await call('admin','/v1/gifts/admin','POST',{action:'deactivate',code:'REGALO'})).status,200);
 const pending=await call('a','/v1/gifts/claims');assert.equal(pending.body.claims.length,1);
 assert.equal((await call('a','/v1/gifts/redeem','POST',{code:'REGALO'})).body.alreadyClaimed,true);
});
test('código vencido no se puede canjear',async()=>{
 const {call,db}=fixture();db.prepare('INSERT INTO gift_codes VALUES(?,?,NULL,?,1,?)').run('EXPIRED','{"credits":1,"materials":{},"boosters":{}}',Date.now()-1,1);
 assert.equal((await call('a','/v1/gifts/redeem','POST',{code:'EXPIRED'})).status,409);
});
test('Worker exige sesión firmada en los endpoints de regalos',async()=>{
 const {default:worker}=await import('../cloud-save/play-games-identity-worker.mjs');
 const {db}=fixture(),secret='fixture-session-secret';
 db.exec("CREATE TABLE players(id TEXT PRIMARY KEY); INSERT INTO players VALUES('user')");
 db.exec(readFileSync(new URL('../privacy/0003-account-holds.sql',import.meta.url),'utf8'));
 const env={GOOGLE_CLIENT_ID:'test',GOOGLE_CLIENT_SECRET:'test',SESSION_SIGNING_KEY:secret,CHAT_ADMIN_IDS:'admin',DB:{prepare(sql){return {bind(...args){return {async first(){return db.prepare(sql).get(...args)||null},async all(){return {results:db.prepare(sql).all(...args)}},async run(){return {meta:{changes:Number(db.prepare(sql).run(...args).changes)}}}}},async all(){return {results:db.prepare(sql).all()}}}}}};
 const base='https://example.invalid/v1/gifts/admin';
 assert.equal((await worker.fetch(new Request(base),env)).status,401);
 const payload=Buffer.from(JSON.stringify({sub:'user',exp:Math.floor(Date.now()/1000)+60})).toString('base64url');
 const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
 const sig=Buffer.from(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(payload))).toString('base64url');
 const headers={authorization:'Bearer '+payload+'.'+sig};
 assert.equal((await worker.fetch(new Request(base,{headers}),env)).status,403);
 assert.equal((await worker.fetch(new Request('https://example.invalid/v1/gifts/claims',{headers}),env)).status,200);
});
test('limita los intentos por cuenta sin afectar a otra cuenta',async()=>{
 const {call}=fixture();
 for(let i=0;i<15;i++)assert.equal((await call('a','/v1/gifts/redeem','POST',{code:'MISSING'})).status,404);
 assert.equal((await call('a','/v1/gifts/redeem','POST',{code:'MISSING'})).status,429);
 assert.equal((await call('b','/v1/gifts/redeem','POST',{code:'MISSING'})).status,404);
});

test('el código del diseño se crea, canjea y recupera con la cuenta',async()=>{
 const {call}=fixture();
 assert.equal((await call('other','/v1/gifts/admin','POST',{code:'LAVA1',cosmetics:['espectro-lava']})).status,403);
 assert.equal((await call('admin','/v1/gifts/admin','POST',{code:'LAVA1',cosmetics:['espectro-lava']})).status,201);
 const claim=await call('a','/v1/gifts/redeem','POST',{code:'LAVA1'});
 assert.deepEqual(claim.body.receipt.rewards.cosmetics,['espectro-lava']);
 assert.deepEqual((await call('a','/v1/gifts/claims')).body.claims[0].rewards.cosmetics,['espectro-lava']);
 assert.equal((await call('a','/v1/gifts/redeem','POST',{code:'LAVA1'})).body.alreadyClaimed,true);
});
