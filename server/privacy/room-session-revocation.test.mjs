import {test} from 'node:test';
import assert from 'node:assert/strict';
import {revokeHeldRoomSessions} from './room-session-revocation.mjs';
const a='00000000-0000-4000-8000-000000000001',b='00000000-0000-4000-8000-000000000002';
function fixture(held=true){
 const world={players:[{id:'pilot-a',accountId:a,token:'one',connected:true},{id:'pilot-b',accountId:b,token:'two',connected:true},{id:'guest',accountId:a,testGuest:true,token:'guest',connected:true}]};
 const sockets=world.players.map(p=>({id:p.id,closed:false,deserializeAttachment(){return {id:this.id}},close(){this.closed=true}}));
 const events=[];
 const db={prepare(){return {bind(id){return {async first(){return held&&id===a?{player_id:a}:null}}}}}};
 return {world,sockets,events,db,accountId:a,save(w){events.push(['save',w.players[0].token])},async disconnect(ws){events.push(['disconnect',ws.id,ws.closed]);world.players.find(p=>p.id===ws.id).connected=false}};
}
test('cierra solo la sesión de la cuenta pausada e invalida su entrada pendiente',async()=>{
 const f=fixture(),r=await revokeHeldRoomSessions(f);
 assert.deepEqual(r,{held:true,ticketsInvalidated:1,socketsClosed:1});assert.deepEqual(f.events,[['save',null],['disconnect','pilot-a',true]]);
 assert.equal(f.world.players[0].connected,false);assert.equal(f.world.players[1].connected,true);assert.equal(f.world.players[1].token,'two');assert.equal(f.sockets[1].closed,false);assert.equal(f.sockets[2].closed,false);
});
test('sin pausa o con error de base no cierra sesiones',async()=>{
 const f=fixture(false);assert.equal((await revokeHeldRoomSessions(f)).held,false);assert.equal(f.sockets[0].closed,false);assert.equal(f.world.players[0].token,'one');
 f.db={prepare(){throw Error('db unavailable')}};await assert.rejects(revokeHeldRoomSessions(f));assert.equal(f.sockets[0].closed,false);
});
test('el reintento no afecta las demás cuentas',async()=>{
 const f=fixture();await revokeHeldRoomSessions(f);f.sockets=f.sockets.filter(s=>!s.closed);const r=await revokeHeldRoomSessions(f);
 assert.equal(r.ticketsInvalidated,0);assert.equal(r.socketsClosed,0);assert.equal(f.world.players[1].connected,true);
});
test('un fallo al desconectar informa error y no impide cerrar otras conexiones de la cuenta',async()=>{
 const f=fixture();const second={id:'pilot-a',closed:false,deserializeAttachment(){return {id:this.id}},close(){this.closed=true}};f.sockets.push(second);
 let calls=0;f.disconnect=async()=>{calls++;if(calls===1)throw Error('fixture')};
 await assert.rejects(revokeHeldRoomSessions(f),/room_disconnect_incomplete/);assert.equal(f.sockets[0].closed,true);assert.equal(second.closed,true);assert.equal(calls,2);assert.equal(f.sockets[1].closed,false);
});
test('un error al cerrar la conexión no se informa como éxito',async()=>{
 const f=fixture();f.sockets[0].close=()=>{throw Error('fixture')};
 await assert.rejects(revokeHeldRoomSessions(f),/room_disconnect_incomplete/);assert.equal(f.world.players[1].connected,true);
});
test('si falla el guardado, el reintento confirma en almacenamiento la revocación antes de informar éxito',async()=>{
 const f=fixture();let stored=JSON.parse(JSON.stringify(f.world)),fail=true;
 f.save=w=>{if(fail){fail=false;throw Error('write_failed')}stored=JSON.parse(JSON.stringify(w))};
 await assert.rejects(revokeHeldRoomSessions(f),/write_failed/);
 assert.equal(f.sockets[0].closed,false);assert.equal(stored.players[0].token,'one');
 await revokeHeldRoomSessions(f);
 assert.equal(stored.players[0].token,null);assert.equal(stored.players[1].token,'two');assert.equal(f.sockets[1].closed,false);
});
