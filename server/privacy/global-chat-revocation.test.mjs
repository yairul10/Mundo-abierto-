import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {globalChatRequest,revokeHeldGlobalChat} from '../pvp/global-chat.mjs';
const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
function fixture(){
 const sql=new DatabaseSync(':memory:'),room=new DatabaseSync(':memory:');
 sql.exec('CREATE TABLE players(id TEXT PRIMARY KEY);CREATE TABLE privacy_account_holds(player_id TEXT PRIMARY KEY)');
 sql.prepare('INSERT INTO players VALUES(?),(?)').run(id(1),id(2));
 room.exec('CREATE TABLE global_chat_sessions(id TEXT PRIMARY KEY,data TEXT NOT NULL,updated INTEGER NOT NULL)');
 room.prepare('INSERT INTO global_chat_sessions VALUES(?,?,?),(?,?,?)').run(id(1),'{}',Date.now(),id(2),'{}',Date.now());
 const db={prepare(q){return {bind(...a){return {async first(){return sql.prepare(q).get(...a)||null}}}}},withSession(mode){assert.equal(mode,'first-primary');return this}};
 const ctx={storage:{sql:{exec(q,...a){const s=room.prepare(q);if(s.columns().length){const rows=s.all(...a);return {toArray:()=>rows,rowsWritten:0}}const result=s.run(...a);return {toArray:()=>[],rowsWritten:result.changes}}},transactionSync(fn){room.exec('BEGIN');try{const out=fn();room.exec('COMMIT');return out}catch(error){room.exec('ROLLBACK');throw error}}}};
 return {sql,room,db,ctx,env:{CLANS_DB:db}};
}
test('espera la acción en curso, bloquea la cuenta y conserva la sesión de otra persona',async()=>{
 const f=fixture();let release,started;const waiting=new Promise(r=>release=r),began=new Promise(r=>started=r);
 const slow=async(_ctx,_env,ws)=>{started();await waiting;ws.serializeAttachment({id:id(1),chatAdmin:true});ws.send(JSON.stringify({type:'chatNotice',text:'done'}))};
 const pending=globalChatRequest(f.ctx,f.env,{id:id(1)},{type:'chatHistory'},slow);await began;
 f.sql.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(id(1));
 let done=false;const revoking=revokeHeldGlobalChat({ctx:f.ctx,db:f.db,accountId:id(1)}).then(r=>{done=true;return r});
 await new Promise(r=>setImmediate(r));assert.equal(done,false);
 let invoked=false;const blocked=await globalChatRequest(f.ctx,f.env,{id:id(1)},{type:'chatHistory'},async()=>{invoked=true});
 assert.equal(blocked[0].type,'chatError');assert.equal(invoked,false);
 const other=await globalChatRequest(f.ctx,f.env,{id:id(2)},{type:'chatHistory'},async(_c,_e,ws)=>ws.send(JSON.stringify({type:'chatNotice',text:'other'})));
 assert.equal(other[0].text,'other');release();await pending;
 assert.deepEqual(await revoking,{held:true,sessionsCleared:1});
 assert.equal(f.room.prepare('SELECT 1 FROM global_chat_sessions WHERE id=?').get(id(1)),undefined);
 assert.ok(f.room.prepare('SELECT 1 FROM global_chat_sessions WHERE id=?').get(id(2)));
 assert.equal((await globalChatRequest(f.ctx,f.env,{id:id(1)},{type:'chatHistory'},async()=>{}))[0].type,'chatError');
 f.sql.prepare('DELETE FROM privacy_account_holds WHERE player_id=?').run(id(1));
 const resumed=await globalChatRequest(f.ctx,f.env,{id:id(1)},{type:'chatHistory'},async(_c,_e,ws)=>ws.send(JSON.stringify({type:'chatNotice',text:'resumed'})));
 assert.equal(resumed[0].text,'resumed');
});
test('sin pausa o si se retira durante la espera no borra la sesión',async()=>{
 const f=fixture();assert.deepEqual(await revokeHeldGlobalChat({ctx:f.ctx,db:f.db,accountId:id(1)}),{held:false,sessionsCleared:0});
 let release,started;const waiting=new Promise(r=>release=r),began=new Promise(r=>started=r);
 const pending=globalChatRequest(f.ctx,f.env,{id:id(1)},{type:'chatHistory'},async()=>{started();await waiting});await began;
 f.sql.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(id(1));
 const revoking=revokeHeldGlobalChat({ctx:f.ctx,db:f.db,accountId:id(1)});await new Promise(r=>setImmediate(r));
 f.sql.prepare('DELETE FROM privacy_account_holds WHERE player_id=?').run(id(1));release();await pending;
 assert.deepEqual(await revoking,{held:false,sessionsCleared:0});assert.ok(f.room.prepare('SELECT 1 FROM global_chat_sessions WHERE id=?').get(id(1)));
});
test('el tiempo agotado no se informa como cierre y permite un reintento seguro',async()=>{
 const f=fixture();let release,started;const waiting=new Promise(r=>release=r),began=new Promise(r=>started=r);
 const pending=globalChatRequest(f.ctx,f.env,{id:id(1)},{type:'chatHistory'},async()=>{started();await waiting});await began;
 f.sql.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(id(1));
 await assert.rejects(revokeHeldGlobalChat({ctx:f.ctx,db:f.db,accountId:id(1),timeoutMs:10}),/chat_drain_timeout/);
 assert.ok(f.room.prepare('SELECT 1 FROM global_chat_sessions WHERE id=?').get(id(1)));release();await pending;
 assert.deepEqual(await revokeHeldGlobalChat({ctx:f.ctx,db:f.db,accountId:id(1)}),{held:true,sessionsCleared:1});
});
test('no acepta solicitudes de una cuenta pausada o inexistente, incluso tras reiniciar el objeto',async()=>{
 const f=fixture();f.sql.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(id(1));f.sql.prepare('DELETE FROM players WHERE id=?').run(id(2));
 const fresh={storage:f.ctx.storage};let invoked=0;
 for(const n of [1,2])assert.equal((await globalChatRequest(fresh,f.env,{id:id(n)},{type:'chatHistory'},async()=>{invoked++}))[0].type,'chatError');
 assert.equal(invoked,0);
});
test('las respuestas de solicitudes simultáneas no se envían al otro jugador',async()=>{
 const f=fixture();let release,started;const waiting=new Promise(r=>release=r),began=new Promise(r=>started=r);
 const a=globalChatRequest(f.ctx,f.env,{id:id(1)},{type:'chatHistory'},async scoped=>{started();await waiting;for(const ws of scoped.getWebSockets())ws.send(JSON.stringify({type:'chatNotice',text:'for-first'}))});
 await began;
 const b=await globalChatRequest(f.ctx,f.env,{id:id(2)},{type:'chatHistory'},async scoped=>{for(const ws of scoped.getWebSockets())ws.send(JSON.stringify({type:'chatNotice',text:'for-second'}))});
 release();assert.deepEqual(await a,[{type:'chatNotice',text:'for-first'}]);assert.deepEqual(b,[{type:'chatNotice',text:'for-second'}]);
});
test('el chat real sigue funcionando para otros jugadores mientras la cuenta está pausada',async()=>{
 const f=fixture(),env={...f.env,CHAT_ADMIN_IDS:id(2),CHAT_ADMIN_KEY:'test-key'};
 const send=await globalChatRequest(f.ctx,env,{id:id(1),name:'Uno'},{type:'chatSend',text:'hola',rulesVersion:1});
 assert.equal(send[0].type,'chatMessage');
 f.sql.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(id(1));
 const denied=await globalChatRequest(f.ctx,env,{id:id(1),name:'Uno'},{type:'chatSend',text:'otro',rulesVersion:1});
 assert.equal(denied[0].type,'chatError');
 const history=await globalChatRequest(f.ctx,env,{id:id(2),name:'Dos'},{type:'chatHistory'});
 assert.equal(history[0].type,'chatHistory');assert.equal(history[0].messages[0].text,'hola');
 assert.equal(f.room.prepare('SELECT COUNT(*) n FROM chat_messages').get().n,1);
});
