import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {handleChat,initChat} from '../pvp/chat.mjs';

function fixture(){
 const sql=new DatabaseSync(':memory:');
 // Schema as deployed before report timestamps were introduced.
 sql.exec("CREATE TABLE chat_reports(id TEXT PRIMARY KEY,reporter TEXT NOT NULL,message_id TEXT NOT NULL,reason TEXT NOT NULL,status TEXT NOT NULL DEFAULT 'open',UNIQUE(reporter,message_id)); INSERT INTO chat_reports(id,reporter,message_id,reason) VALUES('old','old-reporter','old-message','old reason')");
 const ctx={storage:{sql:{exec(q,...args){const statement=sql.prepare(q);const result=statement.columns().length?statement.all(...args):(statement.run(...args),[]);return {toArray:()=>result}}}}};
 return {sql,ctx};
}
test('añade fecha sin inventarla para reportes históricos y registra la fecha en los nuevos',async()=>{
 const {sql,ctx}=fixture();initChat(ctx);
 const old=sql.prepare("SELECT reporter,reason,status,created_at FROM chat_reports WHERE id='old'").get();
 assert.deepEqual({...old},{reporter:'old-reporter',reason:'old reason',status:'open',created_at:null});
 sql.prepare("INSERT INTO chat_messages(id,author,name,text,time,language) VALUES('msg','author','piloto','hola',?,'es')").run(Date.now()-3600000);
 const output=[],attachment={};const ws={deserializeAttachment:()=>attachment,serializeAttachment(){},send:data=>output.push(JSON.parse(data))};
 const before=Date.now();await handleChat(ctx,{},ws,{id:'new-reporter'},{type:'chatReport',id:'msg',reason:'revisar'});const after=Date.now();
 const fresh=sql.prepare("SELECT reporter,message_id,reason,status,created_at FROM chat_reports WHERE message_id='msg'").get();
 assert.equal(fresh.reporter,'new-reporter');assert.equal(fresh.reason,'revisar');assert.equal(fresh.status,'open');
 assert.ok(fresh.created_at>=before&&fresh.created_at<=after);assert.ok(fresh.created_at>sql.prepare("SELECT time FROM chat_messages WHERE id='msg'").get().time);
 assert.equal(output[0].type,'chatNotice');
 // Reinitialization after an object restart must keep both rows.
 initChat({storage:ctx.storage});assert.equal(sql.prepare('SELECT COUNT(*) n FROM chat_reports').get().n,2);
});
