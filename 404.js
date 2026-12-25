/*!
Required Notice: Copyright 2026 Kacper (KWH), https://morse.gamestheory.org/
License: PolyForm Noncommercial 1.0.0, https://github.com/caspar-11-code/morse-trainer/blob/main/LICENSE
*/
/* Runs in <head>: Polish when the game is set to Polish or, on a first visit, when the browser is. */
"use strict";

(function () {
  let lang = null;
  try { lang = JSON.parse(localStorage.getItem("mt.settings")).lang; } catch { /* first visit or blocked storage */ }
  if (lang !== "pl" && lang !== "en") lang = (navigator.language || "").toLowerCase().startsWith("pl") ? "pl" : "en";
  document.documentElement.lang = lang;
  if (lang === "pl") document.title = document.currentScript.dataset.titlePl;
})();
