<script>
import { escapeHtml } from '../../lib/utils/escapeHtml';
import { onMount, tick } from 'svelte';
import { BERKELEY_OMNIUM_EVENT_ID } from '../../lib/events';
import { roles } from '../../lib/stores/roles';
  import { saveRoleAdminNote } from '../../lib/roleAdminNotes';
import { domains } from '../../lib/stores/domains';
import { affiliations } from '../../lib/stores/affiliations';
import { auth } from '../../lib/stores/auth';
import { supabase } from '../../lib/supabaseClient';
import { getUserPostgrestClient } from '../../lib/supabaseUserRest';

import { getEdgeInvokeErrorMessage } from '../../lib/edgeFunctionError';
import { push } from 'svelte-spa-router';
import RoleForm from '../../lib/components/RoleForm.svelte';
import BulkUpload from '../../lib/components/BulkUpload.svelte';
import AdminRoleInlineAdd from '../../lib/components/AdminRoleInlineAdd.svelte';
import RoleManagementDialogs from './roles/RoleManagementDialogs.svelte';
import { confirmAction, notify } from '../../lib/stores/notifications';
import { format } from 'date-fns';
import {
  getCriticalOpenSpots,
  getCriticalPositionsRequired,
  normalizeCriticalPositionsInput
} from '../../lib/utils/criticalSpots';
import {
  flexibleSentinel,
  isFlexibleTime,
  formatRoleScheduleDate
} from '../../lib/utils/timeDisplay';

  /** Same RLS as main client; avoids hung GoTrue blocking signups reads (empty list, no error). */
  function clientForAuthedReads() {
    // PostgrestClient vs SupabaseClient: same .from().select() chain; narrow for tooling.
    return /** @type {typeof supabase} */ (getUserPostgrestClient() ?? supabase);
  }

  export let params = {};

  let loading = true;
  let error = '';
  let showForm = false;
  let showBulkUpload = false;
  let editingRole = null;
  let submitting = false;
  let expandedRoles = new Set(); // Track which roles are expanded
  let roleVolunteers = {}; // Store volunteers for each role
  let showAllVolunteers = false; // Track if all volunteers are shown
  let showDomainLeaderModal = false;
  let selectedDomain = null;
  let availableLeaders = [];
  let selectedLeaderId = '';
  let loadingLeaders = false;
  let assigningLeader = false;
  let domainModalError = '';
  let groupedRoles = [];
  let leaderFormValues = {};
  let creatingLeaderFor = null;
  let leaderAddSuccess = null;
  let leaderAddSuccessTimeout = null;
  let leaderSuggestions = {};
  let leaderSuggestionLoading = {};
  let leaderSuggestionTimers = {};
  let pendingDomainForNewLeader = null;
  let showAddVolunteerModal = false;
  let addVolunteerForm = {
    email: '',
    first_name: '',
    last_name: '',
    phone: ''
  };
  let addingVolunteer = false;
  let addVolunteerError = '';
  let addVolunteerSuggestions = [];
  let addVolunteerSuggestionLoading = false;
  let addVolunteerSuggestionTimer = null;
  let defaultDomainId = null;
  let returnToPath = '';
  let returnDomainId = '';
  let roleDialogs;

  onMount(async () => {
    const a = await auth.ensureAdminRouteReady();
    if (!a.isAdmin) {
      push('/volunteer');
      return;
    }

    const queryIndex = window.location.hash.indexOf('?');
    const searchParams = new URLSearchParams(queryIndex === -1 ? '' : window.location.hash.slice(queryIndex + 1));
    const domainParam = searchParams.get('domainId');
    defaultDomainId = domainParam && domainParam !== 'null' ? domainParam : null;
    returnToPath = searchParams.get('returnTo') || '';
    returnDomainId = searchParams.get('returnDomainId') || '';
    const requestedRoster = searchParams.get('roster');

    if (params.id === 'new') {
      showForm = true;
      loading = false;
      try {
        await Promise.all([domains.fetchDomains(), affiliations.fetchAffiliations()]);
      } catch (err) {
        console.error('Failed to load domains:', err);
      }
    } else if (params.id) {
      try {
        const [roleData] = await Promise.all([
          roles.fetchRole(params.id),
          domains.fetchDomains(),
          affiliations.fetchAffiliations()
        ]);
        editingRole = roleData;
        showForm = true;
      } catch (err) {
        error = err.message;
      } finally {
        loading = false;
      }
    } else {
      try {
        await Promise.all([roles.fetchRoles(), domains.fetchDomains()]);
        affiliations.fetchAffiliations().catch(() => {});
        if ($roles.some((role) => role.id === requestedRoster)) {
          const loadingRoster = toggleRoleExpansion(requestedRoster);
          loading = false;
          await tick();
          document.getElementById(`role-roster-toggle-${requestedRoster}`)?.focus();
          await loadingRoster;
        }
      } catch (err) {
        error = err.message;
      } finally {
        loading = false;
      }
    }
  });

  async function toggleRoleExpansion(roleId) {
    if (expandedRoles.has(roleId)) {
      // Collapse - remove from set
      expandedRoles.delete(roleId);
      expandedRoles = new Set(expandedRoles); // Trigger reactivity
    } else {
      // Expand - add to set and fetch volunteers if not already loaded
      expandedRoles.add(roleId);
      expandedRoles = new Set(expandedRoles); // Trigger reactivity
      
      if (!roleVolunteers[roleId]) {
        await fetchRoleVolunteers(roleId);
      }
    }
  }

  async function fetchRoleVolunteers(roleId) {
    try {
      const { data, error: fetchError } = await clientForAuthedReads()
        .from('signups')
        .select(`
          id,
          signed_up_at,
          phone,
          volunteer:profiles!volunteer_id(
            id,
            first_name,
            last_name,
            email,
            phone
          )
        `)
        .eq('role_id', roleId)
        .eq('status', 'confirmed')
        .order('signed_up_at', { ascending: true });

      if (fetchError) throw fetchError;

      roleVolunteers[roleId] = data || [];
      roleVolunteers = { ...roleVolunteers }; // Trigger reactivity
    } catch (err) {
      console.error('Error fetching volunteers:', err);
      error = 'Failed to load volunteers: ' + err.message;
    }
  }

  async function handleRoleVolunteerAdded(roleId) {
    try {
      await Promise.all([
        roles.fetchRoles(),
        fetchRoleVolunteers(roleId)
      ]);
    } catch (refreshError) {
      console.error('Failed to refresh roles after inline add:', refreshError);
      error = refreshError.message || 'Volunteer was added, but the role list did not refresh automatically.';
    }
  }

  async function toggleAllVolunteers() {
    showAllVolunteers = !showAllVolunteers;
    
    if (showAllVolunteers) {
      // Expand all roles
      const allRoleIds = $roles.map(r => r.id);
      expandedRoles = new Set(allRoleIds);
      
      // Fetch volunteers for all roles that haven't been loaded yet
      const fetchPromises = allRoleIds
        .filter(id => !roleVolunteers[id])
        .map(id => fetchRoleVolunteers(id));
      
      await Promise.all(fetchPromises);
    } else {
      // Collapse all roles
      expandedRoles = new Set();
    }
  }

  function navigateAfterForm() {
    if (returnToPath) {
      let target = returnToPath;
      if (returnDomainId) {
        const separator = target.includes('?') ? '&' : '?';
        target = `${target}${separator}manageDomain=${returnDomainId}`;
      }
      push(target);
    } else {
      push('/admin/roles');
    }
  }

  function normalizeRoleFormData(formData) {
    const sanitizeSelect = (value) => {
      if (value === undefined || value === null || value === '' || value === 'null') {
        return null;
      }
      return value;
    };

    const event_date = (formData.event_date && String(formData.event_date).trim()) || null;
    let completion_month = null;
    const cmRaw = formData.completion_month;
    if (!event_date && cmRaw && String(cmRaw).trim()) {
      const cm = String(cmRaw).trim();
      if (/^\d{4}-\d{2}$/.test(cm)) {
        completion_month = `${cm}-01`;
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(cm)) {
        completion_month = `${cm.slice(0, 8)}01`;
      }
    }

    const flex = flexibleSentinel();
    let start_time = (formData.start_time && String(formData.start_time).trim()) || null;
    let end_time = (formData.end_time && String(formData.end_time).trim()) || null;
    if (!start_time && !end_time) {
      start_time = flex.start_time;
      end_time = flex.end_time;
    }

    // The admin note is saved to its own admin-only table, never with the public shift.
    const { admin_note: _adminNote, ...shiftFields } = formData;
    return {
      ...shiftFields,
      event_date,
      completion_month,
      start_time,
      end_time,
      positions_total: Number(formData.positions_total) || 0,
      domain_id: sanitizeSelect(formData.domain_id),
      leader_id: sanitizeSelect(formData.leader_id),
      critical_positions_required: normalizeCriticalPositionsInput(
        formData.critical_positions_required,
        Number(formData.positions_total) || 0
      ),
      critical: normalizeCriticalPositionsInput(
        formData.critical_positions_required,
        Number(formData.positions_total) || 0
      ) > 0
    };
  }

  async function handleSubmit(event) {
    const rawFormData = event.detail;
    const formData = normalizeRoleFormData(rawFormData);
    submitting = true;
    error = '';

    try {
      const saved = editingRole
        ? await roles.updateRole(editingRole.id, { ...formData, created_by: $auth.user.id })
        : await roles.createRole({ ...formData, created_by: $auth.user.id });
      await saveRoleAdminNote(saved?.id ?? editingRole?.id, rawFormData.admin_note);

      navigateAfterForm();
    } catch (err) {
      error = err.message;
    } finally {
      submitting = false;
    }
  }

  function handleCancel() {
    navigateAfterForm();
  }

  function showBulkUploadDialog() {
    showBulkUpload = true;
    showForm = false;
  }

  async function handleBulkImport(event) {
    const rolesToImport = event.detail.roles;
    submitting = true;
    error = '';

    try {
      let successCount = 0;
      let failCount = 0;
      const errors = [];
      /** Cache domain name -> id so we create each new domain only once per import */
      const domainNameToId = new Map();

      for (const roleData of rolesToImport) {
        try {
          // Resolve domain_id from domain_name: use cache, existing, or create missing
          let domainId = null;
          if (roleData.domain_name) {
            const name = String(roleData.domain_name).trim();
            if (domainNameToId.has(name)) {
              domainId = domainNameToId.get(name);
            } else {
              const { data: domainData } = await supabase
                .from('volunteer_leader_domains')
                .select('id')
                .eq('name', name)
                .eq('event_id', BERKELEY_OMNIUM_EVENT_ID)
                .maybeSingle();

              if (domainData) {
                domainId = domainData.id;
                domainNameToId.set(name, domainId);
              } else {
                const created = await domains.createDomain({ name, description: null, leader_id: null });
                domainId = created.id;
                domainNameToId.set(name, domainId);
              }
            }
          }

          // Look up leader_id from email if provided (only if no domain)
          let leaderId = null;
          if (roleData.leader_email && !domainId) {
            const { data: leaderData } = await supabase
              .from('profiles')
              .select('id')
              .eq('email', roleData.leader_email)
              .in('role', ['volunteer_leader', 'admin'])
              .single();
            
            if (leaderData) {
              leaderId = leaderData.id;
            } else {
              // Leader not found - warn but continue
              errors.push(`${roleData.name}: Leader "${roleData.leader_email}" not found - role created without leader`);
            }
          }

          // Remove non-column fields from data (leader_email, domain_name are resolved; critical stays)
          const { leader_email, domain_name, ...roleDataClean } = roleData;
          const sentinel = flexibleSentinel();
          const startTime = roleDataClean.start_time === 'flexible' ? sentinel.start_time : roleDataClean.start_time;
          const endTime = roleDataClean.end_time === 'flexible' ? sentinel.end_time : roleDataClean.end_time;

          const criticalPositionsRequired = normalizeCriticalPositionsInput(
            roleDataClean.critical_positions_required ?? (roleDataClean.critical ? roleDataClean.positions_total : 0),
            roleDataClean.positions_total
          );
          const { critical = false, critical_positions_required, ...rest } = roleDataClean;
          await roles.createRole({
            ...rest,
            start_time: startTime,
            end_time: endTime,
            domain_id: domainId,
            leader_id: leaderId,
            critical_positions_required: criticalPositionsRequired,
            critical: criticalPositionsRequired > 0 || !!critical,
            created_by: $auth.user.id
          });
          successCount++;
        } catch (err) {
          failCount++;
          errors.push(`${roleData.name}: ${err.message}`);
        }
      }

      if (successCount > 0) {
        notify(`Imported ${successCount} ${successCount === 1 ? 'role' : 'roles'}.${failCount > 0 ? ` ${failCount} failed; see the import errors below.` : ''}`);
      }

      if (errors.length > 0) {
        error = `Import errors:\n${errors.join('\n')}`;
      }

      showBulkUpload = false;
      
      await Promise.all([roles.fetchRoles(), domains.fetchDomains()]);
    } catch (err) {
      error = err.message;
    } finally {
      submitting = false;
    }
  }

  function handleBulkCancel() {
    showBulkUpload = false;
  }

  async function handleDelete(roleId) {
    const confirmed = await confirmAction({
      title: 'Delete this role?',
      message: 'This action cannot be undone.',
      confirmLabel: 'Delete role'
    });
    if (!confirmed) return;

    try {
      await roles.deleteRole(roleId);
      if (editingRole?.id === roleId) {
        editingRole = null;
        showForm = false;
        push('/admin/roles');
      }
    } catch (err) {
      error = err.message;
    }
  }

  async function handleDuplicate(roleId) {
    try {
      const newRole = await roles.duplicateRole(roleId);
      if (editingRole?.id === roleId) {
        editingRole = newRole;
        push(`/admin/roles/${newRole.id}`);
      }
    } catch (err) {
      error = err.message;
    }
  }

  async function toggleFeatured(role) {
    try {
      await roles.updateRole(role.id, { featured: !role.featured });
    } catch (err) {
      error = err.message;
    }
  }

  async function updateCriticalPositionsRequired(role, value) {
    const nextValue = normalizeCriticalPositionsInput(value, role.positions_total);
    const currentValue = getCriticalPositionsRequired(role);

    if (nextValue === currentValue) return;

    try {
      await roles.updateRole(role.id, {
        critical_positions_required: nextValue,
        critical: nextValue > 0
      });
    } catch (err) {
      error = err.message;
    }
  }

  function exportToCSV() {
    const headers = ['Role Name', 'Event Date', 'Start Time', 'End Time', 'Location', 'Total Positions', 'Filled Positions', 'Fill %'];
    const rows = $roles.map(role => {
      const start = isFlexibleTime(role) ? 'Flexible' : (role.start_time || '');
      const end = isFlexibleTime(role) ? 'Flexible' : (role.end_time || '');
      const dateCell = formatRoleScheduleDate(role, 'long');
      return [
        role.name,
        dateCell,
        start,
        end,
        role.location || '',
        role.positions_total,
        role.positions_filled,
        Math.round((role.positions_filled / role.positions_total) * 100)
      ];
    });

    const csvContent = [
      headers.join(','),
      ...rows.map(row => row.map(cell => `"${cell}"`).join(','))
    ].join('\n');

    const blob = new Blob([csvContent], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `volunteer-roles-${new Date().toISOString().split('T')[0]}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function loadLeaderOptions() {
    loadingLeaders = true;
    try {
      const { data, error: profilesError } = await supabase
        .from('profiles')
        .select('id, first_name, last_name, email')
        .order('first_name', { ascending: true })
        .order('last_name', { ascending: true });

      if (profilesError) throw profilesError;

      availableLeaders = data || [];
    } catch (err) {
      console.error('Error loading users:', err);
      domainModalError = 'Failed to load users: ' + err.message;
    } finally {
      loadingLeaders = false;
    }
  }

  async function openDomainLeaderModal(domain) {
    if (!domain) return;

    const fullDomain = domain.id ? ($domains.find(d => d.id === domain.id) || domain) : domain;

    selectedDomain = fullDomain;
    selectedLeaderId = fullDomain.leader?.id || '';
    domainModalError = '';
    showDomainLeaderModal = true;

    if (availableLeaders.length === 0) {
      await loadLeaderOptions();
    }
  }

  function closeDomainLeaderModal() {
    showDomainLeaderModal = false;
    selectedDomain = null;
    selectedLeaderId = '';
    assigningLeader = false;
    domainModalError = '';
    pendingDomainForNewLeader = null;
  }

  async function assignDomainLeader() {
    if (!selectedDomain || !selectedLeaderId) {
      domainModalError = 'Please select a leader.';
      return;
    }

    assigningLeader = true;
    domainModalError = '';

    try {
      await updateDomainLeader(selectedDomain.id, selectedLeaderId);
      closeDomainLeaderModal();
    } catch (err) {
      console.error('Error assigning leader:', err);
      domainModalError = 'Failed to assign leader: ' + err.message;
    } finally {
      assigningLeader = false;
    }
  }

  function handleLeaderSelectChange(event) {
    const value = /** @type {HTMLSelectElement} */ (event.currentTarget).value;

    if (value === '__add_new__') {
      pendingDomainForNewLeader = selectedDomain;
      addVolunteerForm = {
        email: '',
        first_name: '',
        last_name: '',
        phone: ''
      };
      addVolunteerError = '';
      showAddVolunteerModal = true;
      selectedLeaderId = '';
      /** @type {HTMLSelectElement} */ (event.currentTarget).value = '';
      return;
    }

    selectedLeaderId = value;
  }

  function getUserDisplay(user) {
    if (!user) return 'Unnamed user';
    const parts = [user.first_name, user.last_name].filter(Boolean).join(' ').trim();
    if (parts) {
      return user.email ? `${parts} (${user.email})` : parts;
    }
    return user.email || 'Unnamed user';
  }

  function groupRolesList(rolesList) {
    const domainMap = new Map();

    rolesList.forEach(role => {
      const domainId = role.domain?.id || 'no-domain';
      if (!domainMap.has(domainId)) {
        domainMap.set(domainId, {
          id: domainId,
          name: role.domain?.name || 'No Domain',
          leader: role.domain?.leader || null,
          domain: role.domain || null,
          roles: []
        });
      }

      domainMap.get(domainId).roles.push(role);
    });

    return Array.from(domainMap.values());
  }

  $: groupedRoles = groupRolesList($roles);

  function setLeaderForm(domainId, updates) {
    const existing = leaderFormValues[domainId] || {
      first_name: '',
      last_name: '',
      email: '',
      error: '',
      success: ''
    };

    leaderFormValues = {
      ...leaderFormValues,
      [domainId]: {
        ...existing,
        ...updates
      }
    };
  }

  function handleLeaderFormInput(domainId, field, value) {
    const existing = leaderFormValues[domainId] || {};
    const updatedForm = { ...existing, [field]: value };
    setLeaderForm(domainId, { [field]: value });
    scheduleLeaderSuggestions(domainId, updatedForm);
  }

  function scheduleLeaderSuggestions(domainId, formSnapshot) {
    if (leaderSuggestionTimers[domainId]) clearTimeout(leaderSuggestionTimers[domainId]);
    const form = formSnapshot ?? leaderFormValues[domainId] ?? {};
    const email = (form.email || '').trim();
    const first = (form.first_name || '').trim();
    const last = (form.last_name || '').trim();
    if (!email && first.length < 2 && last.length < 2) {
      leaderSuggestions = { ...leaderSuggestions, [domainId]: [] };
      leaderSuggestionLoading = { ...leaderSuggestionLoading, [domainId]: false };
      return;
    }
    leaderSuggestionLoading = { ...leaderSuggestionLoading, [domainId]: true };
    leaderSuggestionTimers[domainId] = setTimeout(() => fetchLeaderSuggestions(domainId, formSnapshot), 300);
  }

  async function fetchLeaderSuggestions(domainId, formSnapshot) {
    leaderSuggestionTimers[domainId] = null;
    const form = formSnapshot ?? leaderFormValues[domainId] ?? {};
    try {
      const email = (form.email || '').trim();
      const first = (form.first_name || '').trim().replace(/[,%]/g, '');
      const last = (form.last_name || '').trim().replace(/[,%]/g, '');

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
      leaderSuggestions = { ...leaderSuggestions, [domainId]: Array.from(byEmail.values()).slice(0, 8) };
    } catch (err) {
      console.error('Leader suggestions error:', err);
      leaderSuggestions = { ...leaderSuggestions, [domainId]: [] };
    } finally {
      leaderSuggestionLoading = { ...leaderSuggestionLoading, [domainId]: false };
    }
  }

  function applyLeaderSuggestion(domainId, person) {
    setLeaderForm(domainId, {
      first_name: person.first_name || '',
      last_name: person.last_name || '',
      email: person.email || '',
      phone: person.phone || (leaderFormValues[domainId] || {}).phone || ''
    });
    leaderSuggestions = { ...leaderSuggestions, [domainId]: [] };
  }

  async function createLeaderAccount({ first_name, last_name, email, phone = null }) {
    // Check if user already exists (signUp returns fake user when email exists + confirmations on)
    const { data: existingProfile } = await supabase
      .from('profiles')
      .select('id')
      .eq('email', email)
      .maybeSingle();

    if (existingProfile) {
      await supabase
        .from('profiles')
        .update({
          first_name,
          last_name,
          phone,
          role: 'volunteer_leader'
        })
        .eq('id', existingProfile.id);
      return existingProfile.id;
    }

    const tempPassword = Math.random().toString(36).slice(-12) + Math.random().toString(36).slice(-12);
    const { data: authData, error: authError } = await supabase.auth.signUp({
      email,
      password: tempPassword,
      options: {
        data: {
          first_name,
          last_name,
          role: 'volunteer_leader'
        },
        emailRedirectTo: `${window.location.origin}/#/volunteer`
      }
    });

    if (authError) throw authError;
    if (!authData?.user?.id) {
      throw new Error('User creation failed.');
    }

    const userId = authData.user.id;

    // Wait for handle_new_user trigger to create profile
    let profileReady = false;
    for (let i = 0; i < 10; i++) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('id')
        .eq('id', userId)
        .maybeSingle();
      if (profile) {
        profileReady = true;
        break;
      }
      await new Promise((r) => setTimeout(r, 300));
    }
    if (!profileReady) {
      throw new Error('Profile creation is taking longer than expected. Please try again in a moment.');
    }

    const { error: profileError } = await supabase
      .from('profiles')
      .update({
        first_name,
        last_name,
        phone,
        role: 'volunteer_leader'
      })
      .eq('id', userId);

    if (profileError) {
      console.warn('Profile update warning:', profileError.message);
    }

    return userId;
  }

  async function sendLeaderInviteEmail({ email, first_name, domainName }) {
    try {
      const loginUrl = escapeHtml(`${window.location.origin}/#/auth/login`);
      const domain = escapeHtml(domainName);

      await supabase.functions.invoke('send-email', {
        body: {
          to: email,
          subject: `You're now the volunteer leader for ${domainName}`,
          html: `
            <h2>Welcome aboard!</h2>
            <p>Hi ${escapeHtml(first_name || 'there')},</p>
            <p>You've been added as the volunteer leader for <strong>${domain}</strong>.</p>
            <p>Please follow these steps to finish setting up:</p>
            <ol>
              <li>Visit <a href="${loginUrl}">${loginUrl}</a> and sign in with this email address.</li>
              <li>Check your email for a sign-in link. No password needed.</li>
              <li>Complete any missing profile details and fill out the emergency contact form.</li>
              <li>Once finished, you'll see your Volunteer Leader dashboard with all the roles you manage.</li>
            </ol>
            <p>If you have any questions or need help getting started, just reply to this email.</p>
            <p>Thank you for leading our volunteers!</p>
          `
        }
      });
    } catch (err) {
      console.error('Failed to send leader invite email:', err);
      throw new Error('Leader assigned, but the notification email could not be sent. Please contact them manually.');
    }
  }

  async function updateDomainLeader(domainId, leaderId) {
    const { data, error: updateError } = await supabase
      .from('volunteer_leader_domains')
      .update({ leader_id: leaderId })
      .eq('id', domainId)
      .select()
      .maybeSingle();

    if (updateError) throw updateError;
    if (!data) {
      throw new Error('Failed to assign leader — update returned no rows. You may need admin permissions.');
    }

    await Promise.all([roles.fetchRoles(), domains.fetchDomains()]);
  }

  function closeAddVolunteerModal() {
    showAddVolunteerModal = false;
    addingVolunteer = false;
    addVolunteerError = '';
    pendingDomainForNewLeader = null;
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
      console.error('Add leader suggestions error:', err);
      addVolunteerSuggestions = [];
    } finally {
      addVolunteerSuggestionLoading = false;
    }
  }

  function applyAddVolunteerSuggestion(person) {
    addVolunteerForm = {
      first_name: person.first_name || '',
      last_name: person.last_name || '',
      email: person.email || '',
      phone: person.phone || addVolunteerForm.phone
    };
    addVolunteerSuggestions = [];
  }

  async function createVolunteerLeader() {
    if (!pendingDomainForNewLeader) {
      addVolunteerError = 'No domain selected.';
      return;
    }

    if (!addVolunteerForm.email.trim() || !addVolunteerForm.first_name.trim() || !addVolunteerForm.last_name.trim()) {
      addVolunteerError = 'Email, first name, and last name are required.';
      return;
    }

    addingVolunteer = true;
    addVolunteerError = '';

    const domainId = pendingDomainForNewLeader.id;
    const domainName = pendingDomainForNewLeader.name;
    const newLeaderDetails = {
      first_name: addVolunteerForm.first_name.trim(),
      last_name: addVolunteerForm.last_name.trim(),
      email: addVolunteerForm.email.trim(),
      phone: addVolunteerForm.phone?.trim() || null
    };

    try {
      const { data, error } = await supabase.functions.invoke('create-leader', {
        body: {
          domainId,
          first_name: newLeaderDetails.first_name,
          last_name: newLeaderDetails.last_name,
          email: newLeaderDetails.email,
          phone: newLeaderDetails.phone
        }
      });
      if (error || data?.error) throw new Error(await getEdgeInvokeErrorMessage(data, error, 'Failed to create leader'));
      const userId = data?.userId;
      if (!userId) throw new Error('No user ID returned');

      await Promise.all([roles.fetchRoles(), domains.fetchDomains()]);

      availableLeaders = [...availableLeaders, {
        id: userId,
        ...newLeaderDetails
      }].sort((a, b) => {
        const nameA = `${a.first_name || ''} ${a.last_name || ''}`.trim().toLowerCase();
        const nameB = `${b.first_name || ''} ${b.last_name || ''}`.trim().toLowerCase();
        return nameA.localeCompare(nameB);
      });

      selectedLeaderId = userId;

      showAddVolunteerModal = false;
      addVolunteerForm = {
        email: '',
        first_name: '',
        last_name: '',
        phone: ''
      };
      pendingDomainForNewLeader = null;

      notify(`${newLeaderDetails.first_name} ${newLeaderDetails.last_name} is now the volunteer leader for ${domainName}.`);

      sendLeaderInviteEmail({
        email: newLeaderDetails.email,
        first_name: newLeaderDetails.first_name,
        domainName
      }).then(() => {
        console.info(`Invite email sent to ${newLeaderDetails.email}`);
      }).catch(emailErr => {
        console.error('Leader invite email failed:', emailErr);
        notify(`Leader created, but we couldn't send the invite email automatically. Please contact ${newLeaderDetails.email} manually.`, { tone: 'error' });
      });
    } catch (err) {
      console.error('Create volunteer leader error:', err);
      addVolunteerError = 'Failed to create volunteer: ' + err.message;
    } finally {
      addingVolunteer = false;
    }
  }

  async function handleInlineLeaderSubmit(domain) {
    const form = leaderFormValues[domain.id] || {};
    const firstName = form.first_name?.trim() || '';
    const lastName = form.last_name?.trim() || '';
    const email = form.email?.trim() || '';
    const phone = form.phone?.trim() || null;

    if (!firstName || !lastName || !email) {
      setLeaderForm(domain.id, { error: 'First name, last name, and email are required.' });
      return;
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      setLeaderForm(domain.id, { error: 'Please enter a valid email address.' });
      return;
    }

    creatingLeaderFor = domain.id;
    setLeaderForm(domain.id, { error: '', success: '' });

    try {
      const { data, error } = await supabase.functions.invoke('create-leader', {
        body: { domainId: domain.id, first_name: firstName, last_name: lastName, email, phone }
      });
      if (error || data?.error) throw new Error(await getEdgeInvokeErrorMessage(data, error, 'Failed to create leader'));
      const userId = data?.userId;
      if (!userId) throw new Error('No user ID returned');

      await Promise.all([roles.fetchRoles(), domains.fetchDomains()]);

      availableLeaders = [...availableLeaders, {
        id: userId,
        first_name: firstName,
        last_name: lastName,
        email,
        phone: null
      }].sort((a, b) => {
        const nameA = `${a.first_name || ''} ${a.last_name || ''}`.trim().toLowerCase();
        const nameB = `${b.first_name || ''} ${b.last_name || ''}`.trim().toLowerCase();
        return nameA.localeCompare(nameB);
      });

      setLeaderForm(domain.id, {
        first_name: '',
        last_name: '',
        email: '',
        error: ''
      });

      sendLeaderInviteEmail({
        email,
        first_name: firstName,
        domainName: domain.name
      }).then(() => {
        console.info(`Invite email sent to ${email}`);
        leaderAddSuccess = { domainName: domain.name, leaderName: `${firstName} ${lastName}`.trim(), email };
        if (leaderAddSuccessTimeout) clearTimeout(leaderAddSuccessTimeout);
        leaderAddSuccessTimeout = setTimeout(() => {
          leaderAddSuccess = null;
          leaderAddSuccessTimeout = null;
        }, 6000);
      }).catch(emailErr => {
        console.error('Email invite error:', emailErr);
        leaderAddSuccess = { domainName: domain.name, leaderName: `${firstName} ${lastName}`.trim(), email, emailFailed: true };
        if (leaderAddSuccessTimeout) clearTimeout(leaderAddSuccessTimeout);
        leaderAddSuccessTimeout = setTimeout(() => {
          leaderAddSuccess = null;
          leaderAddSuccessTimeout = null;
        }, 8000);
      });
    } catch (err) {
      console.error('Inline leader creation error:', err);
      setLeaderForm(domain.id, { error: err.message || 'Failed to create leader.' });
    } finally {
      creatingLeaderFor = null;
    }
  }

  function handleLeaderFormKeydown(event, domain) {
    if (event.key === 'Enter') {
      event.preventDefault();
      handleInlineLeaderSubmit(domain);
    }
  }
</script>

<div class="roles-page">
  {#if showBulkUpload}
    <div class="form-container">
      <BulkUpload
        on:import={handleBulkImport}
        on:cancel={handleBulkCancel}
      />
    </div>
  {:else if showForm}
    <div class="form-container">
      <h1>{editingRole ? 'Edit Role' : 'Create New Role'}</h1>
      
      {#if error}
        <div class="alert alert-error">{error}</div>
      {/if}

      {#key editingRole?.id}
        <RoleForm
          role={editingRole}
          loading={submitting}
          on:submit={handleSubmit}
          on:cancel={handleCancel}
          defaultDomainId={defaultDomainId}
        />
      {/key}
      {#if editingRole}
        <div class="form-actions form-actions--edit-footer">
          <button
            type="button"
            class="btn btn-secondary"
            on:click={() => handleDuplicate(editingRole.id)}
            disabled={submitting}
          >
            Duplicate role
          </button>
          <button
            type="button"
            class="btn btn-danger"
            on:click={() => handleDelete(editingRole.id)}
            disabled={submitting}
          >
            Delete role
          </button>
        </div>
      {/if}
    </div>
  {:else}
    <div class="header">
      <div>
        <h1>Volunteer Roles</h1>
        <p>Manage all volunteer opportunities</p>
      </div>
      
      <div class="header-actions">
        <button class="btn btn-secondary" on:click={toggleAllVolunteers}>
          {showAllVolunteers ? '📋 Hide All Volunteers' : '📋 Show All Volunteers'}
        </button>
        <button class="btn btn-secondary" on:click={exportToCSV}>
          Export CSV
        </button>
        <button class="btn btn-info" on:click={showBulkUploadDialog}>
          📤 Bulk Upload
        </button>
        <a href="#/admin/roles/new" class="btn btn-primary">+ Create Role</a>
      </div>
    </div>

    {#if error}
      <div class="alert alert-error">{error}</div>
    {/if}

    {#if loading}
      <div class="loading">Loading roles...</div>
    {:else if $roles.length === 0}
      <div class="empty">
        <h2>No roles yet</h2>
        <p>Create your first volunteer role to get started</p>
        <a href="#/admin/roles/new" class="btn btn-primary">Create Role</a>
      </div>
    {:else}
      <div class="roles-table">
        <section class="leaders-summary">
          <div class="leaders-summary-header">
            <div>
              <h2>Volunteer Leaders</h2>
              <p>Review domain assignments and contact information</p>
            </div>
          </div>

          {#if leaderAddSuccess}
            <div class="leader-add-success-banner" class:leader-add-success-banner--warn={leaderAddSuccess.emailFailed} role="status">
              <span>
                {#if leaderAddSuccess.emailFailed}
                  Leader added. Email could not be sent to {leaderAddSuccess.email}. Please contact them manually.
                {:else}
                  Email sent to {leaderAddSuccess.email} for {leaderAddSuccess.domainName}.
                {/if}
              </span>
              <button type="button" class="leader-add-success-dismiss" on:click={() => { leaderAddSuccess = null; if (leaderAddSuccessTimeout) clearTimeout(leaderAddSuccessTimeout); leaderAddSuccessTimeout = null; }} aria-label="Dismiss">×</button>
            </div>
          {/if}

          {#if $domains.length === 0}
            <div class="empty-state">No domains configured yet.</div>
          {:else}
            <div class="leaders-table-wrapper">
              <table class="leaders-table">
                <thead>
                  <tr>
                    <th>Domain</th>
                    <th>Leader</th>
                    <th>Contact</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {#each $domains as domain (domain.id)}
                    {@const form = leaderFormValues[domain.id] || {
                      first_name: '',
                      last_name: '',
                      email: '',
                      error: '',
                      success: ''
                    }}
                    {@const isCreating = creatingLeaderFor === domain.id}
                    <tr>
                      <td>
                        <strong>{domain.name}</strong>
                      </td>
                      <td>
                        {#if domain.leader}
                          {domain.leader.first_name} {domain.leader.last_name}
                        {:else}
                          <div class="inline-leader-inputs">
                            <input
                              class="input-sm"
                              type="text"
                              placeholder="First name"
                              value={form.first_name}
                              on:input={(e) => handleLeaderFormInput(domain.id, 'first_name', /** @type {HTMLInputElement} */ (e.currentTarget).value)}
                              on:keydown={(e) => handleLeaderFormKeydown(e, domain)}
                              disabled={isCreating}
                            />
                            <input
                              class="input-sm"
                              type="text"
                              placeholder="Last name"
                              value={form.last_name}
                              on:input={(e) => handleLeaderFormInput(domain.id, 'last_name', /** @type {HTMLInputElement} */ (e.currentTarget).value)}
                              on:keydown={(e) => handleLeaderFormKeydown(e, domain)}
                              disabled={isCreating}
                            />
                          </div>
                          {#if leaderSuggestionLoading[domain.id]}
                            <div class="leader-suggestions leader-suggestions--loading">Searching…</div>
                          {:else if leaderSuggestions[domain.id]?.length}
                            <div class="leader-suggestions">
                              {#each leaderSuggestions[domain.id] as person (person.id)}
                                <button
                                  type="button"
                                  class="leader-suggestion-chip"
                                  on:click={() => applyLeaderSuggestion(domain.id, person)}
                                >
                                  <span class="name">{person.first_name || ''} {person.last_name || ''}</span>
                                  <span class="email">{person.email}</span>
                                  {#if person.source === 'contact'}
                                    <span class="badge">Past volunteer</span>
                                  {/if}
                                </button>
                              {/each}
                            </div>
                          {/if}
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
                          <div class="inline-email-input">
                            <input
                              class="input-sm"
                              type="email"
                              placeholder="Email address"
                              value={form.email}
                              on:input={(e) => handleLeaderFormInput(domain.id, 'email', /** @type {HTMLInputElement} */ (e.currentTarget).value)}
                              on:keydown={(e) => handleLeaderFormKeydown(e, domain)}
                              disabled={isCreating}
                            />
                          </div>
                        {/if}
                      </td>
                      <td class="leader-actions">
                        {#if domain.leader}
                          <button
                            class="btn btn-sm btn-secondary"
                            type="button"
                            on:click={() => openDomainLeaderModal(domain)}
                          >
                            Change leader
                          </button>
                        {:else}
                          <div class="inline-actions">
                            <button
                              class="btn btn-sm btn-primary"
                              type="button"
                              on:click={() => handleInlineLeaderSubmit(domain)}
                              disabled={isCreating}
                            >
                              {isCreating ? 'Adding…' : 'Add'}
                            </button>
                            {#if form.error}
                              <div class="form-error-text">{form.error}</div>
                            {/if}
                          </div>
                        {/if}
                      </td>
                    </tr>
                  {/each}
                </tbody>
              </table>
            </div>
          {/if}
        </section>

        {#each groupedRoles as group (group.id)}
          <div class="domain-group">
            <div class="domain-header">
              <div class="domain-header-info">
                <h3>{group.name}</h3>
                {#if group.domain}
                  {#if group.leader}
                    <div class="domain-leader-text">Leader: {group.leader.first_name} {group.leader.last_name}</div>
                  {:else}
                    <div class="domain-leader-text no-leader">
                      Leader: —
                      <button
                        class="btn btn-sm btn-secondary add-leader-btn"
                        type="button"
                        on:click={() => openDomainLeaderModal(group.domain)}
                      >
                        Add leader
                      </button>
                    </div>
                  {/if}
                {:else}
                  <div class="domain-leader-text no-leader">No domain leader</div>
                {/if}
              </div>
              <div class="domain-header-actions">
                <button
                  type="button"
                  class="btn btn-sm btn-primary"
                  on:click={() => roleDialogs.openEmailModal(group)}
                  title="Send email to all volunteers in this domain"
                >
                  Email this domain's volunteers
                </button>
              </div>
            </div>

            <div class="roles-group-table">
              <table>
                <thead>
                  <tr>
                    <th class="th-featured" title="Show on homepage">Featured</th>
                    <th class="th-critical" title="How many spots in this role are must-fill">Critical Spots</th>
                    <th>Role Name</th>
                    <th>Volunteer Leader</th>
                    <th>Fill Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {#each group.roles as role (role.id)}
                    {@const fillPercent = Math.round((role.positions_filled / role.positions_total) * 100)}
                    {@const isExpanded = expandedRoles.has(role.id)}
                    {@const volunteers = roleVolunteers[role.id] || []}

                    <tr>
                      <td class="td-featured">
                        <button
                          type="button"
                          class="featured-toggle {role.featured ? 'featured' : ''}"
                          title={role.featured ? 'Remove from homepage' : 'Show on homepage'}
                          on:click={() => toggleFeatured(role)}
                        >
                          ★
                        </button>
                      </td>
                      <td class="td-critical">
                        <div class="critical-control">
                          <label class="critical-input-wrap" for={"critical-" + role.id}>
                            <span class:active={getCriticalPositionsRequired(role) > 0}>⚠</span>
                            <input
                              id={"critical-" + role.id}
                              type="number"
                              min="0"
                              max={role.positions_total}
                              value={getCriticalPositionsRequired(role)}
                              title="Number of must-fill spots in this role"
                              on:click|stopPropagation={() => {}}
                              on:change={(e) => updateCriticalPositionsRequired(role, /** @type {HTMLInputElement} */ (e.currentTarget).value)}
                            />
                            <span>/ {role.positions_total}</span>
                          </label>
                          {#if getCriticalOpenSpots(role) > 0}
                            <div class="critical-helper">{getCriticalOpenSpots(role)} open critical</div>
                          {/if}
                        </div>
                      </td>
                      <td>
                        <button id="role-roster-toggle-{role.id}" type="button" class="role-name-cell" aria-expanded={isExpanded} on:click={() => toggleRoleExpansion(role.id)}>
                          <span aria-hidden="true" class="expand-arrow {isExpanded ? 'expanded' : ''}">{isExpanded ? '▼' : '▶'}</span>
                          <span class="role-name-content">
                            <strong>{role.name}</strong>
                            {#if role.description}
                              <span class="role-desc">{role.description.substring(0, 100)}{role.description.length > 100 ? '...' : ''}</span>
                            {/if}
                          </span>
                        </button>
                      </td>
                      <td>
                        {#if role.direct_leader}
                          {role.direct_leader.first_name} {role.direct_leader.last_name}
                        {:else if role.domain?.leader}
                          {role.domain.leader.first_name} {role.domain.leader.last_name}
                        {:else}
                          <span class="no-leader">-</span>
                        {/if}
                      </td>
                      <td>
                        <div class="fill-indicator">
                          <div class="fill-bar">
                            <div class="fill-progress" style="width: {fillPercent}%"></div>
                          </div>
                          <span class="fill-text">{role.positions_filled}/{role.positions_total} ({fillPercent}%)</span>
                        </div>
                      </td>
                      <td>
                        <div class="action-buttons">
                          <a href="#/admin/roles/{role.id}" class="btn btn-sm btn-secondary">Edit</a>
                        </div>
                      </td>
                    </tr>

                    {#if isExpanded}
                      <tr class="volunteers-row">
                        <td colspan="6">
                          <div class="volunteers-container">
                            {#if volunteers.length > 0}
                              <h4>Volunteers ({volunteers.length})</h4>
                              <div class="volunteers-list">
                                {#each volunteers as signup (signup.id)}
                                  <div class="volunteer-item">
                                    <div class="volunteer-info">
                                      <strong>{signup.volunteer.first_name} {signup.volunteer.last_name}</strong>
                                      <a href="mailto:{signup.volunteer.email}" class="volunteer-email">{signup.volunteer.email}</a>
                                      {#if signup.phone || signup.volunteer.phone}
                                        <span class="volunteer-phone">📱 {signup.phone || signup.volunteer.phone}</span>
                                      {/if}
                                    </div>
                                    <div class="signup-date">
                                      Signed up: {format(new Date(signup.signed_up_at), 'MMM d, h:mm a')}
                                    </div>
                                  </div>
                                {/each}
                              </div>
                            {:else}
                              <p class="no-volunteers">No volunteers signed up yet</p>
                            {/if}

                            <AdminRoleInlineAdd
                              {role}
                              affiliations={$affiliations}
                              existingVolunteers={volunteers}
                              on:added={() => handleRoleVolunteerAdded(role.id)}
                            />
                          </div>
                        </td>
                      </tr>
                    {/if}
                  {/each}
                </tbody>
              </table>
            </div>
          </div>
        {/each}
      </div>
    {/if}
  {/if}
</div>

<RoleManagementDialogs
  bind:this={roleDialogs}
  {showDomainLeaderModal}
  {selectedDomain}
  {closeDomainLeaderModal}
  {domainModalError}
  {loadingLeaders}
  {availableLeaders}
  bind:selectedLeaderId
  {handleLeaderSelectChange}
  {assigningLeader}
  {getUserDisplay}
  {assignDomainLeader}
  {showAddVolunteerModal}
  {closeAddVolunteerModal}
  {pendingDomainForNewLeader}
  {addVolunteerError}
  bind:addVolunteerForm
  {scheduleAddVolunteerSuggestions}
  {addVolunteerSuggestionLoading}
  {addVolunteerSuggestions}
  {applyAddVolunteerSuggestion}
  {addingVolunteer}
  {createVolunteerLeader}
/>

<style>
  .roles-page {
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
    gap: 1rem;
  }

  .form-container {
    max-width: 800px;
    margin: 0 auto;
  }

  .form-container h1 {
    margin-bottom: 2rem;
    color: var(--text-primary);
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

  .roles-table {
    display: flex;
    flex-direction: column;
    gap: 1.5rem;
  }

  .leaders-summary {
    background: var(--bg-primary);
    border-radius: 12px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
    padding: 1.5rem;
  }

  .leaders-summary-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1rem;
    margin-bottom: 1rem;
  }

  .leaders-summary h2 {
    margin: 0 0 0.25rem 0;
  }

  .leaders-summary p {
    margin: 0;
    color: var(--text-secondary);
  }

  .leaders-table-wrapper {
    overflow-x: auto;
  }

  .leaders-table {
    width: 100%;
    border-collapse: collapse;
  }

  .leaders-table th,
  .leaders-table td {
    padding: 0.85rem 1rem;
    border-bottom: 1px solid var(--border-color);
    vertical-align: top;
  }

  .leaders-table th {
    background: var(--bg-secondary);
    font-weight: 600;
    color: var(--text-muted);
    text-align: left;
  }

  @media (hover: hover) and (pointer: fine) {
    .leaders-table tbody tr:hover {
      background: var(--bg-secondary);
    }
  }

  .leader-contact {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .inline-leader-inputs {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .leader-suggestions {
    margin-top: 0.5rem;
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem;
  }
  .leader-suggestions--loading {
    color: var(--text-secondary);
    font-size: 0.85rem;
  }
  .leader-suggestion-chip {
    display: inline-flex;
    flex-direction: column;
    align-items: flex-start;
    padding: 0.4rem 0.6rem;
    border: 1px solid var(--border-color);
    border-radius: 6px;
    background: var(--bg-secondary);
    cursor: pointer;
    font-size: 0.85rem;
    text-align: left;
  }
  @media (hover: hover) and (pointer: fine) {
    .leader-suggestion-chip:hover {
      border-color: var(--primary-color);
      background: var(--info-surface);
    }
  }
  .leader-suggestion-chip .name {
    font-weight: 600;
  }
  .leader-suggestion-chip .email {
    color: var(--primary-color);
    font-size: 0.8rem;
  }
  .leader-suggestion-chip .badge {
    font-size: 0.65rem;
    color: var(--text-secondary);
    margin-top: 2px;
  }

  .inline-email-input {
    max-width: 260px;
  }

  .input-sm {
    width: 120px;
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    font-size: 0.9rem;
    color: var(--text-muted);
  }

  .inline-email-input .input-sm {
    width: 220px;
  }

  .inline-actions {
    display: flex;
    flex-direction: column;
    gap: 0.4rem;
    align-items: flex-start;
  }

  .form-error-text {
    color: var(--danger-color);
    font-size: 0.85rem;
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
    font-size: 0.85rem;
    color: var(--text-secondary);
  }

  .leader-actions {
    white-space: nowrap;
  }

  .leader-add-success-banner {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.75rem 1rem;
    margin-bottom: 1rem;
    background: var(--success-surface);
    border: 1px solid var(--success-border);
    border-radius: 8px;
    color: var(--success-text);
    font-size: 0.95rem;
  }
  .leader-add-success-dismiss {
    background: none;
    border: none;
    color: var(--success-text);
    font-size: 1.25rem;
    line-height: 1;
    cursor: pointer;
    padding: 0 0.25rem;
    opacity: 0.8;
  }
  @media (hover: hover) and (pointer: fine) {
    .leader-add-success-dismiss:hover {
      opacity: 1;
    }
  }
  .leader-add-success-banner--warn {
    background: var(--warning-surface);
    border-color: var(--warning-border);
    color: var(--warning-text);
  }
  .leader-add-success-banner--warn .leader-add-success-dismiss {
    color: var(--warning-text);
  }

  .leaders-summary .empty-state {
    padding: 1rem;
    color: var(--text-secondary);
  }

  .domain-group {
    background: var(--bg-primary);
    border-radius: 12px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
    overflow: hidden;
  }

  .domain-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    gap: 1rem;
    padding: 1.25rem 1.5rem;
    border-bottom: 1px solid var(--border-color);
    background: var(--bg-secondary);
  }

  .domain-header-actions {
    flex-shrink: 0;
  }

  .domain-header-info {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }

  .domain-header-info h3 {
    margin: 0;
    font-size: 1.1rem;
    color: var(--text-primary);
  }

  .domain-leader-text {
    font-size: 0.9rem;
    color: var(--text-muted);
    display: flex;
    align-items: center;
    gap: 0.5rem;
    flex-wrap: wrap;
  }

  .roles-group-table {
    overflow-x: auto;
  }

  .roles-group-table table {
    width: 100%;
    border-collapse: collapse;
  }

  table {
    width: 100%;
    border-collapse: collapse;
  }

  th {
    text-align: left;
    padding: 1rem;
    background: var(--bg-secondary);
    font-weight: 600;
    color: var(--text-muted);
    border-bottom: 2px solid var(--border-color);
  }

  td {
    padding: 1rem;
    border-bottom: 1px solid var(--border-color);
  }

  @media (hover: hover) and (pointer: fine) {
    tr:hover {
      background: var(--bg-secondary);
    }
  }

  .role-desc {
    display: block;
    font-size: 0.85rem;
    color: var(--text-secondary);
    margin-top: 0.25rem;
  }

  .role-name-cell {
    width: 100%;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    text-align: left;
    display: flex;
    align-items: flex-start;
    gap: 0.75rem;
    cursor: pointer;
    padding: 0.25rem 0;
    user-select: none;
  }

  @media (hover: hover) and (pointer: fine) {
    .role-name-cell:hover {
      opacity: 0.8;
    }
  }

  .expand-arrow {
    flex-shrink: 0;
    font-size: 0.85rem;
    color: var(--primary-color);
    transition: transform 0.2s;
    margin-top: 0.2rem;
  }

  .expand-arrow.expanded {
    color: var(--success-color);
  }

  .role-name-content {
    flex: 1;
  }

  .volunteers-row {
    background: var(--bg-secondary);
  }

  .volunteers-container {
    padding: 1.5rem 2rem;
    animation: slideDown 0.2s ease-out;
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

  .volunteers-container h4 {
    margin: 0 0 1rem 0;
    color: var(--text-muted);
    font-size: 1rem;
  }

  .volunteers-list {
    display: grid;
    gap: 0.75rem;
  }

  .volunteer-item {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 1rem;
    background: var(--bg-primary);
    border: 1px solid var(--border-color);
    border-radius: 8px;
    gap: 1rem;
  }

  .volunteer-info {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .volunteer-info strong {
    color: var(--text-primary);
    font-size: 0.95rem;
  }

  .volunteer-email {
    color: var(--primary-color);
    text-decoration: none;
    font-size: 0.85rem;
  }

  @media (hover: hover) and (pointer: fine) {
    .volunteer-email:hover {
      text-decoration: underline;
    }
  }

  .volunteer-phone {
    font-size: 0.85rem;
    color: var(--text-secondary);
  }

  .signup-date {
    font-size: 0.85rem;
    color: var(--text-secondary);
    white-space: nowrap;
  }

  .no-volunteers {
    text-align: center;
    padding: 2rem;
    color: var(--text-secondary);
    font-style: italic;
  }

  .no-leader {
    color: var(--text-secondary);
    font-style: italic;
  }

  .add-leader-btn {
    margin-left: 0;
  }

  .fill-indicator {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
  }

  .fill-bar {
    height: 8px;
    background: var(--bg-tertiary);
    border-radius: 4px;
    overflow: hidden;
  }

  .fill-progress {
    height: 100%;
    background: linear-gradient(90deg, #28a745, #20c997);
    transition: width 0.3s;
  }

  .fill-text {
    font-size: 0.85rem;
    color: var(--text-muted);
  }

  .th-featured,
  .td-featured {
    width: 1%;
    white-space: nowrap;
    text-align: center;
    vertical-align: middle;
  }

  .featured-toggle {
    background: none;
    border: none;
    cursor: pointer;
    font-size: 1.25rem;
    padding: 0.25rem;
    color: #dee2e6;
    transition: color 0.15s;
  }

  @media (hover: hover) and (pointer: fine) {
    .featured-toggle:hover {
      color: #ffc107;
    }
  }

  .featured-toggle.featured {
    color: #ffc107;
  }

  .th-critical,
  .td-critical {
    width: 1%;
    white-space: nowrap;
    text-align: center;
    vertical-align: middle;
  }

  .critical-control {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.2rem;
  }

  .critical-input-wrap {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
    font-weight: 600;
    color: var(--text-secondary);
  }

  .critical-input-wrap span.active {
    color: var(--danger-color);
  }

  .critical-input-wrap input {
    width: 4.25rem;
    min-height: 36px;
    padding: 0.35rem 0.45rem;
    text-align: center;
    border: 1px solid var(--input-border);
    border-radius: 6px;
    background: var(--bg-primary);
    color: var(--text-primary);
    font-size: 1rem;
  }

  .critical-input-wrap input:focus-visible {
    outline: 2px solid var(--primary-color);
    outline-offset: 2px;
  }

  .critical-helper {
    font-size: 0.75rem;
    color: var(--danger-color);
  }

  .action-buttons {
    display: flex;
    gap: 0.5rem;
    flex-wrap: wrap;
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

  .btn-sm {
    padding: 0.5rem 0.75rem;
    font-size: 0.875rem;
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

  .btn-info {
    background: #087585;
    color: white;
  }

  @media (hover: hover) and (pointer: fine) {
    .btn-info:hover {
      background: #065d6b;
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

  .form-actions--edit-footer {
    margin-top: 2rem;
    padding-top: 1rem;
    border-top: 1px solid var(--border-color);
    display: flex;
    gap: 0.75rem;
  }


  @media (max-width: 768px) {
    .header {
      flex-direction: column;
    }

    .roles-table {
      overflow-x: auto;
    }

    table {
      min-width: 800px;
    }

    .roles-group-table {
      container-type: inline-size;
    }

    .volunteers-row td {
      padding: 0;
    }

    .volunteers-container {
      position: sticky;
      left: 0;
      width: 100cqw;
      padding: 1rem;
    }

    .volunteer-item {
      flex-wrap: wrap;
      gap: 0.5rem;
    }

    .volunteer-info {
      min-width: 0;
      overflow-wrap: anywhere;
    }

    .leaders-summary {
      padding: 1rem;
    }

    .leaders-table th,
    .leaders-table td {
      padding: 0.75rem;
    }

    .inline-leader-inputs {
      flex-direction: column;
      align-items: stretch;
    }

    .input-sm,
    .inline-email-input .input-sm {
      width: 100%;
    }

  }
</style>
