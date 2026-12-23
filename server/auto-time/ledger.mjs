const account=id=>typeof id==='string'&&/^[a-f0-9-]{36}$/i.test(id);
const operation=id=>typeof id==='string'&&/^[a-f0-9-]{36}$/i.test(id);
export async function autoProBalance(db,playerId){
 if(!account(playerId))throw Error('invalid_account');
 const row=await db.prepare('SELECT granted_seconds,used_seconds FROM auto_pro_balances WHERE player_id=?').bind(playerId).first();
 return Math.max(0,(row?.granted_seconds||0)-(row?.used_seconds||0));
}
export async function chargeAutoPro(db,{playerId,operationId,seconds,now=Date.now()}){
 if(!account(playerId)||!operation(operationId)||!Number.isSafeInteger(seconds)||seconds<1||seconds>30||!Number.isSafeInteger(now))throw Error('invalid_usage');
 const find=()=>db.prepare('SELECT player_id,seconds FROM auto_pro_usage WHERE operation_id=?').bind(operationId).first();
 const previous=await find();
 if(previous){if(previous.player_id!==playerId||previous.seconds!==seconds)throw Error('operation_conflict');return {charged:false,remaining:await autoProBalance(db,playerId)}}
 try{const result=await db.prepare(`INSERT INTO auto_pro_usage(operation_id,player_id,seconds,created_at)
  SELECT ?,?,?,? WHERE EXISTS(SELECT 1 FROM players WHERE id=? AND NOT EXISTS
   (SELECT 1 FROM privacy_account_holds WHERE player_id=players.id)) RETURNING operation_id`).bind(operationId,playerId,seconds,now,playerId).first();
  if(!result)throw Error('account_unavailable')}
 catch(e){const existing=await find();if(existing){if(existing.player_id!==playerId||existing.seconds!==seconds)throw Error('operation_conflict');return {charged:false,remaining:await autoProBalance(db,playerId)}}if(String(e).includes('auto_pro_insufficient'))throw Error('auto_pro_insufficient');throw e}
 return {charged:true,remaining:await autoProBalance(db,playerId)};
}

