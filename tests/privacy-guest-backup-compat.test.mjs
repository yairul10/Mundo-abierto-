import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import light from '../server/cloud-save/guest-light-backup-worker.mjs';
import legacy from '../server/cloud-save/guest-backup-worker.mjs';
const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002',tokens={a:'a'.repeat(64),b:'b'.repeat(64)};
const hash=async text=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text))),n=>n.toString(16).padStart(2,'0')).join('');
async function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec(`CREATE TABLE players(id TEXT PRIMARY KEY,display_name TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP);CREATE TABLE guest_credentials(token_hash TEXT PRIMARY KEY,player_id TEXT UNIQUE,revoked_at TEXT);CREATE TABLE privacy_account_holds(player_id TEXT PRIMARY KEY);CREATE TABLE player_backup_tests(player_id TEXT PRIMARY KEY,payload TEXT,bytes INTEGER,updated_at TEXT);CREATE TABLE player_light_backup_tests(player_id TEXT PRIMARY KEY,payload TEXT,bytes INTEGER,updated_at TEXT)`);
 sql.prepare('INSERT INTO players(id) VALUES(?),(?)').run(A,B);sql.prepare('INSERT INTO guest_credentials VALUES(?,?,NULL),(?,?,NULL)').run(await hash(tokens.a),A,await hash(tokens.b),B);
 let beforeWrite=null;const session={prepare(q){return {bind(...args){return {async first(){if(q.startsWith('INSERT INTO "')&&beforeWrite){const cb=beforeWrite;beforeWrite=null;cb()}return sql.prepare(q).get(...args)||null},async run(){const r=sql.prepare(q).run(...args);return {meta:{changes:Number(r.changes)}}}}}}}};
 return {sql,env:{DB:{...session,withSession:()=>session}},race(fn){beforeWrite=fn}};
}
const paths=[{name:'ligero',worker:light,path:'/v1/light-backup-test',table:'player_light_backup_tests',body:level=>({kind:'cosmos-light-backup-test',schema:1,progress:{level}})},{name:'anterior',worker:legacy,path:'/v1/backup-test',table:'player_backup_tests',body:level=>({kind:'cosmos-local-backup-test',save:{level}})}];
const send=(p,env,token,method='GET',level=1)=>p.worker.fetch(new Request('https://fixture.invalid'+p.path,{method,headers:{authorization:'Bearer '+token,'content-type':'application/json'},...(method==='POST'?{body:JSON.stringify(p.body(level))}:{})}),env);
for(const p of paths){
 test(`${p.name}: cuentas activas pueden crear y actualizar respaldos por separado`,async()=>{
  const f=await fixture();try{assert.equal((await send(p,f.env,tokens.a,'POST',1)).status,200);assert.equal((await send(p,f.env,tokens.b,'POST',9)).status,200);assert.equal((await send(p,f.env,tokens.a,'POST',2)).status,200);assert.equal((await send(p,f.env,tokens.a)).status,200);
   const rows=f.sql.prepare(`SELECT player_id,payload FROM ${p.table} ORDER BY player_id`).all();assert.equal(rows.length,2);assert.match(rows[0].payload,/2/);assert.match(rows[1].payload,/9/);
  }finally{f.sql.close()}
 });
 test(`${p.name}: si la pausa llega durante la solicitud no cambia ninguna copia`,async()=>{
  const f=await fixture();try{await send(p,f.env,tokens.a,'POST',1);await send(p,f.env,tokens.b,'POST',9);const before=f.sql.prepare(`SELECT player_id,payload FROM ${p.table} ORDER BY player_id`).all();
   f.race(()=>f.sql.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(A));assert.equal((await send(p,f.env,tokens.a,'POST',5)).status,401);
   assert.deepEqual(f.sql.prepare(`SELECT player_id,payload FROM ${p.table} ORDER BY player_id`).all(),before);assert.equal((await send(p,f.env,tokens.a)).status,401);assert.equal((await send(p,f.env,tokens.b,'POST',10)).status,200);
  }finally{f.sql.close()}
 });
 test(`${p.name}: una credencial revocada durante la solicitud no crea respaldo`,async()=>{
  const f=await fixture();try{f.race(()=>f.sql.prepare("UPDATE guest_credentials SET revoked_at='now' WHERE player_id=?").run(A));assert.equal((await send(p,f.env,tokens.a,'POST',5)).status,401);assert.equal(f.sql.prepare(`SELECT COUNT(*) n FROM ${p.table}`).get().n,0)}finally{f.sql.close()}
 });
}
