const accountPattern=/^[a-f0-9-]{36}$/i,roomPattern=/^[a-f0-9]{64}$/i;
// Register before a room can write data. The hold check and registration are
// one statement so a pause cannot be interleaved between them.
export async function registerAccountRoom(db,accountId,roomId){
 if(!db||!accountPattern.test(accountId||'')||!roomPattern.test(roomId||''))throw Error('invalid_room_registration');
 const row=await db.prepare(`INSERT INTO privacy_account_rooms(account_id,room_id)
  SELECT ?,? WHERE EXISTS(SELECT 1 FROM players WHERE id=? AND NOT EXISTS
   (SELECT 1 FROM privacy_account_holds WHERE player_id=players.id))
  ON CONFLICT(account_id,room_id) DO UPDATE SET room_id=excluded.room_id
  RETURNING room_id`).bind(accountId,roomId,accountId).first();
 return !!row;
}
// Lists known rooms only. Accounts used before this index existed need a
// separate historical review; absence of rows is not evidence of absence.
export async function indexedAccountRooms(db,accountId){
 if(!db||!accountPattern.test(accountId||''))throw Error('invalid_account');
 const result=await db.prepare('SELECT room_id FROM privacy_account_rooms WHERE account_id=? ORDER BY room_id').bind(accountId).all();
 if(!Array.isArray(result?.results)||result.results.some(x=>!roomPattern.test(x.room_id||'')))throw Error('invalid_room_index');
 return result.results.map(x=>({namespace:'rooms',objectId:x.room_id}));
}
