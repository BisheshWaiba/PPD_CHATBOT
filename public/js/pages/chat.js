document.addEventListener('DOMContentLoaded', function () {
  // Reloading starts a fresh conversation from the greeting
  document.getElementById('new-chat').addEventListener('click', function () {
    window.location.reload();
  });

  // Phones and tablets: show the help panel in place of the conversation, and go back again.
  // A tablet opens it from the help bar, a phone from the Help button at the top.
  var toggles = document.querySelectorAll('[aria-controls="chat-help"]');
  var body = document.querySelector('.chat-body');
  var log = document.querySelector('.chat-container');
  var scrolled = 0;
  var atEnd = true;

  function showHelp(open) {
    // Hiding the conversation loses its scroll position, so remember it
    if (open) {
      scrolled = log.scrollTop;
      atEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 4;
    }
    body.classList.toggle('help-open', open);
    toggles.forEach(function (toggle) { toggle.setAttribute('aria-expanded', String(open)); });
    document.querySelector('.help-toggle-more').textContent = open ? 'Back to the chat' : 'All helplines and tips';
    document.querySelector('.chat-help-label').textContent = open ? 'Close' : 'Help';
    if (!open) log.scrollTop = atEnd ? log.scrollHeight : scrolled;
  }

  toggles.forEach(function (toggle) {
    toggle.addEventListener('click', function () {
      showHelp(!body.classList.contains('help-open'));
    });
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && body.classList.contains('help-open')) showHelp(false);
  });

  // An iPhone draws its keyboard over the page instead of making the page shorter. While it is
  // open, fit the chat into what can still be seen, so the message box stays on screen.
  var app = document.querySelector('.chat-app');
  var viewport = window.visualViewport;
  if (viewport) {
    viewport.addEventListener('resize', function () {
      var covered = viewport.scale === 1 && window.innerHeight - viewport.height > 120;
      var wasAtEnd = log.scrollHeight - log.scrollTop - log.clientHeight < 4;
      app.style.height = covered ? viewport.height + 'px' : '';
      app.style.minHeight = covered ? '0' : '';
      if (covered) window.scrollTo(0, 0);
      if (wasAtEnd) log.scrollTop = log.scrollHeight;
    });
  }
});
