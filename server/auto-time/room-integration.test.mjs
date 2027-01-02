import {test} from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
const file=new URL('../pvp/shared-world.mjs',import.meta.url);
const source=readFileSync(file,'utf8').replace("import {DurableObject} from 'cloudflare:workers';",'class DurableObject {constructor(ctx){this.ctx=ctx}}').replace(/from '(\.\.?\/[^']+)'/g,(_,path)=>`from '${new URL(path,file).href}'`);
const {SharedWorld}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const id='00000000-0000-4000-8000-000000000001';
function makeDb(){const sql=new DatabaseSync(':memory:');for(const f of ['../gift-codes/0001-gift-codes.sql','./0002-auto-pro-ledger.sql'])sql.exec(readFileSync(new URL(f,import.meta.url),'utf8'));sql.exec('CREATE TABLE players(id TEXT PRIMARY KEY); CREATE TABLE privacy_account_holds(player_id TEXT PRIMARY KEY,created_at INTEGER NOT NULL)');sql.prepare('INSERT INTO players VALUES(?)').run(id);const db={prepare(q){return {bind(...a){return {async first(){return sql.prepare(q).get(...a)||null},async run(){return sql.prepare(q).run(...a)}}}}}};return {db,sql}}
test('una sala autoriza solo después de descontar y se detiene cuando se solicita',async()=>{
 const {db,sql}=makeDb(),ctx={blockConcurrencyWhile:()=>{},storage:{},getWebSockets:()=>[]};
 const w=new SharedWorld(ctx,{CLANS_DB:db});const p={id:'pilot',accountId:id,connected:true,clientVersion:5,realm:'normal',hp:100,profile:{shipId:'aurora'},autoProSeconds:0};const state={players:[p],cooperative:true};
 w.worldLoad=()=>state;w.worldSave=()=>{};w.worldBroadcast=()=>{};w.startSimulation=()=>{};w.advanceRoom=()=>{};
 const a={world:true,id:'pilot',windowStart:Date.now(),count:0},ws={readyState:1,deserializeAttachment:()=>a,serializeAttachment:()=>{},send:()=>{},close:()=>{}};
 await w.webSocketMessage(ws,JSON.stringify({type:'autoPro',active:true}));assert.equal(p.autoProUntil,0);
 sql.prepare('INSERT INTO auto_pro_balances VALUES(?,?,?)').run(id,3,0);p.autoProSeconds=3;
 await w.webSocketMessage(ws,JSON.stringify({type:'autoPro',active:true}));assert.ok(p.autoProUntil>Date.now());assert.equal(p.autoProSeconds,1);
 await w.webSocketMessage(ws,JSON.stringify({type:'autoPro',active:true}));assert.equal(p.autoProSeconds,1);
 await w.webSocketMessage(ws,JSON.stringify({type:'autoPro',active:false}));assert.equal(p.autoProUntil,0);assert.equal(sql.prepare('SELECT used_seconds FROM auto_pro_balances').get().used_seconds,2);
});
test('la sala recupera el saldo de la cuenta sin confiar en el cliente',async()=>{
 const {db,sql}=makeDb(),ctx={blockConcurrencyWhile:()=>{},storage:{},getWebSockets:()=>[]};
 sql.prepare('INSERT INTO auto_pro_balances VALUES(?,?,?)').run(id,100,25);
 const w=new SharedWorld(ctx,{CLANS_DB:db}),p={id:'pilot',accountId:id,connected:true,clientVersion:5,realm:'normal',hp:100,profile:{shipId:'aurora'},autoProSeconds:0};
 const state={players:[p],cooperative:true};w.worldLoad=()=>state;w.worldSave=()=>{};w.worldBroadcast=()=>{};w.startSimulation=()=>{};w.advanceRoom=()=>{};
 const a={world:true,id:'pilot',windowStart:Date.now(),count:0},ws={readyState:1,deserializeAttachment:()=>a,serializeAttachment:()=>{},send:()=>{},close:()=>{}};
 await w.webSocketMessage(ws,JSON.stringify({type:'autoProStatus',seconds:999999}));assert.equal(p.autoProSeconds,75);
});
test('la sala renueva antes de vencer y conserva el último segundo',async(t)=>{
 t.mock.timers.enable({apis:['Date'],now:100000});
 const {db,sql}=makeDb(),ctx={blockConcurrencyWhile:()=>{},storage:{},getWebSockets:()=>[]};
 sql.prepare('INSERT INTO auto_pro_balances VALUES(?,?,?)').run(id,5,0);
 const w=new SharedWorld(ctx,{CLANS_DB:db}),p={id:'pilot',accountId:id,connected:true,clientVersion:5,realm:'normal',hp:100,profile:{shipId:'aurora'},autoProSeconds:5};
 const state={players:[p],cooperative:true};w.worldLoad=()=>state;w.worldSave=()=>{};w.worldBroadcast=()=>{};w.startSimulation=()=>{};w.advanceRoom=()=>{};
 const a={world:true,id:'pilot',windowStart:Date.now(),count:0},ws={readyState:1,deserializeAttachment:()=>a,serializeAttachment:()=>{},send:()=>{},close:()=>{}};
 const beat=()=>w.webSocketMessage(ws,JSON.stringify({type:'autoPro',active:true}));
 await beat();const first=p.autoProUntil;assert.equal(first,102000);assert.equal(p.autoProSeconds,3);
 t.mock.timers.tick(1300);await beat();assert.equal(p.autoProUntil,104000);assert.equal(p.autoProSeconds,1);assert.ok(p.autoProUntil>first);
 t.mock.timers.tick(1950);await beat();assert.equal(p.autoProUntil,105000);assert.equal(p.autoProSeconds,0);
 t.mock.timers.tick(650);await beat();assert.equal(p.autoProUntil,105000);assert.equal(sql.prepare('SELECT used_seconds FROM auto_pro_balances').get().used_seconds,5);
 await w.webSocketMessage(ws,JSON.stringify({type:'autoPro',active:false}));assert.equal(p.autoProUntil,0);
});
test('canje, gasto, salida y reconexión conservan el saldo del servidor',async()=>{
 const {db,sql}=makeDb(),reward=JSON.stringify({credits:0,materials:{},boosters:{},autoTime:{autoPro:3}});
 sql.prepare('INSERT INTO gift_codes VALUES(?,?,NULL,NULL,1,1)').run('PRO3',reward);
 sql.prepare('INSERT INTO gift_code_claims VALUES(?,?,?,?)').run('PRO3',id,reward,2);
 const ctx={blockConcurrencyWhile:()=>{},storage:{},getWebSockets:()=>[]};const w=new SharedWorld(ctx,{CLANS_DB:db});
 const p={id:'pilot',accountId:id,connected:true,clientVersion:5,realm:'normal',hp:100,profile:{shipId:'aurora'},autoProSeconds:0,lastSeen:Date.now()};const state={players:[p],events:[],cooperative:true};
 w.worldLoad=()=>state;w.worldSave=()=>{};w.worldBroadcast=()=>{};w.startSimulation=()=>{};w.stopSimulation=()=>{};w.advanceRoom=()=>{};
 const a={world:true,id:'pilot',windowStart:Date.now(),count:0},ws={readyState:1,deserializeAttachment:()=>a,serializeAttachment:()=>{},send:()=>{},close:()=>{}};
 await w.webSocketMessage(ws,JSON.stringify({type:'autoProStatus'}));assert.equal(p.autoProSeconds,3);
 await w.webSocketMessage(ws,JSON.stringify({type:'autoPro',active:true}));assert.equal(p.autoProSeconds,1);
 await w.webSocketMessage(ws,JSON.stringify({type:'autoPro',active:false}));assert.equal(p.autoProUntil,0);
 await w.worldDisconnect(ws);assert.equal(p.connected,false);p.connected=true;p.autoProSeconds=0;
 await w.webSocketMessage(ws,JSON.stringify({type:'autoProStatus'}));assert.equal(p.autoProSeconds,1);
 assert.equal(sql.prepare('SELECT used_seconds FROM auto_pro_balances WHERE player_id=?').get(id).used_seconds,2);
});
