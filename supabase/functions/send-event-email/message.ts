// The mail an event's owners send to its volunteers. Owners write plain text; it is escaped and
// laid out as paragraphs so nothing they type becomes markup.
import type { MailBrand } from '../_shared/mail-brand.ts'

export const MAX_SUBJECT_LENGTH = 200
export const MAX_MESSAGE_LENGTH = 10000

const escapeHtml = (text: string) => text
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;')
  .replace(/'/g, '&#39;')

/** A blank line starts a new paragraph; a single line break stays a line break. */
export function messageHtml(message: string): string {
  return message.replace(/\r\n?/g, '\n').trim().split(/\n\s*\n/)
    .map((paragraph) => `<p>${escapeHtml(paragraph.trim()).replace(/\n/g, '<br>')}</p>`)
    .join('\n')
}

export function buildEventMail(brand: MailBrand, subject: string, message: string) {
  const eventName = escapeHtml(brand.eventName)
  const html = `<div style="font-family: Arial, sans-serif; line-height: 1.5; color: #1f2937;">
${messageHtml(message)}
<hr style="border: none; border-top: 1px solid #e5e7eb; margin: 24px 0;">
<p style="font-size: 13px; color: #6b7280;">You’re getting this because you signed up to volunteer at ${eventName}. Reply to this email to reach the organizers.<br>${escapeHtml(brand.footer)}</p>
</div>`
  return { subject: subject.replace(/[\r\n]+/g, ' ').trim(), html }
}

/** The reason a composed message can't be sent, or null when it can. */
export function invalidDraft(body: Record<string, unknown>): string | null {
  const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
  const { eventId, roleId, draftId, subject, message } = body
  if (typeof eventId !== 'string' || !uuid.test(eventId)) return 'Choose an event'
  if (roleId !== null && roleId !== undefined && (typeof roleId !== 'string' || !uuid.test(roleId))) return 'Choose a shift'
  if (typeof draftId !== 'string' || !uuid.test(draftId)) return 'Missing message id'
  if (typeof subject !== 'string' || !subject.trim()) return 'Add a subject'
  if (subject.trim().length > MAX_SUBJECT_LENGTH) return `Keep the subject to ${MAX_SUBJECT_LENGTH} characters`
  if (typeof message !== 'string' || !message.trim()) return 'Add a message'
  if (message.length > MAX_MESSAGE_LENGTH) return `Keep the message to ${MAX_MESSAGE_LENGTH} characters`
  return null
}
