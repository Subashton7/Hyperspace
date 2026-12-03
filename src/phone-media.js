// A pause from the phone that stays paused. Some players (Hulu) start again by themselves a few seconds after
// Windows pauses them, so for a short while after a phone PAUSE the laptop looks again and pauses it again.
// Any other tap on the phone's media buttons ends the watch at once. It gives up after `max` tries, so pressing
// play on the laptop yourself still wins.
module.exports = function createPhoneMedia(call, { every = 1200, watch = 20000, max = 3, wait = (ms) => new Promise((r) => setTimeout(r, ms)), now = Date.now } = {}) {
  let gen = 0;
  async function hold(mine, app) {
    const until = now() + watch;
    let tries = 0;
    while (now() < until && tries < max) {
      await wait(every);
      if (mine !== gen) return;
      const m = await call('media.get');
      if (mine !== gen) return;
      if (m && m.available && m.app === app && m.status === 'playing') { tries++; await call('media.cmd', { action: 'toggle' }); }
    }
  }
  return async function command(args) {
    const mine = ++gen;
    if (!args || args.action !== 'toggle') return call('media.cmd', args || {});
    const before = await call('media.get').catch(() => null);
    const after = await call('media.cmd', args);
    if (before && before.available && before.status === 'playing') hold(mine, before.app).catch(() => {});
    return after;
  };
};
