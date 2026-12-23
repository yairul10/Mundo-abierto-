import {accountAvailable} from './account-availability.mjs';

// A fresh database check is made on admission, not on each gameplay message.
// A concurrent hold can still arrive after the check, so revocation is required.
export async function roomAdmissionStatus(db,accountId,testGuest=false){
 if(testGuest===true)return {allowed:true};
 if(!db)return {allowed:false,error:'identity_unavailable',status:503};
 try{return await accountAvailable(db,accountId)?{allowed:true}:{allowed:false,error:'account_unavailable',status:403}}
 catch{return {allowed:false,error:'identity_unavailable',status:503}}
}
