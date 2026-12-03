import {warTimeWinner} from '../clan-wars/rules.mjs';
import {applyArenaHull,practiceDamageScale} from './arena-balance.mjs';
import {arenaRadius,modeRules,validPvpMode,teamForSlot,spawnForSlot,opponents,pvpRoomName} from './pvp-teams.mjs';
export {pvpRoomName} from './pvp-teams.mjs';
import {createPracticeBot,createMatchBot,advancePracticeBot} from './practice-bot.mjs';
import {WORLD,equip,reset,importRoster,changeFormation} from './world-rules.mjs';
import {stepCombat,volley,ability} from './combat.mjs';
import {PVP_SKILLS,validSkills,equippedSkills,activateSkill} from './skills.mjs';
export const PVP_RADIUS=2200;
// Arena 20 and team matches: shrink the zone after five minutes. Clan wars keep their own rules.
export function arenaSafeRadius(match,now){
 if(!['arena20','2v2','5v5'].includes(match.mode)||match.clanWar||match.status!=='active'||!match.deadline)return null;
 return Math.max(0,arenaRadius(match)*(1-Math.max(0,now-match.deadline)/120000));
}
export function applyArenaZone(s,now,elapsedMs){
 const m=s.pvpMatch,radius=arenaSafeRadius(m,now);
 if(radius===null||now<=m.deadline||elapsedMs<=0)return;
 // At full closure everybody takes damage, including pilots exactly at the center.
 const damageSeconds=Math.max(0,(now-Math.max(now-elapsedMs,m.deadline))/1000);
 for(const p of s.players){
  if(p.hp<=0||p.exiting||!p.connected)continue;
  if(radius>0&&Math.hypot(p.pos[0],p.pos[2])<=radius)continue;
  p.hp=Math.max(0,p.hp-Math.max(1,Number(p.profile.maxHp)||1)*.05*damageSeconds);
 }
}

const active=(s)=>s.pvpMatch.status==='active'&&!s.pvpMatch.paused;
const canDamage=(s,a,b)=>active(s)&&a?.connected&&a.hp>0&&!a.exiting&&(!b||opponents(a,b)&&b.connected&&b.hp>0&&!b.exiting);
function recordEliminations(s,now){
 const dead=s.players.filter(p=>p.hp<=0&&!p.eliminated),alive=s.players.filter(p=>p.hp>0&&!p.exiting).length;
 if(s.pvpMatch.mode==='arena20')for(const p of dead)p.place=alive+1;

 for(const p of s.players)if(p.hp<=0&&!p.eliminated){p.eliminated=true;p.firing=false;s.critical=true;s.events.push({id:crypto.randomUUID(),type:'destroyed',victim:p.id,pos:[...p.pos],winner:s.players.find(q=>q.id===p.lastDamagedBy&&opponents(q,p))?.id||null,time:now})}
}
export function finishPvp(s,now,winner=null,reason='destroyed'){
 const m=s.pvpMatch;if(m.status==='finished')return;
 Object.assign(m,{status:'finished',finishedAt:now,winner,winnerTeam:s.players.find(p=>p.id===winner)?.team||null,reason,paused:false});s.bullets=[];s.critical=true;
 recordEliminations(s,now);for(const p of s.players){p.firing=false;if(m.mode==='arena20'&&!p.place)p.place=Math.max(1,s.players.filter(q=>q.hp>0&&!q.exiting).length)}
}
export function resolveDuelRound(s,now,winner=null,reason='destroyed'){
 const m=s.pvpMatch;if(m.bestOf!==3||m.mode!=='1v1'&&!m.clanWar){finishPvp(s,now,winner,reason);return}
 m.score||={a:0,b:0};const team=s.players.find(p=>p.id===winner)?.team;
 if(team)m.score[team]=(m.score[team]||0)+1;
 m.lastRound={number:m.round||1,winner,reason};
 if(team&&m.score[team]>=2){finishPvp(s,now,winner,reason);return}
 // Drawn rounds are replayed; only a victory advances the best-of-three score.
 if(team)m.round=(m.round||1)+1;
 m.status='countdown';m.betweenRounds=true;m.startsAt=now+4000;m.paused=false;s.bullets=[];s.simTime=now;s.critical=true;
 for(const p of s.players){reset(p,true);p.eliminated=false;p.duelId=m.code;p.duelStartsAt=m.startsAt;p.aim=[p.team==='a'?0:Math.PI,0];p.ready=true;p.boostersPaused=true;p.boosterTickAt=now;p.botBrain=null;}
}
// Bounded approximation for unattended practice only. No world rewards or wallet writes.
export function simulatePracticeRemainder(s,now,random=Math.random){
 const m=s.pvpMatch,human=s.players.find(p=>!p.isBot);
 if(!m.bot||m.status!=='active'||!human||human.hp>0||s.players.some(p=>p!==human&&!p.isBot))return false;
 if(m.mode==='1v1'&&m.bestOf===3){
  m.score||={a:0,b:0};const bot=s.players.find(p=>p.isBot),team=bot?.team;if(team)m.score[team]++;
  // Remaining practice rounds are resolved statistically after the pilot falls.
  const strength=p=>Math.max(1,p.profile.attack)*practiceDamageScale(p)*Math.max(1,p.profile.maxHp+(p.profile.maxShield||0));
  while(bot&&Math.max(m.score.a,m.score.b)<2){const winner=random()<strength(human)/(strength(human)+strength(bot))?human:bot;m.score[winner.team]++;}
  const winner=s.players.find(p=>m.score[p.team]>=2);m.simulated=true;m.simulatedSeconds=0;
  finishPvp(s,now,winner?.id||null,'simulated');return true;
 }
 const alive=()=>s.players.filter(p=>p.isBot&&p.hp>0&&!p.exiting);
 let survivors=alive(),seconds=0;
 const limit=m.mode==='arena20'?300:Math.max(0,Math.min(300,Math.ceil((m.deadline-now)/1000)));
 while(new Set(survivors.map(p=>p.team)).size>1&&seconds<limit){
  const damage=new Map();
  for(const bot of survivors){
   const rivals=survivors.filter(p=>opponents(bot,p));if(!rivals.length)continue;
   const target=rivals[Math.min(rivals.length-1,Math.floor(random()*rivals.length))];
   const attack=Math.max(1,Number(bot.profile.attack)||1),drones=Math.max(0,Math.min(8,Number(bot.profile.droneCount)||0));
   const dps=attack*practiceDamageScale(bot)*(.5/.68+.2*drones/.68+3/7);
   damage.set(target,(damage.get(target)||0)+Math.max(1,dps*.85-(Number(target.profile.defense)||0)*.25));
  }
  for(const [target,amount]of damage){const shield=Math.max(0,Number(target.shield)||0),absorbed=Math.min(shield,amount);target.shield=shield-absorbed;target.hp=Math.max(0,target.hp-(amount-absorbed));}
  seconds++;survivors=alive();
 }
 m.simulated=true;m.simulatedSeconds=seconds;
 finishPvp(s,now,new Set(survivors.map(p=>p.team)).size===1?survivors[0]?.id||null:null,'simulated');return true;
}
function placePlayer(s,p,slot){p.slot=slot;p.team=teamForSlot(slot,s.pvpMatch);p.spawn=spawnForSlot(slot,s.pvpMatch);p.pos=[...p.spawn];p.aim=[p.team==='a'?0:Math.PI,0];p.ready=false;p.revision++;s.critical=true}
export function swapTeams(s,p,ids){
 if(s.pvpMatch.clanWar)return 'war_team_locked';
 if(modeRules(s.pvpMatch).freeForAll)return 'invalid_team';
 if(s.pvpMatch.status!=='waiting'||s.pvpMatch.visibility!=='private'||s.pvpMatch.hostId!==p.id)return 'host_only';
 if(!Array.isArray(ids)||ids.length!==2)return 'invalid_team';const [a,b]=ids.map(id=>s.players.find(q=>q.id===id&&!q.exiting&&!q.isBot));
 if(!a||!b||a.team===b.team)return 'invalid_team';const slot=a.slot;placePlayer(s,a,b.slot);placePlayer(s,b,slot);return null;
}
export function changeTeam(s,p,team){
 if(s.pvpMatch.clanWar)return 'war_team_locked';
 if(modeRules(s.pvpMatch).freeForAll)return 'invalid_team';
 if(s.pvpMatch.status!=='waiting'||s.pvpMatch.bot||s.pvpMatch.ranked)return 'match_started';
 if(!['a','b'].includes(team))return 'invalid_team';if(p.team===team)return null;
 const used=new Set(s.players.filter(q=>q.id!==p.id&&!q.exiting).map(q=>q.slot));
 const slot=Array.from({length:modeRules(s.pvpMatch).capacity},(_,i)=>i).find(i=>teamForSlot(i)===team&&!used.has(i));
 if(slot===undefined)return 'team_full';placePlayer(s,p,slot);return null;
}
function freezePracticeClocks(s,dt,now){
 for(const p of s.players){
  for(const key of ['abilityUntil','abilityReadyAt','paralyzedUntil','last_laser','last_missile','last_explorer','lastHit','lastAttack','lastIncoming','shieldLastHit'])if(Number.isFinite(p[key])&&p[key]>0)p[key]+=dt;
  for(const field of ['skillUntil','skillReadyAt'])for(const key of Object.keys(p[field]||{}))if(p[field][key]>0)p[field][key]+=dt;
  if(p.botBrain){for(const key of ['engageAt','nextThinkAt','nextStrafeAt'])if(p.botBrain[key]>0)p.botBrain[key]+=dt;p.botBrain.tickAt=now}
  p.boosterTickAt=now;
 }
 s.simTime=now;
}
export function advancePvp(s,now){
 const m=s.pvpMatch,dt=Math.max(0,now-(m.tickAt||now)),capacity=modeRules(m).capacity;m.tickAt=now;
 if(m.status==='finished')return;
 if(m.status==='waiting'&&!s.players.some(p=>p.id===m.hostId&&!p.exiting))m.hostId=s.players.find(p=>!p.isBot&&!p.exiting)?.id||null;
 for(let i=0;i<s.players.length;i++){const p=s.players[i];p.slot??=i;p.team??=teamForSlot(p.slot,s.pvpMatch);p.skillSlots=3;if(p.equippedSkills?.length!==p.skillSlots)p.equippedSkills=equippedSkills(p)}
 for(const bot of s.players.filter(p=>p.isBot)){bot.connected=true;bot.ready=true;bot.lastSeen=now}
 if(m.bot){
  const human=s.players.find(p=>!p.isBot);for(const bot of s.players.filter(p=>p.isBot)){bot.connected=true;bot.ready=true;bot.lastSeen=now}
  if(human&&!human.connected&&(human.exiting||now-human.lastSeen>=20000)){finishPvp(s,now,null,'abandoned');return}
  if(simulatePracticeRemainder(s,now))return;
  if(human?.practicePaused){m.paused=true;freezePracticeClocks(s,dt,now);if(m.status==='active')m.deadline+=dt;if(m.status==='countdown'){m.startsAt+=dt;for(const p of s.players)p.duelStartsAt=m.startsAt}return}m.paused=false;
 }
 if(m.ranked&&m.status==='waiting'&&!m.rankedPrepared){
  const humans=s.players.filter(p=>!p.isBot&&p.connected&&!p.exiting);
  if(humans.length<m.ranked.roster.length&&now<m.ranked.joinDeadline)return;
  if(!humans.length){finishPvp(s,now,null,'abandoned');return}
  s.players=s.players.filter(p=>humans.includes(p));
  for(let slot=0;slot<capacity;slot++)if(!s.players.some(p=>p.slot===slot)){const bot=createMatchBot(humans[slot%humans.length],m,now,slot);if(s.players.some(p=>p.name===bot.name))bot.name+=' '+slot;s.players.push(bot)};
  for(const p of s.players)p.ready=p.isBot===true;
  m.rankedPrepared=true;
 }
 const present=s.players.filter(p=>p.connected&&!p.exiting);
 if(m.clanWar&&m.status==='waiting'&&(present.length===m.clanWar.roster.length||now>=m.clanWar.joinDeadline)){
  const a=present.find(p=>p.team==='a'),b=present.find(p=>p.team==='b');if(!a||!b){finishPvp(s,now,(a||b)?.id||null,a||b?'absence':'both_absent');return;}
  s.players=s.players.filter(p=>present.includes(p));m.expectedParticipants=present.length;m.status='countdown';m.startsAt=now+5000;s.critical=true;
  for(const p of s.players){reset(p,true);p.eliminated=false;p.duelId=m.code;p.duelStartsAt=m.startsAt;p.ready=true;p.boostersPaused=true}
 }
 let expected=m.clanWar?m.expectedParticipants||m.clanWar.roster.length:capacity;

 if(m.status==='waiting'){
  if(!present.length&&now-m.createdAt>120000){finishPvp(s,now,null,'abandoned');return}
  if(present.length===capacity&&present.every(p=>p.ready)){
   m.status='countdown';m.startsAt=now+3000;s.critical=true;
   for(const p of s.players){reset(p,true);p.eliminated=false;p.duelId=m.code;p.duelStartsAt=m.startsAt;p.ready=true;p.boostersPaused=true}
  }
  return;
 }
 if(m.status==='countdown'){
  if(m.clanWar&&m.betweenRounds&&present.length!==expected){
   const missing=s.players.filter(p=>!p.connected||p.exiting);
   if(missing.some(p=>!p.exiting&&now-p.lastSeen<20000)){m.paused=true;m.startsAt+=dt;for(const p of s.players)p.duelStartsAt=m.startsAt;return}
   const a=present.find(p=>p.team==='a'),b=present.find(p=>p.team==='b');if(!a||!b){finishPvp(s,now,(a||b)?.id||null,'disconnect');return}
   s.players=s.players.filter(p=>present.includes(p));m.expectedParticipants=expected=present.length;
  }
  if(present.length!==expected&&m.betweenRounds){const missing=s.players.find(p=>!p.connected||p.exiting);if(missing&&(missing.exiting||now-missing.lastSeen>=20000))finishPvp(s,now,s.players.find(p=>p.connected&&!p.exiting)?.id||null,'disconnect');else{m.paused=true;m.startsAt+=dt;for(const p of s.players)p.duelStartsAt=m.startsAt}return}
  if(present.length!==expected){m.status='waiting';for(const p of s.players)p.ready=false;s.critical=true;return}
  m.paused=false;if(now<m.startsAt)return;m.betweenRounds=false;m.status='active';m.combatStartedAt||=now;m.deadline=now+300000;if(m.ranked)for(const p of present)if(!p.isBot)p.rankedParticipated=true;s.simTime=now;s.critical=true;
 }
 const expired=s.players.filter(p=>p.hp>0&&(p.exiting||!p.connected&&now-p.lastSeen>=20000));for(const p of expired){if(m.ranked&&p.hp>0)p.rankedForfeit=true;p.hp=0;}recordEliminations(s,now);
 const alive=s.players.filter(p=>p.hp>0&&!p.exiting),aliveTeams=new Set(alive.map(p=>p.team));
 if(aliveTeams.size<2){if(expired.length)finishPvp(s,now,alive[0]?.id||null,'disconnect');else resolveDuelRound(s,now,alive[0]?.id||null);return}
 if(alive.some(p=>!p.connected)){m.paused=true;m.deadline+=dt;s.simTime=now;return}
 m.paused=false;
 if((m.mode==='1v1'||m.clanWar)&&now>=m.deadline){const team=m.clanWar?warTimeWinner(s.players):null;resolveDuelRound(s,now,team?s.players.find(p=>p.team===team&&p.hp>0)?.id||null:null,'time');return}
 applyArenaZone(s,now,dt);recordEliminations(s,now);
 const zoneSurvivors=s.players.filter(p=>p.hp>0&&!p.exiting);if(new Set(zoneSurvivors.map(p=>p.team)).size<2){resolveDuelRound(s,now,zoneSurvivors[0]?.id||null,'zone');return}
 advancePracticeBot(s,now,(a,b)=>canDamage(s,a,b));
 const combat={status:'active',simTime:s.simTime,players:s.players,bullets:s.bullets||[],canDamage:(a,b)=>canDamage(s,a,b)};
 for(const p of s.players){p.boostersPaused=p.clientBoostersPaused===true;p.boosterTickAt??=now}
 stepCombat(combat,now);s.simTime=combat.simTime;s.bullets=combat.bullets;recordEliminations(s,now);
 if(simulatePracticeRemainder(s,now))return;
 const survivors=s.players.filter(p=>p.hp>0&&!p.exiting);if(new Set(survivors.map(p=>p.team)).size<2)resolveDuelRound(s,now,survivors[0]?.id||null,'destroyed');
}
export async function enterPvp(world,s,body,id,now){
 s.realm=body.realm==='test'?'test':'normal';const spec=body.pvpRoom;if(spec?.mode&&!validPvpMode(spec.mode))return {error:'invalid_mode'};if(!s.pvpMatch){if(!spec)return {error:'room_not_found'};s.pvpMatch={...spec,mode:spec.mode||'1v1',status:'waiting',createdAt:now,...((spec.mode||'1v1')==='1v1'?{bestOf:3,round:1,score:{a:0,b:0}}:{})};s.cooperative=false;s.arenaEnemies=[];s.boss=null;s.groups=[];s.groupInvites=[];s.duels=[];s.invites=[];s.bullets=[];}
 const m=s.pvpMatch;if(m.ranked&&!m.ranked.roster.some(p=>p.accountId===body.accountId))return {error:'match_not_assigned'};if(m.clanWar&&!m.clanWar.roster.some(p=>p.accountId===body.accountId))return {error:'war_not_assigned'};advancePvp(s,now);
 if(m.status==='finished')return {error:'match_finished'};
 if(body.shipId==='adminpod')return {error:'admin_ship_disabled'};
 if(m.bot&&s.players.length&&!s.players.some(q=>q.id===id&&!q.isBot))return {error:'world_full'};
 let p=s.players.find(q=>q.id===id);
 if(p?.connected)return {error:'already_connected'};
 if(!p){
  if(m.status!=='waiting')return {error:'match_started'};
  s.players=s.players.filter(q=>!q.exiting&&now-q.lastSeen<30000);
  if(s.players.length>=modeRules(m).capacity)return {error:'world_full'};
  const roster=importRoster(body.roster);delete roster.adminpod;
  p={id,accountId:body.accountId,testGuest:false,realm:body.realm==='test'?'test':'normal',name:String(body.name||'Piloto').trim().slice(0,20),roster,connected:false,revision:0,clientVersion:body.clientVersion,snapshotDelta:body.snapshotDelta===1?1:0};
  if(!equip(p,body.shipId)||!p.profile)return {error:'invalid_ship'};applyArenaHull(p);
  p.slot=Array.from({length:modeRules(m).capacity},(_,i)=>i).find(i=>!s.players.some(q=>q.slot===i));if(m.clanWar)p.slot=m.clanWar.roster.find(q=>q.accountId===body.accountId).slot;if(m.ranked)p.slot=m.ranked.roster.find(q=>q.accountId===body.accountId).slot;p.team=teamForSlot(p.slot,s.pvpMatch);p.spawn=spawnForSlot(p.slot,m);p.aim=[modeRules(m).freeForAll?Math.atan2(p.spawn[0],p.spawn[2]):p.team==='a'?0:Math.PI,0];reset(p,true);p.duelId=m.code;p.duelStartsAt=Number.MAX_SAFE_INTEGER;
  p.skillSlots=3;const requested=Array.isArray(body.skills)?[...new Set(body.skills.filter(id=>Object.hasOwn(PVP_SKILLS,id)))]:[];p.equippedSkills=[...requested,...Object.keys(PVP_SKILLS).filter(id=>!requested.includes(id))].slice(0,p.skillSlots);s.players.push(p);
 }
 m.hostId||=p.id;
 if(m.bot&&!s.players.some(q=>q.isBot))for(let slot=1;slot<modeRules(m).capacity;slot++)s.players.push(createPracticeBot(p,m,now,slot));
 p.rankedRank=body.rankStats;p.exiting=false;p.token=crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');p.lastSeen=p.lastInput=now;p.seq=-1;
 world.worldSave(s,true);await world.ctx.storage.setAlarm(now+3000);
 return {playerId:id,token:p.token,expiresAt:now+30000};
}
export function pvpSnapshot(s,now){
 const m=s.pvpMatch,protectedNow=!active(s),waiting=m.status==='waiting';
 return {type:'world',serverTime:now,match:{ranked:m.ranked?{id:m.ranked.id}:null,placements:m.mode==='arena20'?Object.fromEntries(s.players.filter(p=>p.place).map(p=>[p.id,p.place])):null,alive:s.players.filter(p=>p.hp>0&&!p.exiting).length,clanWar:m.clanWar?{eventId:m.clanWar.eventId,clans:m.clanWar.clans}:null,code:m.code,hostId:m.hostId||null,mode:m.mode||'1v1',bestOf:m.bestOf||1,round:m.round||1,score:m.score||null,lastRound:m.lastRound||null,capacity:modeRules(m).capacity,teamSize:modeRules(m).teamSize,freeForAll:!!modeRules(m).freeForAll,winnerTeam:m.winnerTeam||null,practice:!!m.bot,simulated:!!m.simulated,simulatedSeconds:m.simulatedSeconds||0,visibility:m.visibility,status:m.status,startsAt:m.startsAt||0,deadline:m.deadline||0,zoneRadius:arenaSafeRadius(m,now),paused:!!m.paused,pauseReason:m.paused&&s.players.some(p=>!p.isBot&&p.practicePaused)?'window':null,winner:m.winner||null,reason:m.reason||null},room:null,boss:null,enemies:[],rules:{...WORLD,cooperative:false,pvpSkills:true,skillSlots:3,skills:PVP_SKILLS,openCombat:true,formationSwitch:true,radius:arenaRadius(m),safeRadius:0,capacity:modeRules(m).capacity,portalImmunity:false},players:s.players.map(p=>({pvpRank:p.rankedRank||m.ranked?.ranks?.[p.accountId],place:p.place||null,id:p.id,team:p.team,eliminated:!!p.eliminated,name:p.name,profile:p.profile,hp:p.hp,energy:p.energy,shield:p.shield,pos:p.pos,aim:p.aim,seq:p.seq,revision:p.revision,connected:p.connected,isBot:!!p.isBot,ready:!!p.ready,duelId:m.code,duelStartsAt:m.startsAt||Number.MAX_SAFE_INTEGER,protected:protectedNow,zone:'arena',death:null,hangar:false,exiting:!!p.exiting,abilityUntil:p.abilityUntil||0,abilityReadyAt:p.abilityReadyAt||0,paralyzedUntil:p.paralyzedUntil||0,equippedSkills:equippedSkills(p),skillUntil:p.skillUntil||{},skillReadyAt:p.skillReadyAt||{},adminShipAllowed:false})),duels:[],invites:[],groups:[],groupInvites:[],events:s.events||[]};
}
export async function pvpMessage(world,s,p,m,ws,now){
 if(m.type==='practicePause'&&s.pvpMatch.bot){const paused=m.paused===true;if(p.practicePaused&&!paused)advancePvp(s,now);if(!p.practicePaused&&paused){s.pvpMatch.tickAt=now;s.simTime=now}p.practicePaused=paused;s.critical=true}
 p.lastSeen=now;world.startSimulation(s);advancePvp(s,now);const match=s.pvpMatch;let error=null;
 if(m.type==='ping')ws.send(JSON.stringify({type:'pong',echo:m.time,serverTime:now}));
 else if(m.type==='leave'){if(match.ranked&&p.hp>0&&match.status==='active')p.rankedForfeit=true;p.exiting=true;p.ready=false;if(match.mode==='arena20'&&!match.bot){p.hp=0;advancePvp(s,now)}else if(match.bot&&modeRules(match).capacity>2)finishPvp(s,now,null,'abandoned');else if(match.bot&&match.status!=='active')finishPvp(s,now,null,'abandoned');else if(match.status==='active'){if(modeRules(match).capacity===2)finishPvp(s,now,s.players.find(q=>q.id!==p.id)?.id||null,'surrender');else{p.hp=0;if(!s.players.some(q=>q.team===p.team&&q.hp>0&&!q.exiting))finishPvp(s,now,s.players.find(q=>opponents(q,p)&&q.hp>0&&!q.exiting)?.id||null,'surrender');else advancePvp(s,now)}}await world.worldDisconnect(ws);ws.close(1000,'leave');return}
 else if(m.type==='practicePause'){if(!match.bot)return}
 else if(m.type==='teamSwap'){error=swapTeams(s,p,m.players)}
 else if(m.type==='team'){error=changeTeam(s,p,m.team)}
 else if(m.type==='ready'){if(match.status!=='waiting')error='match_started';else {p.ready=m.ready===true;s.critical=true;advancePvp(s,now)}}
 else if(m.type==='skills'){if(match.status!=='waiting')error='match_started';else if(!validSkills(m.skills,p.skillSlots||3))error='invalid_skills';else {p.equippedSkills=[...m.skills];p.ready=false;s.critical=true}}
 else if(m.type==='boosterPause')p.clientBoostersPaused=m.paused===true;
 else if(m.type==='input'){
  if(!Number.isSafeInteger(m.seq)||m.seq<=p.seq||!Array.isArray(m.move)||m.move.length!==3||!m.move.every(Number.isFinite)||Math.hypot(...m.move)>1.001)return;
  const dt=Math.max(0,Math.min(.15,(now-p.lastInput)/1000));p.lastInput=now;p.seq=m.seq;p.clientBoostersPaused=m.boostersPaused===true;p.firing=active(s)&&p.hp>0&&!!m.firing;
  if(Array.isArray(m.aim)&&m.aim.length===2&&m.aim.every(Number.isFinite))p.aim=[Math.max(-1000,Math.min(1000,m.aim[0])),Math.max(-1.15,Math.min(1.15,m.aim[1]))];
  if(active(s)&&p.hp>0&&(p.paralyzedUntil||0)<=now){p.pos=p.pos.map((v,i)=>v+m.move[i]*p.profile.speed*dt);const d=Math.hypot(p.pos[0],p.pos[2]);if(d>arenaRadius(match)){p.pos[0]*=arenaRadius(match)/d;p.pos[2]*=arenaRadius(match)/d}p.pos[1]=Math.max(-900,Math.min(900,p.pos[1]));}
 }else if(m.type==='formation'){if(active(s))error=changeFormation(p,m.formation);else error='match_not_active'}
 else if(m.type==='ability'){if(!canDamage(s,p,null)||!ability(p,now))error='match_not_active';else if(['centella','vertigo'].includes(p.profile.shipId))p.paralyzedUntil=0}
 else if(m.type==='pvpSkill'){
  if(!active(s))error='match_not_active';else if(m.skill==='paralyze'){
   const target=s.players.find(q=>q.id===m.targetId&&canDamage(s,p,q));if(!target||Math.hypot(...target.pos.map((v,i)=>v-p.pos[i]))>1200)error='too_far';else if(activateSkill(p,m.skill,now))target.paralyzedUntil=now+3000;else error='skill_cooldown';
  }else if(!activateSkill(p,m.skill,now))error='skill_cooldown';else if(m.skill==='luck')p.last_missile=now-7000;
 }else if(m.type==='volley'){
  if(canDamage(s,p,null)){
   const clean={...m,shots:Array.isArray(m.shots)?m.shots.map(x=>({...x,crit:Math.random()<.15+(p.profile.special.crit||0)*.01})):null};
   const combat={players:s.players,bullets:s.bullets||[],canDamage:(a,b)=>canDamage(s,a,b)},shots=volley(combat,p,clean,now);s.bullets=combat.bullets;
   if(shots){const data=JSON.stringify({type:'volley',owner:p.id,shots,serverTime:now});for(const peer of world.ctx.getWebSockets())try{peer.send(data)}catch{}}
  }
 }else return;
 world.worldSave(s,['ready','skills','team','teamSwap','leave','practicePause'].includes(m.type));if(error)ws.send(JSON.stringify({type:'error',error}));world.worldBroadcast(s);
}



