// Read-only preflight. This returns counts and schema names, never row contents.
// Presence in shared records, snapshots, derived IDs and other services requires
// independent review. Do not treat this inventory as a deletion authorization.
const columns={players:['id'],player_identities:['player_id'],player_saves:['player_id'],player_backup_tests:['player_id'],player_light_backup_tests:['player_id'],save_audit:['player_id'],level_history:['player_id'],account_ship_grants:['player_id'],guest_credentials:['player_id'],gift_code_claims:['player_id'],gift_code_attempts:['player_id'],auto_pro_balances:['player_id'],auto_pro_usage:['player_id'],clan_members:['account_id'],clan_requests:['account_id'],clan_invitations:['account_id','invited_by'],clan_admin_actions:['actor_id','target_id'],clan_chat_messages:['author'],clan_mission_events:['account_id'],clan_creation_payments:['account_id'],clan_creation_receipts:['account_id'],privacy_account_holds:['player_id'],privacy_account_rooms:['account_id'],privacy_deletion_requests:['player_id'],privacy_clan_chat_commands:['account_id'],privacy_private_data_commands:['account_id'],privacy_clan_mission_commands:['account_id'],privacy_clan_invitation_commands:['account_id'],privacy_clan_shared_commands:['account_id'],privacy_clan_removals:['account_id']};
// Web-flow records have no account column, but are still flagged for review:
// a temporary browser correlation can exist until the flow expires.
const shared=new Set(['clans','gift_codes','gift_code_retired_uses','clan_war_points','guest_registration_limits','privacy_web_google_flows','clan_retired_mission_events']);
export async function inventoryD1Account(db,accountId){
 if(!db||!/^[a-f0-9-]{36}$/i.test(accountId||''))throw Error('invalid_account');
 const result=await db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all();
 if(!Array.isArray(result?.results)||result.results.some(r=>typeof r.name!=='string'))throw Error('invalid_schema');
 const names=new Set(result.results.map(r=>r.name)),report={counts:{},missing:[],unknown:[],shared:[],errors:[],coverageVerified:false};
 for(const [name,cols] of Object.entries(columns)){
  if(!names.has(name)){report.missing.push(name);continue}
  try{const where=cols.map(c=>`"${c}"=?`).join(' OR '),row=await db.prepare(`SELECT COUNT(*) AS n FROM "${name}" WHERE ${where}`).bind(...cols.map(()=>accountId)).first();if(!Number.isSafeInteger(row?.n)||row.n<0)throw Error('invalid_count');report.counts[name]=row.n}
  catch{report.errors.push({table:name,stage:'count'})}
 }
 for(const name of names){if(shared.has(name))report.shared.push(name);else if(!Object.hasOwn(columns,name)&&!name.startsWith('sqlite_')&&!name.startsWith('_cf_'))report.unknown.push(name)}
 return report;
}

