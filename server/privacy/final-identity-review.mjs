import {inventoryD1Account} from './d1-account-inventory.mjs';

// Read-only operator aid. This does not authorize or perform deletion. It is
// intentionally blocked until external coverage and in-flight work have a
// verified protocol; no caller-provided boolean can bypass that limitation.
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const expected=['players','player_identities','privacy_account_holds','privacy_deletion_requests'];
export async function reviewFinalIdentity({db,accountId,requestId}){
 if(!db||!uuid.test(accountId||'')||!uuid.test(requestId||''))throw Error('invalid_review_input');
 const session=typeof db.withSession==='function'?db.withSession('first-primary'):db;
 const blockers=[];let inventory;
 try{
  const request=await session.prepare(`SELECT COUNT(*) AS n FROM players p JOIN privacy_account_holds h ON h.player_id=p.id JOIN privacy_deletion_requests r ON r.player_id=p.id WHERE p.id=? AND r.request_id=? AND r.status='pending'`).bind(accountId,requestId).first();
  if(!Number.isSafeInteger(request?.n)||request.n!==1)blockers.push({code:'active_request_and_hold_not_confirmed'});
 }catch{blockers.push({code:'request_check_unavailable'})}
 try{inventory=await inventoryD1Account(session,accountId)}catch{blockers.push({code:'database_inventory_unavailable'})}
 if(inventory){
  for(const table of inventory.missing)blockers.push({code:'missing_table',table});
  for(const table of inventory.unknown)blockers.push({code:'unknown_table',table});
  for(const {table} of inventory.errors)blockers.push({code:'table_check_unavailable',table});
  for(const [table,count] of Object.entries(inventory.counts))if(!expected.includes(table)&&count>0)blockers.push({code:'account_records_remaining',table,count});
  if(inventory.counts.players!==1)blockers.push({code:'account_record_not_confirmed'});
 }
 // A D1 snapshot cannot prove that all rooms or providers were found, nor that
 // writes already in flight have stopped. This is deliberately not a switch.
 blockers.push({code:'external_coverage_and_inflight_review_required'});
 return {status:'blocked',readyForDeletion:false,blockers};
}
