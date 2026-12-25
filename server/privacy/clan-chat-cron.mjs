import {pruneExpiredDeletedClanChat} from './clan-chat-author.mjs';
import {pruneExpiredWebVerificationFlows} from './web-google-flow.mjs';

// Experimental scheduled-only Worker. No URL, cron trigger, or D1 binding is
// installed by this file. Keep disabled until an isolated deployment is tested.
export async function runClanCleanup(db,now=Date.now()){
 let deleted=0,last=0;
 for(let batch=0;batch<5;batch++){
  const result=await pruneExpiredDeletedClanChat(db,now,500);
  deleted+=result.deleted;last=result.deleted;
  if(last<500)break;
 }
 return {deleted,backlogPossible:last===500};
}
export async function runWebFlowCleanup(db,now=Date.now()){
 let deleted=0,last=0;
 for(let batch=0;batch<5;batch++){
  const result=await pruneExpiredWebVerificationFlows(db,now,500);
  deleted+=result.deleted;last=result.deleted;
  if(last<500)break;
 }
 return {deleted,backlogPossible:last===500};
}
export default {
 async scheduled(_controller,env){
  const clanEnabled=env.PRIVACY_CLAN_CLEANUP_ENABLED==='true',webEnabled=env.PRIVACY_WEB_CLEANUP_ENABLED==='true';
  if(!clanEnabled&&!webEnabled)return;
  if(!env.PRIVACY_DB)throw Error('privacy_database_missing');
  if(clanEnabled){const result=await runClanCleanup(env.PRIVACY_DB);console.log(JSON.stringify({event:'privacy_clan_cleanup',...result}))}
  if(webEnabled){const result=await runWebFlowCleanup(env.PRIVACY_DB);console.log(JSON.stringify({event:'privacy_web_flow_cleanup',...result}))}
 }
};
