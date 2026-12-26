import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {createGlobalChatTargets,sweepHeldGlobalChat} from './global-chat-sweep.mjs';
import {revokeHeldGlobalChat} from '../pvp/global-chat.mjs';
const account='00000000-0000-4000-8000-000000000001',other='00000000-0000-4000-8000-000000000002',ids=['a'.repeat(64),'b'.repeat(64)];
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec('CREATE TABLE privacy_account_holds(player_id TEXT PRIMARY KEY)');sql.prepare('INSERT INTO privacy_account_holds VALUES(?)').run(account);
 const db={prepare(q){return {bind(...a){return {async first(){return sql.prepare(q).get(...a)||null}}}}},withSession(mode){assert.equal(mode,'first-primary');return this}};
 const rooms=ids.map(()=>{const room=new DatabaseSync(':memory:');room.exec('CREATE TABLE global_chat_sessions(id TEXT PRIMARY KEY,data TEXT NOT NULL,updated INTEGER NOT NULL)');room.prepare("INSERT INTO global_chat_sessions VALUES(?,'{}',1),(?,'{}',1)").run(account,other);const ctx={storage:{sql:{exec(q,...a){const s=room.prepare(q);if(s.columns().length){const rows=s.all(...a);return {toArray:()=>rows,rowsWritten:0}}const r=s.run(...a);return {toArray:()=>[],rowsWritten:r.changes}}}}};return {room,ctx}});
 const binding={idFromName(name){return name==='global-chat-normal'?ids[0]:name==='global-chat-test'?ids[1]:'bad'},idFromString(x){return x},get(id){const item=rooms[ids.indexOf(id)];return {revokeHeldGlobalChat:accountId=>revokeHeldGlobalChat({ctx:item.ctx,db,accountId})}}};
 return {sql,db,rooms,binding};
}
test('revisa ambos chats y retira solo la sesión de la cuenta pausada',async()=>{
 const f=fixture(),{targets,revoke}=createGlobalChatTargets(f.binding),r=await sweepHeldGlobalChat({db:f.db,accountId:account,targets,revoke});
 assert.equal(r.passSucceeded,true);assert.equal(r.needsReview,true);assert.equal(r.roomsAttempted,2);assert.equal(r.sessionsCleared,2);
 for(const {room} of f.rooms){assert.equal(room.prepare('SELECT 1 FROM global_chat_sessions WHERE id=?').get(account),undefined);assert.ok(room.prepare('SELECT 1 FROM global_chat_sessions WHERE id=?').get(other))}
 await assert.rejects(revoke('c'.repeat(64),account),/invalid_chat_target/);
});
test('informa fallos parciales y no declara cierre completo al perder la pausa',async()=>{
 const f=fixture(),{targets,revoke}=createGlobalChatTargets(f.binding);
 const partial=await sweepHeldGlobalChat({db:f.db,accountId:account,targets,revoke:async(id,a)=>{if(id===ids[0])throw Error('offline');return revoke(id,a)}});
 assert.equal(partial.passSucceeded,false);assert.equal(partial.sessionsCleared,1);assert.equal(partial.errors[0].realm,'normal');
 const g=fixture(),next=createGlobalChatTargets(g.binding);
 const lost=await sweepHeldGlobalChat({db:g.db,accountId:account,targets:next.targets,revoke:async(id,a)=>{const result=await next.revoke(id,a);g.sql.exec('DELETE FROM privacy_account_holds');return result}});
 assert.equal(lost.passSucceeded,false);assert.equal(lost.sessionsCleared,1);assert.equal(lost.errors[0].realm,'test');assert.ok(g.rooms[1].room.prepare('SELECT 1 FROM global_chat_sessions WHERE id=?').get(account));
});
