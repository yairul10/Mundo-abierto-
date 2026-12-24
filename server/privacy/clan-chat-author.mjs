// Isolated-test prototype only; callers must coordinate all sessions and writes.
// It removes the author ID, not personal data that may appear in message text.
export async function unlinkClanChatAuthor(db,accountId){
 if(typeof accountId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(accountId))throw Error('invalid_account');
 await db.prepare('INSERT INTO privacy_clan_chat_commands(account_id) VALUES(?)').bind(accountId).run();
 return {status:'author_unlinked'};
}

// Isolated-test prototype: only messages already unlinked from a deleted
// account are eligible. This has no scheduler or production entry point.
export async function pruneExpiredDeletedClanChat(db,now=Date.now(),limit=500){
 const day=86400000;
 if(!Number.isSafeInteger(now)||now<day)throw Error('invalid_clock');
 if(!Number.isInteger(limit)||limit<1||limit>500)throw Error('invalid_limit');
 const result=await db.prepare(`DELETE FROM clan_chat_messages WHERE rowid IN (
  SELECT rowid FROM clan_chat_messages WHERE author='deleted-account' AND created_at<=?
  ORDER BY created_at,rowid LIMIT ?
 )`).bind(now-day,limit).run();
 if(result?.success===false)throw Error('cleanup_failed');
 const changes=result?.meta?.changes??result?.changes;
 if(!Number.isInteger(changes)||changes<0||changes>limit)throw Error('cleanup_result_invalid');
 return {status:'cleanup_completed',deleted:changes};
}
