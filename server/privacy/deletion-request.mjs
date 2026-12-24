// The caller supplies the account obtained from the verified server session.
// A submitted reference is never evidence by itself; operators must look it up.
export async function createDeletionRequest(db, playerId, {now=Date.now(),makeId=()=>crypto.randomUUID()}={}) {
 if(typeof playerId!=='string'||!/^[a-f0-9-]{36}$/i.test(playerId))throw Error('invalid_account');
 if(!Number.isSafeInteger(now)||now<0)throw Error('invalid_time');
 const id=makeId();
 await db.prepare(`INSERT INTO privacy_deletion_requests(player_id,request_id,requested_at,status)
  SELECT ?,?,?,'pending' WHERE EXISTS(SELECT 1 FROM players p WHERE p.id=? AND NOT EXISTS
   (SELECT 1 FROM privacy_account_holds h WHERE h.player_id=p.id)) ON CONFLICT(player_id) DO UPDATE SET
  request_id=excluded.request_id,requested_at=excluded.requested_at,status='pending'
  WHERE privacy_deletion_requests.status='completed' AND EXISTS(SELECT 1 FROM players p WHERE p.id=excluded.player_id AND NOT EXISTS
   (SELECT 1 FROM privacy_account_holds h WHERE h.player_id=p.id))`).bind(playerId,id,now,playerId).run();
 const row=await db.prepare(`SELECT request_id,requested_at,status FROM privacy_deletion_requests WHERE player_id=? AND EXISTS
  (SELECT 1 FROM players p WHERE p.id=privacy_deletion_requests.player_id AND NOT EXISTS
   (SELECT 1 FROM privacy_account_holds h WHERE h.player_id=p.id))`).bind(playerId).first();
 if(!row||row.status!=='pending')throw Error('request_unavailable');
 return {reference:row.request_id,requestedAt:row.requested_at};
}
