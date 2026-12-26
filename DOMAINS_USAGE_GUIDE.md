# Volunteer Leader Teams - Usage Guide

## Overview

The app used to call teams "domains". The database table and the `domain_name` CSV column still use that name. The old Teams page address, `#/admin/domains`, opens Roles.

The team system organizes volunteer roles into logical groupings (e.g., "Course Marshals", "Registration & Check-in") and assigns a leader to each team. This creates a clear hierarchy for managing volunteers.

## Setup Required

Before using teams, you **must** run these SQL scripts in Supabase:

1. **supabase/manual/COMPLETE_VOLUNTEER_LEADER_SETUP.sql** - Enables volunteer leader role and admin permissions
2. **supabase/bootstrap/ADD_LEADER_DOMAINS_SAFE.sql** - Creates the domains table and default teams

## How to Use Teams

### 1. Managing Teams (Admin Only)

Open **Shifts** in the admin menu. Each team is a panel with its leader, roles and open spots.

- **Create a team** - **More → Create team**
- **Assign a leader** - **Assign leader** on a team without one, or **Change leader** in the team's three-dot menu. Either way, the person gets leader access and an invitation email. The previous leader keeps their leader access
- **Move one role** - Open the role and choose another team under **Team**
- **Move several roles** - **Move shifts** in the team's three-dot menu, then **Add** or **Remove** each role
- **Edit or delete a team** - The team's three-dot menu. Move its roles to another team before deleting it

Administrators keep their admin access when assigned to lead a team or shift. Use **Shifts I lead** to see the shifts you lead.

#### What a team leader can change

A leader opens **Shifts I lead** and selects **Add or remove shifts** under **Your team**. They can add roles from the current season that have no team and no other leader, and remove roles from their own team. Adding a role shows them the people signed up for it. Only administrators can create, rename or delete a team or choose its leader.

### 2. Creating Roles with Teams

When creating or editing a role, you have two options:

#### Option A: Team Assignment (Recommended)
- Select a team from the **"Team"** dropdown
- The role will inherit the team's assigned leader
- Example: Assign "Course Marshal - Corner 1" to "Course Marshals" team

#### Option B: Direct Leader Assignment (Legacy)
- Select an administrator or volunteer leader directly from the **"Or Direct Leader Assignment"** dropdown
- Only use this if you don't want to use teams
- This is the old way of assigning leaders

**Note:** If both team and direct leader are assigned, the team takes precedence.

### 3. Bulk Upload with Teams

When uploading roles via CSV:

1. Download the CSV template (includes `domain_name` column)
2. Add team names to your CSV file:
   ```csv
   name,description,event_date,start_time,end_time,location,positions_total,domain_name,leader_email
   Course Marshal - Corner 1,Direct riders,2026-06-15,08:00,12:00,Main St,2,Course Marshals,
   ```
3. The system will automatically look up the team by name
4. If the team doesn't exist, it is created without a leader

**CSV Columns for Teams:**
- `domain_name` (optional) - The exact name of the team (e.g., "Course Marshals")
- `leader_email` (optional) - Email of an administrator or volunteer leader. Used when no team is specified.

### 4. Default Teams

The following teams are created by default:

1. **Registration & Check-in** - Handling rider registration and check-in
2. **Course Marshals** - Directing riders and monitoring the race course
3. **Water Stations & Aid** - Providing water, snacks, and support
4. **Finish Line & Timing** - Managing finish line operations
5. **Loading & Logistics** - Equipment setup and transportation
6. **Food & Hospitality** - Post-race food service
7. **Parking & Traffic** - Directing parking and traffic
8. **Medical & Safety** - First aid and emergency response

You can create additional teams as needed!

## Benefits of Using Teams

1. **Better Organization** - Group related roles together
2. **Clear Leadership** - Each team has one leader responsible for all roles in that team
3. **Easier Communication** - Volunteers can contact their team leader
4. **Scalability** - Add new roles to existing teams without reassigning leaders
5. **Bulk Management** - Assign/reassign multiple roles to a team at once

## Example Workflow

### Setting Up Course Marshal Roles

1. **Create the Team**
   - Open **Shifts**, then **More → Create team**
   - Name it "Course Marshals"
   - Select **Assign leader** and add a volunteer leader (e.g., John Smith)

2. **Move Roles to the Team**
   - Open the three-dot menu on Course Marshals, then **Move shifts**
   - Select **Add** on each course marshal position in the unassigned list

3. **Or Create New Roles with Team**
   - Create a new role: "Course Marshal - Corner 1"
   - Select "Course Marshals" from the team dropdown
   - The role is automatically linked to John Smith as the leader

4. **Volunteers Contact Their Leader**
   - When a volunteer signs up for "Course Marshal - Corner 1"
   - They can see John Smith as their leader
   - They can send an email directly from their dashboard

## Troubleshooting

### A CSV upload created a second team
- Names must match exactly, including capital letters
- Move its roles to the right team, then delete the extra one

### Leader not assigned to roles
- Make sure you've assigned a leader to the team on the Shifts page
- If using direct assignment, ensure the email matches a volunteer leader account

### Can't find the Teams menu
- Teams are on the **Shifts** page, which only admins see
- Leaders choose their team's roles in **Shifts I lead**

## Questions?

If you need help or have questions about teams, refer to the main README.md or check the Supabase schema documentation.

