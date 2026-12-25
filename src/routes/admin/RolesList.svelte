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
import ActionsMenu from '../../lib/components/ActionsMenu.svelte';
import Icon from '../../lib/components/Icon.svelte';
import AssignLeaderForm from './roles/AssignLeaderForm.svelte';
import RoleManagementDialogs from './roles/RoleManagementDialogs.svelte';
import RoleRow from './roles/RoleRow.svelte';
import TeamDialog from './roles/TeamDialog.svelte';
import TeamRolesDialog from './roles/TeamRolesDialog.svelte';
import './roles/roles-ui.css';
import { searchLeaderCandidates } from '../../lib/leaderSearch';
import { confirmAction, notify } from '../../lib/stores/notifications';
import {
  getCriticalOpenSpots,
  normalizeCriticalPositionsInput
} from '../../lib/utils/criticalSpots';
import { describeStaffing } from '../../lib/utils/staffing';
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
  let roleDialogs;

  const NO_TEAM = 'no-team';
  const roleFilters = [
    { id: 'all', label: 'All' },
    { id: 'needs-people', label: 'Needs people' },
    { id: 'critical', label: 'Critical' },
    { id: 'no-leader', label: 'No leader' }
  ];
  let roleFilter = 'all';
  let query = '';
  /** Team ids that are open. */
  let openTeams = new Set();
  /** While a search or filter opens every matching team, the ones closed by hand. */
  let closedMatches = new Set();
  /** Roles just changed, kept on screen even if they no longer match the filter. */
  let changedRoles = new Set();
  let assigningLeaderTo = null;
  /** The team in the create or edit dialog; { team: null } creates one. */
  let teamDialog = null;
  /** The team whose roles are being moved in the dialog. */
  let movingRolesOn = null;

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
        openTeams = teamsOpenAtFirst();
        const requestedFilter = searchParams.get('show');
        if (roleFilters.some((filter) => filter.id === requestedFilter)) setFilter(requestedFilter);
        const requestedRole = $roles.find((role) => role.id === requestedRoster);
        if (requestedRole) {
          openTeams = new Set([...openTeams, requestedRole.domain?.id ?? NO_TEAM]);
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

      roleVolunteers = { ...roleVolunteers, [roleId]: data || [] };
    } catch (err) {
      console.error('Error fetching volunteers:', err);
      roleVolunteers = { ...roleVolunteers, [roleId]: null };
    }
  }

  function reloadVolunteers(roleId) {
    const { [roleId]: _failed, ...loaded } = roleVolunteers;
    roleVolunteers = loaded;
    return fetchRoleVolunteers(roleId);
  }

  async function refreshRole(roleId) {
    keepVisible(roleId);
    try {
      await Promise.all([roles.fetchRoles(), fetchRoleVolunteers(roleId)]);
    } catch (err) {
      console.error('Failed to refresh roles after a roster change:', err);
      error = err.message || 'The volunteer was saved, but the list did not refresh. Reload the page.';
    }
  }

  async function toggleAllVolunteers() {
    showAllVolunteers = !showAllVolunteers;
    
    if (showAllVolunteers) {
      // Expand all roles
      const allRoleIds = $roles.map(r => r.id);
      expandedRoles = new Set(allRoleIds);
      openTeams = new Set(teams.map((team) => team.id));
      
      // Fetch volunteers for all roles that haven't been loaded yet
      const fetchPromises = allRoleIds
        .filter(id => !roleVolunteers[id])
        .map(id => fetchRoleVolunteers(id));
      
      await Promise.all(fetchPromises);
    } else {
      expandedRoles = new Set();
      openTeams = teamsOpenAtFirst();
    }
  }

  function navigateAfterForm() {
    push('/admin/roles');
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

  async function saveFeatured(role, featured) {
    await roles.updateRole(role.id, { featured });
  }

  async function saveCriticalPositions(role, count) {
    keepVisible(role.id);
    await roles.updateRole(role.id, { critical_positions_required: count, critical: count > 0 });
  }

  /** Move a role to another team, or to no team, and keep it open where it lands. */
  async function moveRole(role, teamId) {
    await roles.updateRole(role.id, { domain_id: teamId });
    keepVisible(role.id);
    openTeams = new Set([...openTeams, teamId ?? NO_TEAM]);
    await refreshTeams();
    await tick();
    document.getElementById(`role-team-${role.id}`)?.focus();
    const team = $domains.find((candidate) => candidate.id === teamId);
    notify(team ? `Moved ${role.name} to ${team.name}.` : `${role.name} no longer has a team.`);
  }

  async function setTeamRole(teamId, role, onTeam) {
    await roles.updateRole(role.id, { domain_id: onTeam ? teamId : null });
    await refreshTeams();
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

  /** Every team with its roles, by name. Roles without a team come last. Finished roles follow the rest. */
  function buildTeams(rolesList, domainList) {
    const byId = new Map(domainList.map((domain) => [domain.id, { id: domain.id, domain, roles: [] }]));
    const withoutTeam = { id: NO_TEAM, domain: null, roles: [] };
    for (const role of rolesList) {
      if (role.domain && !byId.has(role.domain.id)) {
        byId.set(role.domain.id, { id: role.domain.id, domain: role.domain, roles: [] });
      }
      (byId.get(role.domain?.id) ?? withoutTeam).roles.push(role);
    }
    return [...byId.values(), ...(withoutTeam.roles.length ? [withoutTeam] : [])].map(({ id, domain, roles: teamRoles }) => {
      const staffed = teamRoles.map((role) => ({ role, staffing: describeStaffing(role) }));
      const remaining = staffed.filter(({ staffing }) => !staffing.ended);
      return {
        id,
        domain,
        name: domain?.name ?? 'No team',
        leader: domain?.leader ?? null,
        roles: [...remaining, ...staffed.filter(({ staffing }) => staffing.ended)].map(({ role }) => role),
        remaining: remaining.length,
        open: remaining.reduce((sum, { staffing }) => sum + staffing.open, 0),
        critical: remaining.reduce((sum, { role }) => sum + getCriticalOpenSpots(role), 0),
      };
    });
  }

  $: teams = buildTeams($roles, $domains);
  $: teamChoices = teams.filter((team) => team.domain).map(({ id, name }) => ({ id, name }));
  $: managedTeam = teams.find((team) => team.id === movingRolesOn);
  $: openSpots = teams.reduce((sum, team) => sum + team.open, 0);
  $: criticalSpots = teams.reduce((sum, team) => sum + team.critical, 0);
  $: remainingRoles = teams.reduce((sum, team) => sum + team.remaining, 0);
  $: opensMatches = query.trim() !== '' || roleFilter === 'needs-people' || roleFilter === 'critical';
  $: shownTeams = teams
    .map((team) => ({ ...team, matches: matchingRoles(team, query, roleFilter, changedRoles) }))
    .filter((team) => team.matches.length > 0 || (team.roles.length === 0 && matchesEmptyTeam(team, query, roleFilter)));

  /** Teams missing critical people start open, and so does the only team. */
  function teamsOpenAtFirst() {
    const all = buildTeams($roles, $domains);
    return new Set(all.filter((team) => team.critical > 0 || all.length === 1).map((team) => team.id));
  }

  function fullName(person) {
    return [person?.first_name, person?.last_name].filter(Boolean).join(' ');
  }

  function matchesQuery(text, search) {
    return text.toLowerCase().includes(search.trim().toLowerCase());
  }

  function matchingRoles(team, search, filter, kept) {
    return team.roles.filter((role) => {
      if (kept.has(role.id)) return true;
      if (!matchesQuery([role.name, team.name, fullName(team.leader), fullName(role.direct_leader)].join(' '), search)) return false;
      const { ended, needsPeople } = describeStaffing(role);
      if (filter === 'needs-people') return needsPeople;
      if (filter === 'critical') return !ended && getCriticalOpenSpots(role) > 0;
      if (filter === 'no-leader') return !team.leader && !role.direct_leader;
      return true;
    });
  }

  function matchesEmptyTeam(team, search, filter) {
    if (!matchesQuery(`${team.name} ${fullName(team.leader)}`, search)) return false;
    return filter === 'all' || (filter === 'no-leader' && !team.leader);
  }

  function keepVisible(roleId) {
    changedRoles = new Set([...changedRoles, roleId]);
  }

  function resetMatches() {
    closedMatches = new Set();
    changedRoles = new Set();
  }

  function setFilter(id) {
    roleFilter = id;
    resetMatches();
  }

  function setQuery(value) {
    query = value;
    resetMatches();
  }

  function toggled(set, id) {
    const next = new Set(set);
    if (!next.delete(id)) next.add(id);
    return next;
  }

  function toggleTeam(teamId) {
    if (opensMatches) closedMatches = toggled(closedMatches, teamId);
    else openTeams = toggled(openTeams, teamId);
  }

  function describeTeam(team) {
    const count = `${team.roles.length} ${team.roles.length === 1 ? 'role' : 'roles'}`;
    if (!team.domain) return count;
    return `${team.leader ? `Led by ${fullName(team.leader)}` : 'No leader yet'} · ${count}`;
  }

  function teamStatus(team) {
    if (team.roles.length === 0) return '';
    if (team.remaining === 0) return 'Finished';
    return team.open === 0 ? 'All filled' : `${team.open} ${team.open === 1 ? 'spot' : 'spots'} open`;
  }

  function teamActions(team) {
    const emailVolunteers = { label: 'Email volunteers', onSelect: () => roleDialogs.openEmailModal(team) };
    if (!team.domain) return [emailVolunteers];
    const { leader } = team;
    return [
      emailVolunteers,
      ...(leader?.email ? [{ label: `Email ${fullName(leader)}`, href: `mailto:${leader.email}` }] : []),
      ...(leader?.phone ? [{ label: `Call ${fullName(leader)}`, href: `tel:${leader.phone}` }] : []),
      { label: 'Move roles', onSelect: () => (movingRolesOn = team.id) },
      { label: 'Add role', href: `#/admin/roles/new?domainId=${encodeURIComponent(team.id)}` },
      leader
        ? { label: 'Change leader', onSelect: () => openDomainLeaderModal(team.domain) }
        : { label: 'Assign leader', onSelect: () => (assigningLeaderTo = team.id) },
      { label: 'Edit team', onSelect: () => (teamDialog = { team: team.domain }) },
      { label: 'Delete team', danger: true, onSelect: () => deleteTeam(team) },
    ];
  }

  $: pageActions = [
    { label: 'Create team', onSelect: () => (teamDialog = { team: null }) },
    { label: 'Bulk upload', onSelect: showBulkUploadDialog },
    { label: 'Export CSV', onSelect: exportToCSV },
    { label: showAllVolunteers ? 'Hide all volunteers' : 'Show all volunteers', onSelect: toggleAllVolunteers },
  ];

  async function focusTeam(teamId) {
    await tick();
    document.getElementById(`team-toggle-${teamId}`)?.focus();
  }

  async function saveTeam(fields) {
    const { team } = teamDialog;
    const saved = team
      ? await domains.updateDomain(team.id, fields)
      : await domains.createDomain({ ...fields, leader_id: null });
    teamDialog = null;
    notify(team ? `Saved ${fields.name}.` : `Created ${fields.name}.`);
    if (!team) {
      setFilter('all');
      setQuery('');
      openTeams = new Set([...openTeams, saved.id]);
    }
    await refreshTeams();
    focusTeam(saved.id);
  }

  /** Reload roles and teams after a team changed. The change itself is already saved. */
  async function refreshTeams() {
    try {
      await Promise.all([roles.fetchRoles(), domains.fetchDomains()]);
    } catch (err) {
      console.error('Failed to refresh teams:', err);
      error = err.message || 'The change was saved, but the list did not refresh. Reload the page.';
    }
  }

  async function deleteTeam(team) {
    if (team.roles.length > 0) {
      const count = team.roles.length === 1 ? 'its role' : `its ${team.roles.length} roles`;
      notify(`${team.name} still has roles. Move ${count} to another team, then delete it.`, { tone: 'error' });
      return;
    }
    const confirmed = await confirmAction({
      title: `Delete ${team.name}?`,
      message: 'This action cannot be undone.',
      confirmLabel: 'Delete team'
    });
    if (!confirmed) return;
    try {
      await domains.deleteDomain(team.id);
      notify(`Deleted ${team.name}.`);
    } catch (err) {
      notify(err.message, { tone: 'error' });
    }
  }

  async function sendLeaderInviteEmail({ email, first_name, domainName }) {
    try {
      const loginUrl = escapeHtml(`${window.location.origin}/#/auth/login`);
      const domain = escapeHtml(domainName);

      const { data, error: sendError } = await supabase.functions.invoke('send-email', {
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
      if (sendError || data?.error) throw new Error(data?.error || sendError.message);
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
      addVolunteerSuggestions = await searchLeaderCandidates(addVolunteerForm);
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

  /** Give a team a new leader (their account is created if needed) and email the invitation. */
  async function createTeamLeader(team, details) {
    const { data, error: invokeError } = await supabase.functions.invoke('create-leader', {
      body: { domainId: team.id, ...details }
    });
    if (invokeError || data?.error) throw new Error(await getEdgeInvokeErrorMessage(data, invokeError, 'Failed to create leader'));
    if (!data?.userId) throw new Error('No user ID returned');

    // The person may be new or have a new role, so the leader list loads again when next needed.
    availableLeaders = [];
    await refreshTeams();

    const name = fullName(details);
    sendLeaderInviteEmail({ email: details.email, first_name: details.first_name, domainName: team.name })
      .then(() => notify(`${name} now leads ${team.name}. We emailed the invitation to ${details.email}.`))
      .catch((emailErr) => {
        console.error('Leader invite email failed:', emailErr);
        notify(`${name} now leads ${team.name}, but we couldn’t send the invitation. Please contact ${details.email} yourself.`, { tone: 'error' });
      });
  }

  async function assignFirstLeader(team, details) {
    await createTeamLeader(team.domain, details);
    assigningLeaderTo = null;
    focusTeam(team.id);
  }

  async function createVolunteerLeader() {
    if (!pendingDomainForNewLeader) {
      addVolunteerError = 'No team selected.';
      return;
    }

    if (!addVolunteerForm.email.trim() || !addVolunteerForm.first_name.trim() || !addVolunteerForm.last_name.trim()) {
      addVolunteerError = 'Email, first name, and last name are required.';
      return;
    }

    addingVolunteer = true;
    addVolunteerError = '';

    try {
      await createTeamLeader(pendingDomainForNewLeader, {
        first_name: addVolunteerForm.first_name.trim(),
        last_name: addVolunteerForm.last_name.trim(),
        email: addVolunteerForm.email.trim(),
        phone: addVolunteerForm.phone?.trim() || null
      });
      closeAddVolunteerModal();
      closeDomainLeaderModal();
    } catch (err) {
      console.error('Create volunteer leader error:', err);
      addVolunteerError = 'Failed to create volunteer: ' + err.message;
    } finally {
      addingVolunteer = false;
    }
  }
</script>

<div>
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
        <div class="roles-ui"><div class="alert alert-error" role="alert">{error}</div></div>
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
        <div class="form-footer roles-ui">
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
    <div class="roles-list roles-ui">
      <div class="header">
        <div>
          <h1>Roles</h1>
          {#if !loading && $roles.length > 0}
            <p class="summary">
              {#if remainingRoles === 0}
                <strong>All roles are finished.</strong>
              {:else}
                <strong>{openSpots === 0 ? 'Every spot is filled.' : `${openSpots} ${openSpots === 1 ? 'spot' : 'spots'} still open${criticalSpots > 0 ? `, ${criticalSpots} critical` : ''}.`}</strong>
              {/if}
              {$roles.length} {$roles.length === 1 ? 'role' : 'roles'} in {teamChoices.length} {teamChoices.length === 1 ? 'team' : 'teams'}.
            </p>
          {/if}
        </div>
        <div class="header-actions">
          <a href="#/admin/roles/new" class="btn btn-primary"><Icon name="plus" />Create role</a>
          <ActionsMenu text="More" items={pageActions} />
        </div>
      </div>

      {#if error}
        <div class="alert alert-error" role="alert">{error}</div>
      {/if}

      {#if loading}
        <div class="loading">Loading roles...</div>
      {:else if teams.length === 0}
        <div class="empty">
          <h2>No roles yet</h2>
          <p>Create your first role, or upload a CSV from the More menu.</p>
        </div>
      {:else}
        <div class="tools">
          <input
            type="search"
            placeholder="Search roles, teams or leaders"
            aria-label="Search roles, teams or leaders"
            value={query}
            on:input={(event) => setQuery(event.currentTarget.value)}
          />
          <div class="filters" role="group" aria-label="Show roles">
            {#each roleFilters as filter (filter.id)}
              <button type="button" aria-pressed={roleFilter === filter.id} on:click={() => setFilter(filter.id)}>{filter.label}</button>
            {/each}
          </div>
        </div>

        {#if shownTeams.length === 0}
          <p class="no-match" role="status">No roles match. Try another search or filter.</p>
        {/if}

        {#each shownTeams as team (team.id)}
          {@const isOpen = opensMatches ? !closedMatches.has(team.id) : openTeams.has(team.id)}
          {@const status = teamStatus(team)}
          <section class="team" aria-labelledby="team-name-{team.id}">
            <div class="team-header">
              <h2>
                <button
                  type="button"
                  id="team-toggle-{team.id}"
                  class="team-toggle"
                  aria-expanded={isOpen}
                  aria-controls={isOpen ? `team-${team.id}` : undefined}
                  on:click={() => toggleTeam(team.id)}
                >
                  <span class="chevron"><Icon name="chevron" /></span>
                  <span class="team-title">
                    <span class="team-name" id="team-name-{team.id}">{team.name}</span>
                    <span class="team-summary">{describeTeam(team)}</span>
                  </span>
                  {#if status}
                    <span class="team-status" class:needs-people={team.open > 0} class:full={team.remaining > 0 && team.open === 0}>{status}</span>
                  {/if}
                </button>
              </h2>
              {#if team.domain && !team.leader && assigningLeaderTo !== team.id}
                <button type="button" class="btn assign-button" aria-label={`Assign leader to ${team.name}`} on:click={() => (assigningLeaderTo = team.id)}>Assign leader</button>
              {/if}
              <div class="team-menu"><ActionsMenu label={`Open team actions for ${team.name}`} items={teamActions(team)} /></div>
            </div>

            {#if assigningLeaderTo === team.id}
              <AssignLeaderForm
                team={team.domain}
                onAssign={(details) => assignFirstLeader(team, details)}
                onCancel={() => { assigningLeaderTo = null; focusTeam(team.id); }}
              />
            {/if}

            {#if isOpen}
              <div class="team-roles" id="team-{team.id}">
                {#each team.matches as role (role.id)}
                  <RoleRow
                    {role}
                    teams={teamChoices}
                    affiliations={$affiliations}
                    isOpen={expandedRoles.has(role.id)}
                    volunteers={roleVolunteers[role.id]}
                    onSaveCritical={saveCriticalPositions}
                    onSaveFeatured={saveFeatured}
                    onMove={moveRole}
                    on:toggle={() => toggleRoleExpansion(role.id)}
                    on:reload={() => reloadVolunteers(role.id)}
                    on:changed={() => refreshRole(role.id)}
                  />
                {:else}
                  <p class="no-roles">No roles in this team yet. <a href="#/admin/roles/new?domainId={encodeURIComponent(team.id)}">Add a role</a></p>
                {/each}
              </div>
            {/if}
          </section>
        {/each}
      {/if}
    </div>
  {/if}
</div>

{#if teamDialog}
  <TeamDialog team={teamDialog.team} onSave={saveTeam} onClose={() => (teamDialog = null)} />
{/if}

{#if managedTeam}
  <TeamRolesDialog
    team={managedTeam}
    teamRoles={managedTeam.roles}
    availableRoles={teams.find((team) => team.id === NO_TEAM)?.roles ?? []}
    onMove={(role, onTeam) => setTeamRole(managedTeam.id, role, onTeam)}
    onClose={() => (movingRolesOn = null)}
  />
{/if}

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
  .form-container { max-width: 800px; margin: 0 auto; }
  .form-container h1 { margin-bottom: var(--spacing-xl); }
  .form-footer { display: flex; gap: 0.75rem; margin-top: var(--spacing-xl); padding-top: var(--spacing-md); border-top: 1px solid var(--border-color); }
  .form-footer .btn-danger { border-color: var(--danger-border); color: var(--danger-text); }

  .roles-list { max-width: 1040px; margin: 0 auto; padding-bottom: 4rem; }
  .header { display: flex; justify-content: space-between; align-items: center; gap: var(--spacing-lg); }
  .header h1 { margin: 0; }
  .header-actions { display: flex; align-items: center; gap: var(--spacing-sm); }
  .summary { margin: var(--spacing-sm) 0 0; font-size: 1.125rem; color: var(--text-secondary); }
  .summary strong { font-weight: 600; color: var(--text-primary); }

  .tools { display: flex; flex-wrap: wrap; align-items: center; gap: var(--spacing-sm); margin: var(--spacing-lg) 0; }
  .tools input {
    width: 17rem;
    min-height: 44px;
    padding: 0.5rem 0.75rem;
    border: 1px solid var(--input-border);
    border-radius: var(--radius-md);
    background: var(--bg-primary);
    color: var(--text-primary);
    font-size: 1rem;
  }
  .tools input::placeholder { color: var(--text-secondary); opacity: 1; }
  .filters { display: flex; gap: var(--spacing-xs); }
  .filters button {
    min-height: 44px;
    padding: 0 0.875rem;
    border: 0;
    border-radius: var(--radius-md);
    background: none;
    color: var(--text-secondary);
    font-size: 0.9375rem;
    white-space: nowrap;
  }
  .filters button[aria-pressed='true'] { background: var(--bg-tertiary); color: var(--text-primary); font-weight: 600; }
  .no-match { color: var(--text-secondary); }

  .team { border: 1px solid var(--border-color); border-radius: var(--radius-lg); background: var(--bg-primary); }
  .team + .team { margin-top: var(--spacing-md); }
  .team-header { display: flex; align-items: center; gap: var(--spacing-sm); padding-right: 0.75rem; }
  .team-header h2 { flex: 1; min-width: 0; font-size: 1.25rem; }
  .team-toggle {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    gap: 0.75rem;
    align-items: center;
    width: 100%;
    padding: var(--spacing-md) var(--spacing-sm) var(--spacing-md) 1.25rem;
    border: 0;
    border-radius: var(--radius-lg);
    background: none;
    color: var(--text-primary);
    font-size: 0.9375rem;
    line-height: 1.4;
    text-align: left;
  }
  .team-toggle:active { transform: none; }
  .team-name { display: block; font-size: 1.25rem; font-weight: 600; line-height: 1.3; overflow-wrap: anywhere; }
  .team-summary { color: var(--text-secondary); font-weight: 400; overflow-wrap: anywhere; }
  .team-status { color: var(--text-secondary); font-weight: 600; }
  .team-status.needs-people { color: var(--warning-text); }
  .team-status.full { color: var(--success-text); }
  .chevron { display: flex; color: var(--text-secondary); font-size: 1.125rem; transform: rotate(-90deg); transition: transform 150ms var(--ease-out); }
  .team-toggle[aria-expanded='true'] .chevron { transform: none; }
  .no-roles { padding: var(--spacing-md) 1.25rem; border-top: 1px solid var(--border-color); color: var(--text-secondary); }

  .loading,
  .empty { padding: 3rem var(--spacing-md); color: var(--text-secondary); text-align: center; }
  .empty h2 { margin-bottom: var(--spacing-sm); color: var(--text-primary); }
  @media (hover: hover) and (pointer: fine) {
    .team-toggle:hover .team-name { color: var(--primary-color); }
  }
  @media (prefers-reduced-motion: reduce) {
    .chevron { transition: none; }
  }
  @media (max-width: 640px) {
    .header { display: block; }
    .header-actions { margin-top: var(--spacing-md); }
    .header-actions .btn { flex: 1; }
    .summary { font-size: 1rem; }
    .tools { margin: var(--spacing-md) 0; }
    .tools input,
    .filters { width: 100%; }
    .filters button { flex: 1; padding: 0 0.375rem; }

    .team-header { flex-wrap: wrap; padding-right: var(--spacing-xs); }
    /* Leaves room beside the name for the 44px menu button. */
    .team-header h2 { flex-basis: calc(100% - 44px - var(--spacing-sm)); }
    .assign-button { order: 1; flex-basis: 100%; margin: 0 0.75rem var(--spacing-md) var(--spacing-md); }
    .team-toggle { grid-template: 'chevron title' '. status' / auto minmax(0, 1fr); gap: 0 0.75rem; padding: 0.875rem 0 0.875rem var(--spacing-md); }
    .team-title { grid-area: title; }
    .team-status { grid-area: status; }
  }
</style>
