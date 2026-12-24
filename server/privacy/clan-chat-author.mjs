// Isolated-test prototype only; callers must coordinate all sessions and writes.
// It removes the author ID, not personal data that may appear in message text.
export async function unlinkClanChatAuthor(db,accountId){
 if(typeof accountId!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(accountId))throw Error('invalid_account');
 await db.prepare('INSERT INTO privacy_clan_chat_commands(account_id) VALUES(?)').bind(accountId).run();
 return {status:'author_unlinked'};
}
