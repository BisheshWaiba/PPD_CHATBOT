// How saved chats are written on the History page.
import { EPDS_CUTOFF } from './chat-logic.js';

// The check-in screen saves a finished check-in under this first line, which is what the list of
// saved chats is given, so History can show it as a check-in with its score.
export function checkInTitle(score, selfHarm) {
  return `Check-in: ${score}/30${selfHarm ? ' · support advised' : ''}`;
}

// What that first line says, or null for any other chat. flagged: at or over the cut-off, or
// support advised whatever the score. (Check-ins saved earlier only say how many questions.)
export function readCheckIn(preview) {
  if (preview === 'Check-in (10 questions)') return { score: null, flagged: false, summary: '10 questions' };
  const found = /^Check-in: (\d{1,2})\/30( · support advised)?$/.exec(preview || '');
  if (!found || Number(found[1]) > 30) return null;
  const score = Number(found[1]);
  const high = score >= EPDS_CUTOFF;
  const summary = high ? 'Possible depression' : found[2] ? 'Please reach out for support' : 'Below the usual cut-off';
  return { score, flagged: high || Boolean(found[2]), summary };
}

// "This month", or "October 2026", for grouping the list
export function monthLabel(iso, { now = new Date(), locale, timeZone } = {}) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const month = value => value.toLocaleDateString(locale, { month: 'long', year: 'numeric', timeZone });
  return month(date) === month(now) ? 'This month' : month(date);
}

// The assistant's messages can contain its own links as HTML (for example the printable results).
// A saved chat shows them as plain text: "Open a printable version (/report.html)". What a person
// typed is shown exactly as they typed it, so it is never touched.
export function plainText(text, role) {
  const raw = String(text ?? '');
  if (role !== 'bot') return raw;
  return raw
    .replace(/<a\s[^>]*href="([^"]*)"[^>]*>([\s\S]*?)<\/a>/gi, '$2 ($1)')
    .replace(/<[^>]+>/g, '');
}

// "20 Oct 2026, 3:41 pm" in the person's own language and time zone
export function formatWhen(iso, { locale, timeZone } = {}) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone });
}

export function countLabel(count) {
  return count === 1 ? '1 message' : `${count} messages`;
}
