// Sets the theme before the page is drawn, so a light page never flashes dark (and the other way round).
(function () {
  'use strict';
  var theme = 'system';
  try { theme = (JSON.parse(localStorage.getItem('mt.settings')) || {}).theme || 'system'; } catch (e) { /* private mode */ }
  var dark = theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
