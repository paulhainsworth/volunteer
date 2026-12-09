<script>
  import VolunteerManagementDialogs from './volunteers/VolunteerManagementDialogs.svelte';
  import { onMount } from 'svelte';
  import { activeRosterYear, archivedVolunteers, volunteers } from '../../lib/stores/volunteers';
  import { auth } from '../../lib/stores/auth';
  import { affiliations } from '../../lib/stores/affiliations';
  import { supabase } from '../../lib/supabaseClient';

  import { confirmAction, notify } from '../../lib/stores/notifications';

  import { push } from 'svelte-spa-router';
  import { format } from 'date-fns';
  import {
    formatRoleScheduleDate,
    formatTimeRange,
    getRoleScheduleSortTime,
    isFlexibleTime
  } from '../../lib/utils/timeDisplay';

  import { NICA_BENEFICIARIES } from '../../lib/nicaBeneficiaries';
  import {
    formatNicaNumber,
    nicaRemainingLabel,
    volunteerSpotsForBeneficiary
  } from '../../lib/nicaSpotMath';
  import { generateNicaTeamVolunteerPdfBlob, nicaTeamPdfFilename } from '../../lib/nicaExportPdf';
  import { eventNameFor, loadPublishedWebsiteMessages } from '../../lib/websiteMessages';
  import NicaCoachesPanel from '../../lib/components/NicaCoachesPanel.svelte';

  let volunteerDialogs;
  let loading = true;
  let error = '';
  let searchQuery = '';
  let showArchived = false;
  let assignedShiftId = '';
  $: allRosterVolunteers = [...$volunteers, ...$archivedVolunteers];
  $: shownVolunteers = showArchived ? $archivedVolunteers : assignedShiftId ? allRosterVolunteers : $volunteers;
  $: assignedShifts = collectAssignedShifts(allRosterVolunteers);
  let viewMode = 'table'; // 'cards' or 'table'
  let sortColumn = 'last_name';
  let sortDirection = 'asc';
  let selectedAffiliationId = '';
  let showNicaSummary = false;
  let showNicaCoaches = false;
  let nicaCopyFeedback = '';
  let nicaPdfTeam = '';
  let nicaPdfLoading = false;

  onMount(async () => {
    const a = await auth.ensureAdminRouteReady();
    if (!a.isAdmin) {
      push('/volunteer');
      return;
    }

    try {
      await volunteers.fetchVolunteers({ includeEmergencyContacts: true });
      affiliations.fetchAffiliations().catch(() => {});
    } catch (err) {
      error = err.message;
    } finally {
      loading = false;
    }
  });

  const sortColumns = [
    { key: 'first_name', label: 'First Name', value: (v) => v.first_name || '' },
    { key: 'last_name', label: 'Last Name', value: (v) => v.last_name || '' },
    { key: 'email', label: 'Email', value: (v) => v.email || '' },
    { key: 'role', label: 'Role', value: (v) => v.role || '' },
    { key: 'signups', label: 'Signups', value: (v) => v.totalSignups ?? 0 },
    { key: 'hours', label: 'Hours', value: (v) => v.totalHours ?? 0 }
  ];
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });
  let sortStatus = '';

  function sortVolunteers(volunteers, column, direction) {
    const { value } = sortColumns.find(({ key }) => key === column) ?? sortColumns[1];
    const factor = direction === 'asc' ? 1 : -1;
    return volunteers.toSorted((a, b) => {
      const aVal = value(a);
      const bVal = value(b);
      const comparison = typeof aVal === 'number' && typeof bVal === 'number'
        ? aVal - bVal
        : collator.compare(String(aVal), String(bVal));
      return factor * comparison;
    });
  }

  function handleSort(column) {
    if (sortColumn === column) {
      sortDirection = sortDirection === 'asc' ? 'desc' : 'asc';
    } else {
      sortColumn = column;
      sortDirection = 'asc';
    }
    const label = sortColumns.find(({ key }) => key === column)?.label ?? column;
    sortStatus = `Sorted by ${label}, ${sortDirection === 'asc' ? 'ascending' : 'descending'}`;
  }

  function collectAssignedShifts(people) {
    const shifts = new Map();
    for (const volunteer of people) {
      for (const { role } of volunteer.confirmedSignups) {
        if (role) shifts.set(role.id, role);
      }
    }
    return [...shifts.values()].sort((a, b) =>
      a.name.localeCompare(b.name) || getRoleScheduleSortTime(a) - getRoleScheduleSortTime(b)
    );
  }


  // Make sorting reactive to sort column, direction, and affiliation filter
  $: filteredVolunteers = (() => {
    let filtered = shownVolunteers;
    if (assignedShiftId) {
      filtered = filtered.filter((volunteer) =>
        volunteer.confirmedSignups.some((signup) => signup.role?.id === assignedShiftId)
      );
    }
    if (selectedAffiliationId) {
      filtered = filtered.filter(v => (v.team_club_affiliation_id || '') === selectedAffiliationId);
    }
    if (searchQuery) {
      const query = searchQuery.toLowerCase();
      filtered = filtered.filter(volunteer => {
        const name = `${volunteer.first_name || ''} ${volunteer.last_name || ''}`.toLowerCase();
        const email = volunteer.email.toLowerCase();
        return name.includes(query) || email.includes(query);
      });
    }
    // Pass the sort state so this reactive block reruns when a header is activated.
    return sortVolunteers(filtered, sortColumn, sortDirection);
  })();

  $: nicaSummaryRows = NICA_BENEFICIARIES.map((beneficiary) => {
    const volunteerSpots = volunteerSpotsForBeneficiary(beneficiary, $affiliations, $volunteers);

    return {
      beneficiary: beneficiary.label,
      volunteerSpots,
      remainingLabel: nicaRemainingLabel(volunteerSpots)
    };
  });

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function getNicaSummaryPlainText() {
    return [
      'Beneficiary\tVolunteer Spots\tRemaining',
      ...nicaSummaryRows.map(
        (row) =>
          `${row.beneficiary}\t${formatNicaNumber(row.volunteerSpots)}\t${row.remainingLabel}`
      )
    ].join('\n');
  }

  function getNicaSummaryHtml() {
    const rows = nicaSummaryRows
      .map(
        (row) => `
          <tr>
            <td style="border:1px solid #d0d7de;padding:8px 10px;">${escapeHtml(row.beneficiary)}</td>
            <td style="border:1px solid #d0d7de;padding:8px 10px;text-align:left;">${escapeHtml(formatNicaNumber(row.volunteerSpots))}</td>
            <td style="border:1px solid #d0d7de;padding:8px 10px;text-align:left;">${escapeHtml(row.remainingLabel)}</td>
          </tr>
        `
      )
      .join('');

    return `
      <table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px;">
        <thead>
          <tr>
            <th style="border:1px solid #d0d7de;padding:8px 10px;background:#f6f8fa;text-align:left;">Beneficiary</th>
            <th style="border:1px solid #d0d7de;padding:8px 10px;background:#f6f8fa;text-align:left;">Volunteer Spots</th>
            <th style="border:1px solid #d0d7de;padding:8px 10px;background:#f6f8fa;text-align:left;">Remaining</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    `;
  }

  function triggerPdfDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 2500);
  }

  async function downloadNicaExportPdf() {
    if (nicaPdfLoading) return;
    if (!nicaPdfTeam) {
      error =
        'Choose a NICA school in the dropdown (e.g. Albany), then click NICA Export.';
      return;
    }
    error = '';

    // The PDF title and file name carry the event year set on Website messages.
    const eventName = eventNameFor((await loadPublishedWebsiteMessages()).event_year);
    const runOne = async (beneficiary) => {
      const blob = generateNicaTeamVolunteerPdfBlob(beneficiary, $affiliations, $volunteers, eventName);
      triggerPdfDownload(blob, nicaTeamPdfFilename(beneficiary, eventName));
    };

    nicaPdfLoading = true;
    try {
      if (nicaPdfTeam === '__all__') {
        for (let i = 0; i < NICA_BENEFICIARIES.length; i += 1) {
          await runOne(NICA_BENEFICIARIES[i]);
          if (i < NICA_BENEFICIARIES.length - 1) {
            await new Promise((r) => setTimeout(r, 450));
          }
        }
      } else {
        const beneficiary = NICA_BENEFICIARIES.find((b) => b.label === nicaPdfTeam);
        if (!beneficiary) {
          error = 'Unknown NICA team selection.';
          return;
        }
        await runOne(beneficiary);
      }
    } catch (err) {
      console.error('NICA PDF export failed:', err);
      error = err?.message ? `NICA PDF export failed: ${err.message}` : 'NICA PDF export failed.';
    } finally {
      nicaPdfLoading = false;
    }
  }

  async function copyNicaSummary() {
    const plainText = getNicaSummaryPlainText();
    const html = getNicaSummaryHtml();

    try {
      if (window.ClipboardItem && navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/plain': new Blob([plainText], { type: 'text/plain' }),
            'text/html': new Blob([html], { type: 'text/html' })
          })
        ]);
      } else if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(plainText);
      } else {
        throw new Error('Clipboard access is not available in this browser');
      }

      nicaCopyFeedback = 'Copied';
      setTimeout(() => {
        if (nicaCopyFeedback === 'Copied') nicaCopyFeedback = '';
      }, 2000);
    } catch (err) {
      console.error('Failed to copy NICA summary:', err);
      error = 'Failed to copy NICA summary to clipboard';
      nicaCopyFeedback = '';
    }
  }

  function exportToCSV() {
    const headers = ['First Name', 'Last Name', 'Email', 'Phone', 'Total Signups', 'Total Hours', 'Waiver Signed'];
    const rows = (assignedShiftId ? filteredVolunteers : shownVolunteers).map(v => [
      v.first_name || '',
      v.last_name || '',
      v.email,
      v.phone || '',
      v.totalSignups,
      v.totalHours,
      v.hasSignedWaiver ? 'Yes' : 'No'
    ]);

    const csvContent = [
      headers.join(','),
      ...rows.map(row => row.map(cell => `"${cell}"`).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `volunteers-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // The role menu shows the saved role until a change is confirmed and the list reloads.
  async function requestRoleChange(volunteer, select) {
    const next = select.value;
    select.value = volunteer.role;
    if (next !== volunteer.role) await changeRole(volunteer.id, next);
  }

  async function changeRole(userId, newRole) {
    const roleNames = {
      'admin': 'Admin',
      'volunteer_leader': 'Volunteer Leader',
      'volunteer': 'Volunteer'
    };

    const confirmMessages = {
      'admin': 'promote this user to Admin? They will have full administrative access.',
      'volunteer_leader': 'make this user a Volunteer Leader? They can manage assigned roles.',
      'volunteer': 'change this user to a regular Volunteer?'
    };

    const confirmed = await confirmAction({
      title: `Change role to ${roleNames[newRole]}?`,
      message: `Are you sure you want to ${confirmMessages[newRole]}`,
      confirmLabel: `Make ${roleNames[newRole]}`,
      destructive: newRole === 'admin'
    });
    if (!confirmed) return;

    try {
      const { error: updateError } = await supabase
        .rpc('set_volunteer_profile_role', { p_profile_id: userId, p_role: newRole });

      if (updateError) throw updateError;

      // Refresh volunteer list
      await volunteers.fetchVolunteers({ includeEmergencyContacts: true });
      
      notify(`User role changed to ${roleNames[newRole]}. Changes take effect on their next sign-in.`);
    } catch (err) {
      console.error('Change role error:', err);
      error = 'Failed to change role: ' + err.message;
      notify(`Error: ${err.message}`, { tone: 'error' });
    }
  }

  function exportVolunteerRoster() {
    const headers = ['Volunteer Name', 'Email', 'Phone', 'Role', 'Event Date', 'Start Time', 'End Time'];
    const rows = [];

    const people = assignedShiftId ? filteredVolunteers : shownVolunteers;
    people.forEach(volunteer => {
      const signups = assignedShiftId
        ? volunteer.confirmedSignups.filter((signup) => signup.role?.id === assignedShiftId)
        : volunteer.signups;
      signups.forEach(signup => {
        const r = signup.role;
        if (!r) return;
        const start = isFlexibleTime(r) ? 'Flexible' : (r.start_time || '');
        const end = isFlexibleTime(r) ? 'Flexible' : (r.end_time || '');
        rows.push([
          `${volunteer.first_name} ${volunteer.last_name}`,
          volunteer.email,
          volunteer.phone || signup.phone || '',
          signup.role.name,
          signup.role.event_date || '',
          start,
          end
        ]);
      });
    });

    const csvContent = [
      headers.join(','),
      ...rows.map(row => row.map(cell => `"${cell}"`).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `volunteer-roster-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }
</script>



<div class="volunteers-page">
  <div class="header">
    <div>
      <h1>Users</h1>
      <p>Manage users and signups. <a href="#/admin/volunteers/season">Season rollover</a></p>
    </div>
    
    <div class="header-actions">
      <button class="btn btn-secondary" on:click={exportToCSV}>
        Export List
      </button>
      <button class="btn btn-secondary" on:click={exportVolunteerRoster}>
        Export Roster
      </button>
      <div class="nica-pdf-toolbar" title="Volunteer/signup listing per NICA school team (matches spreadsheet export)">
        <label class="sr-only" for="nica-pdf-team">NICA team for PDF export</label>
        <select id="nica-pdf-team" class="nica-pdf-select" bind:value={nicaPdfTeam} disabled={nicaPdfLoading}>
          <option value="">NICA PDF: team…</option>
          {#each NICA_BENEFICIARIES as b (b.label)}
            <option value={b.label}>{b.label}</option>
          {/each}
          <option value="__all__">All teams (one PDF each)</option>
        </select>
        <button
          class="btn btn-secondary"
          type="button"
          disabled={nicaPdfLoading}
          title={!nicaPdfTeam
            ? 'Select a NICA team in the dropdown first'
            : 'Download PDF for the selected team'}
          on:click={downloadNicaExportPdf}
        >
          {nicaPdfLoading ? 'Generating…' : 'NICA Export'}
        </button>
      </div>
      <button class="btn btn-primary" on:click={() => volunteerDialogs.openAddVolunteerModal()}>
        + Add Volunteer
      </button>
    </div>
  </div>

  {#if error}
    <div class="alert alert-error">{error}</div>
  {/if}

  {#if $activeRosterYear && !loading}
    <p class="roster-season">
      <label><input type="checkbox" bind:checked={showArchived} /> View archived volunteers</label>
      <span>Active roster starts in {$activeRosterYear}.</span>
    </p>
  {/if}

  {#if loading}
    <div class="loading">Loading volunteers...</div>
  {:else if shownVolunteers.length === 0}
    <div class="empty">
      <h2>{showArchived ? 'No archived volunteers' : 'No volunteers yet'}</h2>
      {#if !showArchived}<p>Volunteers will appear here once they sign up</p>{/if}
    </div>
  {:else}
    <div class="controls">
      <div class="search-box">
        <input
          type="text"
          placeholder="Search volunteers by name or email..."
          bind:value={searchQuery}
        />
      </div>

      <div class="roster-filter">
        <label for="filter-affiliation" class="filter-label">Affiliation</label>
        <select
          id="filter-affiliation"
          bind:value={selectedAffiliationId}
          title="Filter by team or club"
        >
          <option value="">All affiliations</option>
          {#each $affiliations as aff (aff.id)}
            <option value={aff.id}>{aff.name}</option>
          {/each}
        </select>
      </div>
      
      <div class="roster-filter">
        <label for="filter-assigned-shift" class="filter-label">Assigned shift</label>
        <select id="filter-assigned-shift" bind:value={assignedShiftId}>
          <option value="">All shifts</option>
          {#each assignedShifts as shift (shift.id)}
            <option value={shift.id}>{shift.name} · {formatRoleScheduleDate(shift, 'long')} · {formatTimeRange(shift)}</option>
          {/each}
        </select>
      </div>

      <div class="view-toggle">
        <button
          class="view-btn {viewMode === 'cards' ? 'active' : ''}"
          on:click={() => viewMode = 'cards'}
          title="Card view"
        >
          <span class="icon">▦</span> Cards
        </button>
        <button
          class="view-btn {viewMode === 'table' ? 'active' : ''}"
          on:click={() => viewMode = 'table'}
          title="Table view"
        >
          <span class="icon">☰</span> Table
        </button>
      </div>
    </div>

    {#if assignedShiftId && !showArchived && $archivedVolunteers.length > 0}
      <p class="filter-hint">Shift matches include archived volunteers.</p>
    {/if}

    <div class="nica-toggle-row">
      <button
        class="btn btn-secondary"
        on:click={() => showNicaSummary = !showNicaSummary}
        aria-expanded={showNicaSummary}
      >
        {showNicaSummary ? 'Hide NICA' : 'Show NICA'}
      </button>
      <button
        class="btn btn-secondary"
        on:click={() => showNicaCoaches = !showNicaCoaches}
        aria-expanded={showNicaCoaches}
      >
        {showNicaCoaches ? 'Hide NICA Coaches' : 'NICA Coaches'}
      </button>
    </div>

    {#if showNicaCoaches}
      <NicaCoachesPanel affiliations={$affiliations} />
    {/if}

    {#if showNicaSummary}
      <div class="nica-summary-card">
        <div class="nica-summary-header">
          <h2>NICA Beneficiary Summary</h2>
          <div class="nica-summary-actions">
            <button class="btn btn-secondary btn-sm" type="button" on:click={copyNicaSummary}>
              Copy
            </button>
            {#if nicaCopyFeedback}
              <span class="nica-copy-feedback">{nicaCopyFeedback}</span>
            {/if}
          </div>
        </div>
        <table class="nica-summary-table">
          <thead>
            <tr>
              <th>Beneficiary</th>
              <th>Volunteer Spots</th>
              <th>Remaining</th>
            </tr>
          </thead>
          <tbody>
            {#each nicaSummaryRows as row (row.beneficiary)}
              <tr>
                <td>{row.beneficiary}</td>
                <td>{formatNicaNumber(row.volunteerSpots)}</td>
                <td>{row.remainingLabel}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {/if}

    {#if filteredVolunteers.length === 0}
      <p class="no-signups">No volunteers match these filters.</p>
    {:else if viewMode === 'table'}
      <p class="visually-hidden" role="status">{sortStatus}</p>
      <div class="table-view">
        <table>
          <thead>
            <tr>
              {#each sortColumns as column (column.key)}
                <th
                  scope="col"
                  class="sortable"
                  aria-sort={sortColumn === column.key ? (sortDirection === 'asc' ? 'ascending' : 'descending') : undefined}
                >
                  <button type="button" class="sort-button" on:click={() => handleSort(column.key)}>
                    {column.label}
                    {#if sortColumn === column.key}
                      <span class="sort-arrow" aria-hidden="true">{sortDirection === 'asc' ? '↑' : '↓'}</span>
                    {/if}
                  </button>
                </th>
              {/each}
              <th scope="col">Waiver</th>
              <th scope="col">Actions</th>
            </tr>
          </thead>
          <tbody>
            {#each filteredVolunteers as volunteer (volunteer.id)}
              <tr class="clickable-row" on:click={() => volunteerDialogs.openEditModal(volunteer)}>
                <td>
                  {volunteer.first_name || '-'}
                  {#if volunteer.emergency_contact_name}
                    <span class="emergency-indicator" title="Has emergency contact">🆘</span>
                  {/if}
                </td>
                <td>{volunteer.last_name || '-'}</td>
                <td>
                  <a href="mailto:{volunteer.email}" class="email-link" on:click|stopPropagation>{volunteer.email}</a>
                  {#if volunteer.phone}
                    <div class="phone-display">📱 {volunteer.phone}</div>
                  {/if}
                </td>
                <td>
                  <span class="role-badge {volunteer.role}">
                    {#if volunteer.role === 'admin'}
                      <span class="role-icon" aria-hidden="true">👑</span>Admin
                    {:else if volunteer.role === 'volunteer_leader'}
                      <span class="role-icon" aria-hidden="true">⭐</span>Leader
                    {:else}
                      <span class="role-icon" aria-hidden="true">👤</span>Volunteer
                    {/if}
                  </span>
                </td>
                <td class="text-center">{volunteer.totalSignups}</td>
                <td class="text-center">{volunteer.totalHours}h</td>
                <td class="text-center">
                  {#if volunteer.hasSignedWaiver}
                    <span class="waiver-badge signed">✓</span>
                  {:else}
                    <span class="waiver-badge unsigned">✗</span>
                  {/if}
                </td>
                <td on:click|stopPropagation>
                  <div class="table-actions">
                    <button type="button" class="btn btn-xs btn-secondary" on:click|stopPropagation={() => volunteerDialogs.openEditModal(volunteer)}>
                      View signups
                    </button>
                    <label class="visually-hidden" for={`role-table-${volunteer.id}`}>Role for {volunteer.email}</label>
                    <select id={`role-table-${volunteer.id}`} class="role-select" value={volunteer.role}
                      on:change={(event) => requestRoleChange(volunteer, event.currentTarget)}>
                      <option value="volunteer">Volunteer</option>
                      <option value="volunteer_leader">Leader</option>
                      <option value="admin">Admin</option>
                    </select>
                  </div>
                </td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
    {:else}
      <div class="volunteers-grid">
      {#each filteredVolunteers as volunteer (volunteer.id)}
        <div class="volunteer-card">
          <div class="volunteer-header">
            <div class="volunteer-info">
              <h3>
                {volunteer.first_name || 'No'} {volunteer.last_name || 'Name'}
                {#if volunteer.emergency_contact_name}
                  <span class="emergency-indicator" title="Has emergency contact info">🆘</span>
                {/if}
              </h3>
              <a href="mailto:{volunteer.email}" class="email-link">{volunteer.email}</a>
              {#if volunteer.phone}
                <a href="tel:{volunteer.phone}" class="phone-link">📱 {volunteer.phone}</a>
              {/if}
              {#if volunteer.emergency_contact_name}
                <div class="emergency-contact">
                  <strong>Emergency:</strong> {volunteer.emergency_contact_name}
                  {#if volunteer.emergency_contact_phone}
                    - <a href="tel:{volunteer.emergency_contact_phone}">{volunteer.emergency_contact_phone}</a>
                  {/if}
                  {#if volunteer.emergency_contact_relationship}
                    ({volunteer.emergency_contact_relationship})
                  {/if}
                </div>
              {/if}
            </div>
            
            <div class="volunteer-stats">
              <div class="stat-badge">
                <span class="stat-value">{volunteer.totalSignups}</span>
                <span class="stat-label">signups</span>
              </div>
              <div class="stat-badge">
                <span class="stat-value">{volunteer.totalHours}h</span>
                <span class="stat-label">total</span>
              </div>
            </div>
          </div>

          <div class="volunteer-details">
            <div class="detail">
              <span class="label">Role:</span>
              <span class="value role-badge {volunteer.role}">
                {#if volunteer.role === 'admin'}
                  <span class="role-icon" aria-hidden="true">👑</span>Admin
                {:else if volunteer.role === 'volunteer_leader'}
                  <span class="role-icon" aria-hidden="true">⭐</span>Volunteer Leader
                {:else}
                  <span class="role-icon" aria-hidden="true">👤</span>Volunteer
                {/if}
              </span>
            </div>
            
            <div class="detail">
              <span class="label">Waiver:</span>
              <span class="value {volunteer.hasSignedWaiver ? 'success' : 'warning'}">
                {volunteer.hasSignedWaiver ? '✓ Signed' : '⚠ Not signed'}
              </span>
            </div>
            
            {#if volunteer.waivers && volunteer.waivers.length > 0}
              <div class="detail">
                <span class="label">Signed on:</span>
                <span class="value">
                  {format(new Date(volunteer.waivers[0].agreed_at), 'MMM d, yyyy')}
                </span>
              </div>
            {/if}
          </div>
          
          <div class="volunteer-actions">
            <button type="button" class="btn btn-sm btn-secondary" on:click={() => volunteerDialogs.openEditModal(volunteer)}>
              View signups
            </button>
            <label class="visually-hidden" for={`role-card-${volunteer.id}`}>Role for {volunteer.email}</label>
            <select id={`role-card-${volunteer.id}`} class="role-select" value={volunteer.role}
              on:change={(event) => requestRoleChange(volunteer, event.currentTarget)}>
              <option value="volunteer">Volunteer</option>
              <option value="volunteer_leader">Leader</option>
              <option value="admin">Admin</option>
            </select>
          </div>

          {#if volunteer.signups && volunteer.signups.length > 0}
            <div class="signups-section">
              <h4>Signups ({volunteer.signups.length})</h4>
              <div class="signups-list">
                {#each volunteer.signups as signup}
                  <div class="signup-item">
                    <span class="signup-name">{signup.role.name}</span>
                    <span class="signup-date">
                      {formatRoleScheduleDate(signup.role, 'short').replace(/^[A-Za-z]+, /, '')}
                    </span>
                  </div>
                {/each}
              </div>
            </div>
          {/if}
        </div>
      {/each}
    </div>
    {/if}

    {#if filteredVolunteers.length === 0}
      <div class="empty">
        {#if selectedAffiliationId}
          <p>No volunteers with this affiliation.</p>
        {:else if searchQuery}
          <p>No volunteers found matching "{searchQuery}"</p>
        {:else}
          <p>No volunteers found.</p>
        {/if}
      </div>
    {/if}
  {/if}
</div>

<VolunteerManagementDialogs bind:this={volunteerDialogs} bind:error />

<style>
  .roster-season {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1rem;
    margin-bottom: 1rem;
    color: var(--text-muted);
  }

  .header a {
    color: var(--link-hover);
    text-decoration: underline;
  }

  .volunteers-page {
    max-width: 1400px;
    margin: 0 auto;
  }

  .header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    margin-bottom: 2rem;
    flex-wrap: wrap;
    gap: 1rem;
  }

  .header h1 {
    margin: 0 0 0.5rem 0;
    color: var(--text-primary);
  }

  .header p {
    color: var(--text-secondary);
    margin: 0;
  }

  .header-actions {
    display: flex;
    align-items: center;
    gap: 1rem;
    flex-wrap: wrap;
  }

  .sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  .nica-pdf-toolbar {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .nica-pdf-select {
    min-width: 11rem;
    padding: 0.45rem 0.65rem;
    border-radius: 8px;
    border: 1px solid var(--input-border);
    font-size: 0.9rem;
    background: var(--bg-primary);
  }

  .nica-pdf-select:disabled {
    opacity: 0.65;
    cursor: not-allowed;
  }

  .alert {
    padding: 1rem;
    border-radius: 8px;
    margin-bottom: 1.5rem;
    background: var(--danger-surface);
    color: var(--danger-text);
    border: 1px solid var(--danger-border);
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

  .controls {
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 1rem;
    margin-bottom: 2rem;
    flex-wrap: wrap;
  }

  .nica-toggle-row {
    margin-bottom: 1rem;
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    align-items: center;
  }

  .nica-summary-card {
    background: var(--bg-primary);
    border-radius: 12px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
    padding: 1.25rem;
    margin-bottom: 1.5rem;
  }

  .nica-summary-card h2 {
    margin: 0 0 1rem 0;
    color: var(--text-primary);
    font-size: 1.1rem;
  }

  .nica-summary-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    margin-bottom: 1rem;
  }

  .nica-summary-actions {
    display: flex;
    align-items: center;
    gap: 0.75rem;
  }

  .nica-copy-feedback {
    font-size: 0.9rem;
    color: var(--success-color);
    font-weight: 600;
  }

  .nica-summary-table {
    width: 100%;
    border-collapse: collapse;
  }

  .nica-summary-table th,
  .nica-summary-table td {
    padding: 0.75rem;
    text-align: left;
    border-bottom: 1px solid var(--border-color);
  }

  .nica-summary-table th {
    background: var(--bg-secondary);
    font-weight: 600;
    color: var(--text-muted);
  }

  .search-box {
    flex: 1;
    min-width: 300px;
  }

  .search-box input {
    width: 100%;
    padding: 0.75rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    font-size: 1rem;
  }

  .search-box input:focus {
    outline: none;
    border-color: var(--primary-color);
    box-shadow: 0 0 0 3px rgba(0, 123, 255, 0.1);
  }

  .roster-filter {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 0.5rem;
  }

  .roster-filter .filter-label {
    font-size: 0.875rem;
    font-weight: 600;
    color: var(--text-muted);
    white-space: nowrap;
  }

  .roster-filter select {
    min-width: 0;
    width: 13rem;
    max-width: 100%;
    color: var(--text-primary);
    padding: 0.75rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    font-size: 1rem;
    background: var(--bg-primary);
    height: 2.75rem;
    box-sizing: border-box;
  }

  .roster-filter select:focus {
    outline: none;
    border-color: var(--primary-color);
    box-shadow: 0 0 0 3px rgba(0, 123, 255, 0.1);
  }

  .filter-hint {
    margin: -1rem 0 1rem;
    color: var(--text-muted);
    font-size: 0.9rem;
  }

  .view-toggle {
    display: flex;
    gap: 0.5rem;
    background: var(--bg-primary);
    border-radius: 6px;
    padding: 0.25rem;
    box-shadow: 0 1px 3px rgba(0, 0, 0, 0.1);
  }

  .view-btn {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    padding: 0.5rem 1rem;
    background: transparent;
    border: none;
    border-radius: 4px;
    cursor: pointer;
    font-weight: 500;
    color: var(--text-secondary);
    transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease, box-shadow 150ms ease, transform 160ms var(--ease-out);
  }

  @media (hover: hover) and (pointer: fine) {
    .view-btn:hover {
      background: var(--bg-secondary);
      color: var(--text-primary);
    }
  }

  .view-btn.active {
    background: var(--primary-button-bg);
    color: white;
  }

  .view-btn .icon {
    font-size: 1.1rem;
  }

  .table-view {
    background: var(--bg-primary);
    border-radius: 12px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
    overflow: hidden;
  }

  .table-view table {
    width: 100%;
    border-collapse: collapse;
  }

  .table-view th {
    background: var(--bg-secondary);
    padding: 1rem 0.75rem;
    text-align: left;
    font-weight: 600;
    color: var(--text-muted);
    border-bottom: 2px solid var(--border-color);
    white-space: nowrap;
  }

  /* The button supplies the cell padding so the whole header is the target. */
  .table-view th.sortable {
    padding: 0;
  }

  .sort-button {
    display: flex;
    align-items: center;
    width: 100%;
    min-height: 44px;
    padding: 1rem 0.75rem;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    white-space: nowrap;
    transition: background 0.2s;
  }

  @media (hover: hover) and (pointer: fine) {
    .sort-button:hover {
      background: var(--bg-tertiary);
    }
  }

  .sort-button:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: -2px;
  }

  .sort-arrow {
    margin-left: 0.5rem;
    color: var(--primary-color);
  }

  .table-view td {
    padding: 1rem 0.75rem;
    border-bottom: 1px solid var(--border-color);
  }

  .table-view tr.clickable-row {
    cursor: pointer;
    transition: background 0.2s;
  }

  @media (hover: hover) and (pointer: fine) {
    .table-view tr.clickable-row:hover {
      background: var(--bg-tertiary);
    }
  }

  .text-center {
    text-align: center;
  }

  .table-actions {
    display: flex;
    align-items: center;
    gap: 0.5rem;
  }

  .table-actions .btn,
  .role-select {
    white-space: nowrap;
  }

  .role-select {
    min-height: 2rem;
    padding: 0.25rem 1.75rem 0.25rem 0.5rem;
    font-size: 0.8rem;
    font-weight: 600;
    color: var(--text-primary);
    background-color: var(--bg-primary);
    border: 1px solid var(--input-border);
    border-radius: var(--radius-md);
    cursor: pointer;
  }

  .role-select:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .btn-xs {
    padding: 0.25rem 0.5rem;
    font-size: 0.8rem;
  }

  .waiver-badge {
    display: inline-block;
    width: 24px;
    height: 24px;
    line-height: 24px;
    text-align: center;
    border-radius: 50%;
    font-weight: bold;
  }

  .waiver-badge.signed {
    background: var(--success-surface);
    color: var(--success-text);
  }

  .waiver-badge.unsigned {
    background: var(--danger-surface);
    color: var(--danger-text);
  }

  .volunteers-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(400px, 1fr));
    gap: 1.5rem;
  }

  .volunteer-card {
    background: var(--bg-primary);
    border: 1px solid var(--border-color);
    border-radius: 12px;
    padding: 1.5rem;
    transition: box-shadow 0.2s;
  }

  @media (hover: hover) and (pointer: fine) {
    .volunteer-card:hover {
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.1);
    }
  }

  .volunteer-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    margin-bottom: 1rem;
    gap: 1rem;
  }

  .volunteer-info h3 {
    margin: 0 0 0.5rem 0;
    color: var(--text-primary);
  }

  .email-link,
  .phone-link {
    display: block;
    color: var(--primary-color);
    text-decoration: none;
    font-size: 0.9rem;
    margin-top: 0.25rem;
  }

  @media (hover: hover) and (pointer: fine) {
    .email-link:hover,
    .phone-link:hover {
      text-decoration: underline;
    }
  }

  .emergency-indicator {
    margin-left: 0.5rem;
    font-size: 0.9rem;
    cursor: help;
  }

  .emergency-contact {
    margin-top: 0.5rem;
    padding: 0.5rem;
    background: var(--warning-surface);
    border-left: 3px solid #ffc107;
    border-radius: 4px;
    font-size: 0.85rem;
    color: var(--warning-text);
  }

  .emergency-contact a {
    color: var(--primary-color);
    text-decoration: none;
  }

  @media (hover: hover) and (pointer: fine) {
    .emergency-contact a:hover {
      text-decoration: underline;
    }
  }

  .phone-display {
    font-size: 0.85rem;
    color: var(--text-secondary);
    margin-top: 0.25rem;
  }

  .volunteer-stats {
    display: flex;
    gap: 0.75rem;
  }

  .stat-badge {
    text-align: center;
    padding: 0.5rem;
    background: var(--bg-secondary);
    border-radius: 6px;
  }

  .stat-value {
    display: block;
    font-size: 1.25rem;
    font-weight: bold;
    color: var(--primary-color);
  }

  .stat-label {
    display: block;
    font-size: 0.75rem;
    color: var(--text-secondary);
  }

  .volunteer-details {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
    padding: 1rem 0;
    border-top: 1px solid var(--border-color);
    border-bottom: 1px solid var(--border-color);
    margin-bottom: 1rem;
  }

  .detail {
    display: flex;
    gap: 0.5rem;
    font-size: 0.9rem;
  }

  .label {
    font-weight: 600;
    color: var(--text-muted);
  }

  .value {
    color: var(--text-secondary);
  }

  .value.success {
    color: var(--success-color);
  }

  .value.warning {
    color: #ffc107;
  }

  .role-badge {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    white-space: nowrap;
    padding: 0.25rem 0.75rem;
    border-radius: 12px;
    font-weight: 600;
    font-size: 0.85rem;
  }

  .role-icon {
    font-size: 0.9em;
    line-height: 1;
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
    background: var(--bg-secondary);
    color: var(--text-muted);
  }

  .signups-section h4 {
    margin: 0 0 0.75rem 0;
    font-size: 1rem;
    color: var(--text-muted);
  }

  .signups-list {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .signup-item {
    display: flex;
    justify-content: space-between;
    padding: 0.5rem;
    background: var(--bg-secondary);
    border-radius: 6px;
    font-size: 0.9rem;
  }

  .signup-name {
    font-weight: 500;
  }

  .signup-date {
    color: var(--text-secondary);
  }

  .volunteer-actions {
    margin-top: 1rem;
    padding-top: 1rem;
    border-top: 1px solid var(--border-color);
    display: flex;
    gap: 0.5rem;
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

  .btn-warning {
    background: var(--bg-primary);
    color: #ffc107;
    border: 1px solid #ffc107;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-warning:hover {
      background: #ffc107;
      color: white;
    }
  }

  .btn-info {
    background: var(--bg-primary);
    color: var(--info-text);
    border: 1px solid var(--info-text);
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-info:hover {
      background: var(--info-surface);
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

  .form-row {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 1rem;
  }

  .form-group {
    margin-bottom: 1.5rem;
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
    .controls {
      flex-direction: column;
      align-items: stretch;
    }

    .search-box {
      width: 100%;
      min-width: 0;
    }

    .roster-filter {
      display: grid;
    }

    .roster-filter select {
      width: 100%;
    }

    .view-toggle {
      width: 100%;
    }

    .view-btn {
      flex: 1;
      justify-content: center;
    }

    .volunteers-grid {
      grid-template-columns: 1fr;
    }

    .table-view {
      overflow-x: auto;
    }

    .table-view table {
      min-width: 800px;
    }

    .form-row {
      grid-template-columns: 1fr;
    }

    .modal-content {
      max-height: 95vh;
      margin: 0.5rem;
    }

    .modal-actions {
      flex-direction: column-reverse;
    }
  }

  .loading-signups,
  .no-signups,
  .no-roles {
    padding: 1rem;
    text-align: center;
    color: var(--text-secondary);
    font-size: 0.9rem;
  }

  .signups-section h4 {
    margin: 0 0 1rem 0;
    font-size: 0.95rem;
    color: var(--text-muted);
    font-weight: 600;
  }

  .signups-list-modal {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
    margin-bottom: 1.5rem;
  }

  .signup-item-modal {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 0.75rem;
    background: var(--bg-secondary);
    border-radius: 8px;
    gap: 1rem;
  }

  .signup-info {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .signup-meta {
    font-size: 0.85rem;
    color: var(--text-secondary);
  }

  .assign-section {
    margin-top: 1rem;
  }

  .role-selector {
    display: flex;
    gap: 1rem;
    align-items: flex-end;
  }

  .btn-add-role {
    white-space: nowrap;
    padding: 0.75rem 1.5rem;
    height: fit-content;
  }

  @media (max-width: 768px) {
    .role-selector {
      flex-direction: column;
      align-items: stretch;
    }

    .btn-add-role {
      width: 100%;
    }
  }
</style>
