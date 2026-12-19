// Planning only: no database writes or account deletion occur here.
// Members must belong to the same clan and realm. Caller must provide the
// complete membership snapshot and verify it again when applying changes.
export function planClanSuccession(members, accountId) {
 if (!Array.isArray(members) || typeof accountId !== 'string' || !accountId) throw Error('invalid_membership');
 const ids = new Set();
 for (const member of members) {
  if (!member || typeof member.account_id !== 'string' || !member.account_id || ids.has(member.account_id) ||
      !['leader','officer','member'].includes(member.role) || !Number.isSafeInteger(member.joined_at) || member.joined_at < 0) throw Error('invalid_membership');
  ids.add(member.account_id);
 }
 const subject = members.find(m => m.account_id === accountId);
 if (!subject) return {action:'none'};
 if (subject.role !== 'leader') return {action:'remove_member'};
 if (members.filter(m => m.role === 'leader').length !== 1) throw Error('invalid_leadership');
 const candidates = members.filter(m => m.account_id !== accountId);
 if (!candidates.length) return {action:'remove_empty_clan'};
 candidates.sort((a,b) => (a.role === 'officer' ? 0 : 1) - (b.role === 'officer' ? 0 : 1) ||
  a.joined_at - b.joined_at || (a.account_id < b.account_id ? -1 : a.account_id > b.account_id ? 1 : 0));
 return {action:'transfer_leadership', successorId:candidates[0].account_id};
}
