<script>
  /**
   * The people signed up for one shift, with one-tap contact links and a menu to see an
   * emergency contact, edit a volunteer or remove them. Administrators edit the volunteer's
   * details; a leader edits only the phone number for this shift. Dispatches `changed` after a save or removal.
   */
  import { createEventDispatcher } from 'svelte';
  import { format } from 'date-fns';
  import ActionsMenu from './ActionsMenu.svelte';
  import Icon from './Icon.svelte';
  import { fetchEmergencyContacts } from '../profileAccess';
  import { removeVolunteerFromShift } from '../rosterWrites';
  import { auth } from '../stores/auth';
  import { confirmAction, notify } from '../stores/notifications';
  import { supabase } from '../supabaseClient';

  export let role;
  /** Confirmed signups, each with its volunteer's profile. */
  export let signups = [];
  export let showSignupDate = false;

  const dispatch = createEventDispatcher();
  const detailFields = [
    ['first_name', 'First name', 'text'],
    ['last_name', 'Last name', 'text'],
    ['email', 'Email', 'email'],
    ['phone', 'Phone', 'tel'],
  ];
  const shiftPhoneField = ['phone', 'Phone for this shift', 'tel'];
  // The database lets only the volunteer or an administrator change a profile.
  $: editFields = $auth.isAdmin ? detailFields : [shiftPhoneField];

  /** Edit form values by signup id. */
  let edits = {};
  let editErrors = {};
  let saving = false;
  let emergencyContact = null;
  let emergencyContactRequest = 0;

  function nameOf(signup) {
    const names = [signup.volunteer?.first_name?.trim(), signup.volunteer?.last_name?.trim()];
    return names.filter(Boolean).join(' ') || signup.volunteer?.email || 'Volunteer';
  }

  function initialsOf(name) {
    const words = name.split(/\s+/).filter(Boolean);
    return [words[0], words.length > 1 ? words[words.length - 1] : ''].map((word) => [...word][0] ?? '').join('').toUpperCase();
  }

  async function openEmergencyContact(signup) {
    const request = ++emergencyContactRequest;
    emergencyContact = { signupId: signup.id, loading: true };
    try {
      const [contact] = await fetchEmergencyContacts([signup.volunteer.id]);
      if (request === emergencyContactRequest) emergencyContact = { signupId: signup.id, contact };
    } catch {
      if (request === emergencyContactRequest) emergencyContact = { signupId: signup.id, error: true };
    }
  }

  function closeEmergencyContact() {
    emergencyContactRequest++;
    emergencyContact = null;
  }

  function startEditing(signup) {
    const { first_name, last_name, email, phone } = signup.volunteer ?? {};
    edits = {
      ...edits,
      [signup.id]: { first_name: first_name || '', last_name: last_name || '', email: email || '', phone: signup.phone || phone || '' },
    };
  }

  function stopEditing(signupId) {
    const { [signupId]: _edit, ...otherEdits } = edits;
    const { [signupId]: _error, ...otherErrors } = editErrors;
    edits = otherEdits;
    editErrors = otherErrors;
  }

  async function saveVolunteer(signup) {
    if (saving) return;
    const values = Object.fromEntries(Object.entries(edits[signup.id]).map(([field, value]) => [field, value.trim()]));
    const showError = (message) => { editErrors = { ...editErrors, [signup.id]: message }; };
    const editsProfile = $auth.isAdmin;
    if (editsProfile && (!values.first_name || !values.last_name)) return showError('First and last name are required to save.');
    if (editsProfile && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) return showError('Please enter a valid email address.');

    saving = true;
    showError('');
    const phone = values.phone || null;
    try {
      if (editsProfile) {
        const { error: profileError } = await supabase.from('profiles').update({ ...values, phone }).eq('id', signup.volunteer.id);
        if (profileError) throw profileError;
      }
      const { error: signupError } = await supabase.from('signups').update({ phone }).eq('id', signup.id);
      if (signupError) throw signupError;
      stopEditing(signup.id);
      notify(editsProfile ? 'Volunteer updated.' : 'Phone number updated.');
      dispatch('changed');
    } catch (err) {
      console.error('Edit volunteer error:', err);
      showError(err.message || 'Failed to update volunteer.');
    } finally {
      saving = false;
    }
  }

  async function removeVolunteer(signup) {
    const confirmed = await confirmAction({
      title: `Remove ${signup.volunteer?.first_name || 'this volunteer'} from ${role.name}?`,
      confirmLabel: 'Remove volunteer'
    });
    if (!confirmed) return;
    try {
      await removeVolunteerFromShift(signup.id);
      notify('Volunteer removed.');
      dispatch('changed');
    } catch (err) {
      console.error('Remove volunteer error:', err);
      notify(err.message || 'Failed to remove volunteer.', { tone: 'error' });
    }
  }

  function actionsFor(signup, isAdmin) {
    const actions = [{ label: 'Remove volunteer', danger: true, onSelect: () => removeVolunteer(signup) }];
    if (!signup.volunteer?.id) return actions;
    return [
      { label: 'View emergency contact', onSelect: () => openEmergencyContact(signup) },
      { label: isAdmin ? 'Edit volunteer' : 'Edit phone number', onSelect: () => startEditing(signup) },
      ...actions,
    ];
  }
</script>

<ul class="roster">
  {#each signups as signup (signup.id)}
    {@const name = nameOf(signup)}
    {@const phone = signup.phone || signup.volunteer?.phone}
    <li>
      {#if edits[signup.id]}
        <form class="edit-form" novalidate on:submit|preventDefault={() => saveVolunteer(signup)}>
          <div class="fields">
            {#each editFields as [field, label, type] (field)}
              <div class="field">
                <label for="edit-{field}-{signup.id}">{label}</label>
                <input
                  id="edit-{field}-{signup.id}"
                  {type}
                  value={edits[signup.id][field]}
                  on:input={(event) => (edits[signup.id][field] = event.currentTarget.value)}
                  aria-label={`Edit ${label.toLowerCase()} for ${signup.volunteer?.email || ''}`}
                />
              </div>
            {/each}
          </div>
          {#if editErrors[signup.id]}<p class="edit-error" role="alert">{editErrors[signup.id]}</p>{/if}
          <div class="edit-actions">
            <button type="submit" class="btn btn-primary" disabled={saving}>Save</button>
            <button type="button" class="btn" on:click={() => stopEditing(signup.id)}>Cancel</button>
          </div>
        </form>
      {:else}
        <div class="person">
          <span class="initials" aria-hidden="true">{initialsOf(name)}</span>
          <span class="person-name">
            {name}
            {#if showSignupDate && signup.signed_up_at}
              <span class="signup-date">Signed up {format(new Date(signup.signed_up_at), 'MMM d')}</span>
            {/if}
          </span>
          {#if signup.volunteer?.email}
            <a class="contact contact-email" href="mailto:{signup.volunteer.email}">
              <Icon name="mail" /><span class="visually-hidden">Email {name}: </span><span class="contact-text">{signup.volunteer.email}</span>
            </a>
          {/if}
          {#if phone}
            <a class="contact contact-phone" href="tel:{phone}">
              <Icon name="phone" /><span class="visually-hidden">Call {name}: </span><span class="contact-text">{phone}</span>
            </a>
          {/if}
          <div class="person-menu"><ActionsMenu label={`Open volunteer actions for ${name}`} items={actionsFor(signup, $auth.isAdmin)} /></div>
        </div>
        {#if emergencyContact?.signupId === signup.id}
          <div class="emergency" aria-live="polite">
            {#if emergencyContact.loading}
              <p>Loading emergency contact…</p>
            {:else if emergencyContact.error}
              <p>Could not load emergency contact.</p>
            {:else if emergencyContact.contact?.emergency_contact_name}
              {@const contact = emergencyContact.contact}
              <p><strong>Emergency contact:</strong> {contact.emergency_contact_name}{contact.emergency_contact_relationship ? ` (${contact.emergency_contact_relationship})` : ''}</p>
              {#if contact.emergency_contact_phone}
                <p><a class="emergency-phone" href="tel:{contact.emergency_contact_phone}">{contact.emergency_contact_phone}</a></p>
              {/if}
            {:else}
              <p>No emergency contact available.</p>
            {/if}
            <button type="button" class="btn" on:click={closeEmergencyContact}>Hide emergency contact</button>
          </div>
        {/if}
      {/if}
    </li>
  {/each}
</ul>

<style>
  .roster { border-bottom: 1px solid var(--border-color); list-style: none; }
  .roster li { border-top: 1px solid var(--border-color); }
  .person {
    display: grid;
    grid-template: 'initials name email phone menu' minmax(56px, auto) / 36px minmax(0, 1fr) minmax(0, 15rem) 8.5rem 44px;
    column-gap: 0.75rem;
    align-items: center;
  }
  .initials {
    display: grid;
    grid-area: initials;
    place-items: center;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    background: var(--bg-tertiary);
    font-size: 0.8125rem;
    font-weight: 600;
  }
  .person-name { grid-area: name; font-weight: 600; overflow-wrap: anywhere; }
  .signup-date { display: block; color: var(--text-secondary); font-size: 0.875rem; font-weight: 400; }
  .contact { display: flex; align-items: center; min-width: 0; min-height: 44px; font-size: 0.9375rem; }
  .contact-email { grid-area: email; }
  .contact-phone { grid-area: phone; }
  .contact-text { overflow-wrap: anywhere; }
  .contact :global(.icon) { display: none; }
  .person-menu { grid-area: menu; }

  .emergency { display: grid; justify-items: start; gap: var(--spacing-xs); padding: 0 0 var(--spacing-md) 3rem; }
  .emergency-phone { display: inline-flex; align-items: center; min-height: 44px; font-weight: 600; }

  .edit-form { padding: var(--spacing-md) 0; }
  .fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.75rem; }
  .field label { display: block; margin-bottom: var(--spacing-xs); font-size: 0.9375rem; font-weight: 600; }
  .field input {
    width: 100%;
    min-height: 44px;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--input-border);
    border-radius: var(--radius-md);
    background: var(--bg-primary);
    color: var(--text-primary);
    font-size: 1rem;
  }
  .field input:focus {
    outline: none;
    border-color: var(--primary-color);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary-color) 25%, transparent);
  }
  .edit-error { margin-top: 0.75rem; padding: 0.75rem var(--spacing-md); border: 1px solid var(--danger-border); border-radius: var(--radius-md); background: var(--danger-surface); color: var(--danger-text); }
  .edit-actions { display: flex; gap: var(--spacing-sm); padding-top: var(--spacing-md); }
  .btn {
    min-height: 44px;
    padding: 0 var(--spacing-md);
    border: 1px solid var(--input-border);
    border-radius: var(--radius-md);
    background: var(--bg-primary);
    color: var(--text-primary);
    font-size: 0.9375rem;
    font-weight: 600;
  }
  .btn-primary { border-color: var(--primary-button-bg); background: var(--primary-button-bg); color: #ffffff; }
  .btn:disabled { opacity: 0.6; cursor: default; }
  :is(a, .btn):focus-visible { outline: 2px solid var(--primary-color); outline-offset: 2px; }

  @media (hover: hover) and (pointer: fine) {
    .btn:hover:not(:disabled) { background: var(--bg-tertiary); }
    .btn-primary:hover:not(:disabled) { background: var(--primary-hover); }
  }

  @media (max-width: 640px) {
    /* The address and number become one-tap icons. Their text stays for screen readers. */
    .person { grid-template-columns: 36px minmax(0, 1fr) 44px 44px 44px; column-gap: 0.25rem; padding: var(--spacing-xs) 0; }
    .person-name { padding-left: var(--spacing-sm); }
    .contact { justify-content: center; font-size: 1.125rem; }
    .contact :global(.icon) { display: block; }
    .contact-text { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
    .emergency { padding-left: 0; }
    .edit-actions .btn { flex: 1; }
    .fields { grid-template-columns: minmax(0, 1fr); }
  }
</style>
