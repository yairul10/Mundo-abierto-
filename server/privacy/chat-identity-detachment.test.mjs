import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {detachChatIdentity,initChat,handleChat} from '../pvp/chat.mjs';
const A='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',B='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
function fixture(){
 const db=new DatabaseSync(':memory:');
 const storage={sql:{exec(q,...args){const s=db.prepare(q);const result=s.columns().length?s.all(...args):(s.run(...args),[]);return {toArray:()=>result}}},transactionSync(fn){db.exec('BEGIN');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}};
 const ctx={storage,getWebSockets:()=>[]};initChat(ctx);
 for(const [id,author,name] of [['a',A,'Alpha'],['b',B,'Beta']]){
 db.prepare('INSERT INTO chat_messages(id,author,name,text,time) VALUES(?,?,?,?,?)').run(id,author,name,'evidence '+id,Date.now());
 db.prepare('INSERT INTO chat_originals VALUES(?,?,?)').run(id,'original '+id,name);
 db.prepare('INSERT INTO chat_translations VALUES(?,?,?)').run(id,'en','translated '+id);
 db.prepare('INSERT INTO chat_blocks VALUES(?,?)').run(author,author===A?B:A);
 db.prepare('INSERT INTO chat_sanctions VALUES(?,?,?)').run(author,9999999999999,'reason');
 }
 for(const [id,reporter,message] of [['r1',B,'a'],['r2',A,'b']])db.prepare('INSERT INTO chat_reports(id,reporter,message_id,reason,created_at) VALUES(?,?,?,?,?)').run(id,reporter,message,'reason '+id,123);
 return {db,ctx};
}
test('detaches only A and preserves both reports and original evidence',()=>{
 const {db,ctx}=fixture();
 const before=db.prepare("SELECT * FROM chat_messages WHERE id='b'").get();
 assert.deepEqual(detachChatIdentity(ctx,A),{messages:1,reports:1});
 assert.deepEqual(detachChatIdentity(ctx,A),{messages:0,reports:0});
 assert.deepEqual(db.prepare("SELECT * FROM chat_messages WHERE id='b'").get(),before);
 assert.equal(db.prepare("SELECT author FROM chat_messages WHERE id='a'").get().author,'deleted-message:a');
 assert.equal(db.prepare("SELECT name FROM chat_originals WHERE message_id='a'").get().name,'Cuenta eliminada');
 assert.equal(db.prepare("SELECT text FROM chat_originals WHERE message_id='a'").get().text,'original a');
 assert.equal(db.prepare("SELECT text FROM chat_translations WHERE message_id='a'").get().text,'translated a');
 assert.equal(db.prepare("SELECT reporter FROM chat_reports WHERE id='r1'").get().reporter,B);
 assert.equal(db.prepare("SELECT reporter FROM chat_reports WHERE id='r2'").get().reporter,'deleted-report:r2');
 assert.equal(db.prepare('SELECT COUNT(*) n FROM chat_blocks').get().n,0);
 assert.equal(db.prepare('SELECT target FROM chat_sanctions').get().target,B);
});
test('rolls back all identity changes on write failure',()=>{
 const {db,ctx}=fixture();
 db.exec("CREATE TRIGGER fail_detach BEFORE UPDATE ON chat_reports BEGIN SELECT RAISE(ABORT,'failure'); END");
 assert.throws(()=>detachChatIdentity(ctx,A),/failure/);
 assert.equal(db.prepare("SELECT author FROM chat_messages WHERE id='a'").get().author,A);
 assert.equal(db.prepare("SELECT name FROM chat_originals WHERE message_id='a'").get().name,'Alpha');
 db.exec('DROP TRIGGER fail_detach');
 assert.deepEqual(detachChatIdentity(ctx,A),{messages:1,reports:1});
});
test('deleted author cannot be sanctioned but report can be dismissed',async()=>{
 const {db,ctx}=fixture();detachChatIdentity(ctx,A);
 const output=[],ws={deserializeAttachment:()=>({chatAdmin:true}),send:s=>output.push(JSON.parse(s))};
 const env={CHAT_ADMIN_IDS:'admin',CHAT_ADMIN_KEY:'configured'};
 await handleChat(ctx,env,ws,{id:'admin'},{type:'chatModerate',reportId:'r1',action:'banChat'});
 assert.equal(output.at(-1).type,'chatError');
 await handleChat(ctx,env,ws,{id:'admin'},{type:'chatModerate',reportId:'r1',action:'dismiss'});
 assert.equal(db.prepare("SELECT status FROM chat_reports WHERE id='r1'").get().status,'dismiss');
});
