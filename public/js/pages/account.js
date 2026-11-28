import { formatWhen } from '/js/history-format.js';
import { confirmable } from '/js/confirm-button.js';

// Account & privacy: what is kept, a download of it, and deleting the account. The page has two
// layouts, the panels and the phone's screen (ids starting "me-"), and both work the same way.
// Everything is written with textContent, so nothing stored can ever act as markup.

const $ = id => document.getElementById(id);
const request = (path, options) => window.MOMAuth.apiFetch(path, options);

// The same fact in both layouts
const write = (ids, text) => ids.forEach(id => { $(id).textContent = text; });

// ---------- What we keep ----------

async function showDetails() {
  try {
    const [me, chats, features] = await Promise.all([
      request('/api/v1/auth/me'),
      request('/api/v1/conversations'),
      request('/api/v1/auth/features').catch(() => null)
    ]);
    if (me.status === 401 || chats.status === 401) return; // the shared script is sending the person to sign in
    if (!me.ok || !chats.ok) throw new Error('could not load');

    const user = (await me.json()).data;
    const list = await chats.json();
    const emailWorks = Boolean(features && features.ok && (await features.json()).data.email);
    write(['fact-name', 'me-name'], user.name);
    write(['fact-email', 'me-email'], user.email);
    $('me-initials').textContent = String(user.name || user.email).trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase();
    $('fact-verified').textContent = user.emailVerified ? 'Yes' : 'Not yet';
    $('me-verified').textContent = user.emailVerified ? 'Confirmed' : 'Not yet';
    $('me-verified').classList.toggle('is-yes', Boolean(user.emailVerified));
    // The offer to confirm only appears when it can work: not confirmed yet, and this server can send email
    const canConfirm = !user.emailVerified && emailWorks;
    $('verify-box').hidden = !canConfirm;
    $('me-verify-row').disabled = !canConfirm;
    write(['fact-created', 'me-created'], formatWhen(user.createdAt) || 'Unknown');
    write(['fact-chats', 'me-chats'], String(list.data.length));

    if (list.retentionDays) {
      const note = `Chats are deleted automatically ${list.retentionDays} day${list.retentionDays === 1 ? '' : 's'} after their last message.`;
      write(['retention-note', 'me-retention'], note);
      $('retention-note').hidden = false;
      $('me-retention').hidden = false;
    }
  } catch (error) {
    write(['load-status', 'me-load-status'], "We couldn't load your details just now. Please refresh the page.");
  }
}

// ---------- Confirm the email address ----------

function wireResend(button, status) {
  button.addEventListener('click', async () => {
    button.disabled = true;
    status.textContent = 'Sending…';
    try {
      const response = await request('/api/v1/auth/resend-verification', { method: 'POST' });
      if (response.status === 401) return; // the session ended: the shared script handles it
      const data = await response.json();
      status.textContent = response.ok ? `${data.message} Check your spam folder if it does not arrive.` : data.message;
    } catch (error) {
      status.textContent = "We couldn't send the email just now. Please try again.";
    } finally {
      button.disabled = false;
    }
  });
}
wireResend($('resend-verification'), $('verify-status'));
wireResend($('me-resend'), $('me-verify-status'));

// ---------- Download ----------

function wireDownload(button, status) {
  button.addEventListener('click', async () => {
    button.disabled = true;
    status.textContent = 'Preparing your file…';
    try {
      const response = await request('/api/v1/account/export', { timeoutMs: 30000 });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const file = new Blob([await response.text()], { type: 'application/json' });

      const link = document.createElement('a');
      link.href = URL.createObjectURL(file);
      link.download = `sutkeri-my-data-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      status.textContent = 'Your file has been downloaded.';
    } catch (error) {
      status.textContent = "We couldn't prepare your file. Please try again.";
    } finally {
      button.disabled = false;
    }
  });
}
wireDownload($('download'), $('download-status'));
wireDownload($('me-download'), $('me-download-status'));

// ---------- Delete ----------

function wireDelete(button, passwordField, status, press = 'Click') {
  confirmable(button, {
    idle: 'Delete my account',
    armedText: `${press} again to delete everything`,
    question: `Delete your account and every saved chat for good? This cannot be undone. ${press} the button again to confirm.`,
    status,
    // The password has to be there before the button can be armed
    check() {
      if (passwordField.value) return true;
      status.textContent = 'Please type your password first, to confirm that this is you.';
      passwordField.focus();
      return false;
    },
    async run() {
      status.textContent = 'Deleting…';
      try {
        const response = await request('/api/v1/account', {
          method: 'DELETE',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ password: passwordField.value })
        });

        if (response.ok) {
          // Signing out also clears this browser's copy of the check-in. Then the login page says what happened.
          window.MOMAuth.logout('/login.html?deleted=1', { sessionAlreadyEnded: true });
          return;
        }
        if (response.status === 403) {
          status.textContent = 'That password is not correct. Nothing was deleted.';
          passwordField.select();
        } else if (response.status === 429) {
          status.textContent = (await response.json()).message;
        } else if (response.status !== 401) { // a 401 means the session ended: the shared script handles it
          status.textContent = "We couldn't delete your account just now. Nothing was deleted. Please try again.";
        }
      } catch (error) {
        status.textContent = "We couldn't reach the server. Nothing was deleted. Please try again.";
      }
    }
  });
}
wireDelete($('delete-account'), $('confirm-password'), $('delete-status'));
wireDelete($('me-delete-account'), $('me-password'), $('me-delete-status'), 'Tap');

// ---------- The phone screen ----------

// Rows and the delete button that open what is under them
document.querySelectorAll('.me [aria-controls]').forEach(button => {
  button.addEventListener('click', () => {
    const part = $(button.getAttribute('aria-controls'));
    part.hidden = !part.hidden;
    button.setAttribute('aria-expanded', String(!part.hidden));
    if (!part.hidden) part.scrollIntoView({ block: 'nearest' });
  });
});
$('me-logout').addEventListener('click', () => window.MOMAuth.logout('/'));

// ---------- Start ----------

// Without a session there is nothing to show: the shared script is already sending the person to sign in
if (window.MOMAuth.isAuthenticated()) showDetails();
