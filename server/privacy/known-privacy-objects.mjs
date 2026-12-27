import {PVP_MODES} from '../pvp/pvp-teams.mjs';
import {realmName} from '../pvp/test-config.mjs';

// Resolve names only; do not instantiate, modify or revoke any object. The
// categories must stay separate: global chats and lobbies are not game rooms.
export function knownPrivacyObjects({rooms,lobbies}){
 if(typeof rooms?.idFromName!=='function'||typeof lobbies?.idFromName!=='function')throw Error('invalid_object_bindings');
 const result={gameRooms:[],globalChats:[],directories:[]},seen=new Set();
 const add=(group,namespace,binding,name)=>{
  const objectId=String(binding.idFromName(name)),key=namespace+'\0'+objectId;
  if(!/^[a-f0-9]{64}$/i.test(objectId)||seen.has(key))throw Error('invalid_known_object');
  seen.add(key);result[group].push({namespace,objectId});
 };
 for(const realm of ['normal','test']){
  add('gameRooms','rooms',rooms,realmName(realm));
  add('globalChats','rooms',rooms,'global-chat-'+realm);
  for(const name of ['coop-directory-'+realm,'ranked-directory-'+realm,'clan-war-'+realm])add('directories','lobbies',lobbies,name);
  for(const mode of Object.keys(PVP_MODES))add('directories','lobbies',lobbies,'pvp-directory-'+realm+(mode==='1v1'?'':'-'+mode));
 }
 return result;
}
