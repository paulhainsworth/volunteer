import { supabase } from './supabaseClient';
import { supabasePublic } from './supabasePublic';

export async function fetchPublicShiftNames(roles) {
  const roleIds = roles.filter((role) => role.positions_filled > 0).map((role) => role.id);
  const batches = [];
  for (let index = 0; index < roleIds.length; index += 100) {
    batches.push(supabasePublic.rpc('get_public_shift_names', { p_role_ids: roleIds.slice(index, index + 100) }));
  }

  const names = new Map();
  for (const { data, error } of await Promise.all(batches)) {
    if (error) throw error;
    for (const { role_id, display_name } of data || []) {
      if (!names.has(role_id)) names.set(role_id, []);
      names.get(role_id).push(display_name);
    }
  }
  return names;
}

export async function fetchMyShiftNameSharing() {
  const { data } = await supabase.rpc('get_my_shift_name_sharing');
  return new Map((data || []).map((entry) => [entry.signup_id, entry]));
}

export async function setMyShiftNameSharing(signupId, shared) {
  const { error } = await supabase.rpc('set_my_shift_name_sharing', {
    p_signup_id: signupId,
    p_share: shared,
  });
  if (error) throw error;
}
