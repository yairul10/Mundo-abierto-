import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {initChat} from '../pvp/chat.mjs';
import {translateChat} from '../pvp/chat-language.mjs';
test('varias solicitudes comparten la misma traducción y presupuesto de la sala',async()=>{
 const sql=new DatabaseSync(':memory:');
 const storage={sql:{exec(q,...a){const s=sql.prepare(q);if(s.columns().length){const rows=s.all(...a);return {toArray:()=>rows}}s.run(...a);return {toArray:()=>[]}}},transactionSync(fn){return fn()}};
 const first={storage},second={storage};initChat(first);initChat(second);
 sql.prepare("INSERT INTO chat_messages(id,author,name,text,time,language) VALUES('msg','author','name','hola',1,'es')").run();
 let finish,started,calls=0;const waiting=new Promise(r=>finish=r),began=new Promise(r=>started=r);
 const env={CHAT_TRANSLATION_ENABLED:'true',AI:{async run(){calls++;started();await waiting;return {translated_text:'hello'}}}};
 const message={id:'msg',language:'es',text:'hola'};
 const a=translateChat(first,env,message,'en');await began;const b=translateChat(second,env,message,'en');
 assert.equal(calls,1);finish();assert.deepEqual(await Promise.all([a,b]),['hello','hello']);
 assert.equal(sql.prepare('SELECT SUM(used) n FROM chat_translation_budget').get().n,1);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM chat_translations').get().n,1);
});
