import {test} from 'node:test';
import assert from 'node:assert/strict';
import {offlineRoster,initialPvpPilot} from '../js/pvp-loadout.js';
import {profile} from '../server/pvp/combat.mjs';
const pilot={shipId:'espectro',ownedShips:{espectro:true},ownedCosmetics:['espectro-lava'],espectroSkin:'lava'};
test('the granted selection survives the client roster and server profile',()=>{
 const roster=offlineRoster(pilot);assert.equal(roster.profiles.espectro.espectroSkin,'lava');
 assert.equal(profile(roster.profiles.espectro).espectroSkin,'lava');
});
test('ungranted, unknown and wrong-ship appearances fall back to original',()=>{
 assert.equal(offlineRoster({...pilot,ownedCosmetics:[]}).profiles.espectro.espectroSkin,'original');
 assert.equal(offlineRoster({...pilot,espectroSkin:'invalid'}).profiles.espectro.espectroSkin,'original');
 assert.equal(profile({shipId:'aurora',espectroSkin:'lava'}).espectroSkin,'original');
 assert.equal(profile({shipId:'espectro',espectroSkin:'wrong'}).espectroSkin,'original');
});

test("selecting another ship preserves the saved Espectro skin",()=>{
 const saved={...pilot,shipId:"aurora"}; assert.equal(initialPvpPilot(saved).espectroSkin,"lava");
});
