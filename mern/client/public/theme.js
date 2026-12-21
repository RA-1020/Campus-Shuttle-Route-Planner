// Applies the saved theme before the page draws, so it never flashes the wrong colours.
(function () {
  try {
    var theme = localStorage.getItem('campusShuttle.theme');
    if (theme === 'light' || theme === 'dark') document.documentElement.setAttribute('data-theme', theme);
  } catch (e) { /* storage blocked: follow the system */ }
}());
