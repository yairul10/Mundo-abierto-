import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {handleChat,initChat} from '../pvp/chat.mjs';

function fixture(){
 const db=new DatabaseSync(':memory:');
 const storage={sql:{exec(q,...args){const stmt=db.prepare(q);const result=stmt.columns().length?stmt.all(...args):(stmt.run(...args),[]);return {toArray:()=>result}}},transactionSync(fn){db.exec('BEGIN');try{const result=fn();db.exec('COMMIT');return result}catch(error){db.exec('ROLLBACK');throw error}}};
 const ctx={storage,getWebSockets:()=>[]};initChat(ctx);
 const now=Date.now(),message=db.prepare('INSERT INTO chat_messages(id,author,name,text,time,language) VALUES(?,?,?,?,?,?)');
 message.run('shared','author','Piloto','texto',now-90000000,'es');
 message.run('visible','author','Piloto','visible',now,'es');
 message.run('other','other','Otro','otra evidencia',now-90000000,'es');
 const report=db.prepare('INSERT INTO chat_reports(id,reporter,message_id,reason,created_at) VALUES(?,?,?,?,?)');
 report.run('r1','reporter1','shared','motivo 1',now);report.run('r2','reporter2','shared','motivo 2',now);
 report.run('r3','reporter1','visible','motivo 3',now);report.run('r4','reporter1','other','motivo 4',now);
 const original=db.prepare('INSERT INTO chat_originals VALUES(?,?,?)');const translation=db.prepare('INSERT INTO chat_translations VALUES(?,?,?)');
 for(const id of ['shared','visible','other']){original.run(id,'texto original','nombre');translation.run(id,'en','translated')}
 const output=[],attachment={chatAdmin:true};const ws={deserializeAttachment:()=>attachment,serializeAttachment(){},send:data=>output.push(JSON.parse(data))};
 const env={CHAT_ADMIN_IDS:'admin',CHAT_ADMIN_KEY:'configured'};
 return {db,ctx,ws,env,attachment,output};
}
const moderate=(f,id,action='purgeReport',player='admin')=>handleChat(f.ctx,f.env,f.ws,{id:player},{type:'chatModerate',reportId:id,action});
test('solo administración autorizada puede eliminar reportes manualmente',async()=>{
 const f=fixture();f.attachment.chatAdmin=false;await moderate(f,'r1');
 assert.equal(f.output.at(-1).type,'chatError');assert.equal(f.db.prepare('SELECT COUNT(*) n FROM chat_reports').get().n,4);
 f.attachment.chatAdmin=true;await moderate(f,'r1','purgeReport','other');
 assert.equal(f.output.at(-1).type,'chatError');assert.equal(f.db.prepare('SELECT COUNT(*) n FROM chat_reports').get().n,4);
});
test('conserva evidencia compartida hasta eliminar el último reporte y respeta mensajes visibles',async()=>{
 const f=fixture();await moderate(f,'r1');
 assert.equal(f.db.prepare("SELECT COUNT(*) n FROM chat_reports WHERE message_id='shared'").get().n,1);
 assert.ok(f.db.prepare("SELECT 1 FROM chat_originals WHERE message_id='shared'").get());
 assert.ok(f.db.prepare("SELECT 1 FROM chat_translations WHERE message_id='shared'").get());
 await moderate(f,'r2');
 for(const table of ['chat_messages','chat_originals','chat_translations']){
  const col=table==='chat_messages'?'id':'message_id';assert.equal(f.db.prepare(`SELECT 1 FROM ${table} WHERE ${col}=?`).get('shared'),undefined);
  assert.ok(f.db.prepare(`SELECT 1 FROM ${table} WHERE ${col}=?`).get('other'));
 }
 await moderate(f,'r3');assert.ok(f.db.prepare("SELECT 1 FROM chat_messages WHERE id='visible'").get());
 assert.ok(f.db.prepare("SELECT 1 FROM chat_originals WHERE message_id='visible'").get());
 assert.ok(f.db.prepare("SELECT 1 FROM chat_reports WHERE id='r4'").get());
 assert.equal(f.db.prepare("SELECT COUNT(*) n FROM chat_audit WHERE action='purgeReport'").get().n,3);
});
test('descartar no borra evidencia y un error revierte la eliminación manual',async()=>{
 const f=fixture();await moderate(f,'r4','dismiss');
 assert.equal(f.db.prepare("SELECT status FROM chat_reports WHERE id='r4'").get().status,'dismiss');
 assert.ok(f.db.prepare("SELECT 1 FROM chat_originals WHERE message_id='other'").get());
 f.db.exec("CREATE TRIGGER fail_original BEFORE DELETE ON chat_originals WHEN OLD.message_id='other' BEGIN SELECT RAISE(ABORT,'failure'); END;");
 await assert.rejects(moderate(f,'r4'),/failure/);
 assert.ok(f.db.prepare("SELECT 1 FROM chat_reports WHERE id='r4'").get());
 assert.ok(f.db.prepare("SELECT 1 FROM chat_messages WHERE id='other'").get());
});
test('el recorte habitual no elimina un mensaje que aún tiene reportes',async()=>{
 const f=fixture(),insert=f.db.prepare('INSERT INTO chat_messages(id,author,name,text,time,language) VALUES(?,?,?,?,?,?)'),now=Date.now();
 for(let n=0;n<505;n++)insert.run('new-'+n,'other','otro','prueba',now-100+n,'es');
 f.attachment.chatSentAt=0;
 await handleChat(f.ctx,f.env,f.ws,{id:'author',name:'Piloto'},{type:'chatSend',text:'nuevo',rulesVersion:1});
 assert.ok(f.db.prepare("SELECT 1 FROM chat_messages WHERE id='other'").get());
 assert.ok(f.db.prepare("SELECT 1 FROM chat_originals WHERE message_id='other'").get());
 assert.ok(f.db.prepare("SELECT 1 FROM chat_reports WHERE id='r4'").get());
});
test('permite consultar todos los reportes aun con más de cien y conserva la página al moderar',async()=>{
 const f=fixture(),insert=f.db.prepare('INSERT INTO chat_reports(id,reporter,message_id,reason,created_at) VALUES(?,?,?,?,?)');
 for(let i=0;i<110;i++)insert.run('bulk-'+String(i).padStart(3,'0'),'person-'+i,'visible','prueba',Date.now());
 await handleChat(f.ctx,f.env,f.ws,{id:'admin'},{type:'chatAdminList'});
 const first=f.output.at(-1);assert.equal(first.reports.length,100);assert.ok(first.next);
 await handleChat(f.ctx,f.env,f.ws,{id:'admin'},{type:'chatAdminList',before:first.next});
 const second=f.output.at(-1);assert.equal(second.reports.length,14);assert.equal(second.next,null);
 assert.equal(new Set([...first.reports,...second.reports].map(x=>x.id)).size,114);
 await handleChat(f.ctx,f.env,f.ws,{id:'admin'},{type:'chatModerate',reportId:second.reports[0].id,action:'purgeReport',before:first.next});
 assert.deepEqual(f.output.at(-1).before,first.next);assert.equal(f.output.at(-1).reports.length,13);
 await handleChat(f.ctx,f.env,f.ws,{id:'admin'},{type:'chatAdminList',before:{time:'malformed',id:'x'}});
 assert.equal(f.output.at(-1).type,'chatError');
});

test('privacy redaction prevents an in-flight translation from restoring text',async()=>{
 const f=fixture();const {translateChat}=await import('../pvp/chat-language.mjs');
 let finish,start;const waiting=new Promise(r=>finish=r),began=new Promise(r=>start=r);
 const env={CHAT_TRANSLATION_ENABLED:'true',AI:{async run(){start();await waiting;return {translated_text:'private text'}}}};
 const job=translateChat(f.ctx,env,{id:'visible',language:'es',text:'visible'},'fr');
 const rejected=assert.rejects(job,/message_unavailable/);
 await began;await moderate(f,'r3','privacyRedactMessage');finish();await rejected;
 assert.equal(f.db.prepare("SELECT COUNT(*) n FROM chat_translations WHERE message_id='visible'").get().n,0);
 assert.equal(f.db.prepare("SELECT COUNT(*) n FROM chat_reports WHERE id='r3'").get().n,1);
});
