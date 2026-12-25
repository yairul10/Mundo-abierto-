// Isolated prototype: preserves shared actions and creation receipts while
// unlinking a paused account. Other systems and indirect identity need review.
export async function preserveClanSharedRecords(db,accountId,requestId){
 const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
 if(!db||!uuid.test(accountId||'')||!uuid.test(requestId||''))throw Error('invalid_request');
 await db.prepare('INSERT INTO privacy_clan_shared_commands(account_id,request_id) VALUES(?,?)').bind(accountId,requestId).run();
 return {status:'shared_step_applied',accountDeleted:false};
}
