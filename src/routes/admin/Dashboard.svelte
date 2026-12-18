<script>
  import Icon from '../../lib/components/Icon.svelte';
  import MeetingPointsEditor from '../../lib/components/MeetingPointsEditor.svelte';
  import { onMount } from 'svelte';
  import { roles, dashboardStats } from '../../lib/stores/roles';
  import { auth } from '../../lib/stores/auth';
  import { push } from 'svelte-spa-router';
  import { format } from 'date-fns';
  import {
    getCriticalOpenSpots,
    getCriticalPositionsFilled,
    getCriticalPositionsRequired
  } from '../../lib/utils/criticalSpots';
  import {
    formatRoleScheduleDate,
    formatTimeRange,
    getApproxDaysUntilScheduleEnd
  } from '../../lib/utils/timeDisplay';

  let loading = true;
  let error = '';

  onMount(async () => {
    const a = await auth.ensureAdminRouteReady();
    if (!a.isAdmin) {
      push('/volunteer');
      return;
    }

    // Admins can skip onboarding if they want, but encourage it
    // Don't force redirect for admins to allow initial setup

    try {
      await roles.fetchRoles();
    } catch (err) {
      error = err.message;
    } finally {
      loading = false;
    }
  });

  function getFillClass(role) {
    const percentage = (role.positions_filled / role.positions_total) * 100;
    if (percentage >= 100) return 'full';
    if (percentage >= 75) return 'almost-full';
    if (percentage >= 50) return 'half-full';
    return 'low';
  }

  function getCriticalRoles(roleList) {
    return roleList.filter((role) => {
      if (!role.event_date && !role.completion_month) return false;
      const fillPercentage = (role.positions_filled / role.positions_total) * 100;
      const daysUntil = getApproxDaysUntilScheduleEnd(role);
      return fillPercentage < 50 && daysUntil <= 14 && daysUntil >= 0;
    }).sort((a, b) => {
      const da = a.event_date || a.completion_month || '';
      const db = b.event_date || b.completion_month || '';
      return String(da).localeCompare(String(db));
    });
  }

  function getCriticalFlaggedUnfulfilled(roleList) {
    return roleList
      .filter((role) => getCriticalOpenSpots(role) > 0)
      .sort((a, b) => {
        const da = a.event_date || a.completion_month || '';
        const db = b.event_date || b.completion_month || '';
        return String(da).localeCompare(String(db));
      });
  }

  function getUpcomingEvents() {
    const keys = new Set();
    $roles.forEach((r) => {
      if (r.event_date) keys.add(`d:${r.event_date}`);
    });
    return [...keys]
      .map((k) => k.slice(2))
      .filter((date) => new Date(date) >= new Date(new Date().toDateString()))
      .sort((a, b) => new Date(a).getTime() - new Date(b).getTime())
      .slice(0, 5);
  }

  $: criticalRoles = getCriticalRoles($roles);
  $: criticalFlaggedUnfulfilled = getCriticalFlaggedUnfulfilled($roles);
  $: upcomingEvents = getUpcomingEvents();
</script>

<div class="admin-dashboard">
  <div class="header">
    <h1>Admin Dashboard</h1>
    <div class="header-actions">
      <a href="#/admin/communications?recipient=waiver_unsigned" class="btn btn-secondary">Waiver Reminders</a>
      <a href="#/admin/roles/new" class="btn btn-primary">+ Create Role</a>
    </div>
  </div>

  {#if loading}
    <div class="loading">Loading dashboard...</div>
  {:else if error}
    <div class="error">{error}</div>
  {:else}
    <!-- Stats Overview -->
    <div class="stats-grid">
      <div class="stat-card">
        <div class="stat-icon"><Icon name="list" /></div>
        <div class="stat-content">
          <div class="stat-value">{$dashboardStats.totalRoles}</div>
          <div class="stat-label">Total Roles</div>
        </div>
      </div>

      <div class="stat-card">
        <div class="stat-icon"><Icon name="people" /></div>
        <div class="stat-content">
          <div class="stat-value">{$dashboardStats.filledPositions} / {$dashboardStats.totalPositions}</div>
          <div class="stat-label">Positions Filled</div>
        </div>
      </div>

      <div class="stat-card">
        <div class="stat-icon"><Icon name="chart" /></div>
        <div class="stat-content">
          <div class="stat-value">{Math.round($dashboardStats.fillPercentage)}%</div>
          <div class="stat-label">Fill Rate</div>
          <div class="progress-bar">
            <div class="progress-fill" style="width: {$dashboardStats.fillPercentage}%"></div>
          </div>
        </div>
      </div>

      <div class="stat-card">
        <div class="stat-icon"><Icon name="calendar" /></div>
        <div class="stat-content">
          <div class="stat-value">{$dashboardStats.upcomingRoles}</div>
          <div class="stat-label">Upcoming Roles</div>
        </div>
      </div>

      {#if $dashboardStats.criticalRoles > 0}
        <div class="stat-card critical">
          <div class="stat-icon"><Icon name="alert" /></div>
          <div class="stat-content">
            <div class="stat-value">{$dashboardStats.criticalRoles}</div>
            <div class="stat-label">Need Attention</div>
          </div>
        </div>
      {/if}
      {#if $dashboardStats.criticalOpenSpots > 0}
        <div class="stat-card critical-flagged">
          <div class="stat-icon"><Icon name="target" /></div>
          <div class="stat-content">
            <div class="stat-value">{$dashboardStats.criticalOpenSpots}</div>
            <div class="stat-label">Critical Spots to Fill</div>
          </div>
        </div>
      {/if}
    </div>

    <!-- Critical Spots Overview (admin-flagged) -->
    {#if $dashboardStats.criticalFlaggedCount > 0}
      <div class="dashboard-section">
        <h2>Critical Spots Overview</h2>
        <p class="section-description">
          Volunteer spots you've marked as must-fill vs nice-to-have overflow spots
        </p>
        <div class="critical-overview">
          <div class="critical-summary">
            <strong>Critical:</strong> {$dashboardStats.criticalOpenSpots} spots to fill
            across {$dashboardStats.criticalUnfulfilledCount} roles
            {#if $dashboardStats.criticalFlaggedCount > 0}
              · <span class="fill-pct">{Math.round($dashboardStats.criticalFillPercentage)}% filled</span>
            {/if}
          </div>
          <div class="critical-summary">
            <strong>Nice-to-have:</strong> {$dashboardStats.niceToHaveOpenSpots} spots to fill
            across {$dashboardStats.niceToHaveUnfulfilledCount} roles
          </div>
        </div>
      </div>
    {/if}

    <!-- Critical Spots Needing Volunteers -->
    {#if criticalFlaggedUnfulfilled.length > 0}
      <div class="dashboard-section">
        <h2>Critical Spots Needing Volunteers</h2>
        <p class="section-description">
          Roles with unmet critical spot requirements ({$dashboardStats.criticalOpenSpots} total)
        </p>

        <div class="roles-table">
          <table>
            <thead>
              <tr>
                <th>Role</th>
                <th>Date</th>
                <th>Time</th>
                <th>Fill Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {#each criticalFlaggedUnfulfilled as role (role.id)}
                {@const criticalRequired = getCriticalPositionsRequired(role)}
                {@const criticalFilled = getCriticalPositionsFilled(role)}
                {@const criticalOpen = getCriticalOpenSpots(role)}
                {@const fillPercent = criticalRequired > 0 ? Math.round((criticalFilled / criticalRequired) * 100) : 0}
                {@const daysUntil = getApproxDaysUntilScheduleEnd(role)}
                
                <tr>
                  <td>
                    <strong>{role.name}</strong>
                    <div class="role-subtext">Critical requirement: {criticalRequired} of {role.positions_total} spots</div>
                    {#if typeof daysUntil === 'number' && daysUntil >= 0 && daysUntil <= 3}
                      <span class="urgent-tag">Urgent</span>
                    {/if}
                  </td>
                  <td>
                    {formatRoleScheduleDate(role, 'long')}
                    {#if typeof daysUntil === 'number' && Number.isFinite(daysUntil)}
                      <small>({daysUntil} days)</small>
                    {/if}
                  </td>
                  <td>{formatTimeRange(role)}</td>
                  <td>
                    <div class="fill-status {getFillClass(role)}">
                      {criticalFilled} / {criticalRequired}
                      <span class="fill-percent">({criticalOpen} open)</span>
                      <span class="fill-percent">({fillPercent}%)</span>
                    </div>
                  </td>
                  <td>
                    <a
                      href="#/admin/roles?roster={encodeURIComponent(role.id)}"
                      class="btn btn-sm btn-secondary"
                      aria-label="Open roster for {role.name}"
                    >Open roster</a>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </div>
    {/if}

    <!-- Roles Needing Attention (time-based) -->
    {#if criticalRoles.length > 0}
      <div class="dashboard-section">
        <h2>Roles Needing Attention</h2>
        <p class="section-description">
          These roles are less than 50% filled and happening within 2 weeks
        </p>

        <div class="roles-table">
          <table>
            <thead>
              <tr>
                <th>Role</th>
                <th>Date</th>
                <th>Time</th>
                <th>Fill Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {#each criticalRoles as role (role.id)}
                {@const fillPercent = Math.round((role.positions_filled / role.positions_total) * 100)}
                {@const daysUntil = getApproxDaysUntilScheduleEnd(role)}
                
                <tr>
                  <td>
                    <strong>{role.name}</strong>
                    {#if typeof daysUntil === 'number' && daysUntil >= 0 && daysUntil <= 3}
                      <span class="urgent-tag">Urgent</span>
                    {/if}
                  </td>
                  <td>
                    {formatRoleScheduleDate(role, 'long')}
                    {#if typeof daysUntil === 'number' && Number.isFinite(daysUntil)}
                      <small>({daysUntil} days)</small>
                    {/if}
                  </td>
                  <td>{formatTimeRange(role)}</td>
                  <td>
                    <div class="fill-status {getFillClass(role)}">
                      {role.positions_filled} / {role.positions_total}
                      <span class="fill-percent">({fillPercent}%)</span>
                    </div>
                  </td>
                  <td>
                    <a
                      href="#/admin/roles?roster={encodeURIComponent(role.id)}"
                      class="btn btn-sm btn-secondary"
                      aria-label="Open roster for {role.name}"
                    >Open roster</a>
                  </td>
                </tr>
              {/each}
            </tbody>
          </table>
        </div>
      </div>
    {/if}

    <!-- Upcoming Events -->
    {#if upcomingEvents.length > 0}
      <div class="dashboard-section">
        <h2>Upcoming Events</h2>
        
        <div class="events-list">
          {#each upcomingEvents as eventDate}
            {@const eventRoles = $roles.filter(r => r.event_date === eventDate)}
            {@const totalPositions = eventRoles.reduce((sum, r) => sum + r.positions_total, 0)}
            {@const filledPositions = eventRoles.reduce((sum, r) => sum + r.positions_filled, 0)}
            {@const fillPercent = Math.round((filledPositions / totalPositions) * 100)}
            
            <div class="event-card">
              <div class="event-header">
                <h3>{format(new Date(eventDate), 'EEEE, MMMM d, yyyy')}</h3>
                <span class="event-stats">
                  {eventRoles.length} roles · {filledPositions}/{totalPositions} filled
                </span>
              </div>
              
              <div class="progress-bar">
                <div class="progress-fill" style="width: {fillPercent}%"></div>
              </div>
              
              <div class="event-roles">
                {#each eventRoles as role}
                  <div class="mini-role-card {getFillClass(role)}">
                    <span class="role-name">{role.name}</span>
                    <span class="role-fill">{role.positions_filled}/{role.positions_total}</span>
                  </div>
                {/each}
              </div>
            </div>
          {/each}
        </div>
      </div>
    {/if}

    <MeetingPointsEditor />

    <!-- Quick Actions -->
    <div class="dashboard-section">
      <h2>Quick Actions</h2>
      
      <div class="quick-actions">
        <a href="#/admin/roles" class="action-card">
          <div class="action-icon"><Icon name="list" /></div>
          <div class="action-title">Manage Roles</div>
          <div class="action-description">View and edit all volunteer roles</div>
        </a>

        <a href="#/admin/volunteers" class="action-card">
          <div class="action-icon"><Icon name="people" /></div>
          <div class="action-title">Manage Users</div>
          <div class="action-description">View all users, promote to admin, see signups</div>
        </a>

        <a href="#/admin/communications" class="action-card">
          <div class="action-icon"><Icon name="mail" /></div>
          <div class="action-title">Send Email</div>
          <div class="action-description">Communicate with volunteers</div>
        </a>
      </div>
    </div>
  {/if}
</div>

<style>
  .admin-dashboard {
    max-width: 1400px;
    margin: 0 auto;
  }

  .header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 2rem;
  }

  .header-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .header h1 {
    margin: 0;
    color: var(--text-primary);
  }

  .loading,
  .error {
    text-align: center;
    padding: 3rem;
    color: var(--text-secondary);
  }

  .error {
    color: var(--danger-color);
  }

  .stats-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
    gap: 1.5rem;
    margin-bottom: 3rem;
  }

  .stat-card {
    background: var(--bg-primary);
    padding: 1.5rem;
    border-radius: 12px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
    display: flex;
    gap: 1rem;
  }

  .stat-card.critical {
    border: 2px solid #dc3545;
    background: var(--danger-surface);
  }

  .stat-card.critical-flagged {
    border: 2px solid #dc3545;
    background: var(--danger-surface);
  }

  .stat-card.critical .stat-icon,
  .stat-card.critical-flagged .stat-icon {
    color: var(--danger-text);
  }

  .critical-overview {
    display: flex;
    flex-direction: column;
    gap: 0.75rem;
  }

  .critical-summary {
    padding: 0.75rem 1rem;
    background: var(--bg-secondary);
    border-radius: 8px;
    color: var(--text-muted);
  }

  .critical-summary .fill-pct {
    color: var(--text-secondary);
    font-weight: normal;
  }

  .stat-icon {
    display: flex;
    font-size: 2rem;
    color: var(--text-secondary);
  }

  .stat-content {
    flex: 1;
  }

  .stat-value {
    font-size: 2rem;
    font-weight: bold;
    color: var(--text-primary);
    line-height: 1;
  }

  .stat-label {
    font-size: 0.9rem;
    color: var(--text-secondary);
    margin-top: 0.25rem;
  }

  .progress-bar {
    height: 8px;
    background: var(--bg-tertiary);
    border-radius: 4px;
    overflow: hidden;
    margin-top: 0.5rem;
  }

  .progress-fill {
    height: 100%;
    background: linear-gradient(90deg, #28a745, #20c997);
    transition: width 0.3s;
  }

  .dashboard-section {
    background: var(--bg-primary);
    padding: 2rem;
    border-radius: 12px;
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
    margin-bottom: 2rem;
  }

  .dashboard-section h2 {
    margin: 0 0 0.5rem 0;
    color: var(--text-primary);
  }

  .section-description {
    color: var(--text-secondary);
    margin-bottom: 1.5rem;
  }

  .roles-table {
    overflow-x: auto;
  }

  table {
    width: 100%;
    border-collapse: collapse;
  }

  th {
    text-align: left;
    padding: 0.75rem;
    background: var(--bg-secondary);
    font-weight: 600;
    color: var(--text-muted);
    border-bottom: 2px solid var(--border-color);
  }

  td {
    padding: 1rem 0.75rem;
    border-bottom: 1px solid var(--border-color);
  }

  .urgent-tag {
    display: inline-block;
    padding: 0.25rem 0.5rem;
    background: #dc3545;
    color: white;
    font-size: 0.75rem;
    border-radius: 4px;
    margin-left: 0.5rem;
  }

  small {
    display: block;
    color: var(--text-secondary);
    font-size: 0.85rem;
  }

  .fill-status {
    display: inline-block;
    padding: 0.25rem 0.75rem;
    border-radius: 6px;
    font-weight: 600;
  }

  .fill-status.full {
    background: var(--success-surface);
    color: var(--success-text);
  }

  .fill-status.almost-full {
    background: var(--warning-surface);
    color: var(--warning-text);
  }

  .fill-status.half-full {
    background: var(--danger-surface);
    color: var(--danger-text);
  }

  .fill-status.low {
    background: var(--danger-surface);
    color: var(--danger-text);
  }

  .role-subtext {
    margin-top: 0.25rem;
    font-size: 0.85rem;
    color: var(--text-secondary);
  }

  .fill-percent {
    font-size: 0.85rem;
    opacity: 0.8;
  }

  .events-list {
    display: grid;
    gap: 1.5rem;
  }

  .event-card {
    border: 1px solid var(--border-color);
    border-radius: 8px;
    padding: 1.5rem;
  }

  .event-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    margin-bottom: 1rem;
    flex-wrap: wrap;
    gap: 0.5rem;
  }

  .event-header h3 {
    margin: 0;
    font-size: 1.2rem;
    color: var(--text-primary);
  }

  .event-stats {
    color: var(--text-secondary);
    font-size: 0.9rem;
  }

  .event-roles {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
    gap: 0.75rem;
    margin-top: 1rem;
  }

  .mini-role-card {
    padding: 0.75rem;
    border-radius: 6px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    font-size: 0.9rem;
    border: 1px solid;
  }

  .mini-role-card.full {
    background: var(--success-surface);
    border-color: var(--success-border);
  }

  .mini-role-card.almost-full {
    background: var(--warning-surface);
    border-color: var(--warning-border);
  }

  .mini-role-card.half-full {
    background: var(--danger-surface);
    border-color: var(--danger-border);
  }

  .mini-role-card.low {
    background: var(--danger-surface);
    border-color: var(--danger-border);
  }

  .role-name {
    font-weight: 500;
  }

  .role-fill {
    font-weight: 600;
  }

  .quick-actions {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
    gap: 1.5rem;
  }

  .action-card {
    padding: 2rem;
    border: 2px solid var(--border-color);
    border-radius: 12px;
    text-decoration: none;
    color: inherit;
    transition: background-color 150ms ease, border-color 150ms ease, color 150ms ease, box-shadow 150ms ease, transform 160ms var(--ease-out);
  }

  @media (hover: hover) and (pointer: fine) {
    .action-card:hover {
      border-color: var(--primary-color);
      transform: translateY(-2px);
      box-shadow: 0 4px 12px rgba(0, 123, 255, 0.15);
    }
  }

  .action-icon {
    display: flex;
    font-size: 2rem;
    color: var(--primary-color);
    margin-bottom: 1rem;
  }

  .action-title {
    font-size: 1.2rem;
    font-weight: 600;
    color: var(--text-primary);
    margin-bottom: 0.5rem;
  }

  .action-description {
    color: var(--text-secondary);
    font-size: 0.9rem;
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

  .btn-sm {
    padding: 0.5rem 1rem;
    font-size: 0.9rem;
  }

  @media (max-width: 768px) {
    .header {
      flex-direction: column;
      align-items: stretch;
      gap: 1rem;
    }

    .stats-grid {
      grid-template-columns: 1fr;
    }

    .quick-actions {
      grid-template-columns: 1fr;
    }
  }
</style>

