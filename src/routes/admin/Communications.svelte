<script>
  import { escapeHtml } from '../../lib/utils/escapeHtml';
  import { onMount, tick } from 'svelte';
  import { auth } from '../../lib/stores/auth';
  import { roles } from '../../lib/stores/roles';
  import { activeRosterYear, volunteers } from '../../lib/stores/volunteers';
  import { readVolunteerSeason } from '../../lib/volunteerSeason';
  import { hasConfirmedSignup, volunteersNeedingWaiver } from '../../lib/waiverReminders';
  import { waiver as waiverStore } from '../../lib/stores/waiver';
  import { supabase } from '../../lib/supabaseClient';
  import { eventNameFor, loadPublishedWebsiteMessages } from '../../lib/websiteMessages';
  import { confirmAction } from '../../lib/stores/notifications';
  import { fillFields, isPersonal, messageProblem, shiftValues } from '../../lib/mergeFields';
  import { push } from 'svelte-spa-router';
  import { friendlyEmailDigestSettingsError } from '../../lib/utils/emailDigestSettingsError';
  import { formatRoleScheduleDate, getRoleScheduleGroupKey } from '../../lib/utils/timeDisplay';

  let loading = true;
  let loadError = '';
  let error = '';
  let success = '';
  /** Automated email switches stored in email_digest_settings; a missing value means on. */
  let automatedEmail = { admin_daily_volunteer_summary_enabled: true, shift_reminders_enabled: true };
  let loadingAdminSummarySetting = true;
  let savingAutomatedEmail = '';
  let adminSummarySettingError = '';
  /** Populated when a batch has per-recipient failures (diagnostics only). */
  let sendFailureRows = [];

  let subject = '';
  let body = '';
  let recipientType = 'all';
  let selectedRoleId = '';
  let selectedDate = '';
  let selectedWaiverVolunteerId = '';
  let sending = false;
  let currentWaiverVersion = null;
  let bccAttempt;
  /** Who already got the personal message on screen, so sending it again reaches only the rest. */
  let personalAttempt = { draft: '', sent: new Set() };
  let resultEl;
  const SEND_DELAY_MS = 300;
  // Leave one address for the hub in the visible To field.
  const BCC_BATCH_SIZE = 49;

  // {event} becomes the event name with the year set on Website messages.
  const WAIVER_REMINDER_SUBJECT = 'Action required: Sign the volunteer waiver for the {event}';
  /** Placeholder replaced after HTML escape with <a href="...">link</a> (no giant URL in body). */
  const MAGIC_LINK_ANCHOR_TOKEN = '__COMM_MAGIC_LINK_ANCHOR__';
  const WAIVER_REMINDER_BODY = `Hi {volunteer_name},

You're signed up to volunteer at the {event} — thank you! We need you to sign our liability waiver before the event.

Click this {magic_link_word} to sign in (no password). We'll ask for your emergency contact if we don't have it yet, then take you to the waiver.

If you have any questions, reply to this email.

Thanks,
Berkeley Omnium Volunteer Team`;

  onMount(async () => {
    const a = await auth.ensureAdminRouteReady();
    if (!a.isAdmin) {
      push('/volunteer');
      return;
    }

    const queryIndex = window.location.hash.indexOf('?');
    const searchParams = new URLSearchParams(queryIndex === -1 ? '' : window.location.hash.slice(queryIndex + 1));
    if (searchParams.get('recipient') === 'waiver_unsigned') {
      recipientType = 'waiver_unsigned';
      selectedWaiverVolunteerId = searchParams.get('volunteer') ?? '';
    }

    try {
      await Promise.all([
        roles.fetchRoles(),
        volunteers.fetchVolunteers(),
        loadAdminDailySummarySetting()
      ]);
      const waiverSettings = await waiverStore.fetchCurrentWaiver();
      currentWaiverVersion = waiverSettings?.version ?? 1;
    } catch (err) {
      loadError = err.message;
    } finally {
      loading = false;
    }
  });

  async function loadAdminDailySummarySetting() {
    loadingAdminSummarySetting = true;
    adminSummarySettingError = '';
    try {
      const { data, error: qErr } = await supabase
        .from('email_digest_settings')
        .select('admin_daily_volunteer_summary_enabled, shift_reminders_enabled')
        .eq('id', 1)
        .maybeSingle();

      if (qErr) throw qErr;
      automatedEmail = {
        admin_daily_volunteer_summary_enabled: data?.admin_daily_volunteer_summary_enabled !== false,
        shift_reminders_enabled: data?.shift_reminders_enabled !== false
      };
    } catch (err) {
      console.error(err);
      adminSummarySettingError = friendlyEmailDigestSettingsError(
        err,
        'Could not load automated email settings'
      );
    } finally {
      loadingAdminSummarySetting = false;
    }
  }

  async function saveAutomatedEmailSetting(field, next) {
    savingAutomatedEmail = field;
    adminSummarySettingError = '';
    const prev = automatedEmail[field];
    automatedEmail = { ...automatedEmail, [field]: next };
    try {
      const { error: uErr } = await supabase
        .from('email_digest_settings')
        .update({ [field]: next })
        .eq('id', 1);

      if (uErr) throw uErr;
    } catch (err) {
      automatedEmail = { ...automatedEmail, [field]: prev };
      adminSummarySettingError = friendlyEmailDigestSettingsError(err, 'Could not save');
    } finally {
      savingAutomatedEmail = '';
    }
  }

  function insertMergeField(field) {
    if (sending) return;
    const textarea = document.getElementById('body');
    if (textarea instanceof HTMLTextAreaElement) {
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const text = body;
      body = text.substring(0, start) + `{${field}}` + text.substring(end);
      
      // Reset cursor position
      setTimeout(() => {
        textarea.selectionStart = textarea.selectionEnd = start + field.length + 2;
        textarea.focus();
      }, 0);
    }
  }

  function sleep(ms) {
    return new Promise((resolve) => setTimeout(resolve, ms));
  }

  function formatEmailBodyHtml(text) {
    return text
      .split('\n')
      .map((line) => {
        const escaped = escapeHtml(line || ' ');
        const linked = escaped.replace(
          /(https?:\/\/[^\s<]+)/g,
          '<a href="$1" target="_blank" rel="noopener noreferrer">$1</a>'
        );
        return `<p>${linked || ' '}</p>`;
      })
      .join('');
  }

  /**
   * On HTTP errors, @supabase/functions-js sets data=null and error=FunctionsHttpError;
   * the JSON body is only on error.context (Response). See FunctionsClient.js invoke().
   */
  async function parseFunctionsInvokeError(invokeError, data, fallback) {
    if (data && typeof data === 'object' && data.error != null && String(data.error).trim() !== '') {
      const d = data.details != null ? String(data.details) : '';
      let out = d ? `${String(data.error)} (${d})` : String(data.error);
      if (data.email != null && String(data.email).trim() !== '') {
        out += ` [Auth lookup used email: ${String(data.email).trim()}]`;
      }
      return out;
    }
    const res = invokeError?.context;
    if (res && typeof res.clone === 'function') {
      try {
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (ct.includes('application/json')) {
          const body = await res.clone().json();
          if (body?.error != null && String(body.error).trim() !== '') {
            const d = body.details != null ? String(body.details) : '';
            let out = d ? `${String(body.error)} (${d})` : String(body.error);
            if (body.email != null && String(body.email).trim() !== '') {
              out += ` [Auth lookup used email: ${String(body.email).trim()}]`;
            }
            return out;
          }
        }
        const text = await res.clone().text();
        if (text?.trim()) return text.trim().slice(0, 500);
      } catch {
        /* ignore */
      }
    }
    return invokeError?.message || fallback;
  }

  async function sendEmailWithRetry(payload, recipientEmail) {
    const MAX_ATTEMPTS = 4;
    const BASE_RETRY_DELAY_MS = 1500;

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      const { data, error: invokeError } = await supabase.functions.invoke('send-email', {
        body: payload
      });

      if (!invokeError && !data?.error) {
        return data;
      }

      const message = await parseFunctionsInvokeError(
        invokeError,
        data,
        'Failed to invoke send-email'
      );
      const retryable = invokeError?.context?.status === 429 ||
        message.toLowerCase().includes('429') || message.toLowerCase().includes('rate limit');

      if (!retryable || attempt === MAX_ATTEMPTS) {
        throw new Error(`${recipientEmail}: ${message}`);
      }

      await sleep(BASE_RETRY_DELAY_MS * attempt);
    }
  }

  function waiverMagicLinkRedirectUrl() {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}/?post_login=waiver`;
  }

  async function resolveMagicLinkForEmail(to) {
    const redirectTo = waiverMagicLinkRedirectUrl();
    if (!redirectTo) {
      throw new Error('Magic link redirect URL unavailable');
    }
    const { data, error: invokeError } = await supabase.functions.invoke('send-magic-link', {
      body: { to, redirectTo, sendEmail: false }
    });
    if (invokeError || (data && typeof data === 'object' && data.error)) {
      throw new Error(
        await parseFunctionsInvokeError(invokeError, data, 'Failed to generate magic link')
      );
    }
    if (!data?.action_link) {
      throw new Error('Magic link not returned');
    }
    return data.action_link;
  }

  async function fillWaiverReminderTemplate() {
    recipientType = 'waiver_unsigned';
    const eventName = eventNameFor((await loadPublishedWebsiteMessages()).event_year);
    subject = WAIVER_REMINDER_SUBJECT.replace('{event}', eventName);
    body = WAIVER_REMINDER_BODY.replace('{event}', eventName);
  }

  function copySendDiagnostics() {
    const payload = {
      sendFailureRows,
      hint:
        'Compare profile email to auth.users for the profile id. Supabase Dashboard → Authentication → Users, or SQL Editor. Edge Function logs: send-magic-link.'
    };
    void navigator.clipboard?.writeText(JSON.stringify(payload, null, 2));
  }

  function renderEmail(emailSubject, bodyHtml) {
    return `
      <h2>${escapeHtml(emailSubject)}</h2>
      ${bodyHtml}
      <hr style="margin: 2rem 0; border: none; border-top: 1px solid #dee2e6;">
      <p style="color: #6c757d; font-size: 0.9rem;">Sent via Berkeley Omnium Volunteer Hub</p>
    `;
  }

  async function sendBccMessages(recipientsToSend, subject, body) {
    const successes = [];
    const failureRecords = [];
    const addresses = recipientsToSend.map(({ email }) => email.trim().toLowerCase());
    const draft = JSON.stringify([subject, body, addresses]);
    if (bccAttempt?.draft !== draft) bccAttempt = { draft, id: crypto.randomUUID(), sent: new Set() };
    const html = renderEmail(subject, formatEmailBodyHtml(body));

    for (let start = 0; start < addresses.length; start += BCC_BATCH_SIZE) {
      const bcc = addresses.slice(start, start + BCC_BATCH_SIZE);
      if (bccAttempt.sent.has(start)) {
        successes.push(...bcc);
        continue;
      }
      try {
        await sendEmailWithRetry({
          bcc, subject, html,
          idempotencyKey: `communications/${bccAttempt.id}/${start / BCC_BATCH_SIZE}`,
        }, 'BCC message');
        bccAttempt.sent.add(start);
        successes.push(...bcc);
      } catch (sendError) {
        for (const { id, email } of recipientsToSend.slice(start, start + BCC_BATCH_SIZE)) {
          failureRecords.push({ profileId: id, profileEmail: email, step: 'send_email', detail: sendError.message });
        }
      }
      if (start + BCC_BATCH_SIZE < addresses.length) await sleep(SEND_DELAY_MS);
    }

    return { successes, failureRecords };
  }

  async function sendIndividualMessages(recipientsToSend, subject, body) {
    const successes = [];
    const failureRecords = [];
    const needsMagicLink = body.includes('{magic_link}') || body.includes('{magic_link_word}');

    for (let i = 0; i < recipientsToSend.length; i++) {
      const volunteer = recipientsToSend[i];
      const name = [volunteer.first_name, volunteer.last_name].filter(Boolean).join(' ').trim() || 'there';
      const values = { volunteer_name: name };
      let actionLinkForAnchor = null;

      if (needsMagicLink) {
        try {
          const actionLink = await resolveMagicLinkForEmail(volunteer.email);
          actionLinkForAnchor = actionLink;
          values.magic_link = actionLink;
          values.magic_link_word = MAGIC_LINK_ANCHOR_TOKEN;
        } catch (mlErr) {
          const row = {
            profileId: volunteer.id,
            profileEmail: volunteer.email,
            step: 'generate_magic_link',
            detail: mlErr?.message || String(mlErr)
          };
          failureRecords.push(row);
          console.error('[Communications] magic link generation failed', row);
          if (i < recipientsToSend.length - 1) await sleep(SEND_DELAY_MS);
          continue;
        }
      }

      try {
        let bodyHtml = formatEmailBodyHtml(fillFields(body, values));
        if (actionLinkForAnchor && bodyHtml.includes(MAGIC_LINK_ANCHOR_TOKEN)) {
          const href = escapeHtml(actionLinkForAnchor);
          bodyHtml = bodyHtml.split(MAGIC_LINK_ANCHOR_TOKEN).join(
            `<a href="${href}" target="_blank" rel="noopener noreferrer">link</a>`
          );
        }
        const personalSubject = fillFields(subject, values);
        await sendEmailWithRetry({ to: volunteer.email, subject: personalSubject, html: renderEmail(personalSubject, bodyHtml) }, volunteer.email);
        personalAttempt.sent.add(volunteer.id);
        successes.push(volunteer.email);
      } catch (sendError) {
        const row = {
          profileId: volunteer.id,
          profileEmail: volunteer.email,
          step: 'send_email',
          detail: sendError?.message || String(sendError)
        };
        failureRecords.push(row);
        console.error('[Communications] send-email failed', row);
      }

      if (i < recipientsToSend.length - 1) {
        await sleep(SEND_DELAY_MS);
      }
    }

    return { successes, failureRecords };
  }

  async function showResult() {
    await tick();
    resultEl?.scrollIntoView({ block: 'nearest' });
  }

  async function handleSend() {
    if (sending) return;
    await sendMessage();
    if (error || success) await showResult();
  }

  async function sendMessage() {
    error = '';
    success = '';
    sendFailureRows = [];

    if (!subject.trim() || !body.trim()) {
      error = 'Subject and body are required';
      return;
    }

    const problem = messageProblem(subject, body, selectedShift);
    if (problem) {
      error = problem;
      return;
    }

    const sendAsGroup = useBcc;
    const [subjectToSend, bodyToSend] = [filledSubject, filledBody];
    let recipientsToSend = deliveryRecipients;
    const recipientRosterYear = $activeRosterYear;
    if (recipientsToSend.length === 0) {
      error = 'No recipients selected.';
      return;
    }
    if (!sendAsGroup) {
      const draft = JSON.stringify([subjectToSend, bodyToSend]);
      if (personalAttempt.draft !== draft) personalAttempt = { draft, sent: new Set() };
      recipientsToSend = recipientsToSend.filter(({ id }) => !personalAttempt.sent.has(id));
      if (!recipientsToSend.length) {
        error = 'Everyone selected already got this message.';
        return;
      }
    }
    const alreadySent = deliveryRecipients.length - recipientsToSend.length;

    const people = `${recipientsToSend.length} ${recipientsToSend.length === 1 ? 'person' : 'people'}`;
    const confirmed = await confirmAction({
      title: `Send this email to ${people}?`,
      message: `Subject: “${subjectToSend.trim()}”. ${alreadySent ? `${alreadySent} already got it and won’t get it again. ` : ''}You can’t unsend it.`,
      confirmLabel: `Send to ${people}`,
      cancelLabel: 'Keep editing',
      destructive: false,
    });
    if (!confirmed) return;

    sending = true;

    try {
      const currentRosterYear = (await readVolunteerSeason())?.active_year ?? null;
      if (currentRosterYear !== recipientRosterYear) {
        error = 'The roster year changed. Reload Communications to review the current recipients.';
        return;
      }

      const {
        data: { session },
        error: sessionErr
      } = await supabase.auth.refreshSession();
      if (!session?.access_token) {
        throw new Error(sessionErr?.message || 'Your session expired. Sign in again, then retry.');
      }

      const { successes, failureRecords } = sendAsGroup
        ? await sendBccMessages(recipientsToSend, subjectToSend, bodyToSend)
        : await sendIndividualMessages(recipientsToSend, subjectToSend, bodyToSend);

      const total = recipientsToSend.length;
      const failCount = failureRecords.length;

      if (failCount > 0) {
        sendFailureRows = failureRecords;
        error = `Couldn’t send to ${failCount} of ${total} ${total === 1 ? 'recipient' : 'recipients'}. Send the same message again to reach only the ones who missed it.`;
        console.error('[Communications] batch summary', {
          failed: failCount,
          succeeded: successes.length,
          rows: failureRecords
        });
        return;
      }

      success = `Email sent to ${successes.length} recipient${successes.length === 1 ? '' : 's'}.`;
      sendFailureRows = [];
      bccAttempt = undefined;
      personalAttempt = { draft: '', sent: new Set() };

      subject = '';
      body = '';
      recipientType = 'all';
      selectedRoleId = '';
      selectedDate = '';
      selectedWaiverVolunteerId = '';
    } catch (err) {
      error = 'Failed to send email: ' + (err?.message || err);
    } finally {
      sending = false;
    }
  }

  $: volunteersWithConfirmedSignups = $volunteers.filter((volunteer) => hasConfirmedSignup(volunteer));
  $: unsignedVolunteers = currentWaiverVersion == null
    ? []
    : volunteersNeedingWaiver($volunteers, currentWaiverVersion);
  $: recipients = (() => {
    if (recipientType === 'all') {
      return $volunteers;
    }
    if (recipientType === 'waiver_unsigned') {
      return selectedWaiverVolunteerId
        ? unsignedVolunteers.filter((volunteer) => volunteer.id === selectedWaiverVolunteerId)
        : unsignedVolunteers;
    }
    if (recipientType === 'role' && selectedRoleId) {
      return volunteersWithConfirmedSignups.filter((volunteer) =>
        volunteer.signups.some((signup) => signup.role?.id === selectedRoleId)
      );
    }
    if (recipientType === 'date' && selectedDate) {
      const roleIds = new Set($roles.filter((role) => getRoleScheduleGroupKey(role) === selectedDate).map((role) => role.id));
      return volunteersWithConfirmedSignups.filter((volunteer) =>
        volunteer.signups.some((signup) => roleIds.has(signup.role?.id))
      );
    }
    return [];
  })();
  $: selectedShift = recipientType === 'role' ? $roles.find((role) => role.id === selectedRoleId) : undefined;
  $: filledSubject = fillFields(subject, shiftValues(selectedShift));
  $: filledBody = fillFields(body, shiftValues(selectedShift));
  $: useBcc = recipients.length > 1 && !isPersonal(`${body}\n${subject}`);
  $: deliveryRecipients = useBcc
    ? [...new Map(recipients.map((recipient) => [recipient.email.trim().toLowerCase(), recipient])).values()]
    : recipients;
  $: recipientCount = deliveryRecipients.length;
  $: scheduleKeys = [...new Set($roles.map(getRoleScheduleGroupKey))].sort((a, b) => {
    if (a === 'flexible') return 1;
    if (b === 'flexible') return -1;
    return a.localeCompare(b);
  });

  function labelScheduleKey(key) {
    const sample = $roles.find((r) => getRoleScheduleGroupKey(r) === key);
    return sample ? formatRoleScheduleDate(sample, 'long') : key;
  }
</script>

<div class="communications-page">
  <div class="header">
    <h1>Communications</h1>
    <p>Send emails to volunteers or <a class="website-messages-link" href="#/admin/communications/website-messages">edit website messages</a>.</p>
  </div>

  {#if loadError}
    <div class="alert alert-error" role="alert">{loadError}</div>
  {/if}

  {#if adminSummarySettingError}
    <div class="alert alert-error">{adminSummarySettingError}</div>
  {/if}

  {#if loading}
    <div class="loading">Loading...</div>
  {:else}
    <div class="automated-email-card" class:automated-email-card--muted={loadingAdminSummarySetting}>
      <label class="automated-email-label" for="comm-admin-daily-summary">
        <input
          id="comm-admin-daily-summary"
          type="checkbox"
          checked={automatedEmail.admin_daily_volunteer_summary_enabled}
          disabled={loadingAdminSummarySetting || Boolean(savingAutomatedEmail)}
          on:change={(e) =>
            saveAutomatedEmailSetting('admin_daily_volunteer_summary_enabled', /** @type {HTMLInputElement} */ (e.currentTarget).checked)}
        />
        <span class="automated-email-text">
          <span class="automated-email-title">Daily volunteer summary email (admins)</span>
          <span class="automated-email-help">
            The 8:00 a.m. PT email with yesterday’s signups and open critical shifts (and Slack, if configured). Turn off
            to stop those sends; the job still runs but skips email and Slack.
          </span>
        </span>
      </label>
      <label class="automated-email-label" for="comm-shift-reminders">
        <input
          id="comm-shift-reminders"
          type="checkbox"
          checked={automatedEmail.shift_reminders_enabled}
          disabled={loadingAdminSummarySetting || Boolean(savingAutomatedEmail)}
          on:change={(e) =>
            saveAutomatedEmailSetting('shift_reminders_enabled', /** @type {HTMLInputElement} */ (e.currentTarget).checked)}
        />
        <span class="automated-email-text">
          <span class="automated-email-title">Shift reminder emails (volunteers)</span>
          <span class="automated-email-help">
            Emails each volunteer 7 days and 1 day before a dated shift, from 9:00 a.m. PT, with the time, location, and
            leader contact. Flexible and month-only shifts get no reminder. Turn off to stop reminders.
          </span>
        </span>
      </label>
      <span class="automated-email-saving" aria-live="polite">{savingAutomatedEmail ? 'Saving…' : ''}</span>
    </div>

    <div class="email-composer">
      <div class="form-section">
        <h2>Recipients</h2>
        
        <div class="form-group">
          <label>
            <input
              type="radio"
              bind:group={recipientType}
              value="all"
            />
            All Volunteers ({$volunteers.length})
          </label>
        </div>

        <div class="form-group">
          <label>
            <input
              type="radio"
              bind:group={recipientType}
              value="role"
            />
            Volunteers for specific shift
          </label>
          
          {#if recipientType === 'role'}
            <select bind:value={selectedRoleId} class="select-input">
              <option value="">Select a shift...</option>
              {#each $roles as role}
                <option value={role.id}>
                  {role.name} - {formatRoleScheduleDate(role, 'short')} ({role.positions_filled} {role.positions_filled === 1 ? 'volunteer' : 'volunteers'})
                </option>
              {/each}
            </select>
          {/if}
        </div>

        <div class="form-group">
          <label>
            <input
              type="radio"
              bind:group={recipientType}
              value="date"
            />
            Volunteers for schedule (date, month, or flexible)
          </label>
          
          {#if recipientType === 'date'}
            <select bind:value={selectedDate} class="select-input">
              <option value="">Select a schedule...</option>
              {#each scheduleKeys as sk}
                <option value={sk}>{labelScheduleKey(sk)}</option>
              {/each}
            </select>
          {/if}
        </div>

        <div class="form-group">
          <label>
            <input
              type="radio"
              bind:group={recipientType}
              value="waiver_unsigned"
            />
            Volunteers with confirmed signups who haven't signed the current waiver ({unsignedVolunteers.length})
          </label>
          {#if recipientType === 'waiver_unsigned'}
            {#if unsignedVolunteers.length > 0}
              <div class="waiver-recipient-options">
                <label for="waiver-recipient">Waiver reminder recipients</label>
                <select id="waiver-recipient" class="select-input" bind:value={selectedWaiverVolunteerId} disabled={sending}>
                  <option value="">Everyone who needs a reminder ({unsignedVolunteers.length})</option>
                  {#each unsignedVolunteers as volunteer (volunteer.id)}
                    <option value={volunteer.id}>
                      {volunteer.first_name ?? ''} {volunteer.last_name ?? ''} ({volunteer.email})
                    </option>
                  {/each}
                </select>
                <button type="button" class="btn btn-secondary btn-template" on:click={fillWaiverReminderTemplate} disabled={sending}>
                  Use waiver reminder template
                </button>
              </div>
            {:else}
              <p class="waiver-empty">No volunteers with confirmed signups need a waiver reminder.</p>
            {/if}
          {/if}
        </div>

        <div class="recipient-count" aria-live="polite">
          Will send to <strong>{recipientCount}</strong> {recipientCount === 1 ? 'recipient' : 'recipients'}
        </div>
      </div>

      <div class="form-section">
        <h2>Message</h2>

        <div class="merge-fields">
          <span class="merge-label">Insert:</span>
          <button type="button" class="btn-merge" on:click={() => insertMergeField('volunteer_name')}>
            Name
          </button>
          <button type="button" class="btn-merge" disabled={!selectedShift} on:click={() => insertMergeField('role_name')}>
            Shift
          </button>
          <button type="button" class="btn-merge" disabled={!selectedShift} on:click={() => insertMergeField('date')}>
            Date
          </button>
          <button type="button" class="btn-merge" disabled={!selectedShift} on:click={() => insertMergeField('time')}>
            Time
          </button>
          <button type="button" class="btn-merge" disabled={!selectedShift} on:click={() => insertMergeField('location')}>
            Location
          </button>
          <button type="button" class="btn-merge" on:click={() => insertMergeField('magic_link')}>
            Sign-in URL
          </button>
          <button type="button" class="btn-merge" on:click={() => insertMergeField('magic_link_word')}>
            Sign-in “link”
          </button>
          {#if !selectedShift}<p class="merge-hint">To insert the shift, date, time or location, choose “Volunteers for specific shift” above.</p>{/if}
        </div>

        <div class="form-group">
          <label for="subject">Subject</label>
          <input
            type="text"
            id="subject"
            bind:value={subject}
            placeholder="Email subject..."
            disabled={sending}
          />
        </div>

        <div class="form-group">
          <label for="body">Message</label>
          <textarea
            id="body"
            bind:value={body}
            rows="12"
            placeholder={'Hi {volunteer_name},\n\nThank you for signing up to volunteer...\n\nBest regards,\nThe Team'}
            disabled={sending}
          ></textarea>
        </div>

        {#if recipientCount > 1}
          <p class="delivery-note">
            {useBcc ? 'Recipients are blind-copied.' : 'Everyone gets their own email, because it has a name or sign-in link in it.'}
          </p>
        {/if}

        <div class="form-actions">
          <button
            type="button"
            class="btn btn-primary"
            on:click={handleSend}
            disabled={sending || recipientCount === 0}
          >
            {sending ? 'Sending...' : `Send Email to ${recipientCount} ${recipientCount === 1 ? 'Recipient' : 'Recipients'}`}
          </button>
        </div>

        <div class="send-result" bind:this={resultEl}>
          {#if error}
            <div class="alert alert-error" role="alert">{error}</div>
          {/if}

          {#if sendFailureRows.length > 0}
            <div class="send-diagnostics" role="region" aria-label="Send failure diagnostics">
              <h2 class="diagnostics-title">Failure details (for debugging)</h2>
              <p class="diagnostics-intro">
                Each row is one recipient. Compare <strong>profile email</strong> to <strong>Authentication → Users</strong> for the same person. The edge function logs the same request under
                <code>send-magic-link</code>.
              </p>
              <ul class="diagnostics-list">
                {#each sendFailureRows as row}
                  <li>
                    <span class="diag-step">{row.step}</span>
                    <br />
                    <strong>Profile email:</strong> <code>{row.profileEmail}</code>
                    <br />
                    <strong>Profile id:</strong> <code>{row.profileId}</code>
                    <br />
                    <span class="diag-detail">{row.detail}</span>
                  </li>
                {/each}
              </ul>
              <div class="diagnostics-actions">
                <button type="button" class="btn btn-secondary btn-sm" on:click={copySendDiagnostics}>
                  Copy diagnostics (JSON)
                </button>
              </div>
            </div>
          {/if}

          {#if success}
            <div class="alert alert-success" role="status">{success}</div>
          {/if}
        </div>
      </div>
    </div>

    <div class="help-section">
      <h2>💡 Tips</h2>
      <ul>
        <li>Use merge fields like <code>{'{volunteer_name}'}</code> to personalize emails</li>
        <li>
          <code>{'{magic_link_word}'}</code> inserts the word <strong>link</strong> as a clickable sign-in URL (recommended). <code>{'{magic_link}'}</code> inserts the raw URL. After sign-in: emergency contact if missing, otherwise the waiver page. Add the redirect URL to Supabase Auth → URL Configuration → Redirect URLs:
          <code>?post_login=waiver</code> on your site origin (e.g. <code>https://volunteer.berkeleyomnium.com/?post_login=waiver</code>).
        </li>
        <li><strong>Waiver reminders</strong> Choose the unsigned waiver group, select everyone or one volunteer, then load the reminder template to include a link to the waiver.</li>
        <li>Send test emails to yourself first by selecting a specific shift or date with few recipients</li>
        <li>Shift reminders go out automatically 7 days and 1 day before each dated shift; turn them off above if you send your own</li>
        <li>Keep subject lines clear and concise</li>
      </ul>
    </div>

  {/if}
</div>

<style>
  .website-messages-link {
    text-decoration: underline;
  }

  .communications-page {
    max-width: 1000px;
    margin: 0 auto;
  }

  .header {
    margin-bottom: 2rem;
  }

  .header h1 {
    margin: 0 0 0.5rem 0;
    color: var(--text-primary);
  }

  .header p {
    color: var(--text-secondary);
    margin: 0;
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

  .send-diagnostics {
    background: var(--warning-surface);
    border: 1px solid var(--warning-border);
    border-radius: 8px;
    padding: 1rem 1.25rem;
    margin-bottom: 1.5rem;
    font-size: 0.95rem;
  }

  .diagnostics-title {
    margin: 0 0 0.5rem 0;
    font-size: 1rem;
    color: var(--warning-text);
  }

  .diagnostics-intro {
    margin: 0 0 0.75rem 0;
    color: var(--text-muted);
    line-height: 1.45;
  }

  .diagnostics-list {
    margin: 0 0 1rem 1rem;
    padding: 0;
    line-height: 1.5;
  }

  .diagnostics-list li {
    margin-bottom: 0.85rem;
  }

  .diag-step {
    display: inline-block;
    font-size: 0.75rem;
    text-transform: uppercase;
    letter-spacing: 0.03em;
    color: var(--text-secondary);
    margin-bottom: 0.25rem;
  }

  .diag-detail {
    display: inline-block;
    margin-top: 0.35rem;
    color: var(--text-primary);
    white-space: pre-wrap;
    word-break: break-word;
  }

  .diagnostics-actions {
    margin-top: 0.5rem;
  }

  .btn-sm {
    font-size: 0.875rem;
    padding: 0.35rem 0.75rem;
  }

  .loading {
    text-align: center;
    padding: 3rem;
    color: var(--text-secondary);
  }

  .automated-email-card {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: 0.75rem;
    padding: 1rem 1.15rem;
    margin-bottom: 1.5rem;
    background: var(--bg-secondary);
    border: 1px solid var(--border-color);
    border-radius: 10px;
  }

  .automated-email-card--muted {
    opacity: 0.8;
  }

  .automated-email-label {
    display: flex;
    align-items: flex-start;
    gap: 0.65rem;
    margin: 0;
    cursor: pointer;
    flex: 1;
    min-width: 0;
  }

  .automated-email-label input {
    margin-top: 0.2rem;
    flex-shrink: 0;
    width: 1.1rem;
    height: 1.1rem;
    cursor: pointer;
  }

  .automated-email-label input:disabled {
    cursor: not-allowed;
  }

  .automated-email-text {
    display: flex;
    flex-direction: column;
    gap: 0.35rem;
  }

  .automated-email-title {
    font-weight: 600;
    color: var(--text-primary);
    font-size: 0.98rem;
  }

  .automated-email-help {
    font-size: 0.88rem;
    color: var(--text-muted);
    line-height: 1.45;
  }

  .automated-email-saving {
    font-size: 0.85rem;
    color: var(--text-secondary);
    flex-shrink: 0;
  }

  .email-composer {
    background: var(--bg-primary);
    border-radius: 12px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
    padding: 2rem;
    margin-bottom: 2rem;
  }

  .form-section {
    margin-bottom: 2rem;
    padding-bottom: 2rem;
    border-bottom: 1px solid var(--border-color);
  }

  .form-section:last-child {
    border-bottom: none;
    margin-bottom: 0;
    padding-bottom: 0;
  }

  .form-section h2 {
    margin: 0 0 1rem 0;
    color: var(--text-primary);
  }

  .form-group {
    margin-bottom: 1rem;
  }

  .form-group label {
    display: block;
    margin-bottom: 0.5rem;
    font-weight: 500;
  }

  .form-group input[type="radio"] {
    margin-right: 0.5rem;
  }

  .select-input {
    width: 100%;
    padding: 0.75rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    font-size: 1rem;
    margin-top: 0.5rem;
  }

  .recipient-count {
    margin-top: 1rem;
    padding: 1rem;
    background: var(--info-surface);
    border-radius: 6px;
    color: var(--info-text);
  }

  .waiver-recipient-options,
  .waiver-empty {
    margin-top: 0.75rem;
  }

  .merge-fields {
    display: flex;
    gap: 0.5rem;
    align-items: center;
    flex-wrap: wrap;
    margin-bottom: 1rem;
    padding: 1rem;
    background: var(--bg-secondary);
    border-radius: 6px;
  }

  .merge-hint {
    flex-basis: 100%;
    margin: 0;
    font-size: 0.875rem;
    color: var(--text-secondary);
  }

  .btn-merge:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  .send-result {
    margin-top: 1rem;
  }

  .merge-label {
    font-weight: 600;
    color: var(--text-muted);
  }

  .btn-merge {
    padding: 0.25rem 0.75rem;
    background: var(--bg-primary);
    border: 1px solid var(--input-border);
    border-radius: 4px;
    font-size: 0.875rem;
    cursor: pointer;
    transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease, box-shadow 150ms ease, transform 160ms var(--ease-out);
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-merge:hover:not(:disabled) {
      background: var(--primary-button-bg);
      color: white;
      border-color: var(--primary-color);
    }
  }

  input[type="text"],
  textarea {
    width: 100%;
    padding: 0.75rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    font-size: 1rem;
    font-family: inherit;
  }

  input:focus,
  textarea:focus {
    outline: none;
    border-color: var(--primary-color);
    box-shadow: 0 0 0 3px rgba(0, 123, 255, 0.1);
  }

  .delivery-note {
    margin: 0.75rem 0 0;
    color: var(--text-secondary);
    font-size: 0.875rem;
  }

  .form-actions {
    margin-top: 1.5rem;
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
    background: #6c757d;
    color: white;
    margin-top: 0.5rem;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-secondary:hover {
      background: #5a6268;
    }
  }

  .btn-template {
    font-size: 0.9rem;
  }

  .help-section {
    background: var(--warning-surface);
    border: 1px solid var(--warning-border);
    border-radius: 8px;
    padding: 1.5rem;
    margin-bottom: 2rem;
  }

  .help-section h2 {
    margin: 0 0 1rem 0;
    color: var(--warning-text);
  }

  .help-section ul {
    margin: 0;
    padding-left: 1.5rem;
    color: var(--warning-text);
  }

  .help-section li {
    margin-bottom: 0.5rem;
  }

  .help-section code {
    background: var(--bg-primary);
    padding: 0.125rem 0.375rem;
    border-radius: 3px;
    font-size: 0.9em;
    overflow-wrap: anywhere;
  }
</style>

