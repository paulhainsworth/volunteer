import { supabase } from './supabaseClient';

/** Partial matches on either name, in either field, as a PostgREST `or` filter. */
function nameFilter(first, last) {
  const filters = [first, last].filter(Boolean)
    .flatMap((name) => [`first_name.ilike.%${name}%`, `last_name.ilike.%${name}%`]);
  if (first && last) filters.push(`and(first_name.ilike.%${first}%,last_name.ilike.%${last}%)`);
  return filters.join(',');
}

/** People who could lead a team: hub accounts first, then past volunteers without one. */
export async function searchLeaderCandidates(form) {
  const email = (form.email || '').trim();
  const first = (form.first_name || '').trim().replace(/[,%]/g, '');
  const last = (form.last_name || '').trim().replace(/[,%]/g, '');
  const byEmail = email.includes('@');
  if (!byEmail && !first && !last) return [];

  const narrow = (query) => (byEmail ? query.ilike('email', `%${email}%`) : query.or(nameFilter(first, last)));
  const [profiles, contacts] = await Promise.all([
    narrow(supabase.from('profiles').select('id, first_name, last_name, email, phone, role')
      .in('role', ['volunteer', 'volunteer_leader', 'admin'])).limit(5).order('first_name'),
    narrow(supabase.from('volunteer_contacts').select('id, first_name, last_name, email, phone')
      .is('profile_id', null)).limit(5),
  ]);

  const people = new Map();
  for (const [rows, source] of [[profiles.data, 'profile'], [contacts.data, 'contact']]) {
    for (const person of rows ?? []) {
      const key = person.email?.toLowerCase();
      if (key && !people.has(key)) people.set(key, { ...person, source });
    }
  }
  return [...people.values()].slice(0, 8);
}
