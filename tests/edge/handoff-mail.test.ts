import { deepEqual, equal, match } from 'node:assert/strict';
import { buildVolunteerMail, isVolunteerNotification } from '../../supabase/functions/send-email/volunteer-templates.ts';

const notice = {
  recipients: ['taker@example.invalid'],
  volunteerName: 'Tom <Taker>',
  firstName: null,
  guardianName: null,
  roleId: '00000000-0000-4000-8000-0000000000b6',
  roleName: 'Course Marshal',
  roleDate: '2099-04-18',
  roleMonth: null,
  roleStart: '08:00:00',
  roleEnd: '10:00:00',
  roleLocation: 'Start line',
  handoffId: '00000000-0000-4000-8000-0000000000d1',
  fromName: 'Gina <Giver>',
};

Deno.test('hand-off notices are volunteer-requestable kinds but reminders are not', () => {
  equal(isVolunteerNotification('handoff_invite'), true);
  equal(isVolunteerNotification('handoff_accepted'), true);
  equal(isVolunteerNotification('shift_reminder'), false);
});

Deno.test('the hand-off invitation links to the acceptance page and escapes names', () => {
  const mail = buildVolunteerMail('handoff_invite', notice);
  deepEqual(mail.recipients, ['taker@example.invalid']);
  equal(mail.subject, 'Gina <Giver> would like you to take their shift: Course Marshal – Berkeley Omnium');
  match(mail.html, /Gina &lt;Giver&gt;/);
  match(mail.html, /#\/handoff\/00000000-0000-4000-8000-0000000000d1/);
});

Deno.test('the accepted notice names both volunteers', () => {
  const mail = buildVolunteerMail('handoff_accepted', { ...notice, recipients: ['giver@example.invalid', 'leader@example.invalid'] });
  equal(mail.subject, 'Shift handed off: Course Marshal');
  match(mail.html, /Tom &lt;Taker&gt;<\/strong> has taken over this shift from <strong>Gina &lt;Giver&gt;/);
});
