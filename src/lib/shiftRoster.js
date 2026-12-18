import { supabase } from './supabaseClient';
import { supabasePublic } from './supabasePublic';

function groupNames(rows) {
  const names = new Map();
  for (const { role_id, display_name } of rows || []) {
    if (!names.has(role_id)) names.set(role_id, []);
    names.get(role_id).push(display_name);
  }
  return names;
}

async function rpcNames(client, fn, roles) {
  const roleIds = roles.map((role) => role.id).filter(Boolean);
  if (roleIds.length === 0) return new Map();
  const batches = [];
  for (let index = 0; index < roleIds.length; index += 100) {
    batches.push(client.rpc(fn, { p_role_ids: roleIds.slice(index, index + 100) }));
  }
  const names = new Map();
  for (const { data } of await Promise.all(batches)) {
    for (const [roleId, list] of groupNames(data)) names.set(roleId, list);
  }
  return names;
}

export function fetchPublicShiftLeaders(roles) {
  return rpcNames(supabasePublic, 'get_public_shift_leaders', roles);
}

export function fetchStaffShiftRoster(roles) {
  return rpcNames(supabase, 'get_staff_shift_roster', roles.filter((role) => role.positions_filled > 0));
}

export function isShiftStaff(profile) {
  return profile?.role === 'admin' || profile?.role === 'volunteer_leader';
}
