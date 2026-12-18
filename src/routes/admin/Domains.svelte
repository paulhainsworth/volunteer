<script>
  import { onMount, tick } from 'svelte';
  import { domains } from '../../lib/stores/domains';
  import { auth } from '../../lib/stores/auth';
  import { supabase } from '../../lib/supabaseClient';
  import { getEdgeInvokeErrorMessage } from '../../lib/edgeFunctionError';
  import { push } from 'svelte-spa-router';
  import { get } from 'svelte/store';
  import { formatRoleScheduleDate } from '../../lib/utils/timeDisplay';
  import { modalDialog } from '../../lib/actions/modalDialog';
  import { confirmAction, notify } from '../../lib/stores/notifications';
  import { BERKELEY_OMNIUM_EVENT_ID } from '../../lib/events';

  let loading = true;
  let error = '';
  let volunteerLeaders = [];
  let allRoles = [];
  let showForm = false;
  let editingDomain = null;
  let assigningRoles = null;
  let refreshKey = 0; // Force UI updates
  let initialManageDomainId = null;

  let isAdminUser = false;
  let isLeaderUser = false;
  let currentUserId = null;
  let accessibleDomainIds = [];

  const unsubscribe = auth.subscribe(value => {
    isAdminUser = !!value?.isAdmin;
    isLeaderUser = value?.profile?.role === 'volunteer_leader';
    currentUserId = value?.user?.id || null;
  });

function canManageDomain(domain) {
  if (isAdminUser) return true;
  return domain?.leader_id === currentUserId;
}

function canEditDomain(domain) {
  return canManageDomain(domain);
}

async function fetchDomainsForCurrentUser() {
  const domainData = await domains.fetchDomains(
    isAdminUser ? {} : { leaderId: currentUserId }
  );
  accessibleDomainIds = domainData.map(d => d.id);
  return domainData;
}

function waitForAuthReady() {
  const current = get(auth);
  if (!current?.loading) {
    return Promise.resolve(current);
  }

  return new Promise(resolve => {
    const stop = auth.subscribe(value => {
      if (!value.loading) {
        stop();
        resolve(value);
      }
    });
  });
}
  
  let formData = {
    name: '',
    description: '',
    leader_id: null
  };

  const ADD_NEW_LEADER = '__add_new_leader__';
  let showAddLeaderModal = false;
  let addLeaderForm = { first_name: '', last_name: '', email: '', phone: '' };
  let addingLeader = false;
  let addLeaderError = '';
  let leaderAssignSuccess = null;
  let addLeaderSuggestions = [];
  let addLeaderSuggestionLoading = false;
  let addLeaderSuggestionTimer = null;

  function handleLeaderSelectChange(e) {
    const v = e.currentTarget.value;
    if (v === ADD_NEW_LEADER) {
      formData.leader_id = null;
      showAddLeaderModal = true;
      addLeaderError = '';
      addLeaderForm = { first_name: '', last_name: '', email: '', phone: '' };
    }
  }

  function closeAddLeaderModal() {
    showAddLeaderModal = false;
    addLeaderForm = { first_name: '', last_name: '', email: '', phone: '' };
    addLeaderError = '';
    addingLeader = false;
    if (addLeaderSuggestionTimer) {
      clearTimeout(addLeaderSuggestionTimer);
      addLeaderSuggestionTimer = null;
    }
    addLeaderSuggestions = [];
  }

  function scheduleAddLeaderSuggestions() {
    if (addLeaderSuggestionTimer) clearTimeout(addLeaderSuggestionTimer);
    const email = (addLeaderForm.email || '').trim();
    const first = (addLeaderForm.first_name || '').trim();
    const last = (addLeaderForm.last_name || '').trim();
    if (!email && first.length < 2 && last.length < 2) {
      addLeaderSuggestions = [];
      addLeaderSuggestionLoading = false;
      return;
    }
    addLeaderSuggestionLoading = true;
    addLeaderSuggestionTimer = setTimeout(() => fetchAddLeaderSuggestions(), 300);
  }

  async function fetchAddLeaderSuggestions() {
    addLeaderSuggestionTimer = null;
    try {
      const email = (addLeaderForm.email || '').trim();
      const first = (addLeaderForm.first_name || '').trim().replace(/[,%]/g, '');
      const last = (addLeaderForm.last_name || '').trim().replace(/[,%]/g, '');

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
      addLeaderSuggestions = Array.from(byEmail.values()).slice(0, 8);
    } catch (err) {
      console.error('Add leader suggestions error:', err);
      addLeaderSuggestions = [];
    } finally {
      addLeaderSuggestionLoading = false;
    }
  }

  function applyAddLeaderSuggestion(person) {
    addLeaderForm = {
      first_name: person.first_name || '',
      last_name: person.last_name || '',
      email: person.email || '',
      phone: person.phone || addLeaderForm.phone
    };
    addLeaderSuggestions = [];
  }


  async function createLeaderAccount({ first_name, last_name, email, phone = null }) {
    const tempPassword = Math.random().toString(36).slice(-12) + Math.random().toString(36).slice(-12);
    const { data: authData, error: authError } = await supabase.auth.signUp({
      email,
      password: tempPassword,
      options: {
        data: { first_name, last_name, role: 'volunteer_leader' },
        emailRedirectTo: `${window.location.origin}/#/volunteer`
      }
    });
    if (authError) throw authError;
    if (!authData?.user) throw new Error('User creation failed.');
    const userId = authData.user.id;
    const { error: profileError } = await supabase
      .from('profiles')
      .upsert({
        id: userId,
        email,
        first_name,
        last_name,
        phone,
        role: 'volunteer_leader'
      });
    if (profileError) throw profileError;
    const { error: updateErr } = await supabase
      .from('profiles')
      .update({ first_name, last_name, phone, role: 'volunteer_leader' })
      .eq('id', userId);
    if (updateErr) console.warn('Profile update warning:', updateErr.message);
    return userId;
  }

  async function sendLeaderInviteEmail({ email, first_name, domainName }) {
    const loginUrl = `${window.location.origin}/#/auth/login`;
    await supabase.functions.invoke('send-email', {
      body: {
        to: email,
        subject: `You're now the volunteer leader for ${domainName}`,
        html: `
          <h2>Welcome aboard!</h2>
          <p>Hi ${first_name || 'there'},</p>
          <p>You've been added as the volunteer leader for <strong>${domainName}</strong>.</p>
          <p>Please follow these steps to finish setting up:</p>
          <ol>
            <li>Visit <a href="${loginUrl}">${loginUrl}</a> and sign in with this email address.</li>
            <li>Check your email for a sign-in link. Click it to access the volunteer site (no password needed).</li>
            <li>Complete any missing profile details and fill out the emergency contact form.</li>
            <li>Once finished, you'll see your Volunteer Leader dashboard with all the roles you manage.</li>
          </ol>
          <p>If you have any questions or need help getting started, just reply to this email.</p>
          <p>Thank you for leading our volunteers!</p>
        `
      }
    });
  }

  function withTimeout(promise, ms, message = 'Request timed out. Please check your connection and try again.') {
    return Promise.race([
      promise,
      new Promise((_, reject) => setTimeout(() => reject(new Error(message)), ms))
    ]);
  }

  function getCreateLeaderErrorMessage(err) {
    const msg = (err?.message || err?.error_description || '').toLowerCase();
    if (msg.includes('already') && (msg.includes('registered') || msg.includes('exists') || msg.includes('email'))) {
      return 'This email is already in use. Select them from the dropdown above, or use a different email.';
    }
    return err?.message || err?.error_description || 'Failed to create volunteer leader.';
  }

  async function createLeaderAndAssign() {
    if (!editingDomain) {
      addLeaderError = 'No domain selected.';
      return;
    }
    const first = addLeaderForm.first_name?.trim() || '';
    const last = addLeaderForm.last_name?.trim() || '';
    const email = addLeaderForm.email?.trim() || '';
    if (!first || !last || !email) {
      addLeaderError = 'First name, last name, and email are required.';
      return;
    }
    addingLeader = true;
    addLeaderError = '';
    const domainId = editingDomain.id;
    const domainName = editingDomain.name;
    const leaderDetails = { first_name: first, last_name: last, email, phone: addLeaderForm.phone?.trim() || null };
    try {
      await withTimeout(
        (async () => {
          const { data, error } = await supabase.functions.invoke('create-leader', {
            body: {
              domainId,
              first_name: first,
              last_name: last,
              email,
              phone: leaderDetails.phone
            }
          });
          if (error || data?.error) throw new Error(await getEdgeInvokeErrorMessage(data, error, 'Failed to create leader'));
          await domains.fetchDomains();
          await fetchVolunteerLeaders();
          closeAddLeaderModal();
          showForm = false;
          editingDomain = null;
          leaderAssignSuccess = {
            domainName,
            leaderName: `${first} ${last}`.trim(),
            leaderEmail: email
          };
          await fetchDomainsForCurrentUser();
          await fetchAllRoles();
          sendLeaderInviteEmail({ email, first_name: first, domainName })
            .then(() => {})
            .catch((err) => {
              console.error('Leader invite email failed:', err);
              leaderAssignSuccess = { ...leaderAssignSuccess, emailFailed: true };
            });
        })(),
        25_000
      );
    } catch (err) {
      console.error('Create leader error:', err);
      addLeaderError = getCreateLeaderErrorMessage(err);
    } finally {
      addingLeader = false;
    }
  }

onMount(() => {
  let cancelled = false;

  (async () => {
    const authState = await waitForAuthReady();

    isAdminUser = !!authState?.isAdmin;
    isLeaderUser = authState?.profile?.role === 'volunteer_leader';
    currentUserId = authState?.user?.id || null;

    if (!isAdminUser && !isLeaderUser) {
      push('/volunteer');
      return;
    }

    try {
      loading = true;
      error = '';

      const searchParams = getHashSearchParams();
      initialManageDomainId = searchParams.get('manageDomain');

      await fetchDomainsForCurrentUser();

      if (isAdminUser) {
        await fetchVolunteerLeaders();
      }

      await fetchAllRoles();

      if (initialManageDomainId) {
        const domainList = get(domains);
        const matchedDomain = domainList.find(d => d.id === initialManageDomainId);
        if (matchedDomain && canManageDomain(matchedDomain)) {
          assigningRoles = matchedDomain;
          showForm = false;
          refreshKey++;
        }
      }
    } catch (err) {
      if (!cancelled) {
        error = err.message || 'Unable to load domains.';
      }
    } finally {
      if (!cancelled) {
        loading = false;
      }
    }
  })();

  return () => {
    cancelled = true;
    unsubscribe();
  };
});

  async function fetchVolunteerLeaders() {
    const { data } = await supabase
      .from('profiles')
      .select('id, first_name, last_name, email')
      .in('role', ['volunteer_leader', 'admin'])
      .order('last_name', { ascending: true });
    
    if (data) {
      volunteerLeaders = data;
    }
  }

  async function fetchAllRoles() {
    let query = supabase
      .from('volunteer_roles')
      .select('id, name, event_date, completion_month, domain_id')
      .eq('event_id', BERKELEY_OMNIUM_EVENT_ID)
      .order('event_date', { ascending: true, nullsFirst: false })
      .order('completion_month', { ascending: true, nullsFirst: false })
      .order('name', { ascending: true });

    if (!isAdminUser) {
      const filters = [];

      if (accessibleDomainIds.length) {
        const formattedIds = accessibleDomainIds
          .map(id => `'${id}'`)
          .join(',');
        filters.push(`domain_id.in.(${formattedIds})`);
      }

      filters.push('domain_id.is.null');
      query = query.or(filters.join(','));
    }

    const { data, error: rolesError } = await query;

    if (rolesError) {
      throw rolesError;
    }

    if (data) {
      allRoles = [...data];
    }
  }

  function showCreateForm() {
    if (!isAdminUser) return;
    editingDomain = null;
    formData = { name: '', description: '', leader_id: null };
    showForm = true;
    leaderAssignSuccess = null;
  }

  function showEditForm(domain) {
    if (!canEditDomain(domain)) return;
    editingDomain = domain;
    formData = {
      name: domain.name,
      description: domain.description || '',
      leader_id: domain.leader_id
    };
    showForm = true;
    leaderAssignSuccess = null;
  }

  function cancelForm() {
    showForm = false;
    editingDomain = null;
    leaderAssignSuccess = null;
  }

  async function handleSubmit() {
    error = '';
    
    try {
      if (editingDomain) {
        await domains.updateDomain(editingDomain.id, formData);
      } else {
        await domains.createDomain(formData);
      }
      
      showForm = false;
      editingDomain = null;
      await fetchDomainsForCurrentUser();
      await fetchAllRoles();
    } catch (err) {
      error = err.message;
    }
  }

  async function handleDelete(domainId) {
    if (!isAdminUser) return;

    const confirmed = await confirmAction({
      title: 'Delete this domain?',
      message: 'Its roles will be unassigned.',
      confirmLabel: 'Delete domain'
    });
    if (!confirmed) return;

    try {
      await domains.deleteDomain(domainId);
      await fetchDomainsForCurrentUser();
      await fetchAllRoles();
    } catch (err) {
      error = err.message;
      notify(err.message, { tone: 'error' });
    }
  }

  async function showRoleAssignment(domain) {
    if (!canManageDomain(domain)) return;
    assigningRoles = domain;
    showForm = false;
    await tick();
    const el = document.querySelector('.assign-roles-card');
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function cancelRoleAssignment() {
    assigningRoles = null;
    leaderAssignSuccess = null;
  }

  async function toggleRoleAssignment(roleId, domainId, currentDomainId) {
    if (!canManageDomain(assigningRoles)) {
      error = 'You do not have permission to manage this domain.';
      return;
    }

    if (!isAdminUser && !accessibleDomainIds.includes(domainId)) {
      error = 'You do not have permission to manage this domain.';
      return;
    }

    try {
      const newDomainId = currentDomainId === domainId ? null : domainId;
      
      const { error: updateError } = await supabase
        .from('volunteer_roles')
        .update({ domain_id: newDomainId })
        .eq('id', roleId);

      if (updateError) {
        console.error('Update error:', updateError);
        throw updateError;
      }

      // Refresh data and force UI update
      await fetchAllRoles();
      const refreshedDomains = await fetchDomainsForCurrentUser();
      if (assigningRoles) {
        const updatedDomain = refreshedDomains.find(d => d.id === assigningRoles.id);
        if (updatedDomain) {
          assigningRoles = updatedDomain;
        }
      }
      
      // Force Svelte to re-render by incrementing the refresh key
      refreshKey++;
    } catch (err) {
      console.error('Toggle assignment error:', err);
      error = err.message;
      notify(`Error: ${err.message}`, { tone: 'error' });
    }
  }

  function getRolesForDomain(domainId) {
    return allRoles.filter(r => r.domain_id === domainId);
  }

  function getUnassignedRoles() {
    return allRoles.filter(r => !r.domain_id);
  }

  function getHashSearchParams() {
    const hash = window.location.hash || '';
    const queryIndex = hash.indexOf('?');
    if (queryIndex === -1) {
      return new URLSearchParams();
    }
    const queryString = hash.slice(queryIndex + 1);
    return new URLSearchParams(queryString);
  }

  function createRoleForDomain(domain) {
    if (!domain) return;
    assigningRoles = null;
    const params = new URLSearchParams({
      domainId: domain.id,
      returnTo: '/admin/domains',
      returnDomainId: domain.id
    });
    push(`/admin/roles/new?${params.toString()}`);
  }
</script>



<div class="domains-page">
  <div class="header">
    <div>
      <h1>Volunteer Leader Domains</h1>
      <p>Organize roles by department and assign leaders</p>
    </div>
    
    {#if isAdminUser}
      <button class="btn btn-primary" on:click={showCreateForm}>
        + Create Domain
      </button>
    {/if}
  </div>

  {#if error}
    <div class="alert alert-error">{error}</div>
  {/if}

  {#if leaderAssignSuccess}
    <div class="alert alert-success leader-assign-success">
      <strong>✓ {leaderAssignSuccess.leaderName}</strong> is now the volunteer leader for <strong>{leaderAssignSuccess.domainName}</strong>.
      {#if leaderAssignSuccess.emailFailed}
        <span class="email-failed">The notification email could not be sent. Please contact {leaderAssignSuccess.leaderEmail} manually.</span>
      {:else}
        An email has been sent to {leaderAssignSuccess.leaderEmail}.
      {/if}
      <button type="button" class="btn-dismiss" on:click={() => (leaderAssignSuccess = null)} aria-label="Dismiss">×</button>
    </div>
  {/if}

  {#if assigningRoles}
    <div class="assign-roles-card">
      <div class="assign-header">
        <h3>Assign Roles to {assigningRoles.name}</h3>
        <div class="assign-actions">
          {#if canManageDomain(assigningRoles)}
            <button
              class="btn btn-primary btn-sm"
              type="button"
              on:click={() => createRoleForDomain(assigningRoles)}
            >
              + Create Role
            </button>
          {/if}
          <button class="btn btn-secondary btn-sm" on:click={cancelRoleAssignment}>
            Done
          </button>
        </div>
      </div>

      <div class="roles-assignment">
        {#key refreshKey}
        <div class="assigned-section">
          <h4>Assigned Roles ({getRolesForDomain(assigningRoles.id).length})</h4>
          {#if getRolesForDomain(assigningRoles.id).length === 0}
            <p class="empty-text">No roles assigned yet. Select from unassigned roles below.</p>
          {:else}
            <div class="role-list">
              {#each getRolesForDomain(assigningRoles.id) as role (role.id)}
                <div class="role-item assigned">
                  <div class="role-info">
                    <strong>{role.name}</strong>
                    <span class="role-date">{formatRoleScheduleDate(role, 'short')}</span>
                  </div>
                  <button
                    class="btn-remove"
                    on:click={() => toggleRoleAssignment(role.id, assigningRoles.id, role.domain_id)}
                    title="Remove from domain"
                  >
                    ✕
                  </button>
                </div>
              {/each}
            </div>
          {/if}
        </div>

        <div class="unassigned-section">
          <h4>Unassigned Roles ({getUnassignedRoles().length})</h4>
          {#if getUnassignedRoles().length === 0}
            <p class="empty-text">All roles are assigned to domains.</p>
          {:else}
            <div class="role-list">
              {#each getUnassignedRoles() as role (role.id)}
                <div class="role-item unassigned">
                  <div class="role-info">
                    <strong>{role.name}</strong>
                    <span class="role-date">{formatRoleScheduleDate(role, 'short')}</span>
                  </div>
                  <button
                    class="btn-add"
                    on:click={() => toggleRoleAssignment(role.id, assigningRoles.id, role.domain_id)}
                    title="Add to domain"
                  >
                    + Add
                  </button>
                </div>
              {/each}
            </div>
          {/if}
        </div>
        {/key}
      </div>
    </div>
  {:else if showForm}
    <div class="form-card">
      <h3>{editingDomain ? 'Edit Domain' : 'Create New Domain'}</h3>
      
      <form on:submit|preventDefault={handleSubmit}>
        <div class="form-group">
          <label for="name">Domain Name *</label>
          <input
            type="text"
            id="name"
            bind:value={formData.name}
            required
            placeholder="e.g., Course Marshals"
          />
        </div>

        <div class="form-group">
          <label for="description">Description</label>
          <textarea
            id="description"
            bind:value={formData.description}
            rows="3"
            placeholder="Describe the responsibilities..."
          ></textarea>
        </div>

        {#if isAdminUser}
          <div class="form-group">
            <label for="leader_id">Assign Volunteer Leader</label>
            <select
              id="leader_id"
              bind:value={formData.leader_id}
              on:change={handleLeaderSelectChange}
              disabled={addingLeader}
            >
              <option value={null}>No leader assigned</option>
              {#each volunteerLeaders as leader}
                <option value={leader.id}>
                  {leader.first_name} {leader.last_name} ({leader.email})
                </option>
              {/each}
              <option value={ADD_NEW_LEADER}>➕ Add new leader</option>
            </select>
          </div>
        {/if}

        <div class="form-actions">
          <button type="button" class="btn btn-secondary" on:click={cancelForm}>
            Cancel
          </button>
          <button type="submit" class="btn btn-primary">
            {editingDomain ? 'Update' : 'Create'} Domain
          </button>
        </div>
      </form>
    </div>
  {:else if loading}
    <div class="loading">Loading domains...</div>
  {:else if $domains.length === 0}
    <div class="empty">
      <h2>No domains yet</h2>
      <p>Create domains to organize your volunteer roles</p>
    </div>
  {:else}
    <div class="domains-table-container">
      <table class="domains-table">
        <thead>
          <tr>
            <th scope="col">Domain</th>
            <th scope="col">Leader</th>
            <th scope="col">Contact</th>
            <th scope="col">Roles</th>
            <th scope="col">Actions</th>
          </tr>
        </thead>
        <tbody>
          {#each $domains as domain (domain.id)}
            <tr>
              <td class="domain-name-cell">
                <strong class="domain-name">{domain.name}</strong>
              </td>
              <td>
                {#if domain.leader}
                  <div class="leader-name">
                    {domain.leader.first_name} {domain.leader.last_name}
                  </div>
                {:else}
                  <span class="no-leader">No leader assigned</span>
                {/if}
              </td>
              <td>
                {#if domain.leader}
                  <div class="leader-contact">
                    <a href="mailto:{domain.leader.email}">{domain.leader.email}</a>
                    {#if domain.leader.phone}
                      <div class="leader-phone">📱 {domain.leader.phone}</div>
                    {/if}
                  </div>
                {:else}
                  —
                {/if}
              </td>
              <td class="roles-count">
                {domain.role_count || 0}
              </td>
              <td class="action-buttons-cell">
                <div class="action-buttons">
                  {#if canManageDomain(domain)}
                    <button
                      class="btn btn-xs btn-secondary"
                      type="button"
                      on:click={() => showRoleAssignment(domain)}
                      aria-label={`Manage roles for ${domain.name}`}
                    >
                      Manage roles
                    </button>
                  {/if}

                  {#if canEditDomain(domain)}
                    <button
                      class="btn btn-xs btn-secondary"
                      type="button"
                      on:click={() => showEditForm(domain)}
                    >
                      Edit
                    </button>
                  {/if}

                  {#if isAdminUser}
                    <button
                      class="btn btn-xs btn-danger"
                      type="button"
                      on:click={() => handleDelete(domain.id)}
                    >
                      Delete
                    </button>
                  {/if}
                </div>

              </td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
  {/if}

  {#if showAddLeaderModal}
      <dialog
        class="modal-content add-leader-modal"
        aria-labelledby="add-leader-title"
        use:modalDialog={{ onClose: closeAddLeaderModal }}
      >
        <button class="modal-close" on:click={closeAddLeaderModal} aria-label="Close">×</button>
        <div class="modal-header">
          <h2 id="add-leader-title">Add New Volunteer</h2>
          <p class="modal-subtitle">
            Create a new volunteer leader and assign them to <strong>{editingDomain?.name || 'this domain'}</strong>.
            An invitation email will be sent to set up their account.
          </p>
        </div>
        <div class="modal-body">
          {#if addLeaderError}
            <div class="alert alert-error">{addLeaderError}</div>
          {/if}
          <div class="form-row">
            <div class="form-group">
              <label for="add-leader-first">First Name *</label>
              <input
                id="add-leader-first"
                type="text"
                bind:value={addLeaderForm.first_name}
                on:input={scheduleAddLeaderSuggestions}
                placeholder="First name"
                disabled={addingLeader}
              />
            </div>
            <div class="form-group">
              <label for="add-leader-last">Last Name *</label>
              <input
                id="add-leader-last"
                type="text"
                bind:value={addLeaderForm.last_name}
                on:input={scheduleAddLeaderSuggestions}
                placeholder="Last name"
                disabled={addingLeader}
              />
            </div>
          </div>
          <div class="form-group">
            <label for="add-leader-email">Email Address *</label>
            <input
              id="add-leader-email"
              type="email"
              bind:value={addLeaderForm.email}
              on:input={scheduleAddLeaderSuggestions}
              placeholder="email@example.com"
              disabled={addingLeader}
            />
            <small>An invitation email will be sent to this address.</small>
          </div>
          {#if addLeaderSuggestionLoading}
            <div class="add-leader-suggestions add-leader-suggestions--loading">Searching…</div>
          {:else if addLeaderSuggestions.length}
            <div class="add-leader-suggestions">
              <span class="add-leader-suggestions-intro">Select to fill form:</span>
              <div class="add-leader-suggestions-list">
                {#each addLeaderSuggestions as person (person.id)}
                  <button type="button" class="add-leader-suggestion-chip" on:click={() => applyAddLeaderSuggestion(person)}>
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
            <label for="add-leader-phone">Phone Number (Optional)</label>
            <input
              id="add-leader-phone"
              type="tel"
              bind:value={addLeaderForm.phone}
              placeholder="(555) 123-4567"
              disabled={addingLeader}
            />
          </div>
        </div>
        <div class="modal-actions">
          <button type="button" class="btn btn-secondary" on:click={closeAddLeaderModal} disabled={addingLeader}>
            Cancel
          </button>
          <button type="button" class="btn btn-primary" on:click={createLeaderAndAssign} disabled={addingLeader}>
            {addingLeader ? 'Creating...' : 'Create Volunteer'}
          </button>
        </div>
      </dialog>
  {/if}
</div>

<style>
  .domains-page {
    max-width: 1400px;
    margin: 0 auto;
  }

  .header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    margin-bottom: 2rem;
  }

  .header h1 {
    margin: 0 0 0.5rem 0;
    color: var(--text-primary);
  }

  .header p {
    margin: 0;
    color: var(--text-secondary);
  }

  .alert {
    padding: 1rem;
    border-radius: 8px;
    margin-bottom: 1.5rem;
    background: var(--danger-surface);
    color: var(--danger-text);
    border: 1px solid var(--danger-border);
  }

  .alert-success {
    background: var(--success-surface);
    color: var(--success-text);
    border-color: var(--success-border);
  }

  .leader-assign-success {
    position: relative;
    padding-right: 2.5rem;
  }

  .leader-assign-success .btn-dismiss {
    position: absolute;
    top: 0.75rem;
    right: 0.75rem;
    background: transparent;
    border: none;
    font-size: 1.25rem;
    cursor: pointer;
    color: var(--success-text);
    padding: 0 0.25rem;
    line-height: 1;
  }

  @media (hover: hover) and (pointer: fine) {
    .leader-assign-success .btn-dismiss:hover {
      color: var(--success-text);
    }
  }

  .leader-assign-success .email-failed {
    display: block;
    margin-top: 0.5rem;
    font-size: 0.9rem;
    opacity: 0.9;
  }

  .form-card {
    background: var(--bg-primary);
    padding: 2rem;
    border-radius: 12px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
    margin-bottom: 2rem;
  }

  .form-card h3 {
    margin: 0 0 1.5rem 0;
    color: var(--text-primary);
  }

  .form-group {
    margin-bottom: 1.5rem;
  }

  label {
    display: block;
    margin-bottom: 0.5rem;
    font-weight: 600;
    color: var(--text-primary);
  }

  input,
  textarea,
  select {
    width: 100%;
    padding: 0.75rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    font-size: 1rem;
    font-family: inherit;
  }

  input:focus,
  textarea:focus,
  select:focus {
    outline: none;
    border-color: var(--primary-color);
    box-shadow: 0 0 0 3px rgba(0, 123, 255, 0.1);
  }

  .form-actions {
    display: flex;
    gap: 1rem;
    justify-content: flex-end;
  }

  .loading,
  .empty {
    text-align: center;
    padding: 3rem;
    color: var(--text-secondary);
  }

  .empty h2 {
    color: var(--text-primary);
    margin-bottom: 0.5rem;
  }

  .domains-table-container {
    background: var(--bg-primary);
    border: 1px solid var(--border-color);
    border-radius: 12px;
    overflow-x: auto;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.04);
  }

  .btn {
    padding: 0.75rem 1.5rem;
    border: none;
    border-radius: 6px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.2s;
  }

  .btn-sm {
    padding: 0.5rem 0.75rem;
    font-size: 0.875rem;
  }

  .btn-xs {
    padding: 0.35rem 0.6rem;
    font-size: 0.75rem;
  }

  .btn-primary {
    background: var(--primary-button-bg);
    color: white;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-primary:hover {
      background: #0056b3;
    }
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

  .btn-danger {
    background: var(--bg-primary);
    color: var(--danger-color);
    border: 1px solid #dc3545;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-danger:hover {
      background: #dc3545;
      color: white;
    }
  }

  .btn-info {
    background: var(--bg-primary);
    color: #17a2b8;
    border: 1px solid #17a2b8;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-info:hover {
      background: #17a2b8;
      color: white;
    }
  }

  .assign-roles-card {
    background: var(--bg-primary);
    padding: 2rem;
    border-radius: 12px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
    margin-bottom: 2rem;
  }

  .assign-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 2rem;
    padding-bottom: 1rem;
    border-bottom: 2px solid var(--border-color);
    gap: 1rem;
  }

  .assign-actions {
    display: flex;
    gap: 0.75rem;
    flex-wrap: wrap;
    justify-content: flex-end;
  }

  .assign-header h3 {
    margin: 0;
    color: var(--text-primary);
  }

  .roles-assignment {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 2rem;
  }

  .assigned-section,
  .unassigned-section {
    border: 1px solid var(--border-color);
    border-radius: 8px;
    padding: 1.5rem;
  }

  .assigned-section {
    background: var(--success-surface);
    border-color: var(--success-border);
  }

  .unassigned-section {
    background: var(--danger-surface);
    border-color: var(--danger-border);
  }

  .assigned-section h4,
  .unassigned-section h4 {
    margin: 0 0 1rem 0;
    color: var(--text-primary);
    font-size: 1.1rem;
  }

  .empty-text {
    color: var(--text-secondary);
    font-style: italic;
    text-align: center;
    padding: 2rem 1rem;
  }

  .role-list {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .role-item {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0.75rem;
    border-radius: 6px;
    gap: 1rem;
  }

  .role-item.assigned {
    background: var(--bg-primary);
    border: 1px solid var(--success-border);
  }

  .role-item.unassigned {
    background: var(--bg-primary);
    border: 1px solid var(--danger-border);
  }

  .role-info {
    flex: 1;
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .role-info strong {
    color: var(--text-primary);
    font-size: 0.95rem;
  }

  .role-date {
    font-size: 0.85rem;
    color: var(--text-secondary);
  }

  .btn-add,
  .btn-remove {
    padding: 0.5rem 1rem;
    border: none;
    border-radius: 6px;
    font-weight: 600;
    cursor: pointer;
    font-size: 0.85rem;
    transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease, box-shadow 150ms ease, transform 160ms var(--ease-out);
    white-space: nowrap;
  }

  .btn-add {
    background: #28a745;
    color: white;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-add:hover {
      background: #218838;
    }
  }

  .btn-remove {
    background: #dc3545;
    color: white;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-remove:hover {
      background: #c82333;
    }
  }

  .domains-table {
    width: 100%;
    border-collapse: collapse;
  }

  .domains-table thead {
    background: var(--bg-secondary);
  }

  .domains-table th,
  .domains-table td {
    padding: 1rem;
    text-align: left;
    border-bottom: 1px solid var(--border-color);
    vertical-align: top;
  }

  .domains-table th {
    font-size: 0.85rem;
    letter-spacing: 0.03em;
    text-transform: uppercase;
    color: var(--text-secondary);
  }

  .leader-name {
    font-weight: 600;
    white-space: nowrap;
  }

  .leader-contact {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    font-size: 0.9rem;
  }

  .leader-contact a {
    color: var(--primary-color);
    text-decoration: none;
  }

  @media (hover: hover) and (pointer: fine) {
    .leader-contact a:hover {
      text-decoration: underline;
    }
  }

  .leader-phone {
    color: var(--text-muted);
  }

  .no-leader {
    color: var(--text-secondary);
    font-style: italic;
  }

  .roles-count {
    font-weight: 700;
    color: var(--primary-color);
    min-width: 3rem;
  }

  .action-buttons-cell {
    white-space: nowrap;
  }

  .action-buttons {
    display: flex;
    gap: 0.5rem;
  }

  .modal-content {
    background: var(--bg-primary);
    border-radius: 16px;
    max-width: 520px;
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
    z-index: 1;
  }

  @media (hover: hover) and (pointer: fine) {
    .modal-close:hover {
      background: var(--bg-tertiary);
      color: var(--text-primary);
    }
  }

  .add-leader-modal .modal-header {
    padding: 2rem 2rem 1rem 2rem;
    padding-right: 4rem;
    border-bottom: 1px solid var(--border-color);
  }

  .add-leader-modal .modal-header h2 {
    margin: 0 0 0.5rem 0;
    font-size: 1.5rem;
  }

  .add-leader-modal .modal-subtitle {
    margin: 0;
    color: var(--text-secondary);
    font-size: 0.9rem;
  }

  .add-leader-modal .modal-body {
    padding: 2rem;
  }

  .add-leader-modal .form-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
  }

  .add-leader-modal .form-group {
    margin-bottom: 1.5rem;
  }

  .add-leader-modal .form-group small {
    display: block;
    margin-top: 0.35rem;
    color: var(--text-secondary);
    font-size: 0.85rem;
  }

  .add-leader-suggestions {
    margin-bottom: 1rem;
  }
  .add-leader-suggestions--loading {
    color: var(--text-secondary);
    font-size: 0.9rem;
  }
  .add-leader-suggestions-intro {
    display: block;
    font-size: 0.85rem;
    color: var(--text-secondary);
    margin-bottom: 0.5rem;
  }
  .add-leader-suggestions-list {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  .add-leader-suggestion-chip {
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
    .add-leader-suggestion-chip:hover {
      border-color: var(--primary-color);
      background: var(--info-surface);
    }
  }
  .add-leader-suggestion-chip .name {
    font-weight: 600;
  }
  .add-leader-suggestion-chip .email {
    color: var(--primary-color);
    font-size: 0.85rem;
  }
  .add-leader-suggestion-chip .badge {
    font-size: 0.7rem;
    color: var(--text-secondary);
    margin-top: 2px;
  }

  .add-leader-modal .modal-actions {
    display: flex;
    justify-content: flex-end;
    gap: 0.75rem;
    padding: 1rem 2rem 2rem;
    border-top: 1px solid var(--border-color);
  }

  @media (max-width: 1024px) {
    .domains-table th,
    .domains-table td {
      padding: 0.75rem;
    }
  }

  @media (max-width: 768px) {
    .header {
      flex-direction: column;
      gap: 1rem;
    }

    .roles-assignment {
      grid-template-columns: 1fr;
    }

    .domains-table-container {
      border-radius: 8px;
    }

    .domains-table th,
    .domains-table td {
      font-size: 0.9rem;
    }
  }
</style>

