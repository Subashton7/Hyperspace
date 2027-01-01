// GUITAR module, background side: tab search. The page itself may not reach the internet (the app's page rules allow
// no outside connections), so searches and tab downloads happen here and come back as plain text and numbers.
// Sources are a list so more can be added; each one is tried and a failing one never stops the others.
//   - Ultimate Guitar: search results and the tab text itself (chords and tabs; the paid "Pro"/"Official" kinds are
//     left out because they have no text)
//   - Songsterr: search only; its tabs play in its own player, so those results open in the browser
// Nothing is sent but the words typed in the search box. Answers are capped in size and time and handed to the page
// as data, which shows them as text only.
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const MAX = 3 * 1024 * 1024;
const UG_TAB = /^https:\/\/tabs\.ultimate-guitar\.com\/tab\/[\w\-/%.]+$/;

async function get(url, opts) {
  const o = opts || {};
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), o.timeout || 12000);
  try {
    const r = await fetch(url, { headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.8', accept: o.json ? 'application/json' : 'text/html' }, signal: ac.signal, redirect: 'follow' });
    if (!r.ok) throw new Error(`the site answered ${r.status}`);
    if (!/^https:/.test(r.url)) throw new Error('not a secure address');
    const len = +r.headers.get('content-length') || 0;
    if (len > MAX) throw new Error('page too big');
    const text = await r.text();
    if (text.length > MAX) throw new Error('page too big');
    return o.json ? JSON.parse(text) : text;
  } finally { clearTimeout(t); }
}
const unhtml = (s) => s.replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
function ugStore(html) {
  const m = /class="js-store"\s+data-content="([^"]*)"/.exec(html);
  if (!m) throw new Error('the page layout changed');
  return JSON.parse(unhtml(m[1]));
}
const str = (v, n) => (typeof v === 'string' ? v.slice(0, n || 200) : typeof v === 'number' ? String(v) : '');
const num = (v) => (Number.isFinite(+v) ? +v : 0);

const SOURCES = {
  async ug(q) {
    const html = await get('https://www.ultimate-guitar.com/search.php?search_type=title&value=' + encodeURIComponent(q));
    const res = (((ugStore(html).store || {}).page || {}).data || {}).results || [];
    return res.filter((r) => r && UG_TAB.test(r.tab_url || '') && ['Chords', 'Tab', 'Bass Tabs', 'Ukulele Chords'].includes(r.type))
      .map((r) => ({ source: 'ug', id: 'ug:' + num(r.id || r.tab_id), url: r.tab_url, type: str(r.type, 20), artist: str(r.artist_name), song: str(r.song_name),
        rating: Math.round(num(r.rating) * 10) / 10, votes: num(r.votes), difficulty: str(r.difficulty, 20), key: str(r.tonality_name, 8), version: num(r.version), open: 'app' }));
  },
  async songsterr(q) {
    const list = await get('https://www.songsterr.com/api/songs?size=8&pattern=' + encodeURIComponent(q), { json: true });
    const slug = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    return (Array.isArray(list) ? list : []).slice(0, 8).map((s) => ({ source: 'songsterr', id: 'ss:' + num(s.songId), type: 'Tab player', artist: str(s.artist), song: str(s.title),
      url: `https://www.songsterr.com/a/wsa/${slug(s.artist)}-${slug(s.title)}-tab-s${num(s.songId)}`, open: 'browser' }));
  }
};

async function search(q) {
  const query = String(q || '').trim().slice(0, 120);
  if (query.length < 2) return { results: [], errors: [] };
  const names = Object.keys(SOURCES);
  const got = await Promise.allSettled(names.map((n) => SOURCES[n](query)));
  const results = [], errors = [];
  got.forEach((g, i) => { if (g.status === 'fulfilled') results.push(...g.value); else errors.push({ source: names[i], error: String(g.reason && g.reason.message || g.reason).slice(0, 160) }); });
  // in the app first, best rated first; one Songsterr row per song is plenty
  results.sort((a, b) => (a.open === b.open ? 0 : a.open === 'app' ? -1 : 1) || (b.votes * b.rating) - (a.votes * a.rating));
  return { results: results.slice(0, 40), errors };
}

async function tab(url) {
  if (!UG_TAB.test(String(url || ''))) throw new Error('only tab pages from the search can be opened here');
  const s = ugStore(await get(url));
  const d = (((s.store || {}).page || {}).data || {});
  const tv = d.tab_view || {};
  const t = d.tab || {};
  const meta = tv.meta || {};
  const content = (tv.wiki_tab || {}).content;
  if (typeof content !== 'string' || !content.trim()) throw new Error('this one has no text version (it may be a paid or video-only tab)');
  return {
    artist: str(t.artist_name), song: str(t.song_name), type: str(t.type, 20), url,
    key: str(meta.tonality || t.tonality_name, 8), capo: Math.max(0, Math.min(12, num(meta.capo))),
    tuning: str((meta.tuning || {}).value, 40) || 'E A D G B E', tuningName: str((meta.tuning || {}).name, 40),
    difficulty: str(meta.difficulty || t.difficulty, 20), content: content.slice(0, 400000)
  };
}

exports.register = () => ({
  guitarSearch: (q) => search(q),
  guitarTab: (url) => tab(url),
  guitarSources: () => Object.keys(SOURCES)
});
exports._test = { search, tab, ugStore };
