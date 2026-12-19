import {test} from 'node:test';
import assert from 'node:assert/strict';
import {planClanSuccession} from './deletion-succession.mjs';
const member=(account_id,role,joined_at)=>({account_id,role,joined_at});
test('prioriza el oficial más antiguo sobre miembros más antiguos',()=>{
 const all=[member('leader','leader',1),member('old-member','member',2),member('officer-new','officer',6),member('officer-old','officer',4)];
 assert.deepEqual(planClanSuccession(all,'leader'),{action:'transfer_leadership',successorId:'officer-old'});
});
test('sin oficiales elige el miembro más antiguo; en empate es estable',()=>{
 const all=[member('leader','leader',1),member('b','member',4),member('a','member',4),member('c','member',7)];
 assert.equal(planClanSuccession(all,'leader').successorId,'a');
 assert.equal(planClanSuccession([...all].reverse(),'leader').successorId,'a');
});
test('solo disuelve si el líder es la única persona',()=>{
 assert.deepEqual(planClanSuccession([member('leader','leader',1)],'leader'),{action:'remove_empty_clan'});
 assert.deepEqual(planClanSuccession([member('leader','leader',1),member('other','member',2)],'other'),{action:'remove_member'});
 assert.deepEqual(planClanSuccession([member('leader','leader',1)],'absent'),{action:'none'});
});
test('rechaza duplicados, datos inválidos o varios líderes',()=>{
 assert.throws(()=>planClanSuccession([member('a','leader',1),member('a','member',2)],'a'),/invalid_membership/);
 assert.throws(()=>planClanSuccession([member('a','leader',1),member('b','leader',2)],'a'),/invalid_leadership/);
 assert.throws(()=>planClanSuccession([member('a','leader',null)],'a'),/invalid_membership/);
});
