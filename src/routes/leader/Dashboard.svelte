<script>
  import MeetingPointsEditor from '../../lib/components/MeetingPointsEditor.svelte';
  import { activeShiftQuery, readVolunteerSeason } from '../../lib/volunteerSeason';
  import { onMount, onDestroy } from 'svelte';
  import { auth } from '../../lib/stores/auth';
  import { assignVolunteerAsLeader } from '../../lib/organizerVolunteerSignup';
  import { removeVolunteerFromShift } from '../../lib/rosterWrites';
  import { fetchEmergencyContacts } from '../../lib/profileAccess';
  import { affiliations } from '../../lib/stores/affiliations';
  import { supabase } from '../../lib/supabaseClient';
  import { confirmAction } from '../../lib/stores/notifications';
  import { push } from 'svelte-spa-router';
  import {
    formatRoleScheduleDate,
    formatTimeRange,
    getRoleScheduleSortTime,
    isFlexibleTime
  } from '../../lib/utils/timeDisplay';

  let loading = true;
  let error = '';
  let myRoles = [];
  let sortedRoles = [];
  let roleSeasonYear = null;
let volunteerForms = {};
let addStates = {};
let volunteerSuggestions = {};
let suggestionLoading = {};
const suggestionTimers = {};
let editingStates = {};
let editForms = {};
let shareMessages = {};
const shareTimers = {};
  let showEmailForm = false;
  let emailSubject = '';
  let emailBody = '';
  let sendingEmail = false;
  let emailSuccess = '';
  let emergencyContact = null;
  let emergencyContactRequest = 0;

  async function openEmergencyContact(signup) {
    closeActionMenu();
    const request = ++emergencyContactRequest;
    emergencyContact = { signupId: signup.id, loading: true };
    try {
      const [contact] = await fetchEmergencyContacts([signup.volunteer.id]);
      if (request === emergencyContactRequest) emergencyContact = { signupId: signup.id, contact };
    } catch {
      if (request === emergencyContactRequest) emergencyContact = { signupId: signup.id, error: true };
    }
  }

  function closeEmergencyContact() {
    emergencyContactRequest++;
    emergencyContact = null;
  }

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
  let openActionMenu = { roleId: null, signupId: null };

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

    const handleGlobalClick = (event) => {
      if (event.target instanceof Element && event.target.closest('.actions-menu-wrapper')) return;
      closeActionMenu();
    };

    window.addEventListener('click', handleGlobalClick);

    popstateUnsubscribe = () => {
      window.removeEventListener('hashchange', handleNavigation);
      window.removeEventListener('popstate', handleNavigation);
      window.removeEventListener('click', handleGlobalClick);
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
      .select('id, name, description, leader_id')
      .eq('leader_id', $auth.user.id);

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
  }

  function formatShift(role) {
    const datePart = formatRoleScheduleDate(role, 'short');
    const timePart = formatTimeRange(role);
    return [datePart, timePart].filter(Boolean).join(' • ') || '—';
  }

  function formatVolunteerName(signup) {
    const first = signup.volunteer?.first_name?.trim();
    const last = signup.volunteer?.last_name?.trim();
    const email = signup.volunteer?.email;
    return [first, last].filter(Boolean).join(' ') || email || 'Volunteer';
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
    const editMap = {};
    const editFormMap = {};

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
      editMap[role.id] = editingStates[role.id] || {};
      editFormMap[role.id] = editForms[role.id] || {};
    });

    volunteerForms = forms;
    addStates = states;
    volunteerSuggestions = suggestions;
    suggestionLoading = loadingMap;
    editingStates = editMap;
    editForms = editFormMap;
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

    const title = `${role.name} Volunteer Opportunity`;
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

  function toggleActionMenu(roleId, signupId) {
    if (openActionMenu.roleId === roleId && openActionMenu.signupId === signupId) {
      openActionMenu = { roleId: null, signupId: null };
      return;
    }

    openActionMenu = { roleId, signupId };
  }

  function closeActionMenu() {
    if (openActionMenu.roleId !== null || openActionMenu.signupId !== null) {
      openActionMenu = { roleId: null, signupId: null };
    }
  }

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
            <p>You have been added to the volunteer role <strong>${role.name}</strong>.</p>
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

  function handleAddKeydown(event, role) {
    if (event.key === 'Enter') {
      event.preventDefault();
      addVolunteerToRole(role);
    }
  }

  async function deleteVolunteerFromRole(role, signup) {
    closeActionMenu();
    const confirmed = await confirmAction({
      title: `Remove ${signup.volunteer?.first_name || 'this volunteer'} from ${role.name}?`,
      confirmLabel: 'Remove volunteer'
    });
    if (!confirmed) return;

    const roleId = role.id;
    addStates = {
      ...addStates,
      [roleId]: {
        loading: true,
        error: '',
        success: ''
      }
    };

    try {
      await removeVolunteerFromShift(signup.id);

      await fetchMyRoles();
      addStates = {
        ...addStates,
        [roleId]: {
          loading: false,
          error: '',
          success: 'Volunteer removed.'
        }
      };
      clearRoleMessage(roleId, 'success');
    } catch (err) {
      console.error('Delete volunteer error:', err);
      addStates = {
        ...addStates,
        [roleId]: {
          loading: false,
          error: err.message || 'Failed to delete volunteer.',
          success: ''
        }
      };
      clearRoleMessage(roleId, 'error');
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
        error = 'The roster year changed. Reload My Roles to review the current recipients.';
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

      emailSuccess = `✅ Email sent successfully to ${volunteers.length} volunteer${volunteers.length > 1 ? 's' : ''}!`;
      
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

  function startEditing(roleId, signup) {
    closeActionMenu();
    const roleEdits = editingStates[roleId] || {};
    const roleForms = editForms[roleId] || {};

    editingStates = {
      ...editingStates,
      [roleId]: {
        ...roleEdits,
        [signup.id]: true
      }
    };

    editForms = {
      ...editForms,
      [roleId]: {
        ...roleForms,
        [signup.id]: {
          first_name: signup.volunteer?.first_name || '',
          last_name: signup.volunteer?.last_name || '',
          email: signup.volunteer?.email || '',
          phone: signup.phone || signup.volunteer?.phone || ''
        }
      }
    };
  }

  function cancelEditing(roleId, signupId) {
    const roleEdits = { ...(editingStates[roleId] || {}) };
    const roleForms = { ...(editForms[roleId] || {}) };
    delete roleEdits[signupId];
    delete roleForms[signupId];

    editingStates = {
      ...editingStates,
      [roleId]: roleEdits
    };

    editForms = {
      ...editForms,
      [roleId]: roleForms
    };
  }

  function updateEditForm(roleId, signupId, field, value) {
    const roleForms = editForms[roleId] || {};
    const current = roleForms[signupId] || {
      first_name: '',
      last_name: '',
      email: '',
      phone: ''
    };

    editForms = {
      ...editForms,
      [roleId]: {
        ...roleForms,
        [signupId]: {
          ...current,
          [field]: value
        }
      }
    };
  }

  async function saveEditedVolunteer(role, signup) {
    const roleId = role.id;
    const signupId = signup.id;
    const form = editForms[roleId]?.[signupId];

    if (!form) return;

    const { first_name, last_name, email, phone } = form;

    if (!first_name.trim() || !last_name.trim()) {
      addStates = {
        ...addStates,
        [roleId]: {
          ...(addStates[roleId] || {}),
          error: 'First and last name are required to save.'
        }
      };
      clearRoleMessage(roleId, 'error');
      return;
    }

    if (!validateEmail(email.trim())) {
      addStates = {
        ...addStates,
        [roleId]: {
          ...(addStates[roleId] || {}),
          error: 'Please enter a valid email address.'
        }
      };
      clearRoleMessage(roleId, 'error');
      return;
    }

    addStates = {
      ...addStates,
      [roleId]: {
        loading: true,
        error: '',
        success: ''
      }
    };

    try {
      const { error: profileError } = await supabase
        .from('profiles')
        .update({
          first_name: first_name.trim(),
          last_name: last_name.trim(),
          email: email.trim(),
          phone: phone.trim() || null
        })
        .eq('id', signup.volunteer.id);

      if (profileError) throw profileError;

      const { error: signupError } = await supabase
        .from('signups')
        .update({ phone: phone.trim() || null })
        .eq('id', signupId);

      if (signupError) throw signupError;

      cancelEditing(roleId, signupId);
      await fetchMyRoles();

      addStates = {
        ...addStates,
        [roleId]: {
          loading: false,
          error: '',
          success: 'Volunteer updated.'
        }
      };
      clearRoleMessage(roleId, 'success');
    } catch (err) {
      console.error('Edit volunteer error:', err);
      addStates = {
        ...addStates,
        [roleId]: {
          loading: false,
          error: err.message || 'Failed to update volunteer.',
          success: ''
        }
      };
      clearRoleMessage(roleId, 'error');
    }
  }

  $: totalVolunteers = new Set(
    myRoles.flatMap(r => r.confirmedSignups.map(s => s.volunteer.id))
  ).size;

  $: roleStats = (() => {
    const capped = myRoles.filter(r => Number.isFinite(r.positions_total) && r.positions_total > 0);
    const total = capped.reduce((sum, r) => sum + r.positions_total, 0);
    const filled = capped.reduce((sum, r) => sum + Math.min(r.positions_filled, r.positions_total), 0);
    return {
      roles: myRoles.length,
      filled: myRoles.reduce((sum, r) => sum + r.positions_filled, 0),
      total,
      open: total - filled,
      fillRate: total > 0 ? Math.round((filled / total) * 100) : null
    };
  })();
</script>

<div class="leader-dashboard">
  <div class="header">
    <div>
      <h1>Volunteer Leader Dashboard</h1>
      <p>Manage the roles assigned to you</p>
    </div>
    {#if !loading && myRoles.length > 0 && totalVolunteers > 0}
      <button class="btn btn-primary with-icon" on:click={toggleEmailForm}>
        <span class="btn-icon">📧</span>
        <span>Email My Volunteers</span>
      </button>
    {/if}
  </div>

  {#if showEmailForm}
    <div class="email-form-card">
      <h3>Send Email to All Your Volunteers</h3>
      <p class="email-info">This will send an email to {totalVolunteers} volunteer{totalVolunteers > 1 ? 's' : ''} across all your assigned roles.</p>
      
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
        <h2>No active roles yet</h2>
        <p>Roles scheduled from {roleSeasonYear} onward will appear here when assigned to you or your team.</p>
      {:else}
        <h2>No Roles Assigned Yet</h2>
        <p>You haven't been assigned to lead any volunteer roles yet.</p>
      {/if}
      <p>Contact an administrator to get assigned roles.</p>
    </div>
  {:else}
    <section class="stats-grid" aria-label="My role stats">
      <div class="stat-card">
        <div class="stat-value">{roleStats.roles}</div>
        <div class="stat-label">Role{roleStats.roles === 1 ? '' : 's'}</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">{roleStats.filled}{roleStats.total ? ` / ${roleStats.total}` : ''}</div>
        <div class="stat-label">Positions filled</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">{roleStats.fillRate === null ? '—' : `${roleStats.fillRate}%`}</div>
        <div class="stat-label">Fill rate</div>
      </div>
      <div class="stat-card" class:attention={roleStats.open > 0}>
        <div class="stat-value">{roleStats.open}</div>
        <div class="stat-label">Open spot{roleStats.open === 1 ? '' : 's'}</div>
      </div>
      <div class="stat-card">
        <div class="stat-value">{totalVolunteers}</div>
        <div class="stat-label">Volunteer{totalVolunteers === 1 ? '' : 's'}</div>
      </div>
    </section>

    <div class="roles-container">
      {#if refreshing}
        <div class="refreshing">Refreshing assignments…</div>
      {/if}
      {#each sortedRoles as role (role.id)}
        {@const shiftText = formatShift(role)}
        {@const totalSlots = role.positions_total ?? '—'}
        {@const addForm = volunteerForms[role.id] || { first_name: '', last_name: '', email: '', phone: '', team_club_affiliation_id: '' }}
        {@const addState = addStates[role.id] || { loading: false, error: '', success: '' }}
        <section class="role-card">
          <header class="role-card__header">
            <div class="role-card__info">
              <div class="role-card__title-row">
                <h2>{role.name}</h2>
                <span class="filled-pill">{role.positions_filled}/{totalSlots} filled</span>
              </div>
              <p class="role-subtitle">
                {#if role.domain?.name}
                  <span>{role.domain.name}</span>
                  {#if role.description || shiftText}
                    <span class="separator">•</span>
                  {/if}
                {/if}
                {#if role.description}
                  <span>{role.description}</span>
                  {#if shiftText}
                    <span class="separator">•</span>
                  {/if}
                {/if}
                {#if shiftText}
                  <span>{shiftText}</span>
                {/if}
              </p>
            </div>
            <div class="role-header-actions">
              <button type="button" class="share-link-btn" on:click={() => shareRoleInvite(role)}>
                Share invite link
              </button>
              {#if shareMessages[role.id]}
                <span class="share-message">{shareMessages[role.id]}</span>
              {/if}
            </div>
          </header>

          <div class="table-wrapper">
            <table class="volunteer-table compact">
              <thead>
                <tr>
                  <th class="name-col">Name</th>
                  <th>Email</th>
                  <th>Phone</th>
                  <th class="actions-col">Actions</th>
                </tr>
              </thead>
              <tbody>
                {#if role.confirmedSignups.length === 0}
                  <tr class="empty-row">
                    <td colspan="4">No volunteers yet</td>
                  </tr>
                {:else}
                  {#each role.confirmedSignups as signup (signup.id)}
                    {@const isEditing = editingStates[role.id]?.[signup.id]}
                    {@const menuOpen = openActionMenu.roleId === role.id && openActionMenu.signupId === signup.id}

                    {#if isEditing}
                      {@const editForm = editForms[role.id][signup.id]}
                      <tr class="volunteer-row editing">
                        <td>
                          <div class="name-inputs">
                            <input
                              type="text"
                              class="input"
                              value={editForm.first_name || ''}
                              on:input={(event) => updateEditForm(role.id, signup.id, 'first_name', event.target.value)}
                              aria-label={`Edit first name for ${signup.volunteer?.email || ''}`}
                            />
                            <input
                              type="text"
                              class="input"
                              value={editForm.last_name || ''}
                              on:input={(event) => updateEditForm(role.id, signup.id, 'last_name', event.target.value)}
                              aria-label={`Edit last name for ${signup.volunteer?.email || ''}`}
                            />
                          </div>
                        </td>
                        <td>
                          <input
                            type="email"
                            class="input"
                            value={editForm.email || ''}
                            on:input={(event) => updateEditForm(role.id, signup.id, 'email', event.target.value)}
                            aria-label={`Edit email for ${signup.volunteer?.email || ''}`}
                          />
                        </td>
                        <td>
                          <input
                            type="tel"
                            class="input"
                            value={editForm.phone || ''}
                            on:input={(event) => updateEditForm(role.id, signup.id, 'phone', event.target.value)}
                            aria-label={`Edit phone for ${signup.volunteer?.email || ''}`}
                          />
                        </td>
                        <td class="actions-cell editing-actions">
                          <button class="btn btn-primary btn-sm" on:click={() => saveEditedVolunteer(role, signup)}>Save</button>
                          <button class="btn btn-secondary btn-sm" on:click={() => cancelEditing(role.id, signup.id)}>Cancel</button>
                        </td>
                      </tr>
                    {:else}
                      <tr class="volunteer-row">
                        <td>
                          <div class="volunteer-name">
                            <span class="volunteer-name__text">{formatVolunteerName(signup)}</span>
                          </div>
                        </td>
                        <td>
                          {#if signup.volunteer?.email}
                            <a href="mailto:{signup.volunteer.email}">{signup.volunteer.email}</a>
                          {:else}
                            —
                          {/if}
                        </td>
                        <td>{signup.phone || signup.volunteer?.phone || '—'}</td>
                        <td class="actions-cell">
                          <div class="actions-menu-wrapper">
                            <button
                              type="button"
                              class="icon-button"
                              on:click={() => toggleActionMenu(role.id, signup.id)}
                              aria-label="Open volunteer actions"
                              aria-expanded={menuOpen}
                            >
                              ⋮
                            </button>
                            {#if menuOpen}
                              <div class="actions-menu">
                                {#if signup.volunteer?.id}
                                  <button type="button" on:click={() => openEmergencyContact(signup)}>View emergency contact</button>
                                {/if}
                                <button type="button" on:click={() => startEditing(role.id, signup)}>Edit volunteer</button>
                                <button type="button" class="danger" on:click={() => deleteVolunteerFromRole(role, signup)}>Remove volunteer</button>
                              </div>
                            {/if}
                          </div>
                          {#if emergencyContact?.signupId === signup.id}
                            <div aria-live="polite">
                              {#if emergencyContact.loading}
                                <p>Loading emergency contact…</p>
                              {:else if emergencyContact.error}
                                <p>Could not load emergency contact.</p>
                              {:else if emergencyContact.contact?.emergency_contact_name}
                                <p><strong>Emergency contact:</strong> {emergencyContact.contact.emergency_contact_name}</p>
                                {#if emergencyContact.contact.emergency_contact_phone}
                                  <p>{emergencyContact.contact.emergency_contact_phone}</p>
                                {/if}
                                {#if emergencyContact.contact.emergency_contact_relationship}
                                  <p>{emergencyContact.contact.emergency_contact_relationship}</p>
                                {/if}
                              {:else}
                                <p>No emergency contact available.</p>
                              {/if}
                              <button type="button" on:click={closeEmergencyContact}>Hide emergency contact</button>
                            </div>
                          {/if}
                        </td>
                      </tr>
                    {/if}
                  {/each}
                {/if}
              </tbody>
            </table>
          </div>

          <div class="role-footer">
            <div class="add-volunteer">
              <div class="add-volunteer__grid">
                <input
                  type="text"
                  class="input"
                  placeholder="First name"
                  value={addForm.first_name}
                  on:input={(event) => updateVolunteerForm(role.id, 'first_name', event.target.value)}
                  on:keydown={(event) => handleAddKeydown(event, role)}
                  aria-label={`First name for ${role.name}`}
                />
                <input
                  type="text"
                  class="input"
                  placeholder="Last name"
                  value={addForm.last_name}
                  on:input={(event) => updateVolunteerForm(role.id, 'last_name', event.target.value)}
                  on:keydown={(event) => handleAddKeydown(event, role)}
                  aria-label={`Last name for ${role.name}`}
                />
                <input
                  type="email"
                  class="input"
                  placeholder="Email address"
                  value={addForm.email}
                  on:input={(event) => updateVolunteerForm(role.id, 'email', event.target.value)}
                  on:keydown={(event) => handleAddKeydown(event, role)}
                  aria-label={`Email for ${role.name}`}
                />
                <input
                  type="tel"
                  class="input"
                  placeholder="Phone (optional)"
                  value={addForm.phone}
                  on:input={(event) => updateVolunteerForm(role.id, 'phone', event.target.value)}
                  on:keydown={(event) => handleAddKeydown(event, role)}
                  aria-label={`Phone for ${role.name}`}
                />
                <select
                  class="input"
                  value={addForm.team_club_affiliation_id}
                  on:change={(event) => updateVolunteerForm(role.id, 'team_club_affiliation_id', event.target.value)}
                  disabled={addState.loading}
                  aria-label={`Team/club for ${role.name}`}
                  title="Team / Club Affiliation"
                >
                  <option value="">Team/Club *</option>
                  {#each $affiliations as aff (aff.id)}
                    <option value={aff.id}>{aff.name}</option>
                  {/each}
                </select>
                <button
                  class="btn btn-primary add-btn"
                  on:click={() => addVolunteerToRole(role)}
                  disabled={addState.loading}
                >
                  {addState.loading ? 'Adding…' : '+ Add'}
                </button>
              </div>

              {#if suggestionLoading[role.id]}
                <div class="suggestions suggestions--loading">Searching existing volunteers…</div>
              {:else if volunteerSuggestions[role.id]?.length}
                <div class="suggestions">
                  <span class="suggestions-intro">Select an existing volunteer:</span>
                  <div class="suggestions-list">
                    {#each volunteerSuggestions[role.id] as profile (profile.id)}
                      <button type="button" class="suggestion-chip" on:click={() => applyVolunteerSuggestion(role.id, profile)}>
                        <span class="name">{profile.first_name || 'No'} {profile.last_name || 'Name'}</span>
                        <span class="email">{profile.email}</span>
                        {#if profile.phone}
                          <span class="phone">{profile.phone}</span>
                        {/if}
                        {#if profile.source === 'contact'}
                          <span class="suggestion-badge">Past volunteer</span>
                        {/if}
                      </button>
                    {/each}
                  </div>
                </div>
              {/if}

              {#if addState.error}
                <div class="inline-alert error">{addState.error}</div>
              {/if}

              {#if addState.success}
                <div class="inline-alert success">{addState.success}</div>
              {/if}
            </div>
          </div>
        </section>
      {/each}
    </div>
  {/if}
  <MeetingPointsEditor />
</div>

<style>
  .leader-dashboard {
    max-width: 1400px;
    margin: 0 auto;
    padding-bottom: 4rem;
  }

  .header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    margin-bottom: 2rem;
    gap: 1.5rem;
    flex-wrap: wrap;
  }

  .header h1 {
    margin: 0 0 0.5rem 0;
    color: var(--text-primary);
  }

  .header p {
    color: var(--text-secondary);
    margin: 0;
  }

  .stats-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
    gap: 1rem;
    margin-bottom: 2rem;
  }

  .stat-card {
    background: var(--bg-primary);
    padding: 1rem 1.25rem;
    border-radius: 12px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
  }

  .stat-card.attention {
    border: 2px solid var(--danger-color);
    background: var(--danger-surface);
  }

  .stat-card.attention .stat-value,
  .stat-card.attention .stat-label {
    color: var(--danger-text);
  }

  .stat-value {
    font-size: 1.75rem;
    font-weight: bold;
    color: var(--text-primary);
    line-height: 1.1;
    font-variant-numeric: tabular-nums;
  }

  .stat-label {
    font-size: 0.9rem;
    color: var(--text-secondary);
    margin-top: 0.25rem;
  }

  .email-form-card {
    background: var(--bg-primary);
    padding: 2rem;
    border-radius: 12px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
    margin-bottom: 2rem;
    border: 1px solid var(--primary-color);
  }

  .email-form-card h3 {
    margin: 0 0 0.5rem 0;
    color: var(--text-primary);
  }

  .email-info {
    color: var(--text-secondary);
    margin-bottom: 1.25rem;
    font-size: 0.95rem;
  }

  .form-group {
    margin-bottom: 1.25rem;
  }

  .form-group label {
    display: block;
    font-weight: 600;
    margin-bottom: 0.5rem;
  }

  .form-group input,
  .form-group textarea {
    width: 100%;
    padding: 0.75rem;
    border: 1px solid var(--input-border);
    border-radius: 8px;
    font-size: 1rem;
    transition: border 0.2s, box-shadow 0.2s;
  }

  .form-group input:focus,
  .form-group textarea:focus {
    outline: none;
    border-color: var(--primary-color);
    box-shadow: 0 0 0 3px rgba(0, 123, 255, 0.15);
  }

  .form-actions {
    display: flex;
    justify-content: flex-end;
    gap: 1rem;
  }

  .roles-container {
    display: flex;
    flex-direction: column;
    gap: 2rem;
  }

  .role-card {
    background: var(--bg-primary);
    border-radius: 16px;
    border: 1px solid var(--border-color);
    box-shadow: 0 22px 40px -25px rgba(15, 23, 42, 0.35);
    overflow: hidden;
  }

  .role-card__header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1.5rem;
    padding: 1.75rem 1.5rem 1.5rem;
    background: linear-gradient(135deg, rgba(13, 110, 253, 0.09), rgba(13, 110, 253, 0.02));
    flex-wrap: wrap;
  }

  .role-card__info {
    flex: 1;
    min-width: 240px;
  }

  .role-card__title-row {
    display: flex;
    align-items: center;
    gap: 0.85rem;
    flex-wrap: wrap;
  }

  .role-card__title-row h2 {
    margin: 0;
    font-size: 1.3rem;
    color: var(--text-primary);
  }

  .filled-pill {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    padding: 0.35rem 0.9rem;
    border-radius: 999px;
    background: rgba(13, 110, 253, 0.12);
    color: var(--info-text);
    font-weight: 600;
    font-size: 0.85rem;
  }

  .role-subtitle {
    margin: 0.45rem 0 0;
    color: var(--text-secondary);
    display: flex;
    gap: 0.4rem;
    flex-wrap: wrap;
    font-size: 0.95rem;
    line-height: 1.4;
  }

  .role-subtitle .separator {
    color: #a0aec0;
  }

  .role-header-actions {
    display: flex;
    align-items: center;
    gap: 0.75rem;
    flex-wrap: wrap;
  }

  .share-link-btn {
    display: inline-flex;
    align-items: center;
    gap: 0.4rem;
    padding: 0.6rem 1.25rem;
    border-radius: 12px;
    background: var(--bg-primary);
    border: 1px solid var(--primary-color);
    color: var(--primary-color);
    font-weight: 600;
    font-size: 0.92rem;
    cursor: pointer;
    transition: background 0.2s, box-shadow 0.2s, transform 0.2s;
  }

  @media (hover: hover) and (pointer: fine) {
    .share-link-btn:hover:not(:disabled) {
      background: var(--info-surface);
      box-shadow: 0 10px 20px -12px rgba(13, 110, 253, 0.45);
      transform: translateY(-1px);
    }
  }

  .share-link-btn:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .share-message {
    font-size: 0.85rem;
    color: var(--primary-color);
    font-weight: 600;
  }

  .table-wrapper {
    overflow-x: auto;
  }

  .volunteer-table {
    width: 100%;
    border-collapse: collapse;
    min-width: 720px;
  }

  .volunteer-table.compact th,
  .volunteer-table.compact td {
    border-bottom: 1px solid var(--border-color);
    padding: 0.85rem 1rem;
  }

  .volunteer-table.compact thead th {
    background: var(--bg-secondary);
    text-transform: uppercase;
    font-size: 0.75rem;
    letter-spacing: 0.08em;
    color: var(--text-secondary);
    text-align: left;
  }

  .volunteer-table .name-col {
    width: 32%;
  }

  .actions-col {
    width: 120px;
    text-align: center;
  }

  .volunteer-row:nth-child(even) td {
    background: var(--bg-primary);
  }

  .volunteer-row.editing td {
    background: var(--info-surface);
  }

  .volunteer-name__text {
    font-weight: 600;
    color: var(--text-primary);
  }

  .actions-cell {
    display: flex;
    justify-content: center;
    align-items: center;
    gap: 0.5rem;
  }

  .editing-actions {
    gap: 0.6rem;
  }

  .name-inputs {
    display: flex;
    gap: 0.6rem;
    flex-wrap: wrap;
  }

  .input {
    width: 100%;
    min-width: 130px;
    padding: 0.55rem 0.65rem;
    border: 1px solid var(--input-border);
    border-radius: 8px;
    font-size: 0.95rem;
    transition: border 0.2s, box-shadow 0.2s;
  }

  .input:focus {
    outline: none;
    border-color: var(--primary-color);
    box-shadow: 0 0 0 3px rgba(13, 110, 253, 0.18);
  }

  .icon-button {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 36px;
    height: 36px;
    border-radius: 50%;
    border: none;
    background: var(--info-surface);
    color: var(--text-muted);
    font-size: 1.2rem;
    cursor: pointer;
    transition: background 0.2s, transform 0.2s;
  }

  .icon-button[aria-expanded="true"] {
    background: var(--info-surface);
    transform: translateY(-1px);
  }

  @media (hover: hover) and (pointer: fine) {
    .icon-button:hover {
      background: var(--info-surface);
      transform: translateY(-1px);
    }
  }

  .actions-menu-wrapper {
    position: relative;
  }

  .actions-menu {
    position: absolute;
    top: 110%;
    right: 0;
    background: var(--bg-primary);
    border-radius: 12px;
    box-shadow: 0 18px 40px -20px rgba(15, 23, 42, 0.4);
    border: 1px solid var(--border-color);
    padding: 0.5rem 0;
    min-width: 180px;
    z-index: 10;
    display: flex;
    flex-direction: column;
    gap: 0.15rem;
  }

  .actions-menu button {
    background: none;
    border: none;
    padding: 0.6rem 1rem;
    text-align: left;
    font-size: 0.92rem;
    color: var(--text-primary);
    cursor: pointer;
    transition: background 0.2s, color 0.2s;
  }

  @media (hover: hover) and (pointer: fine) {
    .actions-menu button:hover {
      background: var(--bg-tertiary);
      color: var(--text-primary);
    }
  }

  .actions-menu button.danger {
    color: var(--danger-color);
  }

  .empty-row td {
    text-align: center;
    color: var(--text-secondary);
    font-style: italic;
    padding: 1.75rem 1rem;
    background: var(--info-surface);
  }

  .role-footer {
    padding: 1.5rem;
    border-top: 1px solid var(--border-color);
    background: var(--bg-primary);
  }

  .add-volunteer {
    display: flex;
    flex-direction: column;
    gap: 1rem;
  }

  .add-volunteer__grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
    gap: 0.75rem;
    align-items: center;
  }

  .add-btn {
    justify-self: flex-start;
    padding: 0.6rem 1.4rem;
    border-radius: 12px;
    font-weight: 600;
  }

  .inline-alert {
    border-radius: 10px;
    padding: 0.75rem 1rem;
    font-size: 0.9rem;
    font-weight: 500;
  }

  .inline-alert.error {
    background: var(--danger-surface);
    color: var(--danger-text);
    border: 1px solid var(--danger-border);
  }

  .inline-alert.success {
    background: var(--success-surface);
    color: var(--success-text);
    border: 1px solid var(--success-border);
  }

  .suggestions {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .suggestions--loading {
    color: var(--text-secondary);
    font-style: italic;
  }

  .suggestions-intro {
    font-size: 0.85rem;
    color: var(--text-secondary);
  }

  .suggestions-list {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .suggestion-chip {
    display: inline-flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 0.2rem;
    padding: 0.55rem 0.75rem;
    border-radius: 8px;
    border: 1px solid var(--input-border);
    background: var(--bg-primary);
    cursor: pointer;
    font-size: 0.85rem;
    min-width: 190px;
    transition: border 0.2s, box-shadow 0.2s, transform 0.2s;
  }

  @media (hover: hover) and (pointer: fine) {
    .suggestion-chip:hover {
      border-color: var(--primary-color);
      box-shadow: 0 4px 12px rgba(13, 110, 253, 0.12);
      transform: translateY(-1px);
    }
  }

  .suggestion-chip .name {
    font-weight: 600;
    color: var(--text-primary);
  }

  .suggestion-chip .email {
    color: var(--primary-color);
  }

  .suggestion-chip .phone {
    color: var(--text-secondary);
    font-size: 0.8rem;
  }

  .suggestion-chip .suggestion-badge {
    font-size: 0.7rem;
    color: var(--text-secondary);
    margin-top: 2px;
  }

  .btn-sm {
    padding: 0.45rem 0.9rem;
    font-size: 0.9rem;
  }

  .loading {
    text-align: center;
    padding: 3rem 0;
    color: var(--text-secondary);
    font-size: 1.05rem;
  }

  .error {
    background: var(--danger-surface);
    border: 1px solid var(--danger-border);
    color: var(--danger-text);
    padding: 1rem;
    border-radius: 10px;
    text-align: center;
    font-weight: 500;
  }

  .empty {
    background: var(--bg-primary);
    padding: 3rem;
    border-radius: 14px;
    text-align: center;
    box-shadow: 0 2px 12px rgba(15, 23, 42, 0.05);
    color: var(--text-secondary);
  }

  .empty h2 {
    margin: 0 0 1rem 0;
    color: var(--text-primary);
  }

  .btn {
    padding: 0.75rem 1.5rem;
    border-radius: 999px;
    border: none;
    font-weight: 600;
    cursor: pointer;
    transition: transform 0.2s, box-shadow 0.2s, background 0.2s;
  }

  .btn.with-icon {
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
  }

  .btn-icon {
    font-size: 1.1rem;
    line-height: 1;
  }

  .btn-primary {
    background: var(--primary-button-bg);
    color: white;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-primary:hover:not(:disabled) {
      transform: translateY(-1px);
      box-shadow: 0 10px 20px rgba(0, 123, 255, 0.18);
    }
  }

  .btn-secondary {
    background: var(--bg-primary);
    color: var(--primary-color);
    border: 1px solid var(--primary-color);
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-secondary:hover:not(:disabled) {
      background: var(--info-surface);
    }
  }

  .volunteer-row td {
    padding: 0.45rem 0.7rem;
  }

  .volunteer-row input {
    width: 100%;
    min-width: 140px;
    padding: 0.35rem 0.55rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    font-size: 0.88rem;
  }

  .actions-editing {
    display: flex;
    gap: 0.4rem;
    justify-content: center;
    align-items: center;
  }

  .btn-secondary.btn-sm {
    background: var(--bg-primary);
    color: var(--primary-color);
    border: 1px solid var(--primary-color);
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-secondary.btn-sm:hover {
      background: var(--info-surface);
    }
  }

  .btn-danger {
    background: #dc3545;
    color: white;
    border: 1px solid #dc3545;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-danger:hover:not(:disabled) {
      background: #c82333;
      border-color: #bd2130;
    }
  }

  .refreshing {
    padding: 0.75rem 1rem;
    margin: 0 1.5rem 0.5rem 1.5rem;
    border-radius: 10px;
    background: rgba(0, 123, 255, 0.08);
    color: var(--link-hover);
    font-weight: 600;
    text-align: center;
  }

  @media (max-width: 1024px) {
    .role-card {
      border-radius: 14px;
    }
  }

  @media (max-width: 768px) {
    .header {
      flex-direction: column;
    }

    .form-actions {
      flex-direction: column;
      align-items: stretch;
    }

    .role-card__header {
      flex-direction: column;
      align-items: stretch;
    }

    .role-card__title-row {
      flex-direction: column;
      align-items: flex-start;
    }

    .actions-col {
      width: auto;
    }

    .add-volunteer__grid {
      grid-template-columns: 1fr;
    }
  }
</style>

