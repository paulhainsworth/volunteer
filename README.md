# 🚴 Race Volunteer Management System

A modern, full-featured web application for managing race volunteers at bicycle events. Built with Svelte, Supabase, and deployed on Vercel.

Start with the [documentation index](docs/README.md), [local development guide](docs/local-development.md), or [production readiness roadmap](PRODUCTION_READINESS_ROADMAP.md).

## ✨ Features

### For Race Organizers (Admins)
- 📊 **Dashboard**: Real-time overview of volunteer signups and fill rates
- 📋 **Role Management**: Create, edit, duplicate, and delete volunteer roles
- 👥 **Volunteer Tracking**: View all volunteers and their commitments
- 📧 **Communications**: Email volunteers in BCC groups or individually with merge fields, sent through the `send-email` Edge Function
- 📈 **Reporting**: Export volunteer data and rosters to CSV
- ⚠️ **Alerts**: Identify roles that need attention (understaffed, approaching event date)

### For Volunteers
- 🔍 **Browse Opportunities**: Filter and search available volunteer roles
- ✍️ **Easy Signup**: Simple 2-minute signup process
- 📝 **Digital Waivers**: One-time waiver signing with digital signature
- 📅 **My Signups**: Track all volunteer commitments
- 📲 **Calendar Export**: Download events to personal calendar (iCal)
- 🔗 **Share Roles**: Share specific opportunities with friends

## 🛠️ Tech Stack

- **Frontend**: Svelte 5 + Vite
- **Routing**: svelte-spa-router
- **Database & Auth**: Supabase (PostgreSQL + Row Level Security)
- **Styling**: Component-scoped CSS + CSS variables
- **Deployment**: Vercel
- **Date Handling**: date-fns

## 🚀 Quick Start

### Prerequisites

- Node.js 22.12 or later on the Node 22 line. With nvm, run `nvm install` and `nvm use` from the repo root.
- A Supabase account (free)
- A Vercel account (free)

### Setup

1. **Clone the repository**
   ```bash
   git clone <your-repo>
   cd my-website
   ```

2. **Install dependencies**
   ```bash
   npm install
   ```

3. **Set up Supabase**
   - Create a new Supabase project
   - Follow the [database setup guide](docs/database-bootstrap.md) for prerequisites and migrations
   - Copy your project URL and anon key

4. **Configure environment variables**
   ```bash
   cp .env.example .env
   ```
   Edit `.env` and add your Supabase credentials

5. **Run locally**
   ```bash
   npm run dev
   ```

6. **Set up an administrator**
   - [Invite and verify a named administrator](docs/admin-access.md).

📖 **Full setup instructions**: See [SETUP.md](./SETUP.md)

## 📂 Project Structure

```
my-website/
├── src/
│   ├── lib/
│   │   ├── components/        # Reusable UI components
│   │   │   ├── Layout.svelte
│   │   │   └── RoleForm.svelte
│   │   ├── stores/            # Svelte stores (state management)
│   │   │   ├── auth.js
│   │   │   ├── roles.js
│   │   │   ├── volunteers.js
│   │   │   ├── signups.js
│   │   │   ├── waiver.js
│   │   │   └── …              # domains, affiliations, notifications, theme
│   │   └── supabaseClient.js  # Supabase configuration
│   ├── routes/                # Page components
│   │   ├── admin/             # Admin dashboard, roles, volunteers, communications
│   │   ├── events/            # Event owners: My Events and each event's page
│   │   ├── leader/            # Volunteer leader dashboard
│   │   ├── volunteer/         # Browse roles, signup, my signups
│   │   ├── auth/              # Magic-link login
│   │   └── Home.svelte
│   ├── App.svelte             # Main app with router
│   ├── app.css                # Global styles
│   └── main.js                # Entry point
├── supabase/                  # Bootstrap SQL, migrations, and Edge Functions
├── vercel.json                # Vercel configuration
└── README.md
```

## 🗄️ Database Schema

The core tables are:

- **profiles**: User information (extends Supabase auth)
- **events** and **event_owners**: Berkeley Omnium and other clubs' events, and who runs each
- **volunteer_roles**: Shifts, each belonging to an event
- **volunteer_leader_domains**: Teams that group shifts and have leaders
- **signups**: Volunteer → shift assignments
- **waivers** and **waiver_settings**: Signed waivers and each event's current waiver text and version

Other tables cover the season, website messages, emergency contacts, shift hand-offs, reminders, the kids' clinic, NICA digests and delivery tracking. The schema is [supabase/bootstrap/SUPABASE_SCHEMA.sql](supabase/bootstrap/SUPABASE_SCHEMA.sql) plus the timestamped files in [supabase/migrations](supabase/migrations); see the [codebase map](CODEBASE_MAP.md) for what each part does.

Row Level Security (RLS) policies ensure:
- Volunteers can only see/edit their own data
- Admins have full access
- Public can view available roles

## 🎨 Design Philosophy

- **Mobile-first**: Volunteers primarily sign up on phones
- **Admin efficiency**: Minimize clicks for common admin tasks
- **Clear status indicators**: Color-coded fill rates and urgency markers
- **Accessible**: WCAG AA compliant color contrast
- **Fast**: Optimized bundle size, lazy loading, client-side routing

## 🔒 Security

✅ **Implemented**:
- Supabase authentication with secure sessions
- Row Level Security on all database tables
- Admin-only routes protected
- Waiver requirement before signup
- Input validation on forms

## 📦 Deployment

### Vercel (Recommended)

1. Push to GitHub
2. Connect repository to Vercel
3. Add environment variables
4. Deploy!

[Vercel Git deployments](vercel.json) are paused for all branches, including `main`. Use a manual preview to review a branch. Follow the [release checklist](docs/operations.md#release-verification) before promoting a deployment to production.

### Manual Build

```bash
npm run build
npm run preview  # Test production build locally
```

## 📋 Roadmap

### MVP (Complete ✅)
- [x] Admin dashboard
- [x] Role management
- [x] Volunteer signup flow
- [x] Waiver system
- [x] CSV exports
- [x] Authentication

### v1.1 (Complete ✅)
- [x] Email sending integration (Resend)
- [x] Scheduled reminder emails (7 days and 1 day before a dated shift)
- [x] Email verification for signups
- [x] Copy last season's shifts into a new year
- [x] Bulk role creation from CSV

### v2.0 (Future)
- [ ] SMS notifications (Twilio)
- [ ] QR code check-in on event day
- [ ] Volunteer hours tracking
- [x] Multi-event management (events for other clubs)
- [ ] Volunteer preferences and availability
- [ ] Reusable event templates
- [x] Shift hand-off to a named volunteer

## 🤝 Contributing

Other clubs can run events on their own domains through this hub. See Event owners in [features.md](features.md). To run a separate copy, follow these steps.

1. Fork the repository
2. Update branding and copy
3. Customize the feature set
4. Deploy to your own Supabase + Vercel

## 📄 License

MIT License - see LICENSE file for details

## 🙋 Support

For setup help, see [SETUP.md](./SETUP.md)

For bug reports or feature requests, please open an issue.

---

Built with ❤️ for the cycling community
