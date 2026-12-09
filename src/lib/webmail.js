// Free email services whose inbox we can open directly, so a volunteer waiting for a sign-in or
// verification link can jump to it. Other domains (work, school, own domain) get no button.
const providers = [
  { name: 'Gmail', url: 'https://mail.google.com/mail/u/0/#inbox', domains: ['gmail.com', 'googlemail.com'] },
  { name: 'Outlook', url: 'https://outlook.live.com/mail/0/', domains: ['outlook.com', 'hotmail.com', 'live.com', 'msn.com'] },
  { name: 'Yahoo Mail', url: 'https://mail.yahoo.com/', domains: ['yahoo.com', 'ymail.com', 'rocketmail.com'] },
  { name: 'iCloud Mail', url: 'https://www.icloud.com/mail', domains: ['icloud.com', 'me.com', 'mac.com'] },
  { name: 'AOL Mail', url: 'https://mail.aol.com/', domains: ['aol.com'] },
  { name: 'Proton Mail', url: 'https://mail.proton.me/', domains: ['proton.me', 'protonmail.com', 'pm.me'] },
];

/** { name, url } for the email's webmail inbox, or null when the domain isn't a known free service. */
export function webmailFor(email) {
  const domain = String(email ?? '').trim().toLowerCase().split('@')[1];
  if (!domain) return null;
  const provider = providers.find(({ domains }) => domains.includes(domain));
  return provider ? { name: provider.name, url: provider.url } : null;
}
