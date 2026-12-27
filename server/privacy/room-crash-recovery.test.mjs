import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {revokeHeldRoomSessions} from './room-session-revocation.mjs';

const A='00000000-0000-4000-8000-000000000001',B='00000000-0000-4000-8000-000000000002';
const paused={prepare(){return {bind(){return {async first(){return {player_id:A}}}}}}};
test('si el proceso termina durante la escritura, SQLite revierte y se puede reintentar sin afectar a otra cuenta',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'privacy-room-crash-')),path=join(dir,'fixture.sqlite');let child;
 try{
  const initial={players:[{id:'one',accountId:A,token:'token-a'},{id:'two',accountId:B,token:'token-b'}]};
  const db=new DatabaseSync(path);db.exec('PRAGMA journal_mode=WAL;CREATE TABLE room_state(id INTEGER PRIMARY KEY,data TEXT NOT NULL)');db.prepare('INSERT INTO room_state VALUES(1,?)').run(JSON.stringify(initial));db.close();
  const moduleUrl=new URL('./room-session-revocation.mjs',import.meta.url).href;
  const code=`import {DatabaseSync} from 'node:sqlite';import {revokeHeldRoomSessions} from ${JSON.stringify(moduleUrl)};
   const db=new DatabaseSync(process.argv[1]),world=JSON.parse(db.prepare('SELECT data FROM room_state WHERE id=1').get().data);
   const held={prepare:()=>({bind:()=>({first:async()=>({player_id:${JSON.stringify(A)}})})})};
   await revokeHeldRoomSessions({db:held,accountId:${JSON.stringify(A)},world,sockets:[],disconnect:async()=>{},save(w){db.exec('BEGIN IMMEDIATE');db.prepare('UPDATE room_state SET data=? WHERE id=1').run(JSON.stringify(w));process.stdout.write('uncommitted\\n');Atomics.wait(new Int32Array(new SharedArrayBuffer(4)),0,0,30000);db.exec('COMMIT')}});`;
  child=spawn(process.execPath,['--input-type=module','-e',code,path],{stdio:['ignore','pipe','pipe']});let stderr='';child.stderr.on('data',chunk=>{stderr+=chunk});
  const ready=await Promise.race([once(child.stdout,'data').then(([v])=>String(v)),once(child,'exit').then(()=>{throw Error('child_exited:'+stderr)}),new Promise((_,reject)=>{const timer=setTimeout(()=>reject(Error('child_timeout')),5000);timer.unref()})]);
  assert.match(ready,/uncommitted/);const exit=once(child,'exit');child.kill('SIGKILL');const [,signal]=await exit;assert.equal(signal,'SIGKILL');
  const recovered=new DatabaseSync(path);try{
   const world=JSON.parse(recovered.prepare('SELECT data FROM room_state WHERE id=1').get().data);assert.equal(world.players[0].token,'token-a');assert.equal(world.players[1].token,'token-b');
   await revokeHeldRoomSessions({db:paused,accountId:A,world,sockets:[],disconnect:async()=>{},save(w){recovered.exec('BEGIN IMMEDIATE');try{recovered.prepare('UPDATE room_state SET data=? WHERE id=1').run(JSON.stringify(w));recovered.exec('COMMIT')}catch(e){recovered.exec('ROLLBACK');throw e}}});
   const saved=JSON.parse(recovered.prepare('SELECT data FROM room_state WHERE id=1').get().data);assert.equal(saved.players[0].token,null);assert.equal(saved.players[1].token,'token-b');
  }finally{recovered.close()}
 }finally{if(child&&child.exitCode===null&&child.signalCode===null)child.kill('SIGKILL');rmSync(dir,{recursive:true,force:true})}
});
