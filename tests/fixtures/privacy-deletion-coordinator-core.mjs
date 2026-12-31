// TEST FIXTURES ONLY. No production route may import or use this module.
// Fake accounts and fixture checks are mandatory; coverage is not certified.
import {preserveClanInvitations} from '../../server/privacy/clan-invitation-step.mjs';
import {removeClanMembership} from '../../server/privacy/clan-removal.mjs';
import {unlinkClanChatAuthor} from '../../server/privacy/clan-chat-author.mjs';
import {preserveClanMissionTotals} from '../../server/privacy/clan-mission-step.mjs';
import {preserveClanSharedRecords} from '../../server/privacy/clan-shared-step.mjs';
import {removePrivateDataStep} from '../../server/privacy/private-data-step.mjs';
const A='00000000-0000-4000-8000-000000000001',R='00000000-0000-4000-8000-000000000011';
export async function runFixtureDeletionSteps({db,verifyFixture,sweepRooms,detachChats,verifyRooms,finishIdentity}){
 if(!db||![verifyFixture,sweepRooms,detachChats,verifyRooms,finishIdentity].every(x=>typeof x==='function'))throw Error('invalid_fixture');
 const active=async()=>!!await db.prepare("SELECT 1 FROM players p JOIN privacy_account_holds h ON h.player_id=p.id JOIN privacy_deletion_requests r ON r.player_id=p.id WHERE p.id=? AND r.request_id=? AND r.status='pending'").bind(A,R).first();
 const safe=async()=>await verifyFixture()===true&&await active();
 const completed=[];let stage='precondition';
 const step=async(name,work,validate=()=>true)=>{stage=name;if(!await safe())throw Error('fixture_hold_or_request_missing');const result=await work();if(!validate(result)||!await safe())throw Error('step_not_verified');completed.push(name)};
 try{
  if(!await safe())throw Error('fixture_hold_or_request_missing');
  await step('rooms',sweepRooms,r=>r?.passSucceeded===true&&r?.inventory?.scanSucceeded===true&&Array.isArray(r.inventory.errors)&&r.inventory.errors.length===0&&Array.isArray(r.inventory.unclassified)&&r.inventory.unclassified.length===0&&Array.isArray(r.errors)&&r.errors.length===0&&Number.isSafeInteger(r.roomsAttempted)&&r.roomsAttempted>0&&r.missions?.roomsAttempted===r.roomsAttempted&&r.missions.pending===0&&r.missions.unresolved===0&&r.missions.unclassified===0);
  await step('chats',detachChats,r=>r?.passSucceeded===true&&Array.isArray(r.errors)&&r.errors.length===0&&Array.isArray(r.rooms)&&r.rooms.length>0&&r.global?.passSucceeded===true);
  // Closing a socket or unlinking chat does not remove the account from a
  // persisted world snapshot. This local fixture must inspect the room again.
  await step('room_review',verifyRooms,r=>r?.scanSucceeded===true&&Array.isArray(r.errors)&&r.errors.length===0&&Array.isArray(r.unclassified)&&r.unclassified.length===0&&Array.isArray(r.locations)&&r.locations.length===0);
  await step('invitations',()=>preserveClanInvitations(db,A,R),r=>r?.status==='invitation_step_applied');
  await step('clan_normal',()=>removeClanMembership(db,'normal',A),r=>['removed','no_membership'].includes(r?.status));
  await step('clan_test',()=>removeClanMembership(db,'test',A),r=>['removed','no_membership'].includes(r?.status));
  await step('clan_chat',()=>unlinkClanChatAuthor(db,A),r=>r?.status==='author_unlinked');
  await step('missions',()=>preserveClanMissionTotals(db,A,R),r=>r?.status==='mission_step_applied');
  await step('shared',()=>preserveClanSharedRecords(db,A,R),r=>r?.status==='shared_step_applied');
  await step('private',()=>removePrivateDataStep(db,A,R),r=>r?.status==='private_step_applied'&&r.accountDeleted===false);
  // Check the known test room once more immediately before final identity.
  // This reduces one window in the fixture but cannot stop later writes or
  // prove that every historical room was discovered.
  await step('room_review_final',verifyRooms,r=>r?.scanSucceeded===true&&Array.isArray(r.errors)&&r.errors.length===0&&Array.isArray(r.unclassified)&&r.unclassified.length===0&&Array.isArray(r.locations)&&r.locations.length===0);
  stage='fixture_identity';if(!await safe())throw Error('fixture_hold_or_request_missing');
  const result=await finishIdentity();if(result?.status!=='fixture_identity_removed')throw Error('fixture_identity_failed');completed.push(stage);
  return {status:'fixture_complete',completed,productionReady:false};
 }catch{return {status:'blocked',stage,completed,productionReady:false}}
}
