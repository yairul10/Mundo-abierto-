import {autoProBalance,chargeAutoPro} from '../auto-time/ledger.mjs';
import {createAutoProSession} from '../auto-time/session.mjs';
import {globalChatRequest,revokeHeldGlobalChat} from './global-chat.mjs';
import {initClanMissionOutbox,queueClanMissionEvents,flushClanMissionOutbox} from '../clans/mission-outbox.mjs';
import {advancePvp,enterPvp,pvpSnapshot,pvpMessage,finishPvp} from './pvp-match.mjs';
import {advanceExpedition,roomMembers,EXPEDITION_CAPACITY} from './expedition.mjs';
import {snapshotFrames} from './snapshot-delta.mjs';
import {groupAction,updateGroups} from './groups.mjs';
import {compatiblePvpClient} from './client-version.mjs';
import {initResults,persistResults,rankings,pilotRanks} from './pvp-results.mjs';
import {requestRespawn,confirmRespawn} from './respawn.mjs';
import {migrateGuestRewards} from './account.mjs';
import {trackedRoomChat,trackedRoomAdmission,detachHeldRoomChat} from '../privacy/room-chat-detachment.mjs';
import {arenaEnemySnapshots} from './arena-enemies.mjs';
import {bossSnapshot} from './cooperative-boss.mjs';
import {equippedSkills,validSkills} from './skills.mjs';
import {testServerEnabled} from './test-config.mjs';
import {DurableObject} from 'cloudflare:workers';
import {WORLD,zoneOf,duelFor,finishDuel,changeFormation,equip,importRoster,reset,safe,advance,invite,reply,attack,useAbility,protectedAt,updateProtection,openHangar,applyHangarLoadout,setSkills,usePvpSkill} from './world-rules.mjs';
import {COOP_CORRIDOR,constrainCorridor} from './zones.mjs';
import {coopStopReached} from '../../js/coop-auto-policy.js';
import {revokeHeldRoomSessions} from '../privacy/room-session-revocation.mjs';
import {roomAdmissionStatus} from '../privacy/room-admission.mjs';
import {registerAccountRoom} from '../privacy/account-rooms.mjs';
import {drainKnownClanOutbox} from '../privacy/clan-outbox-step.mjs';
const json=(x,status=200)=>Response.json(x,{status});
const pForProtection=(s,id)=>s.players.find(p=>p.id===id);
const secret=()=>crypto.randomUUID().replaceAll('-','')+crypto.randomUUID().replaceAll('-','');
export class SharedWorld extends DurableObject {
 constructor(ctx,env){super(ctx,env);this.env=env;this.memory=null;this.autoProSessions=new Map();this.lastCheckpoint=0;this.lastBroadcast=0;this.simulation=null;ctx.blockConcurrencyWhile(async()=>{initResults(ctx);initClanMissionOutbox(ctx);ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS shared_world (id INTEGER PRIMARY KEY CHECK(id=1),data TEXT NOT NULL)');ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS boss_rewards (id TEXT PRIMARY KEY, player_id TEXT NOT NULL, amount INTEGER NOT NULL, damage REAL NOT NULL, total_damage REAL NOT NULL, boss_id TEXT NOT NULL, claimed INTEGER NOT NULL DEFAULT 0, materials TEXT NOT NULL DEFAULT '{}')");if(!ctx.storage.sql.exec('PRAGMA table_info(boss_rewards)').toArray().some(c=>c.name==='materials'))ctx.storage.sql.exec("ALTER TABLE boss_rewards ADD COLUMN materials TEXT NOT NULL DEFAULT '{}'");if(!ctx.storage.sql.exec('PRAGMA table_info(boss_rewards)').toArray().some(c=>c.name==='xp'))ctx.storage.sql.exec("ALTER TABLE boss_rewards ADD COLUMN xp INTEGER NOT NULL DEFAULT 0");if(!ctx.storage.sql.exec('PRAGMA table_info(boss_rewards)').toArray().some(c=>c.name==='enemy_kind'))ctx.storage.sql.exec("ALTER TABLE boss_rewards ADD COLUMN enemy_kind TEXT NOT NULL DEFAULT ''");ctx.storage.sql.exec('CREATE INDEX IF NOT EXISTS boss_rewards_pending ON boss_rewards(player_id,claimed)')})}
 globalChat(p,message){return globalChatRequest(this.ctx,this.env,p,message)}
 async revokeHeldGlobalChat(accountId){return revokeHeldGlobalChat({ctx:this.ctx,db:this.env.CLANS_DB,accountId})}
 // Internal RPC only. Call after placing the account on hold and discovering this room.
 async detachHeldGlobalChat(accountId){return revokeHeldGlobalChat({ctx:this.ctx,db:this.env.CLANS_DB,accountId,detachIdentity:true})}
 async detachHeldRoomChat(accountId){return detachHeldRoomChat({ctx:this.ctx,db:this.env.CLANS_DB,accountId,world:this.worldLoad(),getWorld:()=>this.worldLoad(),sockets:this.ctx.getWebSockets(),getSockets:()=>this.ctx.getWebSockets(),disconnect:ws=>this.worldDisconnect(ws),save:(world,force)=>this.worldSave(world,force)})}
 async revokeHeldAccount(accountId){return revokeHeldRoomSessions({db:this.env.CLANS_DB,accountId,world:this.worldLoad(),sockets:this.ctx.getWebSockets(),disconnect:ws=>this.worldDisconnect(ws),save:(world,force)=>this.worldSave(world,force)})}
 // Internal experimental RPC; a result is never proof that all rooms or
 // in-flight events have been discovered and settled.
 async drainHeldClanOutbox(accountId){return drainKnownClanOutbox({ctx:this.ctx,db:this.env.CLANS_DB,accountId})}
 // SQLite is authoritative at checkpoints; live combat stays in memory in both realms.
 worldLoad(){
  if(this.memory)return this.memory;
  const row=this.ctx.storage.sql.exec('SELECT data FROM shared_world WHERE id=1').toArray()[0];
  const s=row?JSON.parse(row.data):{players:[],duels:[],invites:[],events:[]};
  // A restart may discard sockets; never retain disconnected pilots as live slots.
  const connected=new Set(this.ctx.getWebSockets().filter(ws=>ws.readyState===1).map(ws=>ws.deserializeAttachment()?.id));
  for(const p of s.players){p.connected=p.isBot===true||connected.has(p.id);p.autoProUntil=0;p.autoProSeconds=0;}
  s.cooperative=!s.pvpMatch;this.memory=s;return s;
 }
 advanceRoom(s,now){if(s.pvpMatch){advancePvp(s,now);return}advance(s,now);advanceExpedition(s,now,reset)}
 worldSave(s,force=false){
  s.events=s.events.slice(-12);
  const now=Date.now(),pending=s.bossRewards||[];
  this.memory=s;
  if(!force&&!s.critical&&!pending.length&&now-this.lastCheckpoint<5000)return;
  this.ctx.storage.transactionSync(()=>{
   persistResults(this.ctx,s);if(this.env.CLANS_DB)queueClanMissionEvents(this.ctx,s,pending,now);for(const r of pending)this.ctx.storage.sql.exec('INSERT OR IGNORE INTO boss_rewards(id,player_id,amount,damage,total_damage,boss_id,materials,xp,enemy_kind) VALUES(?,?,?,?,?,?,?,?,?)',r.id,r.playerId,r.amount,r.damage,r.totalDamage,r.bossId,JSON.stringify(r.materials||{}),Math.max(0,Math.min(15000000,Math.floor(Number(r.xp)||0))),['colossusPro','granTitanPro','infernoPro','nexo','raider','sentinel','destroyer','catapult','harpooner','stalker'].includes(r.enemyKind)?r.enemyKind:'');
   this.ctx.storage.sql.exec('INSERT INTO shared_world(id,data) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data',JSON.stringify({...s,botVolleys:[],bossRewards:[],pendingKills:[],critical:false}));
  });
  // Clear receipts only after commit, so an exception cannot discard pending awards.
  s.bossRewards=[];s.pendingKills=[];s.critical=false;this.lastCheckpoint=now;
 }
 stopSimulation(){
  if(this.simulation){clearInterval(this.simulation);this.simulation=null}
 }
 startSimulation(s){
  if(this.simulation||s.pvpMatch?.status==='finished'||!s.players.some(p=>p.connected))return;
  this.simulation=setInterval(()=>{
   try{
    const current=this.worldLoad();
    this.advanceRoom(current,Date.now());this.worldSave(current);this.worldBroadcast(current);
    if(current.pvpMatch?.status==='finished'||!current.players.some(p=>p.connected)){this.stopSimulation();this.worldSave(current,true)}
   }catch(error){
    console.error('arena_tick_failed',error?.message);this.stopSimulation();
    for(const ws of this.ctx.getWebSockets())try{ws.close(1011,'simulation_restart')}catch{}
   }
  },100);
 }
 async pendingForAccount(accountId,ids=null){
  if(typeof accountId!=='string'||!/^[a-f0-9-]{36}$/i.test(accountId))return {receipts:[]};
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('google-play:'+accountId)),id=Array.from(new Uint8Array(digest)).map(v=>v.toString(16).padStart(2,'0')).join('').slice(0,24);
  if(Array.isArray(ids))for(const receipt of ids.slice(0,50))if(typeof receipt==='string')this.ctx.storage.sql.exec('UPDATE boss_rewards SET claimed=1 WHERE id=? AND player_id=?',receipt,id);
  return {receipts:this.pendingRewards(id)};
 }
 pendingRewards(id){return this.ctx.storage.sql.exec('SELECT id,amount,damage,total_damage AS totalDamage,boss_id AS bossId,materials,xp,enemy_kind AS enemyKind FROM boss_rewards WHERE player_id=? AND claimed=0 LIMIT 50',id).toArray().map(r=>({...Object.fromEntries(Object.entries(r).filter(([k,v])=>k!=='enemyKind'||!!v)),materials:JSON.parse(r.materials||'{}')}))}
 sendRewards(ws,id){
  const attachment=ws.deserializeAttachment(),now=Date.now(),s=this.worldLoad(),terminal=s.room&&(s.room.status==='completed'||s.players.find(p=>p.id===id)?.coopEliminated);
  if(!terminal&&now-(attachment.lastRewardsAt||0)<(s.room?1000:3000))return;
  attachment.lastRewardsAt=now;ws.serializeAttachment(attachment);
  if(s.recoveries?.[id]?.bill)ws.send(JSON.stringify({type:'respawnBill',bill:s.recoveries[id].bill}));
  const receipts=this.pendingRewards(id);if(receipts.length)ws.send(JSON.stringify({type:'bossRewards',receipts}));
 }
 autoStopReached(stop){const s=this.worldLoad();return coopStopReached({room:s.room,enemies:s.arenaEnemies},stop)}
 worldSnapshot(s){if(s.pvpMatch)return pvpSnapshot(s,Date.now());const ids=s.players.filter(p=>p.connected).map(p=>p.id),stamp=ids.join(',');if(!this.rankCache||this.rankStamp!==stamp||this.rankCheckpoint!==this.lastCheckpoint){this.rankCache=pilotRanks(this.ctx,ids);this.rankStamp=stamp;this.rankCheckpoint=this.lastCheckpoint;}return {type:'world',room:s.room?{code:s.room.code,visibility:s.room.visibility,status:s.room.status,remaining:s.arenaEnemies.filter(b=>b.hp>0).length,capacity:5}:null,boss:bossSnapshot(s.boss),enemies:arenaEnemySnapshots(s),serverTime:Date.now(),rules:(s.cooperative===true||s.realm==='test')?{...WORLD,openCombat:false,cooperative:true,pvpSkills:false,skills:{},capacity:s.room?5:WORLD.capacity,corridor:COOP_CORRIDOR,radius:13500}:WORLD,players:s.players.filter(p=>p.connected).map(({id,name,profile,hp,energy,shield,pos,aim,seq,duelId,duelStartsAt,death,exiting,abilityUntil,abilityReadyAt,revision,hangar,paralyzedUntil,skillUntil,skillReadyAt,lastDamagedBy,...p})=>({pvpRank:pForProtection(s,id)?.rankedRank||this.rankCache[id],adminShipAllowed:!!p.adminShipAllowed,autoProSeconds:pForProtection(s,id)?.autoProSeconds||0,autoProUntil:pForProtection(s,id)?.autoProUntil||0,id,name,profile,hp,energy,shield,pos,aim,seq,duelId,abilityUntil,abilityReadyAt:abilityReadyAt||0,revision,hangar,coopDeaths:p.coopDeaths||0,coopEliminated:!!p.coopEliminated,livesRemaining:Math.max(0,2-(p.coopDeaths||0)),death:death?{id:death.id,time:death.time}:null,exiting:!!exiting,zone:zoneOf(pForProtection(s,id)),duelStartsAt:duelStartsAt||0,lastDamagedBy,protected:protectedAt(pForProtection(s,id),Date.now()),paralyzedUntil:paralyzedUntil||0,npcTether:p.npcTether?{owner:p.npcTether.owner}:null,equippedSkills:equippedSkills(p),skillUntil:skillUntil||{},skillReadyAt:skillReadyAt||{}})),duels:s.duels.map(({bullets,simTime,...d})=>d),invites:s.invites,groups:s.groups||[],groupInvites:s.groupInvites||[],events:s.events}}
 worldBroadcast(s){
  if(Date.now()-this.lastBroadcast<100)return;
  this.lastBroadcast=Date.now();
  for(const volley of s.botVolleys||[]){const message=JSON.stringify({type:'volley',...volley});for(const peer of this.ctx.getWebSockets())try{peer.send(message)}catch{}}s.botVolleys=[];
  if(s.room)for(const peer of this.ctx.getWebSockets())try{this.sendRewards(peer,peer.deserializeAttachment()?.id)}catch{};const snapshot=this.worldSnapshot(s),previous=this.broadcastState,frames=snapshotFrames(snapshot,previous);
  this.broadcastState=frames.state;
  this.sentSnapshots??=new WeakMap();
  let legacy;
  const players=new Map(s.players.map(p=>[p.id,p]));
  for(const ws of this.ctx.getWebSockets()){
   const attachment=ws.deserializeAttachment();if(!attachment?.world)continue;
   const player=players.get(attachment.id);
   try{
    if((player?.clientVersion||0)<4){
     legacy??=JSON.stringify({...snapshot,players:snapshot.players.map(p=>p.profile.shipId==='adminpod'?{...p,profile:{...p.profile,shipId:'aurora'}}:p)});
     ws.send(legacy);
    }else {
     // A new socket, failed send or reconstructed object always gets a full baseline.
     ws.send(attachment.snapshotDelta===1&&this.sentSnapshots.get(ws)===previous&&frames.delta?frames.delta:frames.full);
    }
    this.sentSnapshots.set(ws,frames.state);
    this.sendRewards(ws,attachment.id);
   }catch{this.sentSnapshots.delete(ws)}
  }
 }
 async configureRankedMatch(spec){
  const s=this.worldLoad();if(s.pvpMatch)return {ok:s.pvpMatch.ranked?.id===spec.id};
  s.realm=spec.realm;s.cooperative=false;s.arenaEnemies=[];s.boss=null;s.groups=[];s.groupInvites=[];s.duels=[];s.invites=[];s.bullets=[];
  s.pvpMatch={code:spec.code,mode:spec.mode,realm:spec.realm,visibility:'ranked',status:'waiting',createdAt:Date.now(),ranked:{id:spec.id,roster:spec.roster,joinDeadline:spec.joinDeadline,ranks:spec.ranks},...(spec.mode==='1v1'?{bestOf:3,round:1,score:{a:0,b:0}}:{})};
  this.worldSave(s,true);await this.ctx.storage.setAlarm(Date.now()+1000);return {ok:true};
 }
 async rankedResult(id,force=false){const s=this.worldLoad(),m=s.pvpMatch;if(m?.ranked?.id!==id)return null;this.advanceRoom(s,Date.now());if(force&&m.status!=='finished')finishPvp(s,Date.now(),null,'abandoned');this.worldSave(s,true);return {status:m.status,winnerTeam:m.winnerTeam,reason:m.reason,combatStartedAt:m.combatStartedAt,players:s.players.map(p=>({accountId:p.accountId,isBot:!!p.isBot,name:p.name,team:p.team,place:p.place||null,participated:!!p.rankedParticipated&&!p.rankedForfeit}))}}
 async configureClanWar(spec){
  const s=this.worldLoad();if(s.pvpMatch)return {ok:s.pvpMatch.clanWar?.eventId===spec.eventId&&JSON.stringify(s.pvpMatch.clanWar.roster)===JSON.stringify(spec.roster)};
  s.realm=spec.realm;s.cooperative=false;s.arenaEnemies=[];s.boss=null;s.groups=[];s.groupInvites=[];s.duels=[];s.invites=[];s.bullets=[];
  s.pvpMatch={code:spec.code,mode:spec.mode,realm:spec.realm,visibility:'clan-war',status:'waiting',createdAt:Date.now(),bestOf:3,round:1,score:{a:0,b:0},clanWar:{eventId:spec.eventId,roster:spec.roster,joinDeadline:spec.joinDeadline,clans:spec.clans}};
  this.worldSave(s,true);await this.ctx.storage.setAlarm(Date.now()+1000);return {ok:true};
 }
 async clanWarResult(eventId,force=false){const s=this.worldLoad(),m=s.pvpMatch;if(m?.clanWar?.eventId!==eventId)return null;this.advanceRoom(s,Date.now());this.worldSave(s,true);if(force&&m.status!=='finished'){finishPvp(s,Date.now(),null,'war_time_limit');this.worldSave(s,true);this.worldBroadcast(s)}return {status:m.status,winnerTeam:m.winnerTeam||null,reason:m.reason||null,score:m.score||null,finishedAt:m.finishedAt||null,combatStartedAt:m.combatStartedAt||null}}
 async enter(body){
  if(typeof body?.accountId!=='string')return {error:'google_required'};
  return trackedRoomAdmission(this.ctx,body.accountId,()=>this.enterTracked(body));
 }
 async enterTracked(body){
  if(body.testGuest===true&&(body.realm!=='test'||!testServerEnabled(this.env)||this.env.TEST_GUEST_ACCESS!=='true'))return {error:'google_required'};
  if(typeof body.accountId!=='string'||!/^[a-f0-9-]{36}$/i.test(body.accountId))return {error:'google_required'};
  const before=await roomAdmissionStatus(this.env.CLANS_DB,body.accountId,body.testGuest===true);if(!before.allowed)return {error:before.error};
  if(!body.testGuest){try{if(!await registerAccountRoom(this.env.CLANS_DB,body.accountId,this.ctx.id.toString()))return {error:'account_unavailable'}}catch{return {error:'identity_unavailable'}}}
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('google-play:'+body.accountId)),id=Array.from(new Uint8Array(bytes)).map(v=>v.toString(16).padStart(2,'0')).join('').slice(0,24);
  if(!body.testGuest)await migrateGuestRewards(this.ctx,body.guestKey,id);
  body={...body,rankStats:this.env.LOBBIES?(await this.env.LOBBIES.getByName('ranked-directory-'+(body.realm==='test'?'test':'normal')).rankedRanks([body.accountId]))[body.accountId]:null};
  let autoSeconds=0;if(!body.testGuest&&this.env.CLANS_DB)try{autoSeconds=await autoProBalance(this.env.CLANS_DB,body.accountId)}catch{}
  const after=await roomAdmissionStatus(this.env.CLANS_DB,body.accountId,body.testGuest===true);if(!after.allowed)return {error:after.error};
  const now=Date.now(),s=this.worldLoad();if(body.pvpRoom||s.pvpMatch)return enterPvp(this,s,body,id,now);if(body.coopRoom){if(s.room&&s.room.code!==body.coopRoom.code)return {error:'invalid_room_code'};s.room||={...body.coopRoom,status:'active'};if(s.room.status!=='active')return {error:'room_finished'};}s.realm=body.realm==='test'?'test':'normal';this.advanceRoom(s,now);
  // Las reservas sin conexión caducan; nunca se persisten claves de invitado.
  s.players=s.players.filter(p=>s.room||s.pvpMatch||p.connected||p.death||now-p.lastSeen<30000);
  let p=s.players.find(x=>x.id===id);
  if(s.room&&p){if(!roomMembers(s,now).includes(p)&&roomMembers(s,now).length>=5)return {error:'world_full'};if(p.coopEliminated||p.exiting)return {error:'lives_exhausted'};if(p.connected)return {error:'already_connected'};p.autoProSeconds=autoSeconds;p.autoProUntil=0;p.token=secret();p.lastSeen=p.lastInput=now;p.seq=-1;this.worldSave(s,true);return {playerId:id,token:p.token,expiresAt:now+30000};}
  if(s.room&&roomMembers(s,now).length>=EXPEDITION_CAPACITY)return {error:'world_full'};if(p?.connected)return {error:'already_connected'};
  if(s.players.filter(q=>q.id!==id&&(q.connected||!q.death&&now-q.lastSeen<30000)).length>=WORLD.capacity)return {error:'world_full'};
  if(!p){p={id,pos:[...WORLD.spawn],seq:-1,aim:[0,0],connected:false,revision:0};s.players.push(p)}
  p.autoProSeconds=autoSeconds;p.autoProUntil=0;p.testGuest=body.testGuest===true;p.adminShipAllowed=!p.testGuest&&String(this.env.CHAT_ADMIN_IDS||'').split(',').map(x=>x.trim()).includes(id);p.snapshotDelta=body.snapshotDelta===1?1:0;p.clientVersion=body.clientVersion;p.accountId=body.accountId;p.realm=body.realm==='test'?'test':'normal';p.corridor=s.cooperative===true||p.realm==='test';p.rankedRank=body.rankStats;p.name=String(body.name||'Invitado').trim().slice(0,20)||'Invitado';p.token=secret();p.lastSeen=p.lastInput=now;p.seq=-1;const angle=parseInt(id.slice(-6),16)*Math.PI/180,radius=260+parseInt(id.slice(0,2),16)%100;p.spawn=[Math.cos(angle)*radius,120,Math.sin(angle)*radius];p.roster=importRoster(body.roster);equip(p,body.shipId)||equip(p,Object.keys(p.roster)[0]);reset(p,true);p.equippedSkills=validSkills(body.skills)?[...body.skills]:equippedSkills(p);p.hangar=false;p.exiting=false;p.duelRequestsOff=body.duelRequestsOff===true;p.death=s.recoveries?.[id]||null;if(p.death)p.hp=0;
  advanceExpedition(s,now,reset);this.worldSave(s,true);await this.ctx.storage.setAlarm(now+15000);return {playerId:id,token:p.token,expiresAt:now+30000};
 }
 async fetch(request){
  if(request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return json({error:'websocket_required'},426);
  const protocols=(request.headers.get('Sec-WebSocket-Protocol')||'').split(',').map(x=>x.trim()),s=this.worldLoad(),now=Date.now();
  const p=s.players.find(x=>x.token===protocols[1]&&now-x.lastSeen<30000);
  if(p?.accountId&&!compatiblePvpClient(p,this.env))return json({error:'update_required'},426);
  if(protocols[0]!=='mundo-world-v1'||!p?.accountId)return json({error:'invalid_ticket'},403);
  if(p.testGuest&&(p.realm!=='test'||this.env.TEST_GUEST_ACCESS!=='true'||!testServerEnabled(this.env)))return json({error:'google_required'},403);
  const access=await roomAdmissionStatus(this.env.CLANS_DB,p.accountId,p.testGuest===true);if(!access.allowed)return json({error:access.error},access.status);
  // The ticket may have been revoked while the database check was pending.
  if(!this.worldLoad().players.includes(p)||p.token!==protocols[1]||!p.token||Date.now()-p.lastSeen>=30000)return json({error:'invalid_ticket'},403);
  if(p.connected)return json({error:'already_connected'},409);
  const [client,server]=Object.values(new WebSocketPair());this.ctx.acceptWebSocket(server);server.serializeAttachment({world:true,id:p.id,snapshotDelta:p.snapshotDelta,windowStart:now,count:0});
  p.connected=true;p.lastSeen=p.lastInput=now;this.worldSave(s,true);this.startSimulation(s);this.worldBroadcast(s);await this.ctx.storage.setAlarm(now+3000);
  return new Response(null,{status:101,webSocket:client,headers:{'Sec-WebSocket-Protocol':'mundo-world-v1'}});
 }
 async webSocketMessage(ws,message){
  if(typeof message!=='string'||message.length>16384){ws.close(1009,'message too large');return}
  const now=Date.now(),a=ws.deserializeAttachment();if(!a?.world)return;
  if(now-a.windowStart>=1000){a.windowStart=now;a.count=0}if(++a.count>40){ws.close(1008,'rate limit');return}ws.serializeAttachment(a);
  let m;try{m=JSON.parse(message)}catch{return}if(!m||typeof m!=='object')return;
  const s=this.worldLoad(),p=s.players.find(x=>x.id===a.id&&x.connected);if(!p)return;if(!compatiblePvpClient(p,this.env)){ws.close(1008,'update_required');return}if(!p.accountId||p.testGuest&&(p.realm!=='test'||this.env.TEST_GUEST_ACCESS!=='true')){ws.close(1008,'google_required');return}if(p.realm==='test'&&!testServerEnabled(this.env)){await this.worldDisconnect(ws);ws.close(1000,'test_closed');return}if(s.pvpMatch){p.lastSeen=now;if(await trackedRoomChat(this.ctx,this.env,ws,p,m))return;if(!p.connected||ws.readyState!==1)return;await pvpMessage(this,s,p,m,ws,now);return}p.adminShipAllowed=!p.testGuest&&String(this.env.CHAT_ADMIN_IDS||'').split(',').map(x=>x.trim()).includes(p.id);if(!p.adminShipAllowed&&p.profile.shipId==='adminpod'){equip(p,'aurora');reset(p,true)}p.lastSeen=now;if(await trackedRoomChat(this.ctx,this.env,ws,p,m))return;if(!p.connected||ws.readyState!==1)return;this.startSimulation(s);this.advanceRoom(s,now);
  if((p.death||p.exiting)&&!['respawn','respawnAck','rankings','bossRewardAck','ping','leave','autoProStatus'].includes(m.type))return;
  if(s.room&&['respawn','respawnAck','groupInvite','groupReply','groupLeave'].includes(m.type))return;
  if((s.cooperative===true||s.realm==='test')&&['invite','reply','surrender'].includes(m.type))return;
  let error=null;
  if(m.type==='input'){
   if(!Number.isSafeInteger(m.seq)||m.seq<=p.seq||!Array.isArray(m.move)||m.move.length!==3||!m.move.every(Number.isFinite)||Math.hypot(...m.move)>1.001)return;
   const dt=Math.max(0,Math.min(.15,(now-p.lastInput)/1000));p.lastInput=now;p.seq=m.seq;p.boostersPaused=m.boostersPaused===true;p.firing=!p.hangar&&!!m.firing;
   if(Array.isArray(m.aim)&&m.aim.length===2&&m.aim.every(Number.isFinite))p.aim=[Math.max(-1000,Math.min(1000,m.aim[0])),Math.max(-1.15,Math.min(1.15,m.aim[1]))];
   p.pos=p.pos.map((v,i)=>v+(p.death||p.exiting||p.hangar||(p.paralyzedUntil||0)>now?0:m.move[i])*p.profile.speed*dt);const r=Math.hypot(p.pos[0],p.pos[2]);if(p.corridor)constrainCorridor(p.pos);else if(r>WORLD.radius){p.pos[0]*=WORLD.radius/r;p.pos[2]*=WORLD.radius/r;}updateProtection(p,now);if(protectedAt(p,now))p.firing=false;
  }else if(m.type==='autoProStatus'){
   if(!p.testGuest&&this.env.CLANS_DB)try{p.autoProSeconds=await autoProBalance(this.env.CLANS_DB,p.accountId)}catch{p.autoProSeconds=0}
  }else if(m.type==='autoPro'){
   const old=this.autoProSessions.get(p.id);
   if(m.active!==true){old?.stop();this.autoProSessions.delete(p.id);p.autoProUntil=0;}
   else if(!p.testGuest&&p.connected&&p.hp>0&&!p.death&&!p.exiting&&!p.hangar&&!p.duelId&&this.env.CLANS_DB){
    let session=old;if(!session){session=createAutoProSession({charge:args=>chargeAutoPro(this.env.CLANS_DB,args)});this.autoProSessions.set(p.id,session)}
    if(!session.pending&&session.needsRenewal(now)&&(!session.active||p.autoProSeconds>0)){
     try{const grant=await session.buySecond(p.accountId,now,p.autoProSeconds);if(p.connected&&this.autoProSessions.get(p.id)===session&&grant.active){p.autoProSeconds=grant.remaining;p.autoProUntil=grant.allowedUntil}}
     catch(e){if(e.message==='auto_pro_insufficient')p.autoProSeconds=0;if(!session.allowed(Date.now())){p.autoProUntil=0;session.stop();this.autoProSessions.delete(p.id)}}
    }
   }
  }else if(m.type==='boosterPause'){p.boostersPaused=m.paused===true;}else if(m.type==='rankings'){if(now-(a.rankingsAt||0)<3000)return;a.rankingsAt=now;ws.serializeAttachment(a);this.worldSave(s,true);ws.send(JSON.stringify(rankings(this.ctx,p.id)));}
  else if(m.type==='respawn'){error=requestRespawn(s,p,m);this.worldSave(s,true);if(!error&&p.death?.bill)ws.send(JSON.stringify({type:'respawnBill',bill:p.death.bill}));}
  else if(m.type==='respawnAck'){const bill=confirmRespawn(s,p,m.id,reset)||(!p.death?p.lastRespawn:null);if(bill?.id===m.id){this.worldSave(s,true);ws.send(JSON.stringify({type:'respawnReady',bill}));}}
  else if(m.type==='duelBlock'){p.duelRequestsOff=m.block===true;s.invites=s.invites.filter(i=>i.to!==p.id);}
  else if(m.type==='progress'){const raw=importRoster(m.roster),q=raw[p.profile.shipId==='adminpod'?'aurora':p.profile.shipId];if(q&&q.level>=p.profile.level&&!p.death){const shield=p.profile.maxShield>0?p.shield/p.profile.maxShield:0,shieldLastHit=p.shieldLastHit;const hp=p.hp/p.profile.maxHp,energy=p.energy/p.profile.maxEnergy,timing={lastHit:p.lastHit,lastAttack:p.lastAttack,lastIncoming:p.lastIncoming,abilityUntil:p.abilityUntil,abilityReadyAt:p.abilityReadyAt,skillUntil:p.skillUntil,skillReadyAt:p.skillReadyAt};p.roster=raw;equip(p,p.profile.shipId);p.hp*=hp;p.energy*=energy;p.shield=p.profile.maxShield*shield;p.shieldLastHit=shieldLastHit;Object.assign(p,timing)}}
  else if(m.type==='hangar')error=openHangar(s,p,now);
  else if(m.type==='loadout')error=applyHangarLoadout(s,p,m.roster,m.shipId,now);
  else if(m.type==='formation')error=changeFormation(p,m.formation);
  else if(m.type==='skills')error=setSkills(s,p,m.skills,now);
  else if(m.type==='pvpSkill')error=usePvpSkill(s,p,m.skill,now,m.targetId);
  else if(['groupInvite','groupReply','groupLeave'].includes(m.type))error=groupAction(s,p,m,now);
  else if(m.type==='invite')error=invite(s,p,m.target,now);
  else if(m.type==='reply')error=reply(s,p,m.id,m.accept===true,now);
  else if(m.type==='ship'){
   if(p.duelId||p.hangar||!safe(p)||!protectedAt(p,now))error='base_only';else if(!equip(p,m.shipId))error='invalid_ship';else {reset(p);s.invites=s.invites.filter(i=>i.from!==p.id&&i.to!==p.id)}
  }else if(m.type==='name'){p.name=String(m.name||'Invitado').trim().slice(0,20)||'Invitado';}
  else if(m.type==='ability'){if(!useAbility(s,p,now))error='protected';}
  else if(m.type==='volley'){const bullets=attack(s,p,m,now);if(bullets){const data=JSON.stringify({type:'volley',owner:p.id,shots:bullets,serverTime:now});for(const peer of this.ctx.getWebSockets())try{peer.send(data)}catch{}}}
  else if(m.type==='surrender'){const d=duelFor(s,p);if(d)finishDuel(s,d,reset,now,'surrender');else error='no_duel'}
  else if(m.type==='bossRewardAck'){for(const id of Array.isArray(m.ids)?m.ids.slice(0,50):[])if(typeof id==='string')this.ctx.storage.sql.exec('UPDATE boss_rewards SET claimed=1 WHERE id=? AND player_id=?',id,p.id);}
  else if(m.type==='ping'){ws.send(JSON.stringify({type:'pong',echo:m.time,serverTime:now}));}
  else if(m.type==='leave'){await this.worldDisconnect(ws);try{ws.close(1000,'leave')}catch{}return}
  else return;
  if(!p.connected||ws.readyState!==1)return;
  this.worldSave(s,['progress','loadout','ship','formation','name','skills','hangar','invite','reply','surrender','duelBlock','groupInvite','groupReply','groupLeave'].includes(m.type));if(error)ws.send(JSON.stringify({type:'error',error}));this.worldBroadcast(s);
 }
 async worldDisconnect(ws){const s=this.worldLoad(),p=s.players.find(x=>x.id===ws.deserializeAttachment()?.id);if(!p?.connected)return;this.autoProSessions.get(p.id)?.stop();this.autoProSessions.delete(p.id);p.autoProUntil=0;p.connected=false;p.lastSeen=Date.now();updateGroups(s,p.lastSeen);this.advanceRoom(s,Date.now());this.worldSave(s,true);if(!s.players.some(p=>p.connected))this.stopSimulation();this.worldBroadcast(s)}
 async webSocketClose(ws){await this.worldDisconnect(ws)}
 async webSocketError(ws){await this.worldDisconnect(ws)}
 async alarm(){let missionPending=false;try{missionPending=await flushClanMissionOutbox(this.ctx,this.env.CLANS_DB)}catch{missionPending=true;console.error(JSON.stringify({event:'clan_mission_delivery_failed'}))}const s=this.worldLoad(),now=Date.now();for(const p of s.players)if(p.connected&&now-p.lastSeen>15000){p.connected=false;for(const ws of this.ctx.getWebSockets())if(ws.deserializeAttachment()?.id===p.id)try{ws.close(1001,'timeout')}catch{}}
  this.startSimulation(s);this.advanceRoom(s,now);s.players=s.players.filter(p=>s.room||s.pvpMatch||p.connected||p.death||now-p.lastSeen<30000);this.worldSave(s,!s.players.some(p=>p.connected));if(!s.players.some(p=>p.connected))this.stopSimulation();this.worldBroadcast(s);missionPending||=this.ctx.storage.sql.exec('SELECT 1 FROM clan_mission_outbox LIMIT 1').toArray().length>0;if(missionPending||s.pvpMatch?.clanWar&&s.pvpMatch.status==='waiting'||(s.pvpMatch?s.pvpMatch.status!=='finished'&&s.players.some(p=>p.connected||now-p.lastSeen<20000):s.players.some(p=>p.connected)||!s.room&&s.players.length))await this.ctx.storage.setAlarm(now+3000);
 }
}






