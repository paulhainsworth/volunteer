/**
 * Volunteer contacts directory (/contacts): shown only through 11:59:59.999 PM PDT April 18, 2027 (the last day of the 2027 Omnium).
 * After that instant, the route sends visitors to the Berkeley Bicycle Club contact page.
 */
export const CLUB_CONTACT_URL = 'https://berkeleybikeclub.org/contact';

export const CONTACTS_FEATURE_END_MS = new Date('2027-04-18T23:59:59.999-07:00').getTime();

export function isContactsFeatureAvailable(nowMs = Date.now()) {
  return nowMs <= CONTACTS_FEATURE_END_MS;
}
