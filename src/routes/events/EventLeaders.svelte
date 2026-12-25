<script>
  import { createEventDispatcher } from 'svelte';
  import { supabase } from '../../lib/supabaseClient';
  import { formatRoleScheduleDate } from '../../lib/utils/timeDisplay';
  import { getEdgeInvokeErrorMessage } from '../../lib/edgeFunctionError';

  /** A club event's id, and its shifts and teams with their leaders, as loaded by the event page. Never Berkeley Omnium. */
  export let eventId;
  export let shifts = [];
  export let teams = [];

  const dispatch = createEventDispatcher();

  let target = '';
  let email = '';
  let sendInvite = true;
  let confirming = false;
  let saving = false;
  let removing = '';
  let message = '';
  let error = '';

  $: rows = [
    ...teams.map((team) => ({ key: `team:${team.id}`, kind: 'team', id: team.id, name: team.name, label: `${team.name} (team)`, leader: team.leader })),
    ...shifts.map((shift) => ({ key: `shift:${shift.id}`, kind: 'shift', id: shift.id, name: shift.name, label: `${shift.name} · ${formatRoleScheduleDate(shift)}`, leader: shift.leader })),
  ];
  $: chosen = rows.find((row) => row.key === target) ?? null;
  $: changed = !!chosen && email.trim().toLowerCase() !== (chosen.leader?.email ?? '').toLowerCase();

  const leaderName = (leader) => [leader?.first_name, leader?.last_name].filter(Boolean).join(' ') || leader?.email || '';

  function choose() {
    email = chosen?.leader?.email ?? '';
    confirming = false;
    message = '';
    error = '';
  }

  function start() {
    if (!changed || saving) return;
    message = '';
    error = '';
    confirming = true;
  }

  async function save(row, nextEmail, invite = false) {
    const { data, error: invokeError } = await supabase.functions.invoke('set-event-leader', {
      body: { eventId, kind: row.kind, id: row.id, email: nextEmail, invite: invite && !!nextEmail },
    });
    if (invokeError || !data?.success) {
      error = await getEdgeInvokeErrorMessage(data, invokeError, 'Could not save the leader. Try again.');
      return false;
    }
    message = data.leader ? `${leaderName(data.leader)} now leads ${row.name}.` : `${row.name} has no leader now.`;
    if (data.invited === true) message += ' An invitation email is on its way.';
    if (data.invited === false) message += ' The invitation email could not be sent, so let them know yourself.';
    dispatch('change');
    return true;
  }

  async function confirm() {
    if (saving || !chosen) return;
    saving = true;
    const saved = await save(chosen, email.trim(), sendInvite);
    saving = false;
    confirming = false;
    if (saved) {
      target = '';
      email = '';
      sendInvite = true;
    }
  }

  async function remove(row) {
    if (removing) return;
    removing = row.key;
    message = '';
    error = '';
    await save(row, '');
    removing = '';
  }
</script>

<section aria-labelledby="leaders-heading">
  <h2 id="leaders-heading">Leaders</h2>
  <p class="muted" id="leaders-hint">
    A leader sees the name, email, phone number and emergency contact of the volunteers confirmed on the team or shift they lead, and nothing else in the hub. You’ll see the leader’s name, email and phone number. If the email has no account yet, one is set up, and the person signs in to the hub with that email. With the invitation ticked, they get an email saying what they lead and where to see it.
  </p>

  {#if !rows.length}
    <p class="muted">Add a team or shift first.</p>
  {:else}
    {#if rows.some((row) => row.leader)}
      <ul class="rows">
        {#each rows.filter((row) => row.leader) as row (row.key)}
          <li>
            <div>
              <strong>{row.label}</strong>
              <span class="muted">{leaderName(row.leader)}{#if row.leader.email && leaderName(row.leader) !== row.leader.email}{' · '}{row.leader.email}{/if}</span>
            </div>
            <button type="button" class="btn-link danger" disabled={!!removing} on:click={() => remove(row)}>
              {removing === row.key ? 'Removing…' : 'Remove leader'}<span class="visually-hidden"> of {row.name}</span>
            </button>
          </li>
        {/each}
      </ul>
    {:else}
      <p class="muted">No leaders yet.</p>
    {/if}

    <form on:submit|preventDefault={start}>
      <fieldset disabled={saving}>
        <legend>Choose a leader</legend>
        <label for="leader-target">Team or shift</label>
        <select id="leader-target" bind:value={target} on:change={choose}>
          <option value="">Choose a team or shift</option>
          {#each rows as row (row.key)}
            <option value={row.key}>{row.label}</option>
          {/each}
        </select>
        <label for="leader-email">Leader’s email</label>
        <input id="leader-email" type="email" autocomplete="off" spellcheck="false" maxlength="254" aria-describedby="leaders-hint"
          bind:value={email} disabled={!chosen} on:input={() => (confirming = false)} />
        {#if chosen && email.trim()}
          <label class="check"><input type="checkbox" bind:checked={sendInvite} /> Email them an invitation</label>
        {/if}
        {#if confirming && chosen}
          <p id="leader-confirm">
            {email.trim()
              ? `${email.trim()} will lead ${chosen.name} and see its confirmed volunteers’ details, emergency contacts included.${sendInvite ? ' They’ll get an invitation email.' : ''}`
              : `${chosen.name} will have no leader.`}
          </p>
          <div class="actions">
            <button type="button" class="btn" aria-describedby="leader-confirm" on:click={confirm}>{saving ? 'Saving…' : 'Confirm leader'}</button>
            <button type="button" class="btn-link" on:click={() => (confirming = false)}>Keep editing</button>
          </div>
        {:else}
          <button class="btn" type="submit" disabled={!changed}>Save leader</button>
        {/if}
      </fieldset>
    </form>
  {/if}
  {#if message}<p class="success" role="status">{message}</p>{/if}
  {#if error}<p class="error" role="alert">{error}</p>{/if}
</section>

<style>
  .check {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    min-height: 44px;
  }

  .actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.75rem;
  }
</style>
