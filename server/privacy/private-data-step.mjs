// A narrowly scoped, isolated-test operation. It must not be exposed to users
// or operators while the complete deletion workflow remains unverified.
// The request must have been created by the authenticated game session; merely
// knowing its reference is not an independent proof of an email sender's identity.
export async function removePrivateDataStep(db,accountId,requestId){
 const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
 if(!db||!uuid.test(accountId||'')||!uuid.test(requestId||''))throw Error('invalid_request');
 await db.prepare('INSERT INTO privacy_private_data_commands(account_id,request_id) VALUES(?,?)').bind(accountId,requestId).run();
 // Do not call this "account deleted": identity, shared data, rooms, copies,
 // providers, and the request itself remain to be handled.
 return {status:'private_step_applied',accountDeleted:false};
}
