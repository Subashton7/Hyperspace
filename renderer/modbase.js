// MODULE BASES: a module's "base" scripts (module.json "base") load HERE, early in the page, before Core's own music
// pages (crate.js, crate-vj.js, crate-dj.js) that build on them. A base is a shared piece other parts lean on, such as
// modules/music-lib (the music library store + the deck engine, window.MusicLib / window.CrateEngine).
// Everything else a module brings (pages, css, settings, Claude tools) still loads later, after renderer/addons.js.
// The list is the same one renderer/addons.js uses (hs.modules from src/addons.js loadModules); no modules = nothing.
(() => {
  const list = (window.hs && !hs.remote && Array.isArray(hs.modules)) ? hs.modules : [];
  const attr = (u) => String(u).replace(/[&"<>]/g, (ch) => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;', '>': '&gt;' }[ch]));
  const urls = list.flatMap((m) => m.base || []);
  if (!urls.length) return;
  // still reading the page: document.write puts them straight after this script, so they run before the next <script>
  if (document.readyState === 'loading') document.write(urls.map((u) => `<script src="${attr(u)}"></script>`).join(''));
  else console.error('module bases must load while the page is being read:', urls);
})();
