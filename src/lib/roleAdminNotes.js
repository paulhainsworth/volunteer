import { supabase } from './supabaseClient';
import { getUserPostgrestClient } from './supabaseUserRest';

// Notes on a shift that only administrators can read; the database refuses everyone else.
const table = 'volunteer_role_admin_notes';

/** The admin note for a shift, or '' when there is none. */
export async function fetchRoleAdminNote(roleId) {
  if (!roleId) return '';
  const { data, error } = await (getUserPostgrestClient() ?? supabase)
    .from(table).select('note').eq('role_id', roleId).maybeSingle();
  if (error) throw error;
  return data?.note ?? '';
}

/** Save the note for a shift; a blank note removes it. */
export async function saveRoleAdminNote(roleId, note) {
  const text = String(note ?? '').trim();
  const { error } = text
    ? await supabase.from(table).upsert({ role_id: roleId, note: text, updated_at: new Date().toISOString() })
    : await supabase.from(table).delete().eq('role_id', roleId);
  if (error) throw error;
}
