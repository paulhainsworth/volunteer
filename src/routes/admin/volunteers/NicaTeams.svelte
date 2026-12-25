<script>
  /** Each NICA team's progress toward its volunteer goal, its coaches and its roster PDF. */
  import { onMount } from 'svelte';
  import { modalDialog } from '../../../lib/actions/modalDialog';
  import Icon from '../../../lib/components/Icon.svelte';
  import StaffingMeter from '../../../lib/components/StaffingMeter.svelte';
  import { eventNameFor, loadPublishedWebsiteMessages } from '../../../lib/websiteMessages';
  import { NICA_BENEFICIARIES } from '../../../lib/nicaBeneficiaries';
  import { generateNicaTeamVolunteerPdfBlob, nicaTeamPdfFilename } from '../../../lib/nicaExportPdf';
  import {
    formatNicaNumber,
    getMatchingAffiliationIds,
    NICA_BENEFICIARY_SPOT_GOAL,
    nicaRemainingLabel,
    remainingNicaSpots,
    volunteerSpotsForBeneficiary
  } from '../../../lib/nicaSpotMath';
  import { affiliations } from '../../../lib/stores/affiliations';
  import { auth } from '../../../lib/stores/auth';
  import { confirmAction, confirmDiscard, notify } from '../../../lib/stores/notifications';
  import { volunteers } from '../../../lib/stores/volunteers';
  import { supabase } from '../../../lib/supabaseClient';
  import { friendlyEmailDigestSettingsError } from '../../../lib/utils/emailDigestSettingsError';
  import { escapeHtml } from '../../../lib/utils/escapeHtml';
  import { formatEventDateInPacific, getTodayDateInPacific } from '../../../lib/utils/timeDisplay';
  import { downloadFile } from '../../../lib/volunteerExports';

  const UNIQUE_VIOLATION = '23505';

  let coaches = [];
  let coachesLoaded = false;
  let coachesError = '';

  let digestEnabled = true;
  /** The switch stays off limits until its saved value is known. */
  let digestReady = false;
  let digestSaving = false;
  let digestError = '';

  let exporting = false;

  /** The coach being edited, `{}` for a new one, or null when the dialog is closed. */
  let editingCoach = null;
  let form = {};
  let savedForm = '';
  let savingCoach = false;
  let formError = '';

  $: teams = NICA_BENEFICIARIES.map((beneficiary) => {
    const affiliationIds = getMatchingAffiliationIds(beneficiary, $affiliations);
    const spots = volunteerSpotsForBeneficiary(beneficiary, $affiliations, $volunteers);
    const remaining = remainingNicaSpots(spots);
    return {
      beneficiary,
      name: beneficiary.label,
      spots,
      coaches: coaches.filter((coach) => affiliationIds.has(coach.team_club_affiliation_id)),
      staffing: {
        total: NICA_BENEFICIARY_SPOT_GOAL,
        // Some roles are worth 2.5 spots. A block fills only once its whole spot is covered.
        filled: Math.floor(spots),
        full: remaining === 0,
        needsPeople: remaining > 0,
        label: remaining === 0 ? `Goal met · ${formatNicaNumber(spots)} spots` : `${formatNicaNumber(remaining)} to go`
      }
    };
  });
  $: nicaNames = new Set(NICA_BENEFICIARIES.flatMap(({ affiliationNames }) => affiliationNames));
  $: nicaAffiliations = $affiliations.filter(({ name }) => nicaNames.has(name)).toSorted((a, b) => a.name.localeCompare(b.name));

  onMount(() => {
    loadCoaches();
    loadDigestSetting();
  });

  async function loadCoaches() {
    coachesError = '';
    try {
      const { data, error } = await supabase
        .from('nica_coaches')
        .select('id, email, first_name, last_name, phone, team_club_affiliation_id, email_end_date, created_at')
        .order('last_name', { ascending: true })
        .order('first_name', { ascending: true });
      if (error) throw error;
      coaches = data || [];
      coachesLoaded = true;
    } catch (err) {
      coachesError = `Could not load the coaches: ${err.message}`;
    }
  }

  async function loadDigestSetting() {
    digestError = '';
    try {
      const { data, error } = await supabase
        .from('email_digest_settings')
        .select('nica_coach_daily_digest_enabled')
        .eq('id', 1)
        .maybeSingle();
      if (error) throw error;
      digestEnabled = data?.nica_coach_daily_digest_enabled !== false;
      digestReady = true;
    } catch (err) {
      digestError = friendlyEmailDigestSettingsError(err, 'Could not load the email setting');
    }
  }

  async function saveDigestSetting(event) {
    const next = event.currentTarget.checked;
    digestSaving = true;
    digestError = '';
    digestEnabled = next;
    try {
      const { error } = await supabase
        .from('email_digest_settings')
        .update({ nica_coach_daily_digest_enabled: next })
        .eq('id', 1);
      if (error) throw error;
    } catch (err) {
      digestEnabled = !next;
      digestError = friendlyEmailDigestSettingsError(err, 'Could not save');
    } finally {
      digestSaving = false;
    }
  }

  async function downloadPdfs(beneficiaries) {
    if (exporting) return;
    exporting = true;
    try {
      // The PDF title and file name carry the event year set on Website messages.
      const eventName = eventNameFor((await loadPublishedWebsiteMessages()).event_year);
      for (const [index, beneficiary] of beneficiaries.entries()) {
        // Browsers can drop downloads that start at the same moment.
        if (index > 0) await new Promise((resolve) => setTimeout(resolve, 450));
        const pdf = generateNicaTeamVolunteerPdfBlob(beneficiary, $affiliations, $volunteers, eventName);
        downloadFile(pdf, nicaTeamPdfFilename(beneficiary, eventName));
      }
    } catch (err) {
      console.error('NICA PDF export failed:', err);
      notify(`Could not create the PDF: ${err.message}`, { tone: 'error' });
    } finally {
      exporting = false;
    }
  }

  /** The summary as a table for email and documents, and as tab-separated text for spreadsheets. */
  async function copySummary() {
    const rows = [
      ['Beneficiary', 'Volunteer Spots', 'Remaining'],
      ...teams.map((team) => [team.name, formatNicaNumber(team.spots), nicaRemainingLabel(team.spots)])
    ];
    const text = rows.map((row) => row.join('\t')).join('\n');
    const cell = (tag, value) => `<${tag} style="border:1px solid #d0d7de;padding:8px 10px;text-align:left;">${escapeHtml(value)}</${tag}>`;
    const html = `<table style="border-collapse:collapse;font-family:Arial,sans-serif;font-size:14px;">${
      rows.map((row, index) => `<tr>${row.map((value) => cell(index === 0 ? 'th' : 'td', value)).join('')}</tr>`).join('')
    }</table>`;
    try {
      if (window.ClipboardItem && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({
          'text/plain': new Blob([text], { type: 'text/plain' }),
          'text/html': new Blob([html], { type: 'text/html' })
        })]);
      } else {
        await navigator.clipboard.writeText(text);
      }
      notify('Summary copied.');
    } catch (err) {
      console.error('Failed to copy the NICA summary:', err);
      notify('Could not copy the summary.', { tone: 'error' });
    }
  }

  function twoMonthsFromToday() {
    const date = new Date(`${getTodayDateInPacific()}T12:00:00Z`);
    date.setUTCMonth(date.getUTCMonth() + 2);
    return date.toISOString().slice(0, 10);
  }

  function openCoach(coach = {}) {
    editingCoach = coach;
    form = {
      first_name: coach.first_name || '',
      last_name: coach.last_name || '',
      email: coach.email || '',
      phone: coach.phone || '',
      team_club_affiliation_id: coach.team_club_affiliation_id || '',
      email_end_date: coach.email_end_date || twoMonthsFromToday()
    };
    savedForm = JSON.stringify(form);
    formError = '';
  }

  function closeCoach() {
    editingCoach = null;
  }

  async function dismissCoach() {
    if (savingCoach) return;
    if (JSON.stringify(form) === savedForm || await confirmDiscard()) closeCoach();
  }

  async function saveCoach() {
    const fields = {
      email: form.email.trim().toLowerCase(),
      first_name: form.first_name.trim(),
      last_name: form.last_name.trim(),
      phone: form.phone.trim() || null,
      team_club_affiliation_id: form.team_club_affiliation_id,
      email_end_date: form.email_end_date
    };
    if (!fields.first_name || !fields.last_name) {
      formError = 'First and last name are required.';
      return;
    }
    savingCoach = true;
    formError = '';
    try {
      const table = supabase.from('nica_coaches');
      const { error } = editingCoach.id
        ? await table.update(fields).eq('id', editingCoach.id)
        : await table.insert({ ...fields, created_by: $auth.user?.id || null });
      if (error?.code === UNIQUE_VIOLATION) throw new Error('A coach with this email is already on that team.');
      if (error) throw error;
      closeCoach();
      await loadCoaches();
    } catch (err) {
      formError = err.message || 'Could not save';
    } finally {
      savingCoach = false;
    }
  }

  async function removeCoach() {
    const confirmed = await confirmAction({
      title: `Remove ${editingCoach.first_name} ${editingCoach.last_name}?`,
      message: 'They will stop receiving NICA coach emails.',
      confirmLabel: 'Remove coach',
      destructive: true
    });
    if (!confirmed) return;
    savingCoach = true;
    formError = '';
    try {
      const { error } = await supabase.from('nica_coaches').delete().eq('id', editingCoach.id);
      if (error) throw error;
      closeCoach();
      await loadCoaches();
    } catch (err) {
      formError = err.message || 'Could not remove the coach';
    } finally {
      savingCoach = false;
    }
  }

  function describeEmails({ email_end_date: end }) {
    const date = formatEventDateInPacific(end, 'long').replace(/^\w+, /, '');
    return end < getTodayDateInPacific() ? `emails ended ${date}` : `emails until ${date}`;
  }
</script>

<div class="intro">
  <p>Each team’s goal is {NICA_BENEFICIARY_SPOT_GOAL} volunteer spots.</p>
  <button type="button" class="btn" on:click={copySummary}>Copy summary</button>
</div>

{#if coachesError}
  <div class="alert alert-error retry" role="alert">
    <span>{coachesError}</span>
    <button type="button" class="btn" on:click={loadCoaches}>Try again</button>
  </div>
{/if}

<ul class="panel" aria-label="NICA teams">
  {#each teams as team (team.name)}
    <li>
      <div class="team">
        <h2>{team.name}</h2>
        {#each team.coaches as coach (coach.id)}
          <p>
            Coach: <button type="button" class="coach" aria-label="Edit coach {coach.first_name} {coach.last_name}" on:click={() => openCoach(coach)}>{coach.first_name} {coach.last_name}</button>, {describeEmails(coach)}
          </p>
        {:else}
          {#if coachesLoaded}<p>No coach yet</p>{/if}
        {/each}
      </div>
      <div class="progress"><StaffingMeter staffing={team.staffing} /></div>
      <button type="button" class="btn" aria-label="Download PDF for {team.name}" disabled={exporting} on:click={() => downloadPdfs([team.beneficiary])}>Download PDF</button>
    </li>
  {/each}
</ul>

<div class="panel digest">
  <div>
    <h2 id="digest-title">Daily email to coaches</h2>
    <p id="digest-help">Sent at 8 a.m. Pacific with the team’s PDF and a short summary.</p>
    {#if digestError}<p class="digest-error" role="alert">{digestError}</p>{/if}
  </div>
  <label>
    <input
      type="checkbox"
      aria-labelledby="digest-title"
      aria-describedby="digest-help"
      checked={digestEnabled}
      disabled={!digestReady || digestSaving}
      on:change={saveDigestSetting}
    />
    {#if digestReady}{digestEnabled ? 'On' : 'Off'}{/if}
  </label>
</div>

<div class="actions">
  <button type="button" class="btn" on:click={() => openCoach()}><Icon name="plus" />Add coach</button>
  <button type="button" class="btn" disabled={exporting} on:click={() => downloadPdfs(NICA_BENEFICIARIES)}>{exporting ? 'Creating…' : 'Download all PDFs'}</button>
</div>

{#if editingCoach}
  <dialog class="coach-dialog" aria-labelledby="coach-title" use:modalDialog={{ onClose: closeCoach, onDismiss: dismissCoach }}>
    <h2 id="coach-title">{editingCoach.id ? 'Edit coach' : 'Add coach'}</h2>
    <form on:submit|preventDefault={saveCoach}>
      <div class="fields">
        <div class="field"><label for="coach-first">First name</label><input id="coach-first" bind:value={form.first_name} required disabled={savingCoach} /></div>
        <div class="field"><label for="coach-last">Last name</label><input id="coach-last" bind:value={form.last_name} required disabled={savingCoach} /></div>
        <div class="field"><label for="coach-email">Email</label><input id="coach-email" type="email" bind:value={form.email} required disabled={savingCoach} /></div>
        <div class="field"><label for="coach-phone">Phone (optional)</label><input id="coach-phone" type="tel" bind:value={form.phone} disabled={savingCoach} /></div>
        <div class="field">
          <label for="coach-team">Team</label>
          <select id="coach-team" bind:value={form.team_club_affiliation_id} required disabled={savingCoach}>
            <option value="">Choose a team</option>
            {#each nicaAffiliations as affiliation (affiliation.id)}<option value={affiliation.id}>{affiliation.name}</option>{/each}
          </select>
        </div>
        <div class="field"><label for="coach-end">Last day of daily emails</label><input id="coach-end" type="date" bind:value={form.email_end_date} required disabled={savingCoach} /></div>
      </div>
      {#if formError}<p class="alert alert-error" role="alert">{formError}</p>{/if}
      <div class="actions">
        <button type="submit" class="btn btn-primary" disabled={savingCoach}>{savingCoach ? 'Saving…' : editingCoach.id ? 'Save' : 'Add coach'}</button>
        <button type="button" class="btn" disabled={savingCoach} on:click={dismissCoach}>Cancel</button>
        {#if editingCoach.id}<button type="button" class="btn remove" disabled={savingCoach} on:click={removeCoach}>Remove coach</button>{/if}
      </div>
    </form>
  </dialog>
{/if}

<style>
  h2 { margin: 0; font-size: 1.125rem; font-weight: 600; line-height: 1.4; }
  p { margin: 0; }
  .intro { display: flex; align-items: center; justify-content: space-between; gap: 0.75rem; margin: 1.25rem 0 var(--spacing-sm); color: var(--text-secondary); font-size: 0.9375rem; }
  .retry { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0.75rem; margin-bottom: 0.75rem; }

  .panel { margin: 0; padding: 0; border: 1px solid var(--border-color); border-radius: var(--radius-lg); background: var(--bg-primary); list-style: none; }
  li { display: grid; grid-template-columns: minmax(0, 1fr) auto auto; gap: var(--spacing-xs) var(--spacing-lg); align-items: center; padding: 0.875rem 1.25rem; }
  li + li { border-top: 1px solid var(--border-color); }
  .team p, .digest p { color: var(--text-secondary); font-size: 0.9375rem; }
  .coach {
    min-height: 32px;
    padding: 0;
    border: 0;
    background: none;
    color: var(--primary-color);
    font-size: 0.9375rem;
    text-align: left;
    overflow-wrap: anywhere;
  }

  .digest { display: flex; align-items: center; justify-content: space-between; gap: var(--spacing-md); margin-top: var(--spacing-lg); padding: var(--spacing-md) 1.25rem; }
  .digest h2 { font-size: 1rem; }
  .digest .digest-error { color: var(--danger-text); }
  .digest label { display: flex; align-items: center; gap: 0.625rem; min-width: 4.5rem; min-height: 44px; }
  .digest input { width: 20px; height: 20px; margin: 0; accent-color: var(--primary-button-bg); }

  .coach-dialog { width: min(36rem, calc(100% - 2rem)); padding: var(--spacing-lg); border: 1px solid var(--border-color); border-radius: var(--radius-lg); background: var(--bg-primary); color: var(--text-primary); }
  .coach-dialog h2 { margin-bottom: var(--spacing-md); font-size: 1.375rem; }
  .remove { margin-left: auto; color: var(--danger-text); }

  @media (hover: hover) and (pointer: fine) {
    .coach:hover { text-decoration: underline; }
  }
  @media (max-width: 640px) {
    li { grid-template-columns: minmax(0, 1fr) auto; padding: var(--spacing-md); }
    .progress { grid-row: 2; grid-column: 1 / -1; }
    .digest { padding: var(--spacing-md); }
  }
</style>
