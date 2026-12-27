<script>
  import Icon from '../../lib/components/Icon.svelte';
  import MeetingPointsEditor from '../../lib/components/MeetingPointsEditor.svelte';
  import ShiftRoster from '../../lib/components/ShiftRoster.svelte';
  import StaffingMeter from '../../lib/components/StaffingMeter.svelte';
  import TeamRolesDialog from '../admin/roles/TeamRolesDialog.svelte';
  import { BERKELEY_OMNIUM_EVENT_ID } from '../../lib/events';
  import { describeStaffing } from '../../lib/utils/staffing';
  import { activeShiftQuery, readVolunteerSeason } from '../../lib/volunteerSeason';
  import { onMount, onDestroy, tick } from 'svelte';
  import { auth } from '../../lib/stores/auth';
  import { assignVolunteerAsLeader } from '../../lib/organizerVolunteerSignup';
  import { affiliations } from '../../lib/stores/affiliations';
  import { supabase } from '../../lib/supabaseClient';
  import { push } from 'svelte-spa-router';
  import {
    formatRoleScheduleDate,
    formatTimeRange,
    getRoleScheduleGroupKey,
    getRoleScheduleSortTime,
    hasShiftEnded,
    isFlexibleTime,
    isRoleScheduleInPast
  } from '../../lib/utils/timeDisplay';

  let loading = true;
  let error = '';
  let myRoles = [];
  let sortedRoles = [];
  let roleSeasonYear = null;
  /** The Berkeley Omnium teams this person leads. Owners choose the roles on a club event's teams. */
  let myTeams = [];
  let managedTeam = null;
  /** Roles this person can add to their team, or null while they load. */
  let availableRoles = null;
  let availableRolesError = '';
let volunteerForms = {};
let addStates = {};
let volunteerSuggestions = {};
let suggestionLoading = {};
const suggestionTimers = {};
let shareMessages = {};
const shareTimers = {};
  let showEmailForm = false;
  let emailSubject = '';
  let emailBody = '';
  let sendingEmail = false;
  let emailSuccess = '';

  const shiftFilters = [
    { id: 'all', label: 'All shifts', empty: '' },
    { id: 'needs-people', label: 'Needs people', empty: 'No shifts need people right now.' },
    { id: 'full', label: 'Full', empty: 'No shifts are full yet.' }
  ];
  let shiftFilter = 'all';
  /** Shift ids that are open. Null until the first shifts load and the default is chosen. */
  let openShifts = null;
  let addFormRoleId = null;

  function waitForAuthReady() {
    return new Promise(resolve => {
      let unsubscribe = () => {};
      unsubscribe = auth.subscribe(value => {
        if (!value.loading) {
          unsubscribe();
          resolve(value);
        }
      });
    });
  }

  let popstateUnsubscribe = null;
  let refreshing = false;

  onMount(async () => {
    const authState = await waitForAuthReady();

    const canLead = authState.isAdmin || authState.profile?.role === 'volunteer_leader';
    if (!authState.user || !canLead) {
      push('/volunteer');
      return;
    }

    if (!authState.profile?.emergency_contact_name) {
      push('/onboarding');
      return;
    }

    affiliations.fetchAffiliations().catch(() => {});
    await loadRolesWithRetry();

    const handleNavigation = () => {
      loadRolesWithRetry();
    };

    window.addEventListener('hashchange', handleNavigation);
    window.addEventListener('popstate', handleNavigation);

    popstateUnsubscribe = () => {
      window.removeEventListener('hashchange', handleNavigation);
      window.removeEventListener('popstate', handleNavigation);
    };
  });

  async function loadRolesWithRetry(retries = 1) {
    if (myRoles.length === 0) {
      loading = true;
    } else {
      refreshing = true;
    }
    error = '';

    try {
      await fetchMyRoles();
    } catch (err) {
      console.error('Failed to load leader dashboard roles:', err);
      error = err.message || 'Unable to load your assignments.';

      if (retries > 0) {
        await new Promise(resolve => setTimeout(resolve, 500));
        return loadRolesWithRetry(retries - 1);
      }
    } finally {
      loading = false;
      refreshing = false;
    }
  }

  async function fetchMyRoles() {
    const selectFields = `
        *,
        domain:volunteer_leader_domains!domain_id(
          id,
          name,
          description,
          leader_id,
          leader:profiles!leader_id(first_name, last_name, email, phone)
        ),
        signups:signups!role_id(
          id,
          volunteer:profiles!volunteer_id(
            id,
            first_name,
            last_name,
            email,
            phone
          ),
          phone,
          status,
          signed_up_at
        )
      `;

    const activeYear = (await readVolunteerSeason())?.active_year ?? null;
    const roleQuery = () => activeShiftQuery(supabase.from('volunteer_roles').select(selectFields), activeYear);

    const { data: leaderDomains, error: domainsError } = await supabase
      .from('volunteer_leader_domains')
      .select('id, name, description, leader_id, event_id')
      .eq('leader_id', $auth.user.id)
      .order('name', { ascending: true });

    if (domainsError) throw domainsError;

    const domainIds = (leaderDomains || []).map(domain => domain.id);

    const { data: directRoles, error: directError } = await roleQuery()
      .eq('leader_id', $auth.user.id)
      .order('event_date', { ascending: true })
      .order('start_time', { ascending: true });

    if (directError) throw directError;

    let domainRoles = [];

    if (domainIds.length > 0) {
      const { data: domainRoleData, error: domainRolesError } = await roleQuery()
        .in('domain_id', domainIds)
        .order('event_date', { ascending: true })
        .order('start_time', { ascending: true });

      if (domainRolesError) throw domainRolesError;
      domainRoles = domainRoleData || [];
    }

    const combinedRoles = [...(directRoles || [])];
    domainRoles.forEach(role => {
      if (!combinedRoles.find(existing => existing.id === role.id)) {
        combinedRoles.push(role);
      }
    });

    myTeams = (leaderDomains || []).filter((team) => team.event_id === BERKELEY_OMNIUM_EVENT_ID);
    roleSeasonYear = activeYear;
    myRoles = combinedRoles.map(role => {
      const confirmedSignups = role.signups?.filter(s => s.status === 'confirmed') || [];
      return {
        ...role,
        confirmedSignups,
        positions_filled: confirmedSignups.length || 0
      };
    });

    sortedRoles = myRoles.toSorted(compareRoles);
    initializeRoleForms(myRoles);
    if (openShifts === null && sortedRoles.length > 0) {
      const nextShift = findNextShift(sortedRoles);
      openShifts = new Set(nextShift ? [nextShift.id] : []);
    }
  }

  /** This season's roles that have no team and no other leader. */
  async function fetchAvailableRoles() {
    const { data, error: rolesError } = await activeShiftQuery(
      supabase.from('volunteer_roles').select('id, name, event_date, completion_month, start_time, end_time'),
      roleSeasonYear
    )
      .eq('event_id', BERKELEY_OMNIUM_EVENT_ID)
      .is('domain_id', null)
      .or(`leader_id.is.null,leader_id.eq.${$auth.user.id}`);
    if (rolesError) throw rolesError;
    availableRoles = data.toSorted(compareRoles);
  }

  async function openTeamRoles(team) {
    managedTeam = team;
    availableRoles = null;
    availableRolesError = '';
    try {
      await fetchAvailableRoles();
    } catch (err) {
      console.error('Failed to load roles without a team:', err);
      availableRolesError = 'We couldn’t load these shifts. Close this window and try again.';
    }
  }

  async function setTeamRole(role, onTeam) {
    const { error: moveError } = await supabase.rpc('set_my_team_role', {
      p_role_id: role.id, p_team_id: managedTeam.id, p_on_team: onTeam
    });
    // The database still calls a shift a role.
    if (moveError) throw new Error(moveError.message.replace('This role is', 'This shift is'));
    try {
      await Promise.all([fetchMyRoles(), fetchAvailableRoles()]);
    } catch (err) {
      console.error('Failed to refresh roles after a move:', err);
      throw new Error('The change was saved, but the lists did not refresh. Reload the page.');
    }
  }

  /** The dated shift in progress or starting next, or else the first job that isn't over. */
  function findNextShift(shifts) {
    const remaining = shifts.filter((role) => !hasShiftEnded(role));
    return remaining.find((role) => role.event_date) ?? remaining[0];
  }

  function toggleShift(roleId) {
    const next = new Set(openShifts);
    if (!next.delete(roleId)) next.add(roleId);
    openShifts = next;
  }

  async function openAddForm(roleId) {
    addFormRoleId = roleId;
    await tick();
    document.getElementById(`add-first-name-${roleId}`)?.focus();
  }

  async function closeAddForm(roleId) {
    addFormRoleId = null;
    addStates = { ...addStates, [roleId]: { ...addStates[roleId], error: '' } };
    await tick();
    document.getElementById(`add-volunteer-${roleId}`)?.focus();
  }

  function matchesFilter(role, filter) {
    const staffing = describeStaffing(role);
    if (filter === 'needs-people') return staffing.needsPeople;
    if (filter === 'full') return staffing.full;
    return true;
  }

  /** Shifts by day, with days that are over at the end so the next one stays on top. */
  function groupByDay(shifts) {
    const days = new Map();
    for (const role of shifts) {
      const key = getRoleScheduleGroupKey(role);
      if (!days.has(key)) {
        const date = formatRoleScheduleDate(role, 'long');
        days.set(key, { key, label: date === 'Flexible' ? 'Flexible date' : date, past: isRoleScheduleInPast(role), roles: [] });
      }
      days.get(key).roles.push(role);
    }
    const all = [...days.values()];
    return [...all.filter((day) => !day.past), ...all.filter((day) => day.past)];
  }

  // A shift stays listed while its add form or its result message is showing, even if it
  // no longer matches the filter (adding the last volunteer makes it full).
  $: shownRoles = sortedRoles.filter((role) =>
    matchesFilter(role, shiftFilter) || role.id === addFormRoleId || addStates[role.id]?.success || addStates[role.id]?.error);
  $: shiftDays = groupByDay(shownRoles);

  function formatShift(role) {
    const datePart = formatRoleScheduleDate(role, 'short');
    const timePart = formatTimeRange(role);
    return [datePart, timePart].filter(Boolean).join(' • ') || '—';
  }

  function compareRoles(a, b) {
    const ta = getRoleScheduleSortTime(a);
    const tb = getRoleScheduleSortTime(b);
    if (ta !== tb) {
      return ta - tb;
    }

    if (isFlexibleTime(a) && !isFlexibleTime(b)) return 1;
    if (!isFlexibleTime(a) && isFlexibleTime(b)) return -1;
    const timeA = a.start_time || '';
    const timeB = b.start_time || '';
    if (timeA !== timeB) {
      return timeA.localeCompare(timeB);
    }

    return a.name.localeCompare(b.name);
  }

  function initializeRoleForms(roles) {
    const forms = {};
    const states = {};
    const suggestions = {};
    const loadingMap = {};

    roles.forEach(role => {
      forms[role.id] = volunteerForms[role.id] || {
        first_name: '',
        last_name: '',
        email: '',
        phone: '',
        team_club_affiliation_id: ''
      };

      states[role.id] = addStates[role.id] || {
        loading: false,
        error: '',
        success: ''
      };

      suggestions[role.id] = volunteerSuggestions[role.id] || [];
      loadingMap[role.id] = suggestionLoading[role.id] || false;
    });

    volunteerForms = forms;
    addStates = states;
    volunteerSuggestions = suggestions;
    suggestionLoading = loadingMap;
  }

  function updateVolunteerForm(roleId, field, value) {
    const current = volunteerForms[roleId] || {
      first_name: '',
      last_name: '',
      email: '',
      phone: '',
      team_club_affiliation_id: ''
    };

    volunteerForms = {
      ...volunteerForms,
      [roleId]: {
        ...current,
        [field]: value
      }
    };

    if (addStates[roleId]?.error) {
      addStates = {
        ...addStates,
        [roleId]: {
          ...addStates[roleId],
          error: ''
        }
      };
    }

    scheduleSuggestionFetch(roleId);
  }

  function scheduleSuggestionFetch(roleId) {
    const form = volunteerForms[roleId];
    if (!form) return;

    const emailQuery = (form.email || '').trim();
    const nameQuery = `${form.first_name || ''} ${form.last_name || ''}`.trim();

    if (!emailQuery && nameQuery.length < 2) {
      volunteerSuggestions = { ...volunteerSuggestions, [roleId]: [] };
      suggestionLoading = { ...suggestionLoading, [roleId]: false };
      if (suggestionTimers[roleId]) {
        clearTimeout(suggestionTimers[roleId]);
        delete suggestionTimers[roleId];
      }
      return;
    }

    suggestionLoading = { ...suggestionLoading, [roleId]: true };

    if (suggestionTimers[roleId]) {
      clearTimeout(suggestionTimers[roleId]);
    }

    suggestionTimers[roleId] = setTimeout(() => {
      fetchVolunteerSuggestions(roleId, form);
    }, 300);
  }

  function getInviteLink(role) {
    if (typeof window === 'undefined' || !role?.id) return '';
    return `${window.location.origin}#/signup/${role.id}`;
  }

  function setShareMessage(roleId, message) {
    shareMessages = {
      ...shareMessages,
      [roleId]: message
    };

    if (shareTimers[roleId]) {
      clearTimeout(shareTimers[roleId]);
    }

    shareTimers[roleId] = setTimeout(() => {
      shareMessages = {
        ...shareMessages,
        [roleId]: ''
      };
      delete shareTimers[roleId];
    }, 4000);
  }

  async function shareRoleInvite(role) {
    if (!role?.id) return;

    const url = getInviteLink(role);
    if (!url) return;

    const title = `${role.name} volunteer shift`;
    const text = `Join the ${role.name} team!`;

    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title, text, url });
        setShareMessage(role.id, 'Invite ready to send!');
        return;
      }

      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        await navigator.clipboard.writeText(url);
        setShareMessage(role.id, 'Invite link copied to clipboard.');
        return;
      }

      if (typeof window !== 'undefined') {
        window.prompt('Copy this invite link:', url);
      }
    } catch (err) {
      console.error('Share invite error:', err);
      try {
        if (typeof navigator !== 'undefined' && navigator.clipboard) {
          await navigator.clipboard.writeText(url);
          setShareMessage(role.id, 'Invite link copied to clipboard.');
        }
      } catch (copyError) {
        console.error('Clipboard copy failed:', copyError);
        setShareMessage(role.id, 'Unable to copy link. Please copy it manually.');
      }
    }
  }

  onDestroy(() => {
    Object.values(suggestionTimers).forEach(timer => clearTimeout(timer));
    Object.values(shareTimers).forEach(timer => clearTimeout(timer));
    if (popstateUnsubscribe) {
      popstateUnsubscribe();
    }
  });

  async function fetchVolunteerSuggestions(roleId, form) {
    try {
      const emailQuery = (form.email || '').trim();
      const firstRaw = (form.first_name || '').trim();
      const lastRaw = (form.last_name || '').trim();
      const sanitize = (value) => value.replace(/[,%]/g, '').trim();
      const first = sanitize(firstRaw);
      const last = sanitize(lastRaw);

      let profilesQuery = supabase
        .from('profiles')
        .select('id, first_name, last_name, email, phone, role')
        .neq('id', $auth.user.id)
        .limit(5)
        .order('first_name');

      if (emailQuery && emailQuery.includes('@')) {
        profilesQuery = profilesQuery.ilike('email', `%${emailQuery}%`);
      } else {
        const filters = [];
        if (first) {
          filters.push(`first_name.ilike.%${first}%`);
          filters.push(`last_name.ilike.%${first}%`);
        }
        if (last) {
          filters.push(`first_name.ilike.%${last}%`);
          filters.push(`last_name.ilike.%${last}%`);
        }
        if (first && last) {
          filters.push(`and(first_name.ilike.%${first}%,last_name.ilike.%${last}%)`);
        }
        if (filters.length) profilesQuery = profilesQuery.or(filters.join(','));
      }
      profilesQuery = profilesQuery.in('role', ['volunteer', 'volunteer_leader', 'admin']);

      let contactsQuery = supabase
        .from('volunteer_contacts')
        .select('id, first_name, last_name, email, phone')
        .is('profile_id', null)
        .limit(5);

      if (emailQuery && emailQuery.includes('@')) {
        contactsQuery = contactsQuery.ilike('email', `%${emailQuery}%`);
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
        if (filters.length) contactsQuery = contactsQuery.or(filters.join(','));
      } else {
        contactsQuery = contactsQuery.limit(0);
      }

      const [profilesRes, contactsRes] = await Promise.all([
        profilesQuery,
        emailQuery || first || last ? contactsQuery : { data: [] }
      ]);

      const profiles = (profilesRes.data || []).filter((p) => p.email).map((p) => ({ ...p, source: 'profile' }));
      const contacts = (contactsRes.data || []).filter((c) => c.email).map((c) => ({ ...c, source: 'contact' }));

      const byEmail = new Map();
      for (const p of profiles) byEmail.set((p.email || '').toLowerCase(), p);
      for (const c of contacts) {
        const key = (c.email || '').toLowerCase();
        if (!byEmail.has(key)) byEmail.set(key, c);
      }
      const merged = Array.from(byEmail.values()).slice(0, 8);

      volunteerSuggestions = {
        ...volunteerSuggestions,
        [roleId]: merged
      };
    } catch (err) {
      console.error('Suggestion lookup error:', err);
      volunteerSuggestions = { ...volunteerSuggestions, [roleId]: [] };
    } finally {
      suggestionLoading = { ...suggestionLoading, [roleId]: false };
    }
  }

  function applyVolunteerSuggestion(roleId, profile) {
    volunteerForms = {
      ...volunteerForms,
      [roleId]: {
        first_name: profile.first_name || '',
        last_name: profile.last_name || '',
        email: profile.email || '',
        phone: profile.phone || ''
      }
    };

    volunteerSuggestions = { ...volunteerSuggestions, [roleId]: [] };
    suggestionLoading = { ...suggestionLoading, [roleId]: false };
    if (suggestionTimers[roleId]) {
      clearTimeout(suggestionTimers[roleId]);
      delete suggestionTimers[roleId];
    }
  }

  function validateEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  function clearRoleMessage(roleId, type = 'success') {
    setTimeout(() => {
      const existing = addStates[roleId];
      if (!existing) return;
      addStates = {
        ...addStates,
        [roleId]: {
          ...existing,
          [type]: ''
        }
      };
    }, 4000);
  }

  async function sendRoleInviteEmail({ email, firstName, role }) {
    try {
      const shiftText = formatShift(role);
      const subject = `You are scheduled for ${role.name}`;
      const loginUrl = `${window.location.origin}/#/auth/login`;

      const leader = role.domain?.leader;
      const leaderName = leader
        ? [leader.first_name, leader.last_name].filter(Boolean).join(' ').trim() || 'Your volunteer leader'
        : null;
      const leaderContact = leader
        ? [leader.email, leader.phone].filter(Boolean).join(leader.email && leader.phone ? ' • ' : '')
        : '';

      const { data, error } = await supabase.functions.invoke('send-email', {
        body: {
          to: email,
          subject,
          html: `
            <h2>${subject}</h2>
            <p>Hi ${firstName || 'there'},</p>
            <p>You have been added to the volunteer shift <strong>${role.name}</strong>.</p>
            ${role.description ? `<p>${role.description}</p>` : ''}
            <ul>
              <li><strong>Shift:</strong> ${shiftText}</li>
              ${role.location ? `<li><strong>Location:</strong> ${role.location}</li>` : ''}
              ${role.domain?.name ? `<li><strong>Domain:</strong> ${role.domain.name}</li>` : ''}
            </ul>
            ${leaderName ? `<p><strong>Volunteer leader${role.domain?.name ? ` for ${role.domain.name}` : ''}:</strong> ${leaderName}${leaderContact ? ` — ${leaderContact}` : (leader?.email ? ` — ${leader.email}` : '')}</p>` : ''}
            <p>Please log in to the volunteer portal to review details, sign the waiver, and provide your emergency contact information.</p>
            <p><a href="${loginUrl}">Open the volunteer portal</a></p>
            <p>If you have scheduling conflicts, please contact your volunteer coordinator${leader?.email ? ` or ${leaderName} at ${leader.email}` : ''}.</p>
          `
        }
      });
      if (error || data?.success !== true) {
        throw new Error('Invite delivery failed.');
      }
    } catch (err) {
      console.error('Invite email error:', err);
      throw new Error('Volunteer added, but email notification could not be sent automatically.');
    }
  }

  async function addVolunteerToRole(role) {
    const roleId = role.id;
    const form = volunteerForms[roleId];

    if (!form || addStates[roleId]?.loading) return;

    const firstName = form.first_name.trim();
    const lastName = form.last_name.trim();
    const email = form.email.trim();
    const phone = form.phone.trim();

    if (!firstName || !lastName) {
      addStates = {
        ...addStates,
        [roleId]: { loading: false, error: 'First and last name are required.', success: '' }
      };
      return;
    }

    if (!email || !validateEmail(email)) {
      addStates = {
        ...addStates,
        [roleId]: { loading: false, error: 'Please enter a valid email address.', success: '' }
      };
      return;
    }

    const affiliationId = (form.team_club_affiliation_id || '').trim();
    if (!affiliationId) {
      addStates = {
        ...addStates,
        [roleId]: { loading: false, error: 'Please select a team or club affiliation.', success: '' }
      };
      return;
    }

    addStates = {
      ...addStates,
      [roleId]: { loading: true, error: '', success: '' }
    };

    try {
      await assignVolunteerAsLeader({ roleId, email, firstName, lastName, phone, affiliationId });

      try {
        await sendRoleInviteEmail({ email, firstName, role });
        addStates = {
          ...addStates,
          [roleId]: {
            loading: false,
            error: '',
            success: `Added ${firstName} ${lastName} and sent a welcome email.`
          }
        };
      } catch (emailErr) {
        addStates = {
          ...addStates,
          [roleId]: {
            loading: false,
            error: '',
            success: `Added ${firstName} ${lastName}. Please notify them manually (email sending failed).`
          }
        };
      }

      volunteerForms = {
        ...volunteerForms,
        [roleId]: {
          first_name: '',
          last_name: '',
          email: '',
          phone: '',
          team_club_affiliation_id: ''
        }
      };

      volunteerSuggestions = { ...volunteerSuggestions, [roleId]: [] };
      suggestionLoading = { ...suggestionLoading, [roleId]: false };
      if (suggestionTimers[roleId]) {
        clearTimeout(suggestionTimers[roleId]);
        delete suggestionTimers[roleId];
      }

      await fetchMyRoles();
      if (addFormRoleId === roleId) await closeAddForm(roleId);
      clearRoleMessage(roleId, 'success');
    } catch (err) {
      console.error('Add volunteer error:', err);
      addStates = {
        ...addStates,
        [roleId]: {
          loading: false,
          error: err.message || 'Failed to add volunteer.',
          success: ''
        }
      };
      clearRoleMessage(roleId, 'error');
      suggestionLoading = { ...suggestionLoading, [roleId]: false };
    }
  }

  function toggleEmailForm() {
    showEmailForm = !showEmailForm;
    if (!showEmailForm) {
      emailSubject = '';
      emailBody = '';
      emailSuccess = '';
      error = '';
    }
  }

  async function sendEmailToVolunteers() {
    if (!emailSubject.trim() || !emailBody.trim()) {
      error = 'Please enter both subject and message';
      return;
    }

    sendingEmail = true;
    error = '';
    emailSuccess = '';

    try {
      const activeYear = (await readVolunteerSeason())?.active_year ?? null;
      if (activeYear !== roleSeasonYear) {
        error = 'The roster year changed. Reload Shifts I lead to review the current recipients.';
        return;
      }
      // Get all unique volunteers across all roles
      const uniqueVolunteers = new Map();
      myRoles.forEach(role => {
        role.confirmedSignups.forEach(signup => {
          if (!uniqueVolunteers.has(signup.volunteer.id)) {
            uniqueVolunteers.set(signup.volunteer.id, signup.volunteer);
          }
        });
      });

      const volunteers = Array.from(uniqueVolunteers.values());

      if (volunteers.length === 0) {
        error = 'No volunteers to email';
        return;
      }

      // Send email to each volunteer
      const emailPromises = volunteers.map(volunteer => 
        supabase.functions.invoke('send-email', {
          body: {
            to: volunteer.email,
            subject: emailSubject,
            html: `
              <h2>${emailSubject}</h2>
              <p>Hello ${volunteer.first_name},</p>
              ${emailBody.split('\n').map(line => `<p>${line}</p>`).join('')}
              <hr style="margin: 2rem 0; border: none; border-top: 1px solid #dee2e6;">
              <p style="color: #6c757d; font-size: 0.9rem;">
                This message was sent by your volunteer leader: ${$auth.profile?.first_name || ''} ${$auth.profile?.last_name || ''}
                ${$auth.profile?.email ? ` (${$auth.profile.email})` : ''}
              </p>
            `
          }
        })
      );

      await Promise.all(emailPromises);

      emailSuccess = `Email sent successfully to ${volunteers.length} volunteer${volunteers.length > 1 ? 's' : ''}!`;
      
      // Clear form after successful send
      setTimeout(() => {
        emailSubject = '';
        emailBody = '';
        showEmailForm = false;
        emailSuccess = '';
      }, 3000);

    } catch (err) {
      console.error('Email error:', err);
      error = `Failed to send email: ${err.message}`;
    } finally {
      sendingEmail = false;
    }
  }

  $: totalVolunteers = new Set(
    myRoles.flatMap(r => r.confirmedSignups.map(s => s.volunteer.id))
  ).size;

  $: summary = summarize(myRoles);

  /** Counts for the shifts that can still be staffed. */
  function summarize(shifts) {
    const remaining = shifts.map(describeStaffing).filter((staffing) => !staffing.ended);
    const capped = remaining.filter((staffing) => staffing.total !== null);
    const open = capped.reduce((sum, staffing) => sum + staffing.open, 0);
    const total = capped.reduce((sum, staffing) => sum + staffing.total, 0);
    return { remaining: remaining.length, finished: shifts.length - remaining.length, open, total, filled: total - open };
  }
</script>

<div class="leader-dashboard">
  <div class="header">
    <div>
      <h1>Shifts I lead</h1>
      {#if !loading && myRoles.length > 0}
        <p class="summary">
          {#if summary.remaining === 0}
            <strong>All your shifts are finished.</strong>
          {:else if summary.total === 0}
            {summary.remaining} shift{summary.remaining === 1 ? '' : 's'} to run.
          {:else}
            <strong>{summary.open === 0 ? 'Every spot is filled.' : `${summary.open} spot${summary.open === 1 ? '' : 's'} still open.`}</strong>
            {summary.filled} of {summary.total} filled across {summary.remaining} {summary.finished > 0 ? 'remaining ' : ''}shift{summary.remaining === 1 ? '' : 's'}.
          {/if}
        </p>
        {#if myRoles.some((role) => role.event_date)}<p><a href="#/race-day">Race-day list and check-in</a></p>{/if}
      {/if}
    </div>
    {#if !loading && myRoles.length > 0 && totalVolunteers > 0}
      <button type="button" class="btn btn-primary" on:click={toggleEmailForm} aria-expanded={showEmailForm}>
        <Icon name="mail" />Email my volunteers
      </button>
    {/if}
  </div>

  {#if showEmailForm}
    <div class="email-form-card">
      <h2>Send Email to All Your Volunteers</h2>
      <p class="email-info">This will send an email to {totalVolunteers} volunteer{totalVolunteers > 1 ? 's' : ''} across all your assigned shifts.</p>
      
      {#if error}
        <div class="alert alert-error">{error}</div>
      {/if}
      
      {#if emailSuccess}
        <div class="alert alert-success">{emailSuccess}</div>
      {/if}

      <div class="form-group">
        <label for="email-subject">Subject *</label>
        <input
          type="text"
          id="email-subject"
          bind:value={emailSubject}
          placeholder="e.g., Important Update About Your Volunteer Shift"
          disabled={sendingEmail}
        />
      </div>

      <div class="form-group">
        <label for="email-body">Message *</label>
        <textarea
          id="email-body"
          bind:value={emailBody}
          rows="8"
          placeholder="Enter your message here...

Examples:
- Event time changes
- Important reminders
- Thank you messages
- Updates about the event"
          disabled={sendingEmail}
        ></textarea>
      </div>

      <div class="form-actions">
        <button
          type="button"
          class="btn btn-secondary"
          on:click={toggleEmailForm}
          disabled={sendingEmail}
        >
          Cancel
        </button>
        
        <button
          type="button"
          class="btn btn-primary"
          on:click={sendEmailToVolunteers}
          disabled={sendingEmail || !emailSubject.trim() || !emailBody.trim()}
        >
          {sendingEmail ? 'Sending...' : `Send Email to ${totalVolunteers} Volunteer${totalVolunteers > 1 ? 's' : ''}`}
        </button>
      </div>
    </div>
  {/if}

  {#if loading}
    <div class="loading">Loading your assignments...</div>
  {:else if error && !showEmailForm}
    <div class="error">{error}</div>
  {:else if myRoles.length === 0}
    <div class="empty">
      {#if roleSeasonYear}
        <h2>No active shifts yet</h2>
        <p>Shifts scheduled from {roleSeasonYear} onward will appear here when assigned to you or your team.</p>
      {:else}
        <h2>No shifts assigned yet</h2>
        <p>You haven't been assigned to lead any volunteer shifts yet.</p>
      {/if}
      <p>{myTeams.length > 0 ? 'Add shifts to your team below, or ask an administrator to assign you some.' : 'Contact an administrator to get assigned shifts.'}</p>
    </div>
  {:else}
    <div class="filters" role="group" aria-label="Show shifts">
      {#each shiftFilters as filter (filter.id)}
        <button type="button" aria-pressed={shiftFilter === filter.id} on:click={() => (shiftFilter = filter.id)}>{filter.label}</button>
      {/each}
    </div>

    {#if refreshing}
      <p class="refreshing" role="status">Refreshing assignments…</p>
    {/if}
    {#if shownRoles.length === 0}
      <p class="no-match">{shiftFilters.find((filter) => filter.id === shiftFilter).empty}</p>
    {/if}

    {#each shiftDays as day (day.key)}
      <section class="day" aria-labelledby="day-{day.key}">
        <h2 id="day-{day.key}">{day.label}{#if day.past}<span class="day-note">Finished</span>{/if}</h2>
        <div class="shift-list">
          {#each day.roles as role (role.id)}
            {@const staffing = describeStaffing(role)}
            {@const isOpen = openShifts?.has(role.id) ?? false}
            {@const [startsAt, endsAt] = formatTimeRange(role).split(' – ')}
            {@const addForm = volunteerForms[role.id]}
            {@const addState = addStates[role.id]}
            <article class="shift">
              <h3>
                <button
                  type="button"
                  class="shift-toggle"
                  aria-expanded={isOpen}
                  aria-controls={isOpen ? `shift-${role.id}` : undefined}
                  on:click={() => toggleShift(role.id)}
                >
                  <span class="shift-time">{startsAt}{#if endsAt}{" "}<span class="shift-end">to {endsAt}</span>{/if}</span>
                  <span class="shift-title">
                    <span class="shift-name">{role.name}</span>
                    {#if role.domain?.name}<span class="shift-team">{role.domain.name}</span>{/if}
                  </span>
                  <span class="shift-staffing"><StaffingMeter {staffing} /></span>
                  <span class="chevron"><Icon name="chevron" /></span>
                </button>
              </h3>

              {#if isOpen}
                <div class="shift-body" id="shift-{role.id}">
                  {#if role.description}<p class="description">{role.description}</p>{/if}

                  {#if role.confirmedSignups.length === 0}
                    <p class="no-volunteers">No volunteers yet.{staffing.ended ? '' : ' Share the invite link to fill this shift.'}</p>
                  {:else}
                    <ShiftRoster {role} signups={role.confirmedSignups} on:changed={fetchMyRoles} />
                  {/if}

                  {#if addFormRoleId === role.id && addForm}
                    <form class="volunteer-form" novalidate on:submit|preventDefault={() => addVolunteerToRole(role)}>
                      <div class="fields">
                        {#each [['first_name', 'First name', 'text'], ['last_name', 'Last name', 'text'], ['email', 'Email', 'email'], ['phone', 'Phone (optional)', 'tel']] as [field, label, type] (field)}
                          <div class="field">
                            <label for="add-{field.replace('_', '-')}-{role.id}">{label}</label>
                            <input
                              id="add-{field.replace('_', '-')}-{role.id}"
                              {type}
                              autocomplete="off"
                              value={addForm[field]}
                              on:input={(event) => updateVolunteerForm(role.id, field, event.currentTarget.value)}
                              aria-label={`${label} for ${role.name}`}
                            />
                          </div>
                        {/each}
                        <div class="field">
                          <label for="add-team-{role.id}">Team or club</label>
                          <select
                            id="add-team-{role.id}"
                            value={addForm.team_club_affiliation_id ?? ''}
                            on:change={(event) => updateVolunteerForm(role.id, 'team_club_affiliation_id', event.currentTarget.value)}
                            disabled={addState?.loading}
                            aria-label={`Team or club for ${role.name}`}
                          >
                            <option value="">Choose a team or club</option>
                            {#each $affiliations as aff (aff.id)}
                              <option value={aff.id}>{aff.name}</option>
                            {/each}
                          </select>
                        </div>
                      </div>

                      {#if suggestionLoading[role.id]}
                        <p class="suggestions-note">Searching existing volunteers…</p>
                      {:else if volunteerSuggestions[role.id]?.length}
                        <p class="suggestions-note">Select an existing volunteer:</p>
                        <div class="suggestions-list">
                          {#each volunteerSuggestions[role.id] as profile (profile.id)}
                            <button type="button" class="suggestion" on:click={() => applyVolunteerSuggestion(role.id, profile)}>
                              <span class="suggestion-name">{profile.first_name || 'No'} {profile.last_name || 'Name'}</span>
                              <span>{profile.email}</span>
                              {#if profile.phone}<span>{profile.phone}</span>{/if}
                              {#if profile.source === 'contact'}<span>Past volunteer</span>{/if}
                            </button>
                          {/each}
                        </div>
                      {/if}

                      <div class="shift-actions">
                        <button type="submit" class="btn btn-primary" disabled={addState?.loading}>{addState?.loading ? 'Adding…' : 'Add volunteer'}</button>
                        <button type="button" class="btn btn-secondary" disabled={addState?.loading} on:click={() => closeAddForm(role.id)}>Cancel</button>
                      </div>
                    </form>
                  {:else}
                    <div class="shift-actions">
                      <button type="button" id="add-volunteer-{role.id}" class="btn btn-secondary" on:click={() => openAddForm(role.id)}><Icon name="plus" />Add volunteer</button>
                      <button type="button" class="btn btn-secondary" on:click={() => shareRoleInvite(role)}><Icon name="share" />Share invite link</button>
                    </div>
                  {/if}

                  <div role="status">
                    {#if shareMessages[role.id]}<p class="shift-note">{shareMessages[role.id]}</p>{/if}
                    {#if addState?.success}<p class="alert alert-success">{addState.success}</p>{/if}
                  </div>
                  {#if addState?.error}<p class="alert alert-error" role="alert">{addState.error}</p>{/if}
                </div>
              {/if}
            </article>
          {/each}
        </div>
      </section>
    {/each}
  {/if}
  {#if !loading && myTeams.length > 0}
    <section class="day" aria-labelledby="my-teams">
      <h2 id="my-teams">{myTeams.length === 1 ? 'Your team' : 'Your teams'}</h2>
      <div class="shift-list">
        {#each myTeams as team (team.id)}
          {@const count = myRoles.filter((role) => role.domain_id === team.id).length}
          <div class="shift team">
            <div>
              <h3 class="shift-name">{team.name}</h3>
              <span class="shift-team">{count} {count === 1 ? 'shift' : 'shifts'}</span>
            </div>
            <button type="button" class="btn btn-secondary" aria-label={`Add or remove shifts on ${team.name}`} on:click={() => openTeamRoles(team)}>Add or remove shifts</button>
          </div>
        {/each}
      </div>
    </section>
  {/if}
  <MeetingPointsEditor />
</div>

{#if managedTeam}
  <TeamRolesDialog
    team={managedTeam}
    teamRoles={sortedRoles.filter((role) => role.domain_id === managedTeam.id)}
    {availableRoles}
    loadError={availableRolesError}
    onMove={setTeamRole}
    onClose={() => (managedTeam = null)}
  />
{/if}

<style>
  .leader-dashboard { max-width: 960px; margin: 0 auto; padding-bottom: 4rem; }

  .header { display: flex; justify-content: space-between; align-items: center; gap: var(--spacing-lg); }
  .header h1 { margin: 0; }
  .summary { margin: var(--spacing-sm) 0 0; font-size: 1.125rem; color: var(--text-secondary); }
  .summary strong { font-weight: 600; color: var(--text-primary); }

  .btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: var(--spacing-sm);
    min-height: 44px;
    padding: 0 var(--spacing-md);
    border: 1px solid var(--input-border);
    border-radius: var(--radius-md);
    background: var(--bg-primary);
    color: var(--text-primary);
    font-size: 0.9375rem;
    font-weight: 600;
    white-space: nowrap;
  }
  .btn-primary { border-color: var(--primary-button-bg); background: var(--primary-button-bg); color: #ffffff; }
  .btn:disabled { opacity: 0.6; cursor: default; }

  button:focus-visible { outline: 2px solid var(--primary-color); outline-offset: 2px; }

  .filters { display: flex; gap: var(--spacing-xs); margin-top: var(--spacing-lg); }
  .filters button {
    min-height: 44px;
    padding: 0 0.875rem;
    border: 0;
    border-radius: var(--radius-md);
    background: none;
    color: var(--text-secondary);
    font-size: 0.9375rem;
  }
  .filters button[aria-pressed='true'] { background: var(--bg-tertiary); color: var(--text-primary); font-weight: 600; }

  .refreshing,
  .no-match { margin-top: var(--spacing-lg); color: var(--text-secondary); }

  .day { margin-top: var(--spacing-xl); }
  .day h2 { margin: 0 0 0.75rem; font-size: 1.375rem; }
  .day-note { margin-left: 0.75rem; color: var(--text-secondary); font-size: 0.9375rem; font-weight: 400; }

  .shift-list { border: 1px solid var(--border-color); border-radius: var(--radius-lg); background: var(--bg-primary); }
  .shift + .shift { border-top: 1px solid var(--border-color); }
  .shift h3 { font-size: 1rem; }
  .team { display: flex; align-items: center; justify-content: space-between; gap: var(--spacing-md); padding: var(--spacing-md) 1.25rem; }
  .team .shift-name { margin: 0; font-size: 1.125rem; }

  .shift-toggle {
    display: grid;
    grid-template-columns: 7rem minmax(0, 1fr) auto auto;
    gap: 1.25rem;
    align-items: center;
    width: 100%;
    padding: 1.125rem 1.25rem;
    border: 0;
    border-radius: var(--radius-lg);
    background: none;
    color: var(--text-primary);
    font-size: 1rem;
    line-height: 1.4;
    text-align: left;
  }
  /* The shared press effect would shift a full-width row. */
  .shift-toggle:active { transform: none; }
  .shift-time { font-weight: 600; font-variant-numeric: tabular-nums; }
  .shift-end,
  .shift-team { display: block; color: var(--text-secondary); font-size: 0.9375rem; font-weight: 400; }
  .shift-name { display: block; font-size: 1.125rem; font-weight: 600; overflow-wrap: anywhere; }

  .chevron { display: flex; color: var(--text-secondary); font-size: 1.125rem; transition: transform 150ms var(--ease-out); }
  .shift-toggle[aria-expanded='true'] .chevron { transform: rotate(180deg); }

  /* Lines up with the shift name: row padding, the time column and its gap. */
  .shift-body { padding: 0 1.25rem 1.25rem 9.5rem; }
  .description { margin-bottom: var(--spacing-md); max-width: 70ch; color: var(--text-secondary); white-space: pre-line; overflow-wrap: anywhere; }
  .no-volunteers { padding: var(--spacing-md) 0; border-block: 1px solid var(--border-color); color: var(--text-secondary); }

  .shift-actions { display: flex; flex-wrap: wrap; gap: var(--spacing-sm); padding-top: var(--spacing-md); }

  .volunteer-form { padding: var(--spacing-md) 0; }
  .fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 0.75rem; }
  .field label,
  .form-group label { display: block; margin-bottom: var(--spacing-xs); font-size: 0.9375rem; font-weight: 600; }
  .field input,
  .field select,
  .form-group input,
  .form-group textarea {
    width: 100%;
    min-height: 44px;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--input-border);
    border-radius: var(--radius-md);
    background: var(--bg-primary);
    color: var(--text-primary);
    font-size: 1rem;
  }
  .field :is(input, select):focus,
  .form-group :is(input, textarea):focus {
    outline: none;
    border-color: var(--primary-color);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--primary-color) 25%, transparent);
  }

  .suggestions-note { margin-top: 0.75rem; color: var(--text-secondary); font-size: 0.9375rem; }
  .suggestions-list { display: flex; flex-wrap: wrap; gap: var(--spacing-sm); margin-top: var(--spacing-sm); }
  .suggestion {
    display: grid;
    max-width: 100%;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--input-border);
    border-radius: var(--radius-md);
    background: var(--bg-primary);
    color: var(--text-secondary);
    font-size: 0.9375rem;
    text-align: left;
    overflow-wrap: anywhere;
  }
  .suggestion-name { color: var(--text-primary); font-weight: 600; }

  .shift-note { margin-top: 0.75rem; color: var(--text-secondary); }
  .alert,
  .error { margin-top: 0.75rem; padding: 0.75rem var(--spacing-md); border: 1px solid; border-radius: var(--radius-md); }
  .alert-success { border-color: var(--success-border); background: var(--success-surface); color: var(--success-text); }
  .alert-error,
  .error { border-color: var(--danger-border); background: var(--danger-surface); color: var(--danger-text); }

  .email-form-card { margin-top: var(--spacing-lg); padding: var(--spacing-lg); border: 1px solid var(--border-color); border-radius: var(--radius-lg); background: var(--bg-primary); }
  .email-form-card h2 { font-size: 1.375rem; }
  .email-info { margin: var(--spacing-sm) 0 var(--spacing-md); color: var(--text-secondary); }
  .form-group { margin-top: var(--spacing-md); }
  .form-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: var(--spacing-sm); margin-top: var(--spacing-md); }

  .loading,
  .empty { padding: 3rem var(--spacing-md); color: var(--text-secondary); text-align: center; }
  .empty h2 { margin-bottom: var(--spacing-sm); }

  @media (hover: hover) and (pointer: fine) {
    .shift-toggle:hover .shift-name { color: var(--primary-color); }
    .btn-secondary:hover:not(:disabled),
    .suggestion:hover { background: var(--bg-tertiary); }
    .btn-primary:hover:not(:disabled) { background: var(--primary-hover); }
  }

  @media (prefers-reduced-motion: reduce) {
    .chevron { transition: none; }
  }

  @media (max-width: 860px) {
    .shift-body { padding-left: 1.25rem; }
  }

  @media (max-width: 640px) {
    .header { display: block; }
    .header .btn { width: 100%; margin-top: var(--spacing-md); }
    .summary { font-size: 1rem; }
    .filters { margin-top: var(--spacing-md); }
    .filters button { flex: 1; padding: 0 0.375rem; }
    .day { margin-top: var(--spacing-lg); }

    .shift-toggle { grid-template: 'time chevron' 'title title' 'staffing staffing' / minmax(0, 1fr) auto; gap: 0.375rem 0.75rem; padding: var(--spacing-md); }
    .shift-time { grid-area: time; }
    .shift-end { display: inline; }
    .shift-title { grid-area: title; }
    .shift-staffing { grid-area: staffing; }
    .chevron { grid-area: chevron; }
    .shift-body { padding: 0 var(--spacing-md) var(--spacing-md); }

    .team { display: block; padding: var(--spacing-md); }
    .team .btn { width: 100%; margin-top: 0.75rem; }
    .shift-actions .btn { flex: 1; padding: 0 0.625rem; }
    .fields { grid-template-columns: minmax(0, 1fr); }
  }
</style>
