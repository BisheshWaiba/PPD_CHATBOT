// On a phone the home page is a welcome screen for someone who is not signed in, and an app-like
// home screen for someone who is. This is loaded in the <head>, so it decides before the page is
// drawn and neither of the two flashes past first.
(function () {
  'use strict';

  var page = document.documentElement;
  var stored = false;
  try {
    stored = Boolean(localStorage.getItem('token') || sessionStorage.getItem('token'));
  } catch (e) { /* storage is blocked: treat the visitor as signed out */ }
  page.classList.toggle('signed-in', stored);

  // auth.js, loaded at the end of the page, knows whether that sign-in is still good, and says so
  // again if the server turns it down
  document.addEventListener('mom:auth', function (event) {
    page.classList.toggle('signed-in', Boolean(event.detail.user));
  });
})();
