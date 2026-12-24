// Isolated-test prototype only; callers must coordinate all sessions and writes.
// It removes the author ID, not personal data that may appear in message text.
export async function unlinkClanChatAuthor(db,accountId){
 if(typeof accountId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(accountId))throw Error('invalid_account');
 await db.prepare('INSERT INTO privacy_clan_chat_commands(account_id) VALUES(?)').bind(accountId).run();
 return {status:'author_unlinked'};
}

// Isolated-test prototype: only messages already unlinked from a deleted
// account are eligible. This has no scheduler or production entry point.
export async function pruneExpiredDeletedClanChat(db,now=Date.now()){
 const day=86400000;
 if(!Number.isSafeInteger(now)||now<day)throw Error('invalid_clock');
 const result=await db.prepare(`DELETE FROM clan_chat_messages
  WHERE author='deleted-account' AND created_at<=?`).bind(now-day).run();
 if(result?.success===false)throw Error('cleanup_failed');
 return {status:'cleanup_completed'};
}
