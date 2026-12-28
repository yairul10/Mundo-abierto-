import {censorChat,chatLanguage,CHAT_LANGUAGES,translateChat} from './chat-language.mjs';
export const CHAT_RULES_VERSION=1;
const initialized=new WeakSet();
const rows=(ctx,q,...args)=>ctx.storage.sql.exec(q,...args).toArray();
export function initChat(ctx){
 if(initialized.has(ctx.storage))return;
 ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS chat_messages(id TEXT PRIMARY KEY,author TEXT NOT NULL,name TEXT NOT NULL,text TEXT NOT NULL,time INTEGER NOT NULL,deleted INTEGER NOT NULL DEFAULT 0)');
 ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS chat_reports(id TEXT PRIMARY KEY,reporter TEXT NOT NULL,message_id TEXT NOT NULL,reason TEXT NOT NULL,status TEXT NOT NULL DEFAULT \'open\',UNIQUE(reporter,message_id))');
 ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS chat_blocks(owner TEXT NOT NULL,target TEXT NOT NULL,PRIMARY KEY(owner,target))');
 ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS chat_sanctions(target TEXT PRIMARY KEY,until INTEGER NOT NULL,reason TEXT NOT NULL)');
 ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS chat_audit(id TEXT PRIMARY KEY,actor TEXT NOT NULL,action TEXT NOT NULL,target TEXT NOT NULL,time INTEGER NOT NULL)');
 ctx.storage.sql.exec('CREATE INDEX IF NOT EXISTS chat_message_time ON chat_messages(time)');
 if(!rows(ctx,'PRAGMA table_info(chat_messages)').some(c=>c.name==='language'))ctx.storage.sql.exec("ALTER TABLE chat_messages ADD COLUMN language TEXT NOT NULL DEFAULT 'es'");
 // Existing reports keep an unknown date. Never infer or expire them from the
 // message time: they may have been reported much later.
 if(!rows(ctx,'PRAGMA table_info(chat_reports)').some(c=>c.name==='created_at'))ctx.storage.sql.exec('ALTER TABLE chat_reports ADD COLUMN created_at INTEGER');
 ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS chat_originals(message_id TEXT PRIMARY KEY,text TEXT NOT NULL,name TEXT NOT NULL)');
 ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS chat_translations(message_id TEXT NOT NULL,language TEXT NOT NULL,text TEXT NOT NULL,PRIMARY KEY(message_id,language))');
 ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS chat_translation_budget(day TEXT PRIMARY KEY,used INTEGER NOT NULL)');
 initialized.add(ctx.storage);
}
const reply=(ws,data)=>ws.send(JSON.stringify(data));
function broadcast(ctx,data,author){for(const peer of ctx.getWebSockets()){const id=peer.deserializeAttachment()?.id;if(!id)continue;if(author&&rows(ctx,'SELECT 1 FROM chat_blocks WHERE owner=? AND target=?',id,author).length)continue;try{reply(peer,data)}catch{}}}
export async function handleChat(ctx,env,ws,p,m){
 if(typeof m.type!=='string'||!m.type.startsWith('chat'))return false;
 initChat(ctx);const now=Date.now(),a=ws.deserializeAttachment();
 const adminAllowed=String(env.CHAT_ADMIN_IDS||'').split(',').map(id=>id.trim()).includes(p.id);
 const error=error=>{reply(ws,{type:'chatError',error});return true};
 if(m.type==='chatAdminAuth'){
  if(now-(a.chatAuthAt||0)<5000)return error('Espera antes de volver a intentar.');a.chatAuthAt=now;ws.serializeAttachment(a);
  if(!adminAllowed)return error('Esta cuenta no tiene permisos de administrador.');
  if(!env.CHAT_ADMIN_KEY||typeof m.key!=='string'||m.key.length>256)return error('Administración no disponible.');
  const digest=async v=>new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(v)));
  const x=await digest(m.key),y=await digest(env.CHAT_ADMIN_KEY);let diff=0;for(let i=0;i<x.length;i++)diff|=x[i]^y[i];
  if(diff)return error('Clave incorrecta.');a.chatAdmin=true;ws.serializeAttachment(a);reply(ws,{type:'chatAdminReady'});return true;
 }
 if(m.type==='chatAdminList'||m.type==='chatModerate'){
  if(!a.chatAdmin||!adminAllowed||!env.CHAT_ADMIN_KEY)return error('Sin permisos.');
  const before=m.before??null;
  if(before!==null&&(!Number.isSafeInteger(before?.time)||typeof before?.id!=='string'||before.id.length<1||before.id.length>128))return error('Página inválida.');
  if(m.type==='chatModerate'){
   const r=rows(ctx,'SELECT r.*,m.author,m.name,m.time,m.deleted AS message_deleted,COALESCE(o.text,m.text) AS text FROM chat_reports r JOIN chat_messages m ON m.id=r.message_id LEFT JOIN chat_originals o ON o.message_id=m.id WHERE r.id=?',String(m.reportId||''))[0];
   if(!r)return error('Reporte no encontrado.');
   if(!['dismiss','delete','muteHour','muteDay','banChat','unmute','purgeReport','privacyRedactMessage','privacyRedactReason'].includes(m.action))return error('Acción inválida.');
   if(r.author.startsWith('deleted-message:')&&['muteHour','muteDay','banChat','unmute'].includes(m.action))return error('La cuenta fue eliminada.');
   ctx.storage.transactionSync(()=>{
    if(m.action==='privacyRedactMessage'||m.action==='privacyRedactReason'){
     const replacement='Contenido retirado por privacidad';
     if(m.action==='privacyRedactMessage'){
      ctx.storage.sql.exec('UPDATE chat_messages SET text=?,deleted=1 WHERE id=?',replacement,r.message_id);
      ctx.storage.sql.exec('UPDATE chat_originals SET text=? WHERE message_id=?',replacement,r.message_id);
      ctx.storage.sql.exec('DELETE FROM chat_translations WHERE message_id=?',r.message_id);
     }else{
      ctx.storage.sql.exec('UPDATE chat_reports SET reason=? WHERE id=?',replacement,r.id);
      ctx.storage.sql.exec('UPDATE chat_sanctions SET reason=? WHERE target=? AND reason=?',replacement,r.author,r.reason);
     }
     ctx.storage.sql.exec('INSERT INTO chat_audit VALUES(?,?,?,?,?)',crypto.randomUUID(),p.id,m.action,r.id,now);
    }else if(m.action==='purgeReport'){
     ctx.storage.sql.exec('DELETE FROM chat_reports WHERE id=?',r.id);
     // Retain messages still visible and evidence needed by another report.
     if((r.message_deleted||r.time<=now-86400000)&&!rows(ctx,'SELECT 1 FROM chat_reports WHERE message_id=? LIMIT 1',r.message_id).length){
      ctx.storage.sql.exec('DELETE FROM chat_originals WHERE message_id=?',r.message_id);
      ctx.storage.sql.exec('DELETE FROM chat_translations WHERE message_id=?',r.message_id);
      ctx.storage.sql.exec('DELETE FROM chat_messages WHERE id=?',r.message_id);
     }
     ctx.storage.sql.exec('INSERT INTO chat_audit VALUES(?,?,?,?,?)',crypto.randomUUID(),p.id,m.action,r.id,now);
    }else{
     if(m.action==='delete')ctx.storage.sql.exec('UPDATE chat_messages SET deleted=1 WHERE id=?',r.message_id);
     if(['muteHour','muteDay','banChat'].includes(m.action))ctx.storage.sql.exec('INSERT INTO chat_sanctions VALUES(?,?,?) ON CONFLICT(target) DO UPDATE SET until=excluded.until,reason=excluded.reason',r.author,m.action==='banChat'?Number.MAX_SAFE_INTEGER:now+(m.action==='muteHour'?3600000:86400000),r.reason);
     if(m.action==='unmute')ctx.storage.sql.exec('DELETE FROM chat_sanctions WHERE target=?',r.author);
     ctx.storage.sql.exec('UPDATE chat_reports SET status=? WHERE id=?',m.action,r.id);
     ctx.storage.sql.exec('INSERT INTO chat_audit VALUES(?,?,?,?,?)',crypto.randomUUID(),p.id,m.action,r.author,now);
    }
   });
   if(m.action==='delete'||m.action==='privacyRedactMessage')broadcast(ctx,{type:'chatDeleted',id:r.message_id});
  }
  const reports=rows(ctx,`SELECT r.*,m.author,m.name,COALESCE(o.text,m.text) AS text,m.time FROM chat_reports r
   JOIN chat_messages m ON m.id=r.message_id LEFT JOIN chat_originals o ON o.message_id=m.id
   WHERE (? IS NULL OR m.time<? OR (m.time=? AND r.id<?)) ORDER BY m.time DESC,r.id DESC LIMIT 101`,before?.time??null,before?.time??null,before?.time??null,before?.id??null);
  const page=reports.slice(0,100),last=page.at(-1);
  reply(ws,{type:'chatReports',reports:page,before,next:reports.length>100?{time:last.time,id:last.id}:null});return true;
 }
 if(m.type==='chatTranslate'){
  if(!CHAT_LANGUAGES.includes(m.language))return error('Idioma no compatible.');
  const latest=ws.deserializeAttachment();if(now-(latest.chatTranslationAt||0)<1000)return error('Espera un segundo entre traducciones.');latest.chatTranslationAt=now;ws.serializeAttachment(latest);
  const message=rows(ctx,'SELECT id,author,text,language FROM chat_messages WHERE id=? AND deleted=0',String(m.id||''))[0];
  const denied=()=>!message||rows(ctx,'SELECT 1 FROM chat_blocks WHERE owner=? AND target=?',p.id,message.author).length||!rows(ctx,'SELECT id FROM chat_messages WHERE id=? AND deleted=0',message.id).length;
  if(denied())return true;
  try{const text=await translateChat(ctx,env,{...message,text:censorChat(message.text)},m.language);if(!denied())reply(ws,{type:'chatTranslation',id:message.id,language:m.language,text})}
  catch{reply(ws,{type:'chatTranslationUnavailable',id:message.id})}return true;
 }
 if(m.type==='chatHistory'){
  const messages=rows(ctx,'SELECT id,author,name,text,time,language FROM chat_messages WHERE deleted=0 AND time>? AND author NOT IN (SELECT target FROM chat_blocks WHERE owner=?) ORDER BY time DESC LIMIT 50',now-86400000,p.id).reverse();
  reply(ws,{type:'chatHistory',messages:messages.map(m=>({...m,name:censorChat(m.name),text:censorChat(m.text)})),translationAvailable:env.CHAT_TRANSLATION_ENABLED==='true'&&!!env.AI,blocks:rows(ctx,'SELECT target FROM chat_blocks WHERE owner=?',p.id).map(r=>r.target)});return true;
 }
 if(m.type==='chatBlock'){
  if(typeof m.target!=='string'||m.target.length>64||m.target===p.id||m.target.startsWith('deleted-message:'))return error('Jugador inválido.');
  if(m.block===false)ctx.storage.sql.exec('DELETE FROM chat_blocks WHERE owner=? AND target=?',p.id,m.target);
  else{if(rows(ctx,'SELECT target FROM chat_blocks WHERE owner=?',p.id).length>=200)return error('Límite de bloqueos alcanzado.');ctx.storage.sql.exec('INSERT OR IGNORE INTO chat_blocks VALUES(?,?)',p.id,m.target)}
  reply(ws,{type:'chatBlocked',target:m.target,block:m.block!==false});return true;
 }
 if(m.type==='chatReport'){
  const reason=String(m.reason||'').trim().slice(0,200),id=String(m.id||'');
  if(!reason||!rows(ctx,'SELECT id FROM chat_messages WHERE id=?',id).length)return error('Elige un mensaje y un motivo.');
  if(rows(ctx,'SELECT id FROM chat_reports WHERE reporter=? AND message_id=?',p.id,id).length)return error('Ya reportaste este mensaje.');
  if(now-(a.chatReportAt||0)<10000)return error('Espera unos segundos entre reportes.');a.chatReportAt=now;ws.serializeAttachment(a);
  ctx.storage.sql.exec('INSERT OR IGNORE INTO chat_reports(id,reporter,message_id,reason,created_at) VALUES(?,?,?,?,?)',crypto.randomUUID(),p.id,id,reason,now);reply(ws,{type:'chatNotice',text:'Reporte guardado para revisión.'});return true;
 }
 if(m.type==='chatSend'){
  if(!env.CHAT_ADMIN_KEY||!String(env.CHAT_ADMIN_IDS||'').trim())return error('Chat pendiente de activar por el administrador.');
  if(m.rulesVersion!==CHAT_RULES_VERSION)return error('Acepta las reglas del chat.');
  const sanction=rows(ctx,'SELECT until FROM chat_sanctions WHERE target=?',p.id)[0];if(sanction?.until>now)return error('Tu cuenta está silenciada en este chat.');
  if(now-(a.chatSentAt||0)<2000)return error('Espera 2 segundos entre mensajes.');
  if(typeof m.text!=='string'||m.text.length>240)return error('Máximo 240 caracteres.');
  const text=m.text.normalize('NFKC').replace(/[\p{Cc}\p{Cf}]/gu,' ').trim();if(!text)return error('Escribe un mensaje.');
  if(/(?:https?:\/\/|www\.)/i.test(text))return error('No se permiten enlaces.');
  a.chatSentAt=now;ws.serializeAttachment(a);const message={id:crypto.randomUUID(),author:p.id,name:censorChat(p.name),text:censorChat(text),language:chatLanguage(m.language),time:now};
  ctx.storage.transactionSync(()=>{
   ctx.storage.sql.exec('INSERT INTO chat_messages(id,author,name,text,time,language) VALUES(?,?,?,?,?,?)',message.id,p.id,message.name,message.text,now,message.language);
   ctx.storage.sql.exec('INSERT INTO chat_originals VALUES(?,?,?)',message.id,text,p.name);
  });
  // Keep reported evidence, but bound unreported history to the last 500 messages.
  ctx.storage.sql.exec('DELETE FROM chat_messages WHERE id NOT IN (SELECT id FROM chat_messages ORDER BY time DESC LIMIT 500) AND id NOT IN (SELECT message_id FROM chat_reports)');
  ctx.storage.sql.exec('DELETE FROM chat_originals WHERE message_id NOT IN (SELECT id FROM chat_messages)');
  ctx.storage.sql.exec('DELETE FROM chat_translations WHERE message_id NOT IN (SELECT id FROM chat_messages)');
  broadcast(ctx,{type:'chatMessage',message},p.id);return true;
 }
 return error('Acción de chat inválida.');
}

// Internal deletion step. Caller must hold the account and drain its chat actions first.
// Pass the exact stored author identifier, not a client-supplied value.
export function detachChatIdentity(ctx,authorId){
 if(typeof authorId!=='string'||!(/^[a-f0-9]{24}$/i.test(authorId)||/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(authorId)))throw Error('invalid_chat_identity');
 initChat(ctx);
 return ctx.storage.transactionSync(()=>{
  const messages=rows(ctx,'SELECT id FROM chat_messages WHERE author=?',authorId).length;
  const reports=rows(ctx,'SELECT id FROM chat_reports WHERE reporter=?',authorId).length;
  ctx.storage.sql.exec("UPDATE chat_originals SET name='Cuenta eliminada' WHERE message_id IN (SELECT id FROM chat_messages WHERE author=?)",authorId);
  ctx.storage.sql.exec("UPDATE chat_messages SET name='Cuenta eliminada',author='deleted-message:'||id WHERE author=?",authorId);
  ctx.storage.sql.exec("UPDATE chat_reports SET reporter='deleted-report:'||id WHERE reporter=?",authorId);
  ctx.storage.sql.exec('DELETE FROM chat_blocks WHERE owner=? OR target=?',authorId,authorId);
  ctx.storage.sql.exec('DELETE FROM chat_sanctions WHERE target=?',authorId);
  ctx.storage.sql.exec("UPDATE chat_audit SET actor='Cuenta eliminada' WHERE actor=?",authorId);
  ctx.storage.sql.exec("UPDATE chat_audit SET target='Cuenta eliminada' WHERE target=? AND action<>'purgeReport'",authorId);
  return {messages,reports};
 });
}
