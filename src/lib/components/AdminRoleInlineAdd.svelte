<script>
  /** Adds a volunteer to a role from the Roles page, which supplies the shared form styles. */
  import { createEventDispatcher, onDestroy, onMount } from 'svelte';
  import { supabase } from '../supabaseClient';

  export let role;
  export let affiliations = [];
  export let existingVolunteers = [];

  const dispatch = createEventDispatcher();

  const EMPTY_FORM = {
    existing_profile_id: '',
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    team_club_affiliation_id: ''
  };

  let form = { ...EMPTY_FORM };
  let suggestions = [];
  let suggestionLoading = false;
  let loading = false;
  let error = '';
  let firstNameInput;
  let suggestionTimer = null;

  $: assignedVolunteerIds = new Set(
    (existingVolunteers || [])
      .map((signup) => signup?.volunteer?.id)
      .filter(Boolean)
  );

  $: roleIsFull = Number(role?.positions_filled || 0) >= Number(role?.positions_total || 0);

  function validateEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  function updateField(field, value) {
    form = { ...form, [field]: value };
    error = '';

    if (
      form.existing_profile_id &&
      (field === 'email' || field === 'first_name' || field === 'last_name')
    ) {
      const selected = suggestions.find((person) => person.id === form.existing_profile_id);
      if (
        !selected ||
        (field === 'email' && value.trim().toLowerCase() !== (selected.email || '').toLowerCase()) ||
        (field === 'first_name' && value.trim() !== (selected.first_name || '')) ||
        (field === 'last_name' && value.trim() !== (selected.last_name || ''))
      ) {
        form = { ...form, existing_profile_id: '' };
      }
    }

    queueSuggestions();
  }

  function queueSuggestions() {
    if (suggestionTimer) clearTimeout(suggestionTimer);

    const email = form.email.trim();
    const first = form.first_name.trim();
    const last = form.last_name.trim();

    if (!email && first.length < 2 && last.length < 2) {
      suggestions = [];
      suggestionLoading = false;
      return;
    }

    suggestionLoading = true;
    suggestionTimer = setTimeout(loadSuggestions, 250);
  }

  async function loadSuggestions() {
    suggestionTimer = null;

    try {
      const email = form.email.trim().toLowerCase();
      const first = form.first_name.trim().replace(/[,%]/g, '');
      const last = form.last_name.trim().replace(/[,%]/g, '');

      let query = supabase
        .from('profiles')
        .select('id, first_name, last_name, email, phone, role, team_club_affiliation_id')
        .limit(6)
        .order('first_name');

      if (email && email.includes('@')) {
        query = query.ilike('email', `%${email}%`);
      } else {
        const filters = [];
        if (first) {
          filters.push(`first_name.ilike.%${first}%`);
          filters.push(`last_name.ilike.%${first}%`);
          filters.push(`email.ilike.%${first}%`);
        }
        if (last) {
          filters.push(`first_name.ilike.%${last}%`);
          filters.push(`last_name.ilike.%${last}%`);
          filters.push(`email.ilike.%${last}%`);
        }
        if (first && last) {
          filters.push(`and(first_name.ilike.%${first}%,last_name.ilike.%${last}%)`);
        }
        if (filters.length) {
          query = query.or(filters.join(','));
        }
      }

      const { data, error: lookupError } = await query;
      if (lookupError) throw lookupError;

      const filtered = (data || []).filter((person) => {
        if (!person?.id || !person?.email) return false;
        return !assignedVolunteerIds.has(person.id);
      });

      suggestions = filtered;
    } catch (lookupError) {
      console.error('Admin role inline add suggestions failed:', lookupError);
      suggestions = [];
    } finally {
      suggestionLoading = false;
    }
  }

  function selectExistingVolunteer(person) {
    form = {
      existing_profile_id: person.id,
      first_name: person.first_name || '',
      last_name: person.last_name || '',
      email: person.email || '',
      phone: person.phone || '',
      team_club_affiliation_id: person.team_club_affiliation_id || ''
    };
    suggestions = [];
    suggestionLoading = false;
    error = '';
  }

  async function getActiveSession() {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData?.session) {
      throw new Error('Your admin session is not active in this tab. Please refresh and try again.');
    }

    const session = sessionData.session;
    const expiresAt = session.expires_at || 0;
    const nowInSeconds = Math.floor(Date.now() / 1000);

    if (expiresAt > nowInSeconds + 300) {
      return session;
    }

    const refreshResult = await Promise.race([
      supabase.auth.refreshSession(),
      new Promise((resolve) =>
        setTimeout(
          () => resolve({ data: { session: null }, error: new Error('Session refresh timed out') }),
          5000
        )
      )
    ]);

    if (refreshResult?.data?.session) {
      return refreshResult.data.session;
    }

    if (expiresAt > nowInSeconds + 60) {
      return session;
    }

    throw new Error('Your admin session expired. Please refresh and try again.');
  }

  async function addVolunteer() {
    if (loading) return;

    error = '';

    if (roleIsFull) {
      error = 'This shift is already full.';
      return;
    }

    const email = form.email.trim();
    const firstName = form.first_name.trim();
    const lastName = form.last_name.trim();
    const teamClubAffiliationId = form.team_club_affiliation_id.trim();

    if (!email || !validateEmail(email)) {
      error = 'Please enter a valid email address.';
      return;
    }

    if (!teamClubAffiliationId) {
      error = 'Please select a team or club affiliation.';
      return;
    }

    if (!form.existing_profile_id && (!firstName || !lastName)) {
      error = 'First and last name are required for a new volunteer.';
      return;
    }

    loading = true;

    try {
      const activeSession = await getActiveSession();
      const { data, error: invokeError } = await supabase.functions.invoke('admin-add-role-volunteer', {
        body: {
          role_id: role.id,
          existing_profile_id: form.existing_profile_id || null,
          email,
          first_name: firstName || null,
          last_name: lastName || null,
          phone: form.phone.trim() || null,
          team_club_affiliation_id: teamClubAffiliationId,
        },
        headers: {
          Authorization: `Bearer ${activeSession.access_token}`
        }
      });

      if (invokeError) throw invokeError;
      if (data?.error) throw new Error(data.error);

      const displayName = data?.volunteer?.display_name || [firstName, lastName].filter(Boolean).join(' ').trim() || email;
      dispatch('added', {
        message: data?.createdNewProfile
          ? `Added ${displayName}. Their account was created and they were assigned to this shift.`
          : `Added ${displayName} to this shift.`,
        roleId: role.id,
        volunteerId: data?.volunteerId || data?.volunteer?.id || null,
      });
    } catch (addError) {
      console.error('Admin role inline add failed:', addError);
      error = addError?.message || 'Failed to add volunteer to this shift.';
    } finally {
      loading = false;
    }
  }

  onMount(() => firstNameInput.focus());
  onDestroy(() => {
    if (suggestionTimer) clearTimeout(suggestionTimer);
  });
</script>

<form class="add-volunteer" novalidate on:submit|preventDefault={addVolunteer}>
  {#if roleIsFull}<p class="note">This shift is full.</p>{/if}
  <div class="fields">
    <div class="field">
      <label for="add-first-name-{role.id}">First name</label>
      <input
        id="add-first-name-{role.id}"
        type="text"
        autocomplete="off"
        bind:this={firstNameInput}
        value={form.first_name}
        on:input={(event) => updateField('first_name', event.currentTarget.value)}
        disabled={loading || roleIsFull}
        aria-label={`First name for ${role.name}`}
      />
    </div>
    <div class="field">
      <label for="add-last-name-{role.id}">Last name</label>
      <input
        id="add-last-name-{role.id}"
        type="text"
        autocomplete="off"
        value={form.last_name}
        on:input={(event) => updateField('last_name', event.currentTarget.value)}
        disabled={loading || roleIsFull}
        aria-label={`Last name for ${role.name}`}
      />
    </div>
    <div class="field">
      <label for="add-email-{role.id}">Email</label>
      <input
        id="add-email-{role.id}"
        type="email"
        autocomplete="off"
        value={form.email}
        on:input={(event) => updateField('email', event.currentTarget.value)}
        disabled={loading || roleIsFull}
        aria-label={`Email for ${role.name}`}
      />
    </div>
    <div class="field">
      <label for="add-phone-{role.id}">Phone (optional)</label>
      <input
        id="add-phone-{role.id}"
        type="tel"
        autocomplete="off"
        value={form.phone}
        on:input={(event) => updateField('phone', event.currentTarget.value)}
        disabled={loading || roleIsFull}
        aria-label={`Phone (optional) for ${role.name}`}
      />
    </div>
    <div class="field">
      <label for="add-affiliation-{role.id}">Team or club</label>
      <select
        id="add-affiliation-{role.id}"
        value={form.team_club_affiliation_id}
        on:change={(event) => updateField('team_club_affiliation_id', event.currentTarget.value)}
        disabled={loading || roleIsFull}
        aria-label={`Team or club for ${role.name}`}
        aria-required="true"
      >
        <option value="">Choose a team or club</option>
        {#each affiliations as affiliation (affiliation.id)}
          <option value={affiliation.id}>{affiliation.name}</option>
        {/each}
      </select>
    </div>
  </div>

  {#if suggestionLoading}
    <p class="note">Searching existing volunteers…</p>
  {:else if suggestions.length > 0}
    <p class="note">Select an existing volunteer:</p>
    <div class="suggestions">
      {#each suggestions as person (person.id)}
        <button type="button" class="suggestion" on:click={() => selectExistingVolunteer(person)} disabled={loading}>
          <span class="suggestion-name">{person.first_name || 'No'} {person.last_name || 'Name'}</span>
          <span>{person.email}</span>
          {#if person.phone}<span>{person.phone}</span>{/if}
          {#if person.role}
            <span>{person.role === 'volunteer_leader' ? 'Leader' : person.role === 'admin' ? 'Admin' : 'Volunteer'}</span>
          {/if}
        </button>
      {/each}
    </div>
  {/if}

  {#if error}<p class="alert alert-error" role="alert">{error}</p>{/if}

  <div class="actions">
    <button type="submit" class="btn btn-primary" disabled={loading || roleIsFull}>{loading ? 'Adding…' : 'Add volunteer'}</button>
    <button type="button" class="btn" disabled={loading} on:click={() => dispatch('cancel')}>Cancel</button>
  </div>
</form>

<style>
  .add-volunteer { padding-top: var(--spacing-md); }
  .note { margin-top: 0.75rem; color: var(--text-secondary); font-size: 0.9375rem; }
</style>
