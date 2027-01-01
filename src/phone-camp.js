// CAMP on the phone (personal/camp): one read-only call, phoneCamp(eventId?). It reads the camp data the laptop already holds
// (campLoad) and sends the phone ONLY what the phone page shows: counts, each camper's name / order / party / package / arrival /
// spot / status / tags, the load list and the requests. NEVER sent: phone numbers, email addresses, camper notes, the camp map
// itself, the backup folder, ids. Nothing here can change the camp (no campDo on the phone link).
// Looked up by name when called, so a laptop without the CAMP add-on just says "no such call" and the phone hides the page.
const path = require('path');
const MAX_CAMPERS = 600, MAX_REQ = 150, MAX_FLAGS = 40;
const ID_RE = /^[\w.\-]{1,60}$/;
const t = (v, n) => String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').slice(0, n);
const cnt = (x) => (Number.isFinite(+x) ? +x : 0);

let L = null;
function logic() { if (!L) L = require(path.join(__dirname, '..', 'personal', 'camp', 'logic.js')); return L; }

// pure: the camp state in, the phone's copy out
function reduce(state, eventId, now) {
  const Lg = logic();
  const s = Lg.upgrade(JSON.parse(JSON.stringify(state)));
  const events = s.events.filter((e) => !e.archived);
  const pick = (typeof eventId === 'string' && ID_RE.test(eventId) && events.find((e) => e.id === eventId)) || events.find((e) => e.live.length) || events[0] || null;
  const out = { t: now || Date.now(), events: events.map((e) => ({ id: t(e.id, 60), name: t(e.name, 80), festival: t(e.festival, 80), start: t(e.start, 10), end: t(e.end, 10), on: !!e.live.length })), sel: pick ? pick.id : '' };
  if (!pick) return { ...out, event: null };
  const tl = Lg.tally(s, pick.id, out.t);
  const layout = pick.live.length ? pick.live : pick.plan;
  const spotName = (id) => { const it = layout.find((i) => i.id === id); return it ? t(it.label || (Lg.PIECES[it.type] || {}).label || '', 40) : ''; };
  const all = s.campers.filter((c) => c.eventId === pick.id);
  const byId = new Map(all.map((c) => [c.id, c]));
  const campers = all.slice(0, MAX_CAMPERS).map((c) => ({
    n: t(c.name, 80), o: t(c.orderId, 30), party: cnt(c.party) || 1, pkg: t(c.package, 100), eta: t(c.eta, 16), spot: spotName(c.spotId),
    st: c.status === 'cancelled' ? 'x' : c.checkedOut ? 'out' : c.checkedIn ? 'in' : 'wait', at: c.checkedIn ? t(c.checkedInAt, 30) : '',
    tags: (Array.isArray(c.tags) ? c.tags : []).slice(0, 6).map((x) => t(x, 24)),
  }));
  const requests = s.requests.filter((r) => r.eventId === pick.id).slice(-MAX_REQ).reverse().map((r) => {
    const c = byId.get(r.camperId);
    return { kind: Lg.REQ_KINDS.includes(r.kind) ? r.kind : 'request', text: t(r.text, 300), urgent: !!r.urgent, open: r.status === 'open', who: c ? t(c.name || c.orderId, 60) : '', spot: spotName(r.spotId), at: t(r.createdAt, 30), done: t(r.doneAt, 30) };
  });
  const load = Lg.packList(pick).slice(0, 80).map((r) => ({ label: t(r.label, 60), need: cnt(r.need), up: r.up == null ? null : cnt(r.up), packed: cnt(r.packed), loaded: cnt(r.loaded), back: cnt(r.back) }));
  out.event = { name: t(pick.name, 80), festival: t(pick.festival, 80), start: t(pick.start, 10), end: t(pick.end, 10), on: !!pick.live.length };
  out.tally = { orders: tl.orders, people: tl.people, cancelled: tl.cancelled, checkedIn: tl.checkedIn, waiting: tl.waiting, checkedOut: tl.checkedOut, needsSpot: tl.needsSpot, beds: tl.beds, requestsOpen: tl.requestsOpen, urgentOpen: tl.urgentOpen, built: tl.built, inspected: tl.inspected, buildable: tl.buildable };
  out.flags = tl.flags.filter((f) => f.kind !== 'noContact').slice(0, MAX_FLAGS).map((f) => ({ k: t(f.kind, 12), text: t(f.text, 160) }));
  out.campers = campers; out.requests = requests; out.load = load; out.more = all.length > campers.length;
  return out;
}

module.exports = function phoneCamp({ api }) {
  return {
    phoneCamp: async (eventId) => {
      if (typeof api.campLoad !== 'function') throw new Error('no such call');
      const r = await api.campLoad();
      if (!r || !r.state) throw new Error('the camp data is not ready');
      return reduce(r.state, eventId);
    },
  };
};
module.exports.reduce = reduce;
