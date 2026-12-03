import {test} from 'node:test';
import assert from 'node:assert/strict';
import {advancePvp,arenaSafeRadius} from '../server/pvp/pvp-match.mjs';

function player(id,team,pos,hp=100){return {id,team,pos,connected:true,hp,energy:100,profile:{shipId:'aurora',maxHp:100,maxEnergy:100,maxShield:0,special:{},boosters:{}},lastSeen:1,slot:team==='a'?0:1}}
function match(mode,players){return {pvpMatch:{mode,status:'active',deadline:300000,tickAt:299900},players,bullets:[],events:[],simTime:300000}}

test('team zone starts after five minutes and shrinks over two minutes',()=>{
 for(const mode of ['2v2','5v5']){
  const s=match(mode,[player('a','a',[0,0,0]),player('b','b',[0,0,0])]);
  const full=arenaSafeRadius(s.pvpMatch,300000);assert.ok(full>0);
  advancePvp(s,300000);assert.equal(s.pvpMatch.status,'active');
  assert.equal(arenaSafeRadius(s.pvpMatch,360000),full/2);
  assert.equal(arenaSafeRadius(s.pvpMatch,420000),0);
 }
});

test('zone awards the surviving team and simultaneous elimination is a draw',()=>{
 for(const mode of ['2v2','5v5']){
  const s=match(mode,[player('a','a',[0,0,0],100),player('b','b',[3000,0,0],1)]);s.pvpMatch.tickAt=359000;s.simTime=360000;advancePvp(s,360000);assert.equal(s.pvpMatch.status,'finished');assert.equal(s.pvpMatch.winnerTeam,'a');assert.equal(s.pvpMatch.reason,'zone');
  const tie=match(mode,[player('a','a',[0,0,0],1),player('b','b',[0,0,0],1)]);tie.pvpMatch.tickAt=419000;advancePvp(tie,420000);assert.equal(tie.pvpMatch.status,'finished');assert.equal(tie.pvpMatch.winner,null);
 }
});

test('1v1 and clan-war timing remain unchanged',()=>{
 assert.equal(arenaSafeRadius({mode:'1v1',status:'active',deadline:300000},360000),null);
 assert.equal(arenaSafeRadius({mode:'5v5',clanWar:{},status:'active',deadline:300000},360000),null);
});
