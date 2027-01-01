// Asks for every module script up front, so they are read side by side while the page is still loading. Without this each
// one was only asked for after the one before it had run. They still RUN in the same order (modbase.js and addons.js).
(() => {
  const list = (window.hs && !hs.remote && Array.isArray(hs.modules)) ? hs.modules : [];
  const tags = document.createDocumentFragment();
  for (const m of list) {
    for (const u of [...(m.base || []), ...(m.js || []), ...(m.settings || []), ...(m.claudeTools || [])]) {
      const l = document.createElement('link'); l.rel = 'preload'; l.as = 'script'; l.href = u; tags.appendChild(l);
    }
  }
  document.head.appendChild(tags);
})();
