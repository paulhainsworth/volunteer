<script>
  import { onDestroy, onMount, tick } from 'svelte';
  import { auth } from '../lib/stores/auth';
  import { affiliations } from '../lib/stores/affiliations';
  import { supabase } from '../lib/supabaseClient';
  import { readOwnProfile } from '../lib/profileAccess';
  import { isRoleScheduleInPast } from '../lib/utils/timeDisplay';
  import { push } from 'svelte-spa-router';

  let loading = true;
  let saving = false;
  let loadError = '';
  let error = '';
  /** The field the error is about, or empty when it is about saving. */
  let errorField = '';
  let success = '';
  let resultEl;
  /** Whether the saved profile has an emergency contact. */
  let hadContact = false;
  let active = true;

  onDestroy(() => { active = false; });

  let formData = {
    first_name: '',
    last_name: '',
    email: '',
    phone: '',
    team_club_affiliation_id: '',
    emergency_contact_name: '',
    emergency_contact_phone: '',
    emergency_contact_relationship: ''
  };

  onMount(async () => {
    const { user } = await auth.waitForReady();
    if (!active) return;
    if (!user) {
      push('/auth/login');
      return;
    }
    await loadProfile();
  });

  async function loadProfile() {
    loading = true;
    loadError = '';
    try {
      await affiliations.fetchAffiliations();

      // Fetch current profile
      const { data, error: fetchError } = await readOwnProfile();
      if (fetchError) throw fetchError;
      if (!data) throw new Error('Profile not found.');

      formData = {
        first_name: data.first_name || '',
        last_name: data.last_name || '',
        email: data.email || '',
        phone: data.phone || '',
        team_club_affiliation_id: data.team_club_affiliation_id || '',
        emergency_contact_name: data.emergency_contact_name || '',
        emergency_contact_phone: data.emergency_contact_phone || '',
        emergency_contact_relationship: data.emergency_contact_relationship || ''
      };
      hadContact = Boolean(data.emergency_contact_name?.trim() || data.emergency_contact_phone?.trim());
    } catch (err) {
      // Without the saved details, a blank form could overwrite them.
      console.error('Profile did not load:', err);
      loadError = 'Your profile couldn’t be loaded. Check your connection and try again.';
    } finally {
      loading = false;
    }
  }

  async function holdsUpcomingShift() {
    const { data, error: signupsError } = await supabase
      .from('signups')
      .select('id, role:volunteer_roles!role_id(event_date, completion_month)')
      .eq('volunteer_id', $auth.user.id)
      .eq('status', 'confirmed');
    if (signupsError) throw signupsError;
    return data.some((signup) => signup.role && !isRoleScheduleInPast(signup.role));
  }

  /** The first field to fix and why, or null when the details can be saved. */
  async function firstIssue() {
    if (!formData.first_name) return ['first_name', 'Enter your first name.'];
    if (!formData.last_name) return ['last_name', 'Enter your last name.'];
    const { emergency_contact_name: contactName, emergency_contact_phone: contactPhone } = formData;
    if (contactPhone && !contactName) return ['emergency_contact_name', 'Enter your emergency contact’s name.'];
    if (contactName && !contactPhone) return ['emergency_contact_phone', 'Enter your emergency contact’s phone number.'];
    if (!contactName && hadContact && await holdsUpcomingShift()) {
      return ['emergency_contact_name', 'You have an upcoming shift, so organizers need an emergency contact for you.'];
    }
    return null;
  }

  async function handleSave() {
    if (saving) return;
    await saveProfile();
    await tick();
    if (errorField) document.getElementById(errorField)?.focus();
    else resultEl?.scrollIntoView({ block: 'nearest' });
  }

  async function saveProfile() {
    error = '';
    errorField = '';
    success = '';
    saving = true;
    formData = Object.fromEntries(Object.entries(formData).map(([key, value]) => [key, value?.trim?.() ?? value]));

    try {
      const issue = await firstIssue();
      if (issue) {
        [errorField, error] = issue;
        return;
      }

      // Update profile
      const { error: updateError } = await supabase
        .from('profiles')
        .update({
          first_name: formData.first_name,
          last_name: formData.last_name,
          phone: formData.phone,
          team_club_affiliation_id: formData.team_club_affiliation_id || null,
          emergency_contact_name: formData.emergency_contact_name,
          emergency_contact_phone: formData.emergency_contact_phone,
          emergency_contact_relationship: formData.emergency_contact_relationship
        })
        .eq('id', $auth.user.id);

      if (updateError) throw updateError;
      hadContact = Boolean(formData.emergency_contact_name);

      // Update email if changed (requires Supabase auth update)
      if (formData.email !== $auth.user.email) {
        const { error: emailError } = await supabase.auth.updateUser({
          email: formData.email
        });

        if (emailError) throw emailError;
        
        success = 'Profile updated! Check your new email for a confirmation link.';
      } else {
        success = 'Profile updated successfully!';
      }

      // Reload profile without full auth bootstrap (initialize re-entry can run stall recovery).
      await auth.hydrateFromSession();
    } catch (err) {
      error = err.message || 'Failed to update profile';
    } finally {
      saving = false;
    }
  }

  function handleCancel() {
    window.history.back();
  }
</script>

<div class="profile-page">
  <div class="profile-container">
    <div class="header">
      <h1>My Profile</h1>
      <p>Update your personal information</p>
    </div>

    {#if loading}
      <div class="loading">Loading your profile...</div>
    {:else if loadError}
      <div class="alert alert-error" role="alert">{loadError}</div>
      <button type="button" class="btn btn-secondary" on:click={loadProfile}>Try again</button>
    {:else}
      <form on:submit|preventDefault={handleSave}>
        <div class="form-section">
          <h2>Personal Information</h2>
          
          <div class="form-row">
            <div class="form-group">
              <label for="first_name">First Name *</label>
              <input
                type="text"
                id="first_name"
                bind:value={formData.first_name}
                required
                placeholder="John"
                disabled={saving}
                aria-invalid={errorField === 'first_name'}
                aria-describedby={errorField === 'first_name' ? 'first_name-error' : undefined}
              />
              {#if errorField === 'first_name'}<p id="first_name-error" class="field-error" role="alert">{error}</p>{/if}
            </div>

            <div class="form-group">
              <label for="last_name">Last Name *</label>
              <input
                type="text"
                id="last_name"
                bind:value={formData.last_name}
                required
                placeholder="Doe"
                disabled={saving}
                aria-invalid={errorField === 'last_name'}
                aria-describedby={errorField === 'last_name' ? 'last_name-error' : undefined}
              />
              {#if errorField === 'last_name'}<p id="last_name-error" class="field-error" role="alert">{error}</p>{/if}
            </div>
          </div>

          <div class="form-group">
            <label for="email">Email Address *</label>
            <input
              type="email"
              id="email"
              bind:value={formData.email}
              required
              placeholder="you@example.com"
              disabled={saving}
            />
            <small>Changing your email will require confirmation</small>
          </div>

          <div class="form-group">
            <label for="phone">Phone Number</label>
            <input
              type="tel"
              id="phone"
              bind:value={formData.phone}
              placeholder="(555) 123-4567"
              disabled={saving}
            />
            <small>Optional - used for event day communications</small>
          </div>

          <div class="form-group">
            <label for="team_club_affiliation">Team / Club Affiliation</label>
            <select
              id="team_club_affiliation"
              bind:value={formData.team_club_affiliation_id}
              disabled={saving}
            >
              <option value="">— None selected —</option>
              {#each $affiliations as aff (aff.id)}
                <option value={aff.id}>{aff.name}</option>
              {/each}
            </select>
            <small>Optional - your team or club</small>
          </div>

          <div class="role-display">
            <span class="label">Your Role:</span>
            <span class="role-badge {$auth.profile?.role}">
              {#if $auth.isAdmin}
                👑 Admin
              {:else if $auth.profile?.role === 'volunteer_leader'}
                ⭐ Volunteer Leader
              {:else}
                👤 Volunteer
              {/if}
            </span>
          </div>
        </div>

        <div class="form-section">
          <h2>Emergency Contact</h2>
          <p class="section-description">
            This information is only visible to race organizers and will be used in case of emergency
          </p>

          <div class="form-group">
            <label for="emergency_contact_name">Emergency Contact Name</label>
            <input
              type="text"
              id="emergency_contact_name"
              bind:value={formData.emergency_contact_name}
              placeholder="Jane Doe"
              disabled={saving}
              aria-invalid={errorField === 'emergency_contact_name'}
              aria-describedby={errorField === 'emergency_contact_name' ? 'emergency_contact_name-error' : undefined}
            />
            {#if errorField === 'emergency_contact_name'}<p id="emergency_contact_name-error" class="field-error" role="alert">{error}</p>{/if}
          </div>

          <div class="form-row">
            <div class="form-group">
              <label for="emergency_contact_phone">Emergency Contact Phone</label>
              <input
                type="tel"
                id="emergency_contact_phone"
                bind:value={formData.emergency_contact_phone}
                placeholder="(555) 987-6543"
                disabled={saving}
                aria-invalid={errorField === 'emergency_contact_phone'}
                aria-describedby={errorField === 'emergency_contact_phone' ? 'emergency_contact_phone-error' : undefined}
              />
              {#if errorField === 'emergency_contact_phone'}<p id="emergency_contact_phone-error" class="field-error" role="alert">{error}</p>{/if}
            </div>

            <div class="form-group">
              <label for="emergency_contact_relationship">Relationship</label>
              <select
                id="emergency_contact_relationship"
                bind:value={formData.emergency_contact_relationship}
                disabled={saving}
              >
                <option value="">Select relationship...</option>
                <option value="Spouse">Spouse</option>
                <option value="Partner">Partner</option>
                <option value="Parent">Parent</option>
                <option value="Child">Child</option>
                <option value="Sibling">Sibling</option>
                <option value="Friend">Friend</option>
                <option value="Other">Other</option>
              </select>
            </div>
          </div>
        </div>

        <div bind:this={resultEl}>
          {#if error && !errorField}<div class="alert alert-error" role="alert">{error}</div>{/if}
          {#if success}<div class="alert alert-success" role="status">{success}</div>{/if}
        </div>

        <div class="form-actions">
          <button
            type="button"
            class="btn btn-secondary"
            on:click={handleCancel}
            disabled={saving}
          >
            Cancel
          </button>
          
          <button
            type="submit"
            class="btn btn-primary"
            disabled={saving}
          >
            {saving ? 'Saving...' : 'Save Changes'}
          </button>
        </div>
      </form>
    {/if}
  </div>
</div>

<style>
  .profile-page {
    max-width: 800px;
    margin: 0 auto;
  }

  .profile-container {
    background: var(--bg-primary);
    padding: 2rem;
    border-radius: 12px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
  }

  .header {
    margin-bottom: 2rem;
    padding-bottom: 1rem;
    border-bottom: 2px solid var(--border-color);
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
  }

  .alert-error {
    background: var(--danger-surface);
    color: var(--danger-text);
    border: 1px solid var(--danger-border);
  }

  .alert-success {
    background: var(--success-surface);
    color: var(--success-text);
    border: 1px solid var(--success-border);
  }

  .loading {
    text-align: center;
    padding: 3rem;
    color: var(--text-secondary);
  }

  .form-section {
    margin-bottom: 2rem;
    padding-bottom: 2rem;
    border-bottom: 1px solid var(--border-color);
  }

  .form-section:last-of-type {
    border-bottom: none;
  }

  .form-section h2 {
    margin: 0 0 0.5rem 0;
    color: var(--text-primary);
  }

  .section-description {
    margin: 0 0 1.5rem 0;
    color: var(--text-secondary);
    font-size: 0.9rem;
  }

  .form-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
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
  select {
    width: 100%;
    padding: 0.75rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    font-size: 1rem;
    font-family: inherit;
  }

  input:focus,
  select:focus {
    outline: none;
    border-color: var(--primary-color);
    box-shadow: 0 0 0 3px rgba(0, 123, 255, 0.1);
  }

  input:disabled,
  select:disabled {
    background: var(--bg-secondary);
    cursor: not-allowed;
  }

  small {
    display: block;
    margin-top: 0.25rem;
    color: var(--text-secondary);
    font-size: 0.875rem;
  }

  .role-display {
    display: flex;
    align-items: center;
    gap: 1rem;
    padding: 1rem;
    background: var(--bg-secondary);
    border-radius: 8px;
    margin-top: 1rem;
  }

  .role-display .label {
    font-weight: 600;
    color: var(--text-muted);
  }

  .role-badge {
    display: inline-block;
    padding: 0.5rem 1rem;
    border-radius: 20px;
    font-weight: 600;
  }

  .role-badge.admin {
    background: var(--info-surface);
    color: var(--info-text);
  }

  .role-badge.volunteer_leader {
    background: var(--warning-surface);
    color: var(--warning-text);
  }

  .role-badge.volunteer {
    background: var(--bg-tertiary);
    color: var(--text-muted);
  }

  .field-error {
    margin: 0.35rem 0 0;
    color: var(--danger-text);
    font-size: 0.9rem;
  }

  .form-actions {
    display: flex;
    gap: 1rem;
    justify-content: flex-end;
    margin-top: 2rem;
  }

  .btn {
    padding: 0.75rem 1.5rem;
    border: none;
    border-radius: 6px;
    font-weight: 600;
    cursor: pointer;
    transition: background 0.2s;
  }

  .btn-primary {
    background: var(--primary-button-bg);
    color: white;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-primary:hover:not(:disabled) {
      background: #0056b3;
    }
  }

  .btn-primary:disabled {
    background: #6c757d;
    cursor: not-allowed;
  }

  .btn-secondary {
    background: var(--bg-primary);
    color: var(--text-secondary);
    border: 1px solid #6c757d;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-secondary:hover:not(:disabled) {
      background: var(--bg-secondary);
    }
  }

  @media (max-width: 768px) {
    .form-row {
      grid-template-columns: 1fr;
    }

    .form-actions {
      flex-direction: column-reverse;
    }

    .btn {
      width: 100%;
    }
  }
</style>

