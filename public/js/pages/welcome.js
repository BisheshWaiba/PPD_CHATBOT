// On a phone the home page opens on a welcome screen for someone who is not signed in, and shows
// the usual page to someone who is. This is loaded in the <head>, so it runs before the page is
// drawn and neither of the two flashes past first.
(function () {
  'use strict';

  var page = document.documentElement;
  var stored = false;
  try {
    stored = Boolean(localStorage.getItem('token') || sessionStorage.getItem('token'));
  } catch (e) { /* storage is blocked: treat the visitor as signed out */ }
  page.classList.toggle('signed-in', stored);

  // auth.js, loaded at the end of the page, knows whether that sign-in is still good
  document.addEventListener('DOMContentLoaded', function () {
    page.classList.toggle('signed-in', window.MOMAuth.isAuthenticated());
  });
})();
