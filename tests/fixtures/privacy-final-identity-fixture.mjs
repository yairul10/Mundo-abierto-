// Local test fixture only. This is NOT a deletion operation for D1 or an API.
// External rooms, devices, retained text and providers are not covered here.
import {DatabaseSync} from 'node:sqlite';
const A='00000000-0000-4000-8000-000000000001';
const R='00000000-0000-4000-8000-000000000011';
const references={
 player_saves:['player_id'],player_backup_tests:['player_id'],player_light_backup_tests:['player_id'],
 save_audit:['player_id'],level_history:['player_id'],account_ship_grants:['player_id'],guest_credentials:['player_id'],
 gift_code_claims:['player_id'],gift_code_attempts:['player_id'],auto_pro_balances:['player_id'],auto_pro_usage:['player_id'],
 clan_members:['account_id'],clan_requests:['account_id'],clan_invitations:['account_id','invited_by'],
 clan_admin_actions:['actor_id','target_id'],clan_chat_messages:['author'],clan_mission_events:['account_id'],
 clan_creation_payments:['account_id'],clan_creation_receipts:['account_id'],privacy_account_rooms:['account_id'],
 privacy_clan_chat_commands:['account_id'],privacy_private_data_commands:['account_id'],privacy_clan_mission_commands:['account_id'],
 privacy_clan_invitation_commands:['account_id'],privacy_clan_shared_commands:['account_id'],privacy_clan_removals:['account_id']
};
export function removeFixedFixtureIdentity(sql,accountId,requestId){
 if(accountId!==A||requestId!==R)throw Error('fixture_accounts_only');
 if(!(sql instanceof DatabaseSync))throw Error('invalid_fixture');
 const databases=sql.prepare('PRAGMA database_list').all();
 if(databases.length!==1||databases[0].name!=='main'||databases[0].file!=='')throw Error('in_memory_fixture_required');
 sql.exec('BEGIN IMMEDIATE');
 try{
  const held=sql.prepare("SELECT 1 FROM players p JOIN privacy_account_holds h ON h.player_id=p.id JOIN privacy_deletion_requests r ON r.player_id=p.id WHERE p.id=? AND r.request_id=? AND r.status='pending'").get(A,R);
  if(!held)throw Error('fixture_hold_or_request_missing');
  for(const [table,columns] of Object.entries(references)){
   const where=columns.map(col=>`"${col}"=?`).join(' OR ');
   if(sql.prepare(`SELECT COUNT(*) AS n FROM "${table}" WHERE ${where}`).get(...columns.map(()=>A)).n)throw Error('fixture_references_remaining:'+table);
  }
  if(sql.prepare('SELECT COUNT(*) AS n FROM privacy_web_google_flows').get().n)throw Error('fixture_web_flow_remaining');
  sql.prepare('DELETE FROM player_identities WHERE player_id=?').run(A);
  sql.prepare('DELETE FROM privacy_deletion_requests WHERE player_id=? AND request_id=?').run(A,R);
  sql.prepare('DELETE FROM privacy_account_holds WHERE player_id=?').run(A);
  const removed=sql.prepare('DELETE FROM players WHERE id=?').run(A);
  if(removed.changes!==1)throw Error('fixture_player_missing');
  sql.exec('COMMIT');return {status:'fixture_identity_removed'};
 }catch(error){sql.exec('ROLLBACK');throw error}
}
