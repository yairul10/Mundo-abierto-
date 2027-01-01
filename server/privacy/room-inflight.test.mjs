import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const code=readFileSync(new URL('../pvp/shared-world.mjs',import.meta.url),'utf8').replace(/^import .*;\s*$/gm,'').replace('export class SharedWorld','class SharedWorld');
class Base{constructor(ctx){this.ctx=ctx}}
const player=()=>({id:'pilot',accountId:'00000000-0000-4000-8000-000000000001',profile:{shipId:'aurora'},connected:true,realm:'normal'});
const socket=()=>({readyState:1,attachment:{world:true,id:'pilot',windowStart:Date.now(),count:0},deserializeAttachment(){return this.attachment},serializeAttachment(a){this.attachment=a},send(){},close(){this.readyState=3}});
for(const match of [false,true])test(`un mensaje detenido durante chat no continúa tras cerrar su socket (${match?'PvP':'cooperativo'})`,async()=>{
 let release,started;const waiting=new Promise(r=>release=r),began=new Promise(r=>started=r);let advanced=0;
 const SharedWorld=new Function('DurableObject','compatiblePvpClient','trackedRoomChat','pvpMessage',code+'\nreturn SharedWorld;')(Base,()=>true,async()=>{started();await waiting;return false},async()=>{advanced++});
 const room=new SharedWorld({blockConcurrencyWhile(){}},{}),p=player(),ws=socket();room.worldLoad=()=>({players:[p],pvpMatch:match?{}:null});room.startSimulation=()=>{advanced++};
 const pending=room.webSocketMessage(ws,JSON.stringify({type:'ping'}));await began;ws.close();p.connected=true;release();await pending;
 assert.equal(advanced,0);
});
test('una consulta de tiempo en curso no guarda el estado después de cerrar el socket',async()=>{
 let release,started;const waiting=new Promise(r=>release=r),began=new Promise(r=>started=r);let saves=0;
 const SharedWorld=new Function('DurableObject','compatiblePvpClient','trackedRoomChat','autoProBalance',code+'\nreturn SharedWorld;')(Base,()=>true,async()=>false,async()=>{started();await waiting;return 5});
 const room=new SharedWorld({blockConcurrencyWhile(){}},{CLANS_DB:{}}),p=player(),ws=socket();room.worldLoad=()=>({players:[p]});room.startSimulation=()=>{};room.advanceRoom=()=>{};room.worldSave=()=>{saves++};
 const pending=room.webSocketMessage(ws,JSON.stringify({type:'autoProStatus'}));await began;ws.close();p.connected=false;release();await pending;assert.equal(saves,0);
});

