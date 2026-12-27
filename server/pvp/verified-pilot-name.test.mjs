import test from 'node:test';
import assert from 'node:assert/strict';
import {verifiedPilotName} from './account.mjs';
test('verified account name overrides any client name',async()=>{
 const env={CLANS_DB:{withSession(mode){assert.equal(mode,'first-primary');return this},prepare(sql){assert.equal(sql,'SELECT display_name FROM players WHERE id=?');return {bind(id){assert.equal(id,'verified-id');return {first:async()=>({display_name:'Google Pilot'})}}}}}};
 assert.equal(await verifiedPilotName(env,{playerId:'verified-id',name:'Impostor'}),'Google Pilot');
});
test('missing identity fails closed',async()=>{
 await assert.rejects(verifiedPilotName({}, {playerId:'verified-id'}),/identity_unavailable/);
 const env={CLANS_DB:{prepare(){return {bind(){return {first:async()=>null}}}}}};
 await assert.rejects(verifiedPilotName(env,{playerId:'verified-id'}),/identity_unavailable/);
});
test('test guest cannot select a verified name',async()=>{
 assert.equal(await verifiedPilotName({}, {testGuest:true,name:'Impostor'}),'Invitado');
});
