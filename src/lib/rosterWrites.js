import { supabase } from './supabaseClient';

/**
 * Put a volunteer on a shift. A signup is unique per volunteer and shift, so a
 * cancelled one is confirmed again instead of inserting a second row.
 */
export async function assignVolunteerToShift({ volunteerId, roleId, phone = null }) {
  const { data: existing, error: readError } = await supabase
    .from('signups')
    .select('id, status')
    .eq('volunteer_id', volunteerId)
    .eq('role_id', roleId)
    .maybeSingle();
  if (readError) throw readError;

  if (existing?.status === 'confirmed') {
    throw new Error('This volunteer is already signed up for this shift.');
  }
  const fields = { status: 'confirmed', phone: phone || null, waiver_signed: false };
  const { error } = existing
    ? await supabase.from('signups').update(fields).eq('id', existing.id)
    : await supabase.from('signups').insert({ ...fields, role_id: roleId, volunteer_id: volunteerId });
  if (error) throw error;
}

/** Take a volunteer off a shift. The signup is kept as cancelled for the shift's history. */
export async function removeVolunteerFromShift(signupId) {
  const { error } = await supabase.from('signups').update({ status: 'cancelled' }).eq('id', signupId);
  if (error) throw error;
}
