// Shared staging guard for the existing guest backup services. Requires
// privacy_account_holds to be installed before either Worker is deployed.
const tables=new Set(['player_backup_tests','player_light_backup_tests']);
export const primarySession=db=>typeof db?.withSession==='function'?db.withSession('first-primary'):db;
export async function activeGuest(db,tokenHash){
 return db.prepare(`SELECT g.player_id FROM guest_credentials g JOIN players p ON p.id=g.player_id
  WHERE g.token_hash=? AND g.revoked_at IS NULL AND NOT EXISTS
  (SELECT 1 FROM privacy_account_holds h WHERE h.player_id=p.id)`).bind(tokenHash).first();
}
export async function saveGuestBackup(db,{table,playerId,tokenHash,payload,bytes}){
 if(!tables.has(table))throw Error('invalid_backup_table');
 // Repeat the credential and hold checks in the same statement as the write:
 // a pause or revocation can arrive while the request body is being read.
 return db.prepare(`INSERT INTO "${table}"(player_id,payload,bytes,updated_at)
  SELECT ?,?,?,CURRENT_TIMESTAMP WHERE EXISTS(SELECT 1 FROM guest_credentials g JOIN players p ON p.id=g.player_id
   WHERE g.token_hash=? AND g.player_id=? AND g.revoked_at IS NULL AND NOT EXISTS
   (SELECT 1 FROM privacy_account_holds h WHERE h.player_id=p.id))
  ON CONFLICT(player_id) DO UPDATE SET payload=excluded.payload,bytes=excluded.bytes,updated_at=CURRENT_TIMESTAMP
  WHERE EXISTS(SELECT 1 FROM guest_credentials g JOIN players p ON p.id=g.player_id
   WHERE g.token_hash=? AND g.player_id=excluded.player_id AND g.revoked_at IS NULL AND NOT EXISTS
   (SELECT 1 FROM privacy_account_holds h WHERE h.player_id=p.id)) RETURNING player_id`).bind(playerId,payload,bytes,tokenHash,playerId,tokenHash).first();
}
