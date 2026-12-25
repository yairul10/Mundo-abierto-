// Isolated prototype. The deletion flow must already have placed a verified
// account on hold and must coordinate pending writes and room events.
export async function preserveClanInvitations(db,accountId,requestId){
 const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
 if(!db||!uuid.test(accountId||'')||!uuid.test(requestId||''))throw Error('invalid_request');
 await db.prepare('INSERT INTO privacy_clan_invitation_commands(account_id,request_id) VALUES(?,?)').bind(accountId,requestId).run();
 return {status:'invitation_step_applied',accountDeleted:false};
}
