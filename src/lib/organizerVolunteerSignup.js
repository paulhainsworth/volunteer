import { supabase } from './supabaseClient';
import { assignVolunteerToShift } from './rosterWrites';

export async function createOrganizerSignup(body, headers) {
  const { data, error } = await supabase.functions.invoke('create-volunteer-and-signup', {
    body,
    headers
  });

  if (error) throw error;
  if (data?.error) {
    throw new Error(typeof data.error === 'string' ? data.error : data.error.message || 'Failed to create volunteer');
  }
  if (!data?.volunteerId) throw new Error('Volunteer creation failed.');
  return data.volunteerId;
}

export async function assignVolunteerAsLeader({ roleId, email, firstName, lastName, phone, affiliationId }) {
  const { data: existingProfile, error: profileLookupError } = await supabase
    .from('profiles')
    .select('id')
    .ilike('email', email)
    .maybeSingle();

  if (profileLookupError) throw profileLookupError;

  if (existingProfile) {
    // The phone number goes on this signup. Only the volunteer or an administrator can change their profile.
    await assignVolunteerToShift({ volunteerId: existingProfile.id, roleId, phone });
    return;
  }

  await createOrganizerSignup({
    role_id: roleId,
    email,
    first_name: firstName,
    last_name: lastName,
    phone: phone || null,
    team_club_affiliation_id: affiliationId || null
  });
}
