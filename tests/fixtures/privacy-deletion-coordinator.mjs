// Local-only wrapper; never connect this test fixture to a real account.
import {DatabaseSync} from 'node:sqlite';
import {removeFixedFixtureIdentity} from './privacy-final-identity-fixture.mjs';
import {runFixtureDeletionSteps} from './privacy-deletion-coordinator-core.mjs';
const A='00000000-0000-4000-8000-000000000001',R='00000000-0000-4000-8000-000000000011';
export async function runFixtureDeletion({sql,sweepRooms,detachChats,verifyRooms}){
 if(!(sql instanceof DatabaseSync)||typeof sweepRooms!=='function'||typeof detachChats!=='function'||typeof verifyRooms!=='function')throw Error('invalid_fixture');
 const memoryOnly=()=>{const databases=sql.prepare('PRAGMA database_list').all();return databases.length===1&&databases[0].name==='main'&&databases[0].file===''};
 if(!memoryOnly())throw Error('in_memory_fixture_required');
 const db={prepare(q){return {bind(...args){return {async run(){return sql.prepare(q).run(...args)},async first(){return sql.prepare(q).get(...args)||null}}}}}};
 return runFixtureDeletionSteps({db,verifyFixture:async()=>memoryOnly(),sweepRooms,detachChats,verifyRooms,finishIdentity:async()=>removeFixedFixtureIdentity(sql,A,R)});
}
