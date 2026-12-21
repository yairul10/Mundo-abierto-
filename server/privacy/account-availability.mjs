// Only callable after the identity service has verified the existing session.
// Missing account or a hold must never be treated as an active account.
export async function accountAvailable(db,playerId){
 const row=await db.prepare(`SELECT id FROM players WHERE id=? AND NOT EXISTS
  (SELECT 1 FROM privacy_account_holds WHERE player_id=players.id)`).bind(playerId).first();
 return !!row;
}
