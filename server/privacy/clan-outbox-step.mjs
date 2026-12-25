import {clanWeek,recordClanMissionEvents} from '../clans/missions.mjs';

// Experimental internal step for one known room only. It never proves that all
// rooms were found or that no in-flight work can enqueue another event.
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const kinds=new Set(['colossusPro','granTitanPro','nexo','infernoPro','raider','sentinel','destroyer','catapult','harpooner','stalker']);
const safeJson="CASE WHEN json_valid(event) THEN event ELSE '{}' END";
export async function drainKnownClanOutbox({ctx,db,accountId,record=recordClanMissionEvents}){
 if(!ctx?.storage?.sql||!db||!uuid.test(accountId||'')||typeof record!=='function')throw Error('invalid_input');
 const session=typeof db.withSession==='function'?db.withSession('first-primary'):db;
 const held=async()=>!!await session.prepare('SELECT player_id FROM privacy_account_holds WHERE player_id=?').bind(accountId).first();
 if(!await held())throw Error('account_not_paused');
 const rows=ctx.storage.sql.exec(`SELECT id,event FROM clan_mission_outbox WHERE json_extract(${safeJson},'$.accountId')=? ORDER BY rowid LIMIT 50`,accountId).toArray();
 const account=`json_extract(${safeJson},'$.accountId')`;
 const unclassified=ctx.storage.sql.exec(`SELECT COUNT(*) AS n FROM clan_mission_outbox WHERE json_type(${safeJson},'$.accountId') IS NOT 'text' OR length(${account})<>36 OR substr(${account},9,1)<>'-' OR substr(${account},14,1)<>'-' OR substr(${account},19,1)<>'-' OR substr(${account},24,1)<>'-' OR length(replace(${account},'-',''))<>32 OR replace(${account},'-','') GLOB '*[^0-9a-fA-F]*'`).toArray()[0]?.n;
 if(!Number.isSafeInteger(unclassified)||unclassified<0)throw Error('outbox_unavailable');
 let saved=0,unresolved=0;
 for(const row of rows){
  let event;try{event=JSON.parse(row.event)}catch{unresolved++;continue}
  if(event?.accountId!==accountId||!['normal','test'].includes(event.realm)||!kinds.has(event.kind)||typeof event.eventId!=='string'||event.eventId.length<1||event.eventId.length>160||!Number.isSafeInteger(event.time)){unresolved++;continue}
  if(!await held())return {inspected:rows.length,saved,unresolved:unresolved+1,unclassified,holdLost:true,needsReview:true};
  await record(session,[event]);
  const result=await session.prepare(`SELECT week,kind,occurred_at FROM clan_mission_events WHERE realm=? AND event_id=? AND account_id=?`).bind(event.realm,event.eventId,accountId).first();
  if(!result||result.week!==clanWeek(event.time)||result.kind!==event.kind||result.occurred_at!==event.time){unresolved++;continue}
  if(!await held())return {inspected:rows.length,saved,unresolved:unresolved+1,unclassified,holdLost:true,needsReview:true};
  // Do not delete a row replaced or changed while the database was awaited.
  const removed=ctx.storage.sql.exec('DELETE FROM clan_mission_outbox WHERE id=? AND event=?',row.id,row.event).rowsWritten;
  if(removed===1)saved++;else unresolved++;
 }
 const pending=ctx.storage.sql.exec(`SELECT COUNT(*) AS n FROM clan_mission_outbox WHERE json_extract(${safeJson},'$.accountId')=?`,accountId).toArray()[0]?.n;
 if(!Number.isSafeInteger(pending)||pending<0)throw Error('outbox_unavailable');
 return {inspected:rows.length,saved,unresolved,pending,unclassified,holdLost:false,needsReview:true};
}
