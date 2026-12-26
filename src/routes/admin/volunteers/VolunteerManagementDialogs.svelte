<script>
  import { modalDialog } from '../../../lib/actions/modalDialog';
  import { BERKELEY_OMNIUM_EVENT_ID } from '../../../lib/events';
  import { onDestroy } from 'svelte';
  import { affiliations } from '../../../lib/stores/affiliations';
  import { activeRosterYear, volunteers } from '../../../lib/stores/volunteers';
  import { confirmDiscard, notify } from '../../../lib/stores/notifications';
  import { supabase } from '../../../lib/supabaseClient';
  import { createVolunteerAsAdmin } from '../../../lib/adminVolunteerSignup';
  import { formatRoleScheduleDate, getTodayDateInPacific } from '../../../lib/utils/timeDisplay';

  let error = '';

  let showEditModal = false;
  let editingUser = null;
  let editForm = {
    first_name: '',
    last_name: '',
    phone: '',
    team_club_affiliation_id: '',
    emergency_contact_name: '',
    emergency_contact_phone: '',
    emergency_contact_relationship: ''
  };
  let initialEditForm = '';
  let saving = false;
  let availableRoles = [];
  let showAddVolunteerModal = false;
  let addVolunteerForm = {
    email: '',
    first_name: '',
    last_name: '',
    phone: '',
    team_club_affiliation_id: '',
    role_id: ''
  };
  let initialAddVolunteerForm = '';
  let addingVolunteer = false;
  let addVolunteerSuggestions = [];
  let addVolunteerSuggestionLoading = false;
  let addVolunteerSuggestionTimer = null;

  function upcomingVolunteerRolesOrFilter() {
    const today = getTodayDateInPacific();
    const seasonStart = $activeRosterYear ? `${$activeRosterYear}-01-01` : '';
    const cutoff = seasonStart > today ? seasonStart : today;
    if (!cutoff) return '';
    const monthStart = `${cutoff.slice(0, 7)}-01`;
    return `event_date.gte.${cutoff},and(event_date.is.null,completion_month.gte.${monthStart}),and(event_date.is.null,completion_month.is.null)`;
  }

  export function openEditModal(user) {
    editingUser = user;
    editForm = {
      first_name: user.first_name || '',
      last_name: user.last_name || '',
      phone: user.phone || '',
      team_club_affiliation_id: user.team_club_affiliation_id || '',
      emergency_contact_name: user.emergency_contact_name || '',
      emergency_contact_phone: user.emergency_contact_phone || '',
      emergency_contact_relationship: user.emergency_contact_relationship || ''
    };
    initialEditForm = JSON.stringify(editForm);
    showEditModal = true;
    error = '';
  }

  async function dismissEditModal() {
    if (saving) return;
    const hasEdits = JSON.stringify(editForm) !== initialEditForm;
    if (!hasEdits || await confirmDiscard()) closeEditModal();
  }

  function closeEditModal() {
    showEditModal = false;
    editingUser = null;
    error = '';
  }

  async function saveUserChanges() {
    if (!editingUser) return;

    if (!editForm.first_name.trim() || !editForm.last_name.trim()) {
      error = 'First name and last name are required';
      return;
    }

    saving = true;
    error = '';

    try {
      const { data: updateData, error: updateError } = await supabase
        .from('profiles')
        .update({
          first_name: editForm.first_name.trim(),
          last_name: editForm.last_name.trim(),
          phone: editForm.phone.trim() || null,
          team_club_affiliation_id: editForm.team_club_affiliation_id?.trim() || null,
          emergency_contact_name: editForm.emergency_contact_name.trim() || null,
          emergency_contact_phone: editForm.emergency_contact_phone.trim() || null,
          emergency_contact_relationship: editForm.emergency_contact_relationship.trim() || null
        })
        .eq('id', editingUser.id)
        .select('id');

      if (updateError) {
        console.error('Update error:', updateError);
        throw updateError;
      }

      if (!updateData || updateData.length === 0) {
        throw new Error('No rows updated - check permissions');
      }

      // Refresh volunteer list
      await volunteers.fetchVolunteers({ includeEmergencyContacts: true });

      closeEditModal();
      notify('Details saved.');
    } catch (err) {
      console.error('Save user error:', err);
      error = 'Could not save the details: ' + err.message;
    } finally {
      saving = false;
    }
  }


  export async function openAddVolunteerModal() {
    initialAddVolunteerForm = JSON.stringify(addVolunteerForm);
    showAddVolunteerModal = true;
    error = '';

    // Load available roles; count only confirmed signups
    const { data: rolesData, error: rolesError } = await supabase
      .from('volunteer_roles')
      .select('*')
      .eq('event_id', BERKELEY_OMNIUM_EVENT_ID)
      .or(upcomingVolunteerRolesOrFilter())
      .order('event_date', { ascending: true, nullsFirst: false })
      .order('completion_month', { ascending: true, nullsFirst: false })
      .order('start_time', { ascending: true, nullsFirst: false });

    if (!rolesError && rolesData && rolesData.length > 0) {
      const roleIds = rolesData.map((r) => r.id);
      const { data: signupRows } = await supabase
        .from('signups')
        .select('role_id')
        .eq('status', 'confirmed')
        .in('role_id', roleIds);
      const confirmedCountByRole = (signupRows || []).reduce((acc, row) => {
        acc[row.role_id] = (acc[row.role_id] || 0) + 1;
        return acc;
      }, {});
      availableRoles = rolesData.map(role => ({
        ...role,
        positions_filled: confirmedCountByRole[role.id] ?? 0
      }));
    } else {
      availableRoles = rolesError ? [] : (rolesData || []).map(r => ({ ...r, positions_filled: 0 }));
    }
  }

  async function dismissAddVolunteerModal() {
    if (addingVolunteer) return;
    const hasEdits = JSON.stringify(addVolunteerForm) !== initialAddVolunteerForm;
    if (!hasEdits || await confirmDiscard()) closeAddVolunteerModal();
  }

  function closeAddVolunteerModal() {
    showAddVolunteerModal = false;
    addVolunteerForm = {
      email: '',
      first_name: '',
      last_name: '',
      phone: '',
      team_club_affiliation_id: '',
      role_id: ''
    };
    error = '';
    availableRoles = [];
    if (addVolunteerSuggestionTimer) {
      clearTimeout(addVolunteerSuggestionTimer);
      addVolunteerSuggestionTimer = null;
    }
    addVolunteerSuggestions = [];
  }

  function scheduleAddVolunteerSuggestions() {
    if (addVolunteerSuggestionTimer) clearTimeout(addVolunteerSuggestionTimer);
    const email = (addVolunteerForm.email || '').trim();
    const first = (addVolunteerForm.first_name || '').trim();
    const last = (addVolunteerForm.last_name || '').trim();
    if (!email && first.length < 2 && last.length < 2) {
      addVolunteerSuggestions = [];
      addVolunteerSuggestionLoading = false;
      return;
    }
    addVolunteerSuggestionLoading = true;
    addVolunteerSuggestionTimer = setTimeout(() => fetchAddVolunteerSuggestions(), 300);
  }

  async function fetchAddVolunteerSuggestions() {
    addVolunteerSuggestionTimer = null;
    try {
      const email = (addVolunteerForm.email || '').trim();
      const first = (addVolunteerForm.first_name || '').trim().replace(/[,%]/g, '');
      const last = (addVolunteerForm.last_name || '').trim().replace(/[,%]/g, '');

      let profilesQuery = supabase
        .from('profiles')
        .select('id, first_name, last_name, email, phone, role')
        .in('role', ['volunteer', 'volunteer_leader', 'admin'])
        .limit(5)
        .order('first_name');
      if (email && email.includes('@')) {
        profilesQuery = profilesQuery.ilike('email', `%${email}%`);
      } else if (first || last) {
        const filters = [];
        if (first) {
          filters.push(`first_name.ilike.%${first}%`);
          filters.push(`last_name.ilike.%${first}%`);
        }
        if (last) {
          filters.push(`first_name.ilike.%${last}%`);
          filters.push(`last_name.ilike.%${last}%`);
        }
        if (first && last) filters.push(`and(first_name.ilike.%${first}%,last_name.ilike.%${last}%)`);
        if (filters.length) profilesQuery = profilesQuery.or(filters.join(','));
      }

      let contactsQuery = supabase
        .from('volunteer_contacts')
        .select('id, first_name, last_name, email, phone')
        .is('profile_id', null)
        .limit(5);
      if (email && email.includes('@')) {
        contactsQuery = contactsQuery.ilike('email', `%${email}%`);
      } else if (first || last) {
        const filters = [];
        if (first) {
          filters.push(`first_name.ilike.%${first}%`);
          filters.push(`last_name.ilike.%${last}%`);
        }
        if (last) {
          filters.push(`first_name.ilike.%${last}%`);
          filters.push(`last_name.ilike.%${last}%`);
        }
        if (first && last) filters.push(`and(first_name.ilike.%${first}%,last_name.ilike.%${last}%)`);
        if (filters.length) contactsQuery = contactsQuery.or(filters.join(','));
      } else {
        contactsQuery = contactsQuery.limit(0);
      }

      const [profilesRes, contactsRes] = await Promise.all([
        profilesQuery,
        email || first || last ? contactsQuery : { data: [] }
      ]);
      const profiles = (profilesRes.data || []).filter((p) => p.email).map((p) => ({ ...p, source: 'profile' }));
      const contacts = (contactsRes.data || []).filter((c) => c.email).map((c) => ({ ...c, source: 'contact' }));
      const byEmail = new Map();
      for (const p of profiles) byEmail.set((p.email || '').toLowerCase(), p);
      for (const c of contacts) {
        const key = (c.email || '').toLowerCase();
        if (!byEmail.has(key)) byEmail.set(key, c);
      }
      addVolunteerSuggestions = Array.from(byEmail.values()).slice(0, 8);
    } catch (err) {
      console.error('Add volunteer suggestions error:', err);
      addVolunteerSuggestions = [];
    } finally {
      addVolunteerSuggestionLoading = false;
    }
  }

  function applyAddVolunteerSuggestion(person) {
    addVolunteerForm = {
      ...addVolunteerForm,
      first_name: person.first_name || '',
      last_name: person.last_name || '',
      email: person.email || '',
      phone: person.phone || addVolunteerForm.phone
    };
    addVolunteerSuggestions = [];
  }

  async function createVolunteer() {
    if (!addVolunteerForm.email || !addVolunteerForm.first_name || !addVolunteerForm.last_name) {
      error = 'Email, first name, and last name are required';
      return;
    }
    if (!(addVolunteerForm.team_club_affiliation_id || '').trim()) {
      error = 'Please select a team or club affiliation.';
      return;
    }

    addingVolunteer = true;
    error = '';

    try {
      const createdVolunteerEmail = addVolunteerForm.email.trim();

      // Create user via edge function (service role) so the admin stays logged in; client signUp() would switch session to the new user.
      const body = {
        email: createdVolunteerEmail,
        first_name: addVolunteerForm.first_name.trim(),
        last_name: addVolunteerForm.last_name.trim(),
        phone: (addVolunteerForm.phone || '').trim() || null,
        team_club_affiliation_id: (addVolunteerForm.team_club_affiliation_id || '').trim() || null
      };
      if (addVolunteerForm.role_id) body.role_id = addVolunteerForm.role_id;

      await createVolunteerAsAdmin(body);

      // Refresh volunteers list
      await volunteers.fetchVolunteers({ includeEmergencyContacts: true });

      closeAddVolunteerModal();
      notify(`Volunteer created successfully. A welcome email with a sign-in link is being sent to ${createdVolunteerEmail}.`);
    } catch (err) {
      console.error('Create volunteer error:', err);
      const friendlyMessage = err?.message?.includes('non-2xx')
        ? 'Your admin session is not active in this tab. Please refresh this page or sign in again, then retry.'
        : err.message;
      error = 'Failed to create volunteer: ' + friendlyMessage;
    } finally {
      addingVolunteer = false;
    }
  }

  onDestroy(() => clearTimeout(addVolunteerSuggestionTimer));
</script>

{#if showEditModal && editingUser}
  <dialog class="modal-content" aria-labelledby="edit-user-title" use:modalDialog={{ onClose: closeEditModal, onDismiss: dismissEditModal }}>
    <button class="modal-close" on:click={dismissEditModal} aria-label="Close">
      ✕
    </button>

    <div class="modal-header">
      <h2 id="edit-user-title">Edit details</h2>
      <p class="modal-subtitle">{editingUser.email}</p>
    </div>

    <div class="modal-body">
      {#if error}
        <div class="alert alert-error">{error}</div>
      {/if}

      <div class="form-row">
        <div class="form-group">
          <label for="edit-first-name">First Name *</label>
          <input
            type="text"
            id="edit-first-name"
            bind:value={editForm.first_name}
            placeholder="First name"
            disabled={saving}
          />
        </div>

        <div class="form-group">
          <label for="edit-last-name">Last Name *</label>
          <input
            type="text"
            id="edit-last-name"
            bind:value={editForm.last_name}
            placeholder="Last name"
            disabled={saving}
          />
        </div>
      </div>

      <div class="form-group">
        <label for="edit-phone">Phone Number</label>
        <input
          type="tel"
          id="edit-phone"
          bind:value={editForm.phone}
          placeholder="(555) 123-4567"
          disabled={saving}
        />
      </div>

      <div class="form-group">
        <label for="edit-affiliation">Team / Club Affiliation</label>
        <select
          id="edit-affiliation"
          bind:value={editForm.team_club_affiliation_id}
          disabled={saving}
        >
          <option value="">— None selected —</option>
          {#each $affiliations as aff (aff.id)}
            <option value={aff.id}>{aff.name}</option>
          {/each}
        </select>
      </div>

      <div class="section-header">
        <h3>Emergency Contact (Optional)</h3>
      </div>

      <div class="form-group">
        <label for="edit-emergency-name">Emergency Contact Name</label>
        <input
          type="text"
          id="edit-emergency-name"
          bind:value={editForm.emergency_contact_name}
          placeholder="Contact name"
          disabled={saving}
        />
      </div>

      <div class="form-row">
        <div class="form-group">
          <label for="edit-emergency-phone">Emergency Contact Phone</label>
          <input
            type="tel"
            id="edit-emergency-phone"
            bind:value={editForm.emergency_contact_phone}
            placeholder="(555) 123-4567"
            disabled={saving}
          />
        </div>

        <div class="form-group">
          <label for="edit-emergency-relationship">Relationship</label>
          <input
            type="text"
            id="edit-emergency-relationship"
            bind:value={editForm.emergency_contact_relationship}
            placeholder="e.g., Spouse, Parent"
            disabled={saving}
          />
        </div>
      </div>
    </div>

    <div class="modal-actions">
      <button
        type="button"
        class="btn btn-secondary"
        on:click={dismissEditModal}
        disabled={saving}
      >
        Cancel
      </button>

      <button
        type="button"
        class="btn btn-primary"
        on:click={saveUserChanges}
        disabled={saving}
      >
        {saving ? 'Saving...' : 'Save changes'}
      </button>
    </div>
  </dialog>
{/if}

{#if showAddVolunteerModal}
  <dialog class="modal-content" aria-labelledby="add-volunteer-title" use:modalDialog={{ onClose: closeAddVolunteerModal, onDismiss: dismissAddVolunteerModal }}>
    <button class="modal-close" on:click={dismissAddVolunteerModal} aria-label="Close">
      ✕
    </button>

    <div class="modal-header">
      <h2 id="add-volunteer-title">Add a volunteer</h2>
      <p class="modal-subtitle">They get an email with a link to sign in.</p>
    </div>

    <div class="modal-body">
      {#if error}
        <div class="alert alert-error">{error}</div>
      {/if}

      <div class="form-row">
        <div class="form-group">
          <label for="add-first-name">First Name *</label>
          <input
            type="text"
            id="add-first-name"
            bind:value={addVolunteerForm.first_name}
            on:input={scheduleAddVolunteerSuggestions}
            placeholder="First name"
            disabled={addingVolunteer}
          />
        </div>

        <div class="form-group">
          <label for="add-last-name">Last Name *</label>
          <input
            type="text"
            id="add-last-name"
            bind:value={addVolunteerForm.last_name}
            on:input={scheduleAddVolunteerSuggestions}
            placeholder="Last name"
            disabled={addingVolunteer}
          />
        </div>
      </div>

      <div class="form-group">
        <label for="add-email">Email Address *</label>
        <input
          type="email"
          id="add-email"
          bind:value={addVolunteerForm.email}
          on:input={scheduleAddVolunteerSuggestions}
          placeholder="email@example.com"
          disabled={addingVolunteer}
        />
      </div>

      {#if addVolunteerSuggestionLoading}
        <div class="add-volunteer-suggestions add-volunteer-suggestions--loading">Searching…</div>
      {:else if addVolunteerSuggestions.length}
        <div class="add-volunteer-suggestions">
          <span class="add-volunteer-suggestions-intro">Select to fill form:</span>
          <div class="add-volunteer-suggestions-list">
            {#each addVolunteerSuggestions as person (person.id)}
              <button type="button" class="add-volunteer-suggestion-chip" on:click={() => applyAddVolunteerSuggestion(person)}>
                <span class="name">{person.first_name || ''} {person.last_name || ''}</span>
                <span class="email">{person.email}</span>
                {#if person.source === 'contact'}
                  <span class="badge">Past volunteer</span>
                {/if}
              </button>
            {/each}
          </div>
        </div>
      {/if}

      <div class="form-group">
        <label for="add-phone">Phone Number (Optional)</label>
        <input
          type="tel"
          id="add-phone"
          bind:value={addVolunteerForm.phone}
          placeholder="(555) 123-4567"
          disabled={addingVolunteer}
        />
      </div>

      <div class="form-group">
        <label for="add-affiliation">Team / Club Affiliation *</label>
        <select
          id="add-affiliation"
          bind:value={addVolunteerForm.team_club_affiliation_id}
          disabled={addingVolunteer}
          required
        >
          <option value="">-- Select team or club --</option>
          {#each $affiliations as aff (aff.id)}
            <option value={aff.id}>{aff.name}</option>
          {/each}
        </select>
      </div>

      <div class="section-header">
        <h3>Assign to a shift (optional)</h3>
      </div>

      <div class="form-group">
        <label for="add-role-select">Select a shift</label>
        <select
          id="add-role-select"
          bind:value={addVolunteerForm.role_id}
          disabled={addingVolunteer}
        >
          <option value="">-- No shift (assign later) --</option>
          {#each availableRoles as role (role.id)}
            {@const isFull = (role.positions_filled || 0) >= role.positions_total}
            <option value={role.id} disabled={isFull}>
              {role.name} ({role.positions_filled || 0}/{role.positions_total} filled) - {formatRoleScheduleDate(role, 'short').replace(/^[A-Za-z]+, /, '')}
            </option>
          {/each}
        </select>
        <small>You can also assign them to a shift later from their profile</small>
      </div>
    </div>

    <div class="modal-actions">
      <button
        type="button"
        class="btn btn-secondary"
        on:click={dismissAddVolunteerModal}
        disabled={addingVolunteer}
      >
        Cancel
      </button>

      <button
        type="button"
        class="btn btn-primary"
        on:click={createVolunteer}
        disabled={addingVolunteer}
      >
        {addingVolunteer ? 'Adding…' : 'Add volunteer'}
      </button>
    </div>
  </dialog>
{/if}

<style>
  .alert {
    padding: 1rem;
    border-radius: 8px;
    margin-bottom: 1.5rem;
    background: var(--danger-surface);
    color: var(--danger-text);
    border: 1px solid var(--danger-border);
  }


  .btn {
    padding: 0.75rem 1.5rem;
    border: none;
    border-radius: 6px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.2s;
  }

  .btn-secondary {
    background: var(--bg-primary);
    color: var(--primary-color);
    border: 1px solid var(--primary-color);
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-secondary:hover {
      background: var(--bg-secondary);
    }
  }

  /* Modal Styles */
  .modal-content {
    background: var(--bg-primary);
    border-radius: 16px;
    max-width: 600px;
    width: calc(100% - 2rem);
    max-height: 90vh;
    overflow-y: auto;
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.3);
  }

  .modal-close {
    position: absolute;
    top: 1rem;
    right: 1rem;
    background: var(--bg-secondary);
    border: none;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    font-size: 1.5rem;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
    color: var(--text-secondary);
    transition: background 0.2s, color 0.2s;
    z-index: 1;
  }

  @media (hover: hover) and (pointer: fine) {
    .modal-close:hover {
      background: var(--bg-tertiary);
      color: var(--text-primary);
    }
  }

  .modal-header {
    padding: 2rem 2rem 1rem 2rem;
    border-bottom: 1px solid var(--border-color);
    padding-right: 4rem;
  }

  .modal-header h2 {
    margin: 0 0 0.5rem 0;
    color: var(--text-primary);
    font-size: 1.5rem;
  }

  .modal-subtitle {
    margin: 0;
    color: var(--text-secondary);
    font-size: 0.9rem;
  }

  .modal-body {
    padding: 2rem;
  }

  .section-header {
    margin: 1.5rem 0 1rem 0;
    padding-top: 1.5rem;
    border-top: 1px solid var(--border-color);
  }

  .section-header h3 {
    margin: 0;
    font-size: 1.1rem;
    color: var(--text-muted);
  }

  .form-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
  }

  .form-group {
    margin-bottom: 1.5rem;
  }

  .form-group label {
    display: block;
    margin-bottom: 0.5rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  .form-group input,
  .form-group select {
    width: 100%;
    padding: 0.75rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    font-size: 1rem;
    font-family: inherit;
  }

  .form-group input:focus,
  .form-group select:focus {
    outline: none;
    border-color: var(--primary-color);
    box-shadow: 0 0 0 3px rgba(0, 123, 255, 0.1);
  }

  .form-group input:disabled,
  .form-group select:disabled {
    background: var(--bg-secondary);
    cursor: not-allowed;
  }

  .form-group small {
    display: block;
    margin-top: 0.25rem;
    color: var(--text-secondary);
    font-size: 0.875rem;
  }

  .add-volunteer-suggestions {
    margin-bottom: 1rem;
  }
  .add-volunteer-suggestions--loading {
    color: var(--text-secondary);
    font-size: 0.9rem;
  }
  .add-volunteer-suggestions-intro {
    display: block;
    font-size: 0.85rem;
    color: var(--text-secondary);
    margin-bottom: 0.5rem;
  }
  .add-volunteer-suggestions-list {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .add-volunteer-suggestion-chip {
    display: inline-flex;
    flex-direction: column;
    align-items: flex-start;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    background: var(--bg-secondary);
    cursor: pointer;
    font-size: 0.9rem;
    text-align: left;
  }
  @media (hover: hover) and (pointer: fine) {
    .add-volunteer-suggestion-chip:hover {
      border-color: var(--primary-color);
      background: var(--info-surface);
    }
  }
  .add-volunteer-suggestion-chip .name {
    font-weight: 600;
  }
  .add-volunteer-suggestion-chip .email {
    color: var(--primary-color);
    font-size: 0.85rem;
  }
  .add-volunteer-suggestion-chip .badge {
    font-size: 0.7rem;
    color: var(--text-secondary);
    margin-top: 2px;
  }

  .modal-actions {
    padding: 1.5rem 2rem 2rem 2rem;
    border-top: 1px solid var(--border-color);
    display: flex;
    gap: 1rem;
    justify-content: flex-end;
  }

  .btn-primary {
    background: var(--primary-button-bg);
    color: white;
    padding: 0.75rem 1.5rem;
    border-radius: 6px;
    font-weight: 600;
    border: none;
    cursor: pointer;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-primary:hover:not(:disabled) {
      background: #0056b3;
    }
  }

  .btn-primary:disabled {
    background: #6c757d;
    cursor: not-allowed;
    opacity: 0.6;
  }

  @media (max-width: 768px) {

    .form-row {
      grid-template-columns: 1fr;
    }

    .modal-content {
      max-height: 95vh;
    }

    .modal-actions {
      flex-direction: column-reverse;
    }

    .modal-actions .btn {
      width: 100%;
    }
  }
</style>
