// Test-only prototype. Uses an in-memory SQLite database and fixed fake IDs.
// It is not a production operator: it cannot certify external coverage,
// ownership, retained message content, backups, Android or providers.
import {DatabaseSync} from 'node:sqlite';
import {preserveClanInvitations} from '../../server/privacy/clan-invitation-step.mjs';
import {removeClanMembership} from '../../server/privacy/clan-removal.mjs';
import {unlinkClanChatAuthor} from '../../server/privacy/clan-chat-author.mjs';
import {preserveClanMissionTotals} from '../../server/privacy/clan-mission-step.mjs';
import {preserveClanSharedRecords} from '../../server/privacy/clan-shared-step.mjs';
import {removePrivateDataStep} from '../../server/privacy/private-data-step.mjs';
import {removeFixedFixtureIdentity} from './privacy-final-identity-fixture.mjs';
const A='00000000-0000-4000-8000-000000000001',R='00000000-0000-4000-8000-000000000011';
export async function runFixtureDeletion({sql,sweepRooms,detachChats}){
 if(!(sql instanceof DatabaseSync)||typeof sweepRooms!=='function'||typeof detachChats!=='function')throw Error('invalid_fixture');
 const databases=sql.prepare('PRAGMA database_list').all();
 if(databases.length!==1||databases[0].name!=='main'||databases[0].file!=='')throw Error('in_memory_fixture_required');
 const db={prepare(q){return {bind(...args){return {async run(){return sql.prepare(q).run(...args)},async first(){return sql.prepare(q).get(...args)||null}}}}}};
 const active=()=>!!sql.prepare("SELECT 1 FROM players p JOIN privacy_account_holds h ON h.player_id=p.id JOIN privacy_deletion_requests r ON r.player_id=p.id WHERE p.id=? AND r.request_id=? AND r.status='pending'").get(A,R);
 const completed=[];let stage='precondition';
 const step=async(name,work,validate=()=>true)=>{
  stage=name;if(!active())throw Error('hold_or_request_missing');
  const result=await work();if(!validate(result)||!active())throw Error('step_not_verified');
  completed.push(name);
 };
 try{
  if(!active())throw Error('hold_or_request_missing');
  await step('rooms',sweepRooms,r=>r?.passSucceeded===true&&r?.inventory?.scanSucceeded===true&&Array.isArray(r.inventory.errors)&&r.inventory.errors.length===0&&Array.isArray(r.inventory.unclassified)&&r.inventory.unclassified.length===0&&Array.isArray(r.errors)&&r.errors.length===0&&Number.isSafeInteger(r.roomsAttempted)&&r.roomsAttempted>0&&r.missions?.roomsAttempted===r.roomsAttempted&&r.missions.pending===0&&r.missions.unresolved===0&&r.missions.unclassified===0);
  await step('chats',detachChats,r=>r?.passSucceeded===true&&Array.isArray(r.errors)&&r.errors.length===0&&Array.isArray(r.rooms)&&r.rooms.length>0&&r.global?.passSucceeded===true);
  await step('invitations',()=>preserveClanInvitations(db,A,R),r=>r?.status==='invitation_step_applied');
  await step('clan_normal',()=>removeClanMembership(db,'normal',A),r=>['removed','no_membership'].includes(r?.status));
  await step('clan_test',()=>removeClanMembership(db,'test',A),r=>['removed','no_membership'].includes(r?.status));
  await step('clan_chat',()=>unlinkClanChatAuthor(db,A),r=>r?.status==='author_unlinked');
  await step('missions',()=>preserveClanMissionTotals(db,A,R),r=>r?.status==='mission_step_applied');
  await step('shared',()=>preserveClanSharedRecords(db,A,R),r=>r?.status==='shared_step_applied');
  await step('private',()=>removePrivateDataStep(db,A,R),r=>r?.status==='private_step_applied'&&r.accountDeleted===false);
  stage='fixture_identity';if(!active())throw Error('hold_or_request_missing');
  removeFixedFixtureIdentity(sql,A,R);completed.push(stage);
  return {status:'fixture_complete',completed,productionReady:false};
 }catch{return {status:'blocked',stage,completed,productionReady:false}}
}
