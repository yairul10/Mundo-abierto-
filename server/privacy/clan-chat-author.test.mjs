import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {unlinkClanChatAuthor,pruneExpiredDeletedClanChat} from './clan-chat-author.mjs';
import cron,{runClanCleanup} from './clan-chat-cron.mjs';
import {clanChat} from '../clans/chat.mjs';

const id=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
function fixture(){
 const sql=new DatabaseSync(':memory:');sql.exec('PRAGMA foreign_keys=ON');
 for(const path of ['../clans/migrations/0001-clans.sql','../clans/migrations/0005-clan-chat.sql','./0003-account-holds.sql','./0006-clan-chat-authors.sql'])sql.exec(readFileSync(new URL(path,import.meta.url),'utf8'));
 for(const realm of ['normal','test']){
  sql.prepare('INSERT INTO clans(realm,id,name,name_key,tag,created_at) VALUES(?,?,?,?,?,?)').run(realm,'one','one','one','ONE',1);
  sql.prepare('INSERT INTO clan_chat_messages VALUES(?,?,?,?,?,?)').run(realm,'one','from-deleted',id(1),'Hola a todos',999);
  sql.prepare('INSERT INTO clan_chat_messages VALUES(?,?,?,?,?,?)').run(realm,'one','from-other',id(2),'Hola',1000);
 }
 sql.prepare('INSERT INTO clan_members VALUES(?,?,?,?,?)').run('normal',id(2),'one','leader',1);
 const db={prepare(q){return {bind(...a){return {
  async run(){return sql.prepare(q).run(...a)},async first(){return sql.prepare(q).get(...a)||null},async all(){return {results:sql.prepare(q).all(...a)}}
 }}}},async batch(statements){return Promise.all(statements.map(s=>s.all()))}};
 return {sql,db};
}
test('conserva texto y tiempo, desvincula ambos ámbitos y presenta un nombre claro',async()=>{
 const {sql,db}=fixture();sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1);
 assert.deepEqual(await unlinkClanChatAuthor(db,id(1)),{status:'author_unlinked'});
 for(const realm of ['normal','test']){
  assert.deepEqual({...sql.prepare('SELECT author,text,created_at FROM clan_chat_messages WHERE realm=? AND id=?').get(realm,'from-deleted')},{author:'deleted-account',text:'Hola a todos',created_at:999});
  assert.equal(sql.prepare('SELECT author FROM clan_chat_messages WHERE realm=? AND id=?').get(realm,'from-other').author,id(2));
 }
 const visible=await clanChat(db,'normal',id(2),{action:'history',clanId:'one'},1001);
 assert.equal(visible.messages.find(m=>m.id==='from-deleted').name,'Cuenta eliminada');
 assert.equal(visible.messages.find(m=>m.id==='from-deleted').text,'Hola a todos');
 assert.match(visible.messages.find(m=>m.id==='from-other').name,/^Piloto #/);
 const later=await clanChat(db,'normal',id(2),{action:'history',clanId:'one'},86401000);
 assert.equal(later.messages.length,0);
 await assert.rejects(clanChat(db,'normal',id(1),{action:'history',clanId:'one'},1001),/clan_chat_forbidden/);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM privacy_clan_chat_commands').get().n,0);
 await unlinkClanChatAuthor(db,id(1));
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_chat_messages').get().n,4);
});
test('rechaza sin pausa o si queda alguna membresía, sin cambiar mensajes',async()=>{
 const {sql,db}=fixture();
 await assert.rejects(unlinkClanChatAuthor(db,id(1)),/account_not_paused/);
 sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1);
 sql.prepare('INSERT INTO clan_members VALUES(?,?,?,?,?)').run('test',id(1),'one','member',1);
 await assert.rejects(unlinkClanChatAuthor(db,id(1)),/membership_remaining/);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_chat_messages WHERE author=?').get(id(1)).n,2);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM privacy_clan_chat_commands').get().n,0);
 await assert.rejects(unlinkClanChatAuthor(db,'deleted-account'),/invalid_account/);
});
test('un fallo revierte los cambios en todos los ámbitos',async()=>{
 const {sql,db}=fixture();sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1);
 sql.exec("CREATE TRIGGER fail_privacy_chat BEFORE UPDATE OF author ON clan_chat_messages WHEN OLD.realm='test' BEGIN SELECT RAISE(ABORT,'simulated_failure'); END;");
 await assert.rejects(unlinkClanChatAuthor(db,id(1)),/simulated_failure/);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_chat_messages WHERE author=?').get(id(1)).n,2);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM privacy_clan_chat_commands').get().n,0);
});
test('elimina físicamente solo mensajes desvinculados después del tiempo visible de 24 horas',async()=>{
 const {sql,db}=fixture();sql.prepare('INSERT INTO privacy_account_holds VALUES(?,?)').run(id(1),1);
 sql.prepare('INSERT INTO clan_chat_messages VALUES(?,?,?,?,?,?)').run('normal','one','recent',id(1),'Mensaje reciente',1001);
 await unlinkClanChatAuthor(db,id(1));
 await pruneExpiredDeletedClanChat(db,86401000);
 for(const realm of ['normal','test']){
  assert.equal(sql.prepare('SELECT id FROM clan_chat_messages WHERE realm=? AND id=?').get(realm,'from-deleted'),undefined);
  assert.equal(sql.prepare('SELECT author FROM clan_chat_messages WHERE realm=? AND id=?').get(realm,'from-other').author,id(2));
 }
 assert.equal(sql.prepare('SELECT text FROM clan_chat_messages WHERE id=?').get('recent').text,'Mensaje reciente');
 await pruneExpiredDeletedClanChat(db,86401001);
 assert.equal(sql.prepare('SELECT id FROM clan_chat_messages WHERE id=?').get('recent'),undefined);
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_chat_messages').get().n,2);
 await assert.rejects(pruneExpiredDeletedClanChat(db,Infinity),/invalid_clock/);
});
test('limita cada ejecución, conserva mensajes ajenos y retoma los pendientes',async()=>{
 const {sql,db}=fixture();
 const insert=sql.prepare('INSERT INTO clan_chat_messages VALUES(?,?,?,?,?,?)');
 for(let i=0;i<2501;i++)insert.run('normal','one','old-'+i,'deleted-account','hola',1);
 insert.run('normal','one','new','deleted-account','todavía visible',1001);
 const first=await runClanCleanup(db,86401000);
 assert.deepEqual(first,{deleted:2500,backlogPossible:true});
 assert.equal(sql.prepare("SELECT COUNT(*) n FROM clan_chat_messages WHERE id LIKE 'old-%'").get().n,1);
 assert.deepEqual(await runClanCleanup(db,86401000),{deleted:1,backlogPossible:false});
 assert.equal(sql.prepare('SELECT text FROM clan_chat_messages WHERE id=?').get('new').text,'todavía visible');
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_chat_messages WHERE author IN (?,?)').get(id(1),id(2)).n,4);
 const plan=sql.prepare("EXPLAIN QUERY PLAN SELECT rowid FROM clan_chat_messages WHERE author='deleted-account' AND created_at<=? ORDER BY created_at,rowid LIMIT ?").all(1000,500);
 assert.ok(plan.some(row=>row.detail.includes('privacy_expired_clan_chat')));
});
test('la tarea programada está desactivada por defecto y propaga errores',async()=>{
 await cron.scheduled({},{});
 await assert.rejects(cron.scheduled({},{PRIVACY_CLAN_CLEANUP_ENABLED:'true'}),/privacy_database_missing/);
 const failed={prepare(){throw Error('database_unavailable')}};
 await assert.rejects(cron.scheduled({},{PRIVACY_CLAN_CLEANUP_ENABLED:'true',PRIVACY_DB:failed}),/database_unavailable/);
});
test('la tarea activada borra solo mensajes vencidos y se puede ejecutar de nuevo',async()=>{
 const {sql,db}=fixture();
 sql.prepare('INSERT INTO clan_chat_messages VALUES(?,?,?,?,?,?)').run('normal','one','cron-old','deleted-account','prueba',Date.now()-86401000);
 sql.prepare('INSERT INTO clan_chat_messages VALUES(?,?,?,?,?,?)').run('normal','one','cron-new','deleted-account','reciente',Date.now());
 const originalLog=console.log;const logs=[];console.log=entry=>logs.push(JSON.parse(entry));
 try{
  await cron.scheduled({},{PRIVACY_CLAN_CLEANUP_ENABLED:'true',PRIVACY_DB:db});
  await cron.scheduled({},{PRIVACY_CLAN_CLEANUP_ENABLED:'true',PRIVACY_DB:db});
 }finally{console.log=originalLog}
 assert.equal(sql.prepare('SELECT id FROM clan_chat_messages WHERE id=?').get('cron-old'),undefined);
 assert.equal(sql.prepare('SELECT id FROM clan_chat_messages WHERE id=?').get('cron-new').id,'cron-new');
 assert.equal(sql.prepare('SELECT COUNT(*) n FROM clan_chat_messages WHERE author IN (?,?)').get(id(1),id(2)).n,4);
 assert.deepEqual(logs.map(x=>x.deleted),[1,0]);
 assert.ok(logs.every(x=>x.event==='privacy_clan_cleanup'&&!JSON.stringify(x).includes('cron-old')));
});
