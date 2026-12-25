/*!
Required Notice: Copyright 2026 Kacper (KWH), https://morse.gamestheory.org/
License: PolyForm Noncommercial 1.0.0, https://github.com/caspar-11-code/morse-trainer/blob/main/LICENSE
*/
// Sets the theme before the page is drawn, so a light page never flashes dark (and the other way round).
(function () {
  'use strict';
  var theme = 'system';
  try { theme = (JSON.parse(localStorage.getItem('mt.settings')) || {}).theme || 'system'; } catch (e) { /* private mode */ }
  var dark = theme === 'dark' || (theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();
