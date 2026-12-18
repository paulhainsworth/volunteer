<script>
  import { modalDialog } from '../../../lib/actions/modalDialog';
  import { auth } from '../../../lib/stores/auth';
  import { supabase } from '../../../lib/supabaseClient';
  import { getUserPostgrestClient } from '../../../lib/supabaseUserRest';

  export let showDomainLeaderModal;
  export let selectedDomain;
  export let closeDomainLeaderModal;
  export let domainModalError;
  export let loadingLeaders;
  export let availableLeaders;
  export let selectedLeaderId;
  export let handleLeaderSelectChange;
  export let assigningLeader;
  export let getUserDisplay;
  export let assignDomainLeader;
  export let showAddVolunteerModal;
  export let closeAddVolunteerModal;
  export let pendingDomainForNewLeader;
  export let addVolunteerError;
  export let addVolunteerForm;
  export let scheduleAddVolunteerSuggestions;
  export let addVolunteerSuggestionLoading;
  export let addVolunteerSuggestions;
  export let applyAddVolunteerSuggestion;
  export let addingVolunteer;
  export let createVolunteerLeader;

  let emailModalGroup = null;
  let emailSubject = '';
  let emailBody = '';
  let sendingEmail = false;
  let emailError = '';
  let emailSuccess = '';
  let domainVolunteers = [];
  let loadingDomainVolunteers = false;

  /** Same RLS as main client; avoids hung GoTrue blocking signups reads (empty list, no error). */
  function clientForAuthedReads() {
    // PostgrestClient vs SupabaseClient: same .from().select() chain; narrow for tooling.
    return /** @type {typeof supabase} */ (getUserPostgrestClient() ?? supabase);
  }

  async function fetchVolunteersForRoleIds(roleIds) {
    if (!roleIds?.length) return [];
    const { data, error: fetchError } = await clientForAuthedReads()
      .from('signups')
      .select(`
        volunteer:profiles!volunteer_id(id, first_name, last_name, email)
      `)
      .in('role_id', roleIds)
      .eq('status', 'confirmed');
    if (fetchError) throw fetchError;
    const byId = new Map();
    (data || []).forEach((row) => {
      const v = Array.isArray(row.volunteer) ? row.volunteer[0] : row.volunteer;
      if (v && v.id && !byId.has(v.id)) byId.set(v.id, v);
    });
    return Array.from(byId.values());
  }

  export async function openEmailModal(group) {
    emailModalGroup = group;
    emailSubject = '';
    emailBody = '';
    emailError = '';
    emailSuccess = '';
    domainVolunteers = [];
    loadingDomainVolunteers = true;
    try {
      const roleIds = (group.roles || []).map((r) => r.id);
      domainVolunteers = await fetchVolunteersForRoleIds(roleIds);
    } catch (err) {
      console.error('Failed to load domain volunteers:', err);
      emailError = err.message || 'Failed to load volunteers.';
    } finally {
      loadingDomainVolunteers = false;
    }
  }

  function closeEmailModal() {
    emailModalGroup = null;
    emailSubject = '';
    emailBody = '';
    emailError = '';
    emailSuccess = '';
    domainVolunteers = [];
  }

  async function sendEmailToDomainVolunteers() {
    if (!emailSubject.trim() || !emailBody.trim()) {
      emailError = 'Please enter both subject and message';
      return;
    }
    if (domainVolunteers.length === 0) {
      emailError = 'No volunteers to email in this domain.';
      return;
    }
    sendingEmail = true;
    emailError = '';
    emailSuccess = '';
    try {
      const emailPromises = domainVolunteers.map((volunteer) =>
        supabase.functions.invoke('send-email', {
          body: {
            to: volunteer.email,
            subject: emailSubject,
            html: `
              <h2>${emailSubject}</h2>
              <p>Hello ${volunteer.first_name || 'there'},</p>
              ${emailBody.split('\n').map((line) => `<p>${line}</p>`).join('')}
              <hr style="margin: 2rem 0; border: none; border-top: 1px solid #dee2e6;">
              <p style="color: #6c757d; font-size: 0.9rem;">
                This message was sent by an administrator: ${$auth.profile?.first_name || ''} ${$auth.profile?.last_name || ''}
                ${$auth.profile?.email ? ` (${$auth.profile.email})` : ''}
              </p>
            `
          }
        })
      );
      await Promise.all(emailPromises);
      emailSuccess = `Email sent to ${domainVolunteers.length} volunteer${domainVolunteers.length !== 1 ? 's' : ''}.`;
      setTimeout(() => {
        closeEmailModal();
      }, 2500);
    } catch (err) {
      console.error('Email error:', err);
      emailError = err.message || 'Failed to send email.';
    } finally {
      sendingEmail = false;
    }
  }
</script>

{#if showDomainLeaderModal && selectedDomain}
  <dialog
    class="modal-content"
    aria-labelledby="domain-leader-modal-title"
    use:modalDialog={{ onClose: closeDomainLeaderModal, lightDismiss: false }}
  >
    <div class="modal-header">
      <h2 id="domain-leader-modal-title">Assign Domain Leader</h2>
      <button class="modal-close" on:click={closeDomainLeaderModal} aria-label="Close">
        ×
      </button>
    </div>
    <div class="modal-body">
      <p class="modal-domain-name">{selectedDomain.name}</p>
      {#if selectedDomain.description}
        <p class="modal-domain-description">{selectedDomain.description}</p>
      {/if}

      {#if domainModalError}
        <div class="alert alert-error">{domainModalError}</div>
      {/if}

      {#if loadingLeaders}
        <div class="loading">Loading users...</div>
      {:else if availableLeaders.length === 0}
        <p>No users available to assign.</p>
      {:else}
        <div class="form-group">
          <label for="domain-leader-select">Select a leader</label>
          <select
            id="domain-leader-select"
            bind:value={selectedLeaderId}
            on:change={handleLeaderSelectChange}
            disabled={assigningLeader}
          >
            <option value="">-- Choose a leader --</option>
            {#each availableLeaders as user (user.id)}
              <option value={user.id}>{getUserDisplay(user)}</option>
            {/each}
            <option value="__add_new__">+ Add new volunteer leader…</option>
          </select>
        </div>
      {/if}
    </div>
    <div class="modal-footer">
      <button class="btn btn-secondary" on:click={closeDomainLeaderModal} disabled={assigningLeader}>Cancel</button>
      <button class="btn btn-primary" on:click={assignDomainLeader} disabled={assigningLeader || !selectedLeaderId}>
        {assigningLeader ? 'Saving...' : 'Save'}
      </button>
    </div>
  </dialog>
{/if}

{#if emailModalGroup}
  <dialog
    class="modal-content"
    aria-labelledby="email-domain-modal-title"
    use:modalDialog={{ onClose: closeEmailModal, lightDismiss: false }}
    on:cancel={(event) => sendingEmail && event.preventDefault()}
  >
    <div class="modal-header">
      <h2 id="email-domain-modal-title">Send Email to This Domain's Volunteers</h2>
      <button class="modal-close" on:click={closeEmailModal} aria-label="Close" disabled={sendingEmail}>×</button>
    </div>
    <div class="modal-body">
      {#if loadingDomainVolunteers}
        <p>Loading volunteers…</p>
      {:else}
        <p class="email-domain-info">
          This will send an email to {domainVolunteers.length} volunteer{domainVolunteers.length !== 1 ? 's' : ''} across the selected domain's roles.
        </p>
        {#if emailError}
          <div class="alert alert-error">{emailError}</div>
        {/if}
        {#if emailSuccess}
          <div class="alert alert-success">{emailSuccess}</div>
        {:else}
          <div class="form-group">
            <label for="email-domain-subject">Subject *</label>
            <input
              id="email-domain-subject"
              type="text"
              bind:value={emailSubject}
              placeholder="e.g., Important Update About Your Volunteer Shift"
              disabled={sendingEmail}
            />
          </div>
          <div class="form-group">
            <label for="email-domain-body">Message *</label>
            <textarea
              id="email-domain-body"
              bind:value={emailBody}
              rows="6"
              placeholder="Enter your message here..."
              disabled={sendingEmail}
            ></textarea>
          </div>
        {/if}
      {/if}
    </div>
    {#if !loadingDomainVolunteers && !emailSuccess}
      <div class="modal-footer">
        <button class="btn btn-secondary" on:click={closeEmailModal} disabled={sendingEmail}>Cancel</button>
        <button
          class="btn btn-primary"
          on:click={sendEmailToDomainVolunteers}
          disabled={sendingEmail || !emailSubject.trim() || !emailBody.trim() || domainVolunteers.length === 0}
        >
          {sendingEmail ? 'Sending…' : `Send Email to ${domainVolunteers.length} Volunteer${domainVolunteers.length !== 1 ? 's' : ''}`}
        </button>
      </div>
    {/if}
  </dialog>
{/if}

{#if showAddVolunteerModal}
  <dialog
    class="modal-content large"
    aria-labelledby="add-leader-modal-title"
    use:modalDialog={{ onClose: closeAddVolunteerModal, lightDismiss: false }}
  >
    <div class="modal-header">
      <h2 id="add-leader-modal-title">Add Volunteer Leader</h2>
      <button class="modal-close" on:click={closeAddVolunteerModal} aria-label="Close">×</button>
    </div>
    <div class="modal-body">
      {#if pendingDomainForNewLeader}
        <div class="domain-summary">
          <h3>{pendingDomainForNewLeader.name}</h3>
          <p>{pendingDomainForNewLeader.description || 'No description provided for this domain.'}</p>
        </div>
      {/if}

      {#if addVolunteerError}
        <div class="alert alert-error">{addVolunteerError}</div>
      {/if}

      <div class="form-grid">
        <div class="form-group">
          <label for="new-leader-first-name">First name</label>
          <input
            id="new-leader-first-name"
            type="text"
            bind:value={addVolunteerForm.first_name}
            on:input={scheduleAddVolunteerSuggestions}
            placeholder="Jane"
            required
          />
        </div>
        <div class="form-group">
          <label for="new-leader-last-name">Last name</label>
          <input
            id="new-leader-last-name"
            type="text"
            bind:value={addVolunteerForm.last_name}
            on:input={scheduleAddVolunteerSuggestions}
            placeholder="Doe"
            required
          />
        </div>
      </div>

      <div class="form-grid">
        <div class="form-group">
          <label for="new-leader-email">Email</label>
          <input
            id="new-leader-email"
            on:input={scheduleAddVolunteerSuggestions}
            type="email"
            bind:value={addVolunteerForm.email}
            placeholder="leader@example.com"
            required
          />
        </div>
        <div class="form-group">
          <label for="new-leader-phone">Phone (optional)</label>
          <input
            id="new-leader-phone"
            type="tel"
            bind:value={addVolunteerForm.phone}
            placeholder="(555) 123-4567"
          />
        </div>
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

      <p class="helper-text">
        We’ll email them a sign-in link. They’ll be added as volunteer leader for this domain automatically.
      </p>
    </div>
    <div class="modal-footer">
      <button class="btn btn-secondary" on:click={closeAddVolunteerModal} disabled={addingVolunteer}>Cancel</button>
      <button class="btn btn-primary" on:click={createVolunteerLeader} disabled={addingVolunteer}>
        {addingVolunteer ? 'Creating...' : 'Create Leader'}
      </button>
    </div>
  </dialog>
{/if}

<style>
  .alert {
    padding: 1rem;
    border-radius: 8px;
    margin-bottom: 1.5rem;
  }

  .alert-error {
    background: var(--danger-surface);
    color: var(--danger-text);
    border: 1px solid var(--danger-border);
  }

  .loading {
    text-align: center;
    padding: 3rem;
    color: var(--text-secondary);
  }

  @keyframes slideDown {
    from {
      opacity: 0;
      transform: translateY(-10px);
    }
    to {
      opacity: 1;
      transform: translateY(0);
    }
  }

  .btn {
    padding: 0.75rem 1.5rem;
    border: none;
    border-radius: 6px;
    font-weight: 600;
    cursor: pointer;
    text-decoration: none;
    display: inline-block;
    transition: background 0.2s;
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

  .modal-content {
    background: var(--bg-primary);
    border-radius: 12px;
    max-width: 480px;
    width: calc(100% - 3rem);
    box-shadow: 0 10px 30px rgba(0, 0, 0, 0.15);
    max-height: 90vh;
  }

  /* Scope display to the open state so it never overrides the closed dialog. */
  .modal-content[open] {
    display: flex;
    flex-direction: column;
  }

  .modal-content.large {
    max-width: 620px;
  }

  .modal-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 1.25rem 1.5rem;
    border-bottom: 1px solid var(--border-color);
  }

  .modal-header h2 {
    margin: 0;
    font-size: 1.25rem;
    color: var(--text-primary);
  }

  .modal-close {
    background: none;
    border: none;
    font-size: 1.5rem;
    line-height: 1;
    cursor: pointer;
    color: var(--text-secondary);
    padding: 0;
  }

  @media (hover: hover) and (pointer: fine) {
    .modal-close:hover {
      color: var(--text-primary);
    }
  }

  .email-domain-info {
    color: var(--text-secondary);
    margin-bottom: 1rem;
  }

  .modal-body {
    padding: 1.5rem;
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .modal-domain-name {
    font-weight: 600;
    margin: 0;
    color: var(--text-muted);
  }

  .modal-domain-description {
    margin: 0;
    color: var(--text-secondary);
  }

  .modal-footer {
    display: flex;
    justify-content: flex-end;
    gap: 0.75rem;
    padding: 1rem 1.5rem 1.5rem;
    border-top: 1px solid var(--border-color);
  }

  .form-group label {
    display: block;
    margin-bottom: 0.5rem;
    font-weight: 600;
    color: var(--text-muted);
  }

  .form-group {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .form-group select {
    width: 100%;
    padding: 0.75rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    font-size: 1rem;
    color: var(--text-muted);
  }

  .form-group input {
    width: 100%;
    padding: 0.75rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    font-size: 1rem;
    color: var(--text-muted);
  }

  .form-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
    gap: 1rem;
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

  .helper-text {
    margin: 0;
    font-size: 0.9rem;
    color: var(--text-secondary);
  }

  .domain-summary {
    background: var(--bg-secondary);
    border-radius: 8px;
    padding: 1rem;
  }

  .domain-summary h3 {
    margin: 0 0 0.5rem 0;
  }

  .domain-summary p {
    margin: 0;
    color: var(--text-muted);
  }
</style>
