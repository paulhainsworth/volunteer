import { supabase } from './supabaseClient';
import { sendVolunteerNotification } from './volunteerSignup';

const PENDING_KEY = 'pendingHandoff';
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
// An abandoned sign-in should not redirect a later, unrelated sign-in.
const PENDING_TTL_MS = 24 * 60 * 60 * 1000;

/** Offer a confirmed signup to another email address and email them the invitation. */
export async function createHandoff(signupId, recipientEmail) {
  const { data: handoffId, error } = await supabase.rpc('create_shift_handoff', {
    p_signup_id: signupId,
    p_recipient_email: recipientEmail
  });
  if (error) throw error;
  // The offer is saved either way; delivery is reported separately.
  const emailSent = await sendVolunteerNotification('handoff_invite', handoffId).then(() => true, () => false);
  return { handoffId, emailSent };
}

export async function cancelHandoff(handoffId) {
  const { error } = await supabase.rpc('cancel_shift_handoff', { p_handoff_id: handoffId });
  if (error) throw error;
}

/** Pending offers the signed-in volunteer has made, keyed by signup id. */
export async function fetchPendingHandoffs() {
  const { data, error } = await supabase
    .from('shift_handoffs')
    .select('id, signup_id, recipient_email, expires_at')
    .eq('status', 'pending')
    .gt('expires_at', new Date().toISOString());
  if (error) throw error;
  return new Map((data ?? []).map((handoff) => [handoff.signup_id, handoff]));
}

/** Shift details for the invited account, or null when signed in as anyone else. */
export async function getHandoff(handoffId) {
  const { data, error } = await supabase.rpc('get_shift_handoff', { p_handoff_id: handoffId });
  if (error) throw error;
  return data;
}

/**
 * Accept an offered shift. Resolves { waiverRequired: true } when the volunteer must sign
 * the current waiver first; other refusals throw with the database message.
 */
export async function acceptHandoff(handoffId) {
  const { error } = await supabase.rpc('accept_shift_handoff', { p_handoff_id: handoffId });
  if (error?.hint === 'waiver_required') return { waiverRequired: true };
  if (error) throw error;
  await sendVolunteerNotification('handoff_accepted', handoffId).catch(() => {
    console.error('Hand-off notification did not complete');
  });
  return { waiverRequired: false };
}

/** Remember a hand-off link across sign-in, which may finish in another tab. */
export function rememberPendingHandoff(handoffId) {
  try {
    localStorage.setItem(PENDING_KEY, JSON.stringify({ id: handoffId, savedAt: Date.now() }));
  } catch {
    // Without storage the volunteer can reopen the link from the email.
  }
}

export function takePendingHandoff() {
  try {
    const raw = localStorage.getItem(PENDING_KEY);
    localStorage.removeItem(PENDING_KEY);
    const saved = JSON.parse(raw ?? 'null');
    const fresh = Date.now() - Number(saved?.savedAt) < PENDING_TTL_MS;
    return fresh && UUID.test(saved?.id ?? '') ? saved.id : null;
  } catch {
    return null;
  }
}
