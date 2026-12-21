// Explicitly invoked only in isolated tests until the full deletion workflow is ready.
export async function removeClanMembership(db,realm,accountId){
 if(!['normal','test'].includes(realm)||typeof accountId!=='string'||!/^[a-f0-9-]{36}$/i.test(accountId))throw Error('invalid_account');
 const current=await db.prepare('SELECT clan_id,role FROM clan_members WHERE realm=? AND account_id=?').bind(realm,accountId).first();
 if(!current)return {status:'no_membership'};
 await db.prepare('INSERT INTO privacy_clan_removals(realm,clan_id,account_id,expected_role) VALUES(?,?,?,?)').bind(realm,current.clan_id,accountId,current.role).run();
 return {status:'removed',clanId:current.clan_id};
}
