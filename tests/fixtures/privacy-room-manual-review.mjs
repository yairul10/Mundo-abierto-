// LOCAL TEST ONLY: fixed fictional identifiers and an in-memory SQLite DB.
// This is not an authentication scheme or an operator interface.
import {DatabaseSync} from 'node:sqlite';
const A='00000000-0000-4000-8000-000000000001',R='00000000-0000-4000-8000-000000000011';
function guard(sql,proof){
 for(const db of [sql,proof]){
  if(!(db instanceof DatabaseSync))throw Error('fixture_database_required');
  const dbs=db.prepare('PRAGMA database_list').all();if(dbs.length!==1||dbs[0].name!=='main'||dbs[0].file!=='')throw Error('in_memory_fixture_required');
 }
 if(!proof.prepare("SELECT 1 FROM privacy_fixture_marker WHERE id='isolated-fixture-only'").get())throw Error('fixture_marker_required');
 if(!proof.prepare("SELECT 1 FROM privacy_account_holds h JOIN privacy_deletion_requests r ON r.player_id=h.player_id WHERE h.player_id=? AND r.request_id=? AND r.status='pending'").get(A,R))throw Error('fixture_hold_or_request_missing');
}
function snapshot(sql){
 const refs=sql.prepare('SELECT kind,item_id FROM privacy_room_chat_manifest WHERE request_id=? ORDER BY kind,item_id').all(R);
 if(!refs.length)throw Error('fixture_manifest_empty');
 return refs.map(({kind,item_id:id})=>{
  if(kind==='message'){
   const msg=sql.prepare('SELECT id,author,name,text,time FROM chat_messages WHERE id=?').get(id);
   if(!msg)throw Error('fixture_item_missing');
   const original=sql.prepare('SELECT name,text FROM chat_originals WHERE message_id=?').get(id)||null;
   const translations=sql.prepare('SELECT language,text FROM chat_translations WHERE message_id=? ORDER BY language').all(id).map(x=>({...x}));
   return {kind,id,message:{...msg},original:original?{...original}:null,translations};
  }
  if(kind==='report'){
   const report=sql.prepare('SELECT id,reporter,message_id,reason,status,created_at FROM chat_reports WHERE id=?').get(id);
   if(!report)throw Error('fixture_item_missing');return {kind,id,report:{...report}};
  }
  throw Error('fixture_unknown_kind');
 });
}
export function inspectFixtureChatReview(sql,proof=sql){guard(sql,proof);return {requestId:R,items:snapshot(sql),fixtureOnly:true};}
export function completeFixtureChatReview(sql,review,decisions,proof=sql){
 guard(sql,proof);if(!review||review.requestId!==R||review.fixtureOnly!==true||!Array.isArray(review.items)||!Array.isArray(decisions))throw Error('invalid_fixture_review');
 sql.exec('BEGIN IMMEDIATE');try{
  guard(sql,proof);const current=snapshot(sql);
  if(JSON.stringify(current)!==JSON.stringify(review.items))throw Error('fixture_review_stale');
  const expected=new Set(current.map(x=>x.kind+'\0'+x.id));
  const seen=new Set();for(const d of decisions){const k=d?.kind+'\0'+d?.id;if(!expected.has(k)||seen.has(k)||d?.decision!=='preserve')throw Error('fixture_decision_invalid');seen.add(k)}
  if(seen.size!==expected.size)throw Error('fixture_decisions_incomplete');
  for(const x of current){if(x.kind==='message'&&(x.message.author!=='deleted-message:'+x.id||x.message.name!=='Cuenta eliminada'))throw Error('fixture_message_not_anonymized');if(x.kind==='report'&&x.report.reporter===A)throw Error('fixture_reporter_not_anonymized')}
  const removed=sql.prepare('DELETE FROM privacy_room_chat_manifest WHERE request_id=?').run(R);
  if(Number(removed.changes)!==current.length)throw Error('fixture_manifest_changed');
  sql.exec('COMMIT');return {status:'fixture_review_completed',referencesRemoved:current.length,fixtureOnly:true};
 }catch(error){sql.exec('ROLLBACK');throw error}
}
