document.addEventListener('DOMContentLoaded', function () {
  // Reloading starts a fresh conversation from the greeting
  document.getElementById('new-chat').addEventListener('click', function () {
    window.location.reload();
  });

  // Phones and tablets: show the help panel in place of the conversation, and go back again
  var toggle = document.getElementById('help-toggle');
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
    toggle.setAttribute('aria-expanded', String(open));
    toggle.querySelector('.help-toggle-more').textContent = open ? 'Back to the chat' : 'All helplines and tips';
    if (!open) log.scrollTop = atEnd ? log.scrollHeight : scrolled;
  }

  toggle.addEventListener('click', function () {
    showHelp(!body.classList.contains('help-open'));
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && body.classList.contains('help-open')) showHelp(false);
  });
});
