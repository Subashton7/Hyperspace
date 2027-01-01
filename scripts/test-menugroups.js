// MENU GROUPS check, run by the RED PILL test driver (hidden, throwaway profile):
//   QUIET=1 node scripts/redpill-test/driver.js scripts/test-menugroups.js --profile <empty folder> --env MG_OUT=<folder>
const fs = require('fs'), path = require('path');
module.exports = async (h) => {
  const list = [], ok = (name, pass, detail) => list.push({ name, pass: !!pass, detail: pass ? undefined : String(detail) });
  const J = async (x) => JSON.parse(await h.js(`JSON.stringify(${x})`));
  const menu = () => J(`[...document.querySelectorAll('.side > .nav')].filter((b) => b.getBoundingClientRect().height > 0).map((b) => b.innerText.trim().replace(/\s+/g, ' '))`);
  const shot = async (n) => { if (process.env.MG_OUT && h.win) fs.writeFileSync(path.join(process.env.MG_OUT, n + '.png'), (await h.win.webContents.capturePage()).toPNG()); };
  await h.wait(7000);
  await h.js(`document.querySelectorAll('#rp, #hsw').forEach((e) => e.remove())`);
  const st = await J('hsMenuGroups.state()');
  const after = await menu();
  for (const g of st.groups) {
    await h.js(`document.querySelector('.side > .nav[data-view="${g.lead}"]').click()`); await h.wait(500);
    for (const p of g.pages) {
      await h.js(`document.querySelector('#mg-bar button[data-v="${p}"]').click()`); await h.wait(900);
      const r = await J(`(() => { const v = document.querySelector('.view.active'), b = document.querySelector('#mg-bar').getBoundingClientRect(), m = document.querySelector('main').getBoundingClientRect(), x = v.getBoundingClientRect(); return { view: HS.view, on: document.querySelector('#mg-bar .on')?.dataset.v, lit: document.querySelector('.side > .nav[data-view="${g.lead}"]').classList.contains('active'), strips: [...document.querySelectorAll('.grp-strip')].filter((s) => s.getBoundingClientRect().height).length, over: x.top < b.bottom - 1, below: x.bottom > m.bottom + 1 }; })()`);
      ok(`${g.name} > ${p}: opens, lit, one bar, fits`, r.view === p && r.on === p && r.lit && !r.strips && !r.over && !r.below, JSON.stringify(r));
      await shot(`${g.lead}-${p}`);
    }
  }
  await h.js(`showView('todo')`); await h.wait(300);
  ok('a page outside every group has no bar', await h.js(`document.querySelector('#mg-bar').hidden && !document.body.classList.contains('mg-on')`));
  await h.js(`showView('markets')`); await h.wait(300);
  ok('showView(markets) still opens MARKETS itself', await h.js(`HS.view === 'markets'`), await h.js('HS.view'));
  await h.js(`document.querySelector('.nav[data-view="budget"]').classList.add('hidden')`); await h.wait(300);
  ok('BUDGET hidden: MARKETS gets the button back', (await menu()).some((x) => /^MARKETS/.test(x)), (await menu()).join());
  await h.js(`document.querySelector('.nav[data-view="budget"]').classList.remove('hidden')`); await h.wait(300);
  ok('BUDGET back: grouped again', (await menu()).join() === after.join(), (await menu()).join());
  await h.js(`showView('nexus'); document.querySelector('#mg-bar button[data-v="hacking"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 100 }))`); await h.wait(200);
  ok('right-click offers its own button', /Give HACKING its own menu button/.test(await h.js('document.body.innerText')));
  await h.js(`[...document.querySelectorAll('button, [role=menuitem], div')].filter((e) => e.textContent === 'Give HACKING its own menu button').pop().click()`); await h.wait(300);
  ok('HACKING has its own button', (await menu()).includes('HACKING'), (await menu()).join());
  await h.js(`hsMenuGroups.items('hacking')[0].run()`); await h.wait(300);
  ok('HACKING goes back', !(await menu()).includes('HACKING'));
  ok('WATCH is its own button, right under OPERATIONS', await h.js("(() => { const b = [...document.querySelectorAll('.side > .nav')].filter((x) => x.getBoundingClientRect().height > 0); const i = b.findIndex((x) => x.dataset.view === 'nexus'); return b[i + 1]?.dataset.view === 'watch'; })()"), (await menu()).join());
  // JACK IN lives with GAMING (2026-12-07): same group as GAMING, no longer under MUSIC, still its own public page
  { const gs = (await J('hsMenuGroups.state()')).groups, g = gs.find((x) => x.pages.includes('jackin')), mus = gs.find((x) => x.pages.includes('crate'));
    ok('JACK IN is grouped with GAMING', g && g.pages.join() === 'gamehub,jackin' && g.lead === 'gamehub', JSON.stringify(gs));
    ok('MUSIC no longer holds JACK IN', mus && !mus.pages.includes('jackin') && mus.pages.includes('guitar'), JSON.stringify(mus)); }
  await h.js(`document.querySelector('.nav[data-view="jackin"]').click()`); await h.wait(500);
  ok('FIND/clicking the JACK IN button itself still opens JACK IN and lights the GAMING bar', await h.js(`HS.view === 'jackin' && document.querySelector('#mg-bar .on')?.dataset.v === 'jackin' && document.querySelector('.side > .nav[data-view="gamehub"]').classList.contains('active')`), await h.js('HS.view'));
  await h.js(`document.querySelector('.nav[data-view="gamehub"]').classList.add('hidden')`); await h.wait(300);
  ok('GAMING hidden: JACK IN gets the button', (await menu()).some((x) => /^JACK IN/.test(x)) && !(await menu()).some((x) => /^GAMING/.test(x)), (await menu()).join());
  await h.js(`showView('jackin')`); await h.wait(300);
  ok('GAMING hidden: JACK IN opens with no bar', await h.js(`HS.view === 'jackin' && document.querySelector('#mg-bar').hidden`));
  await h.js(`document.querySelector('.nav[data-view="gamehub"]').classList.remove('hidden'); document.querySelector('.nav[data-view="jackin"]').classList.add('hidden')`); await h.wait(300);
  ok('JACK IN hidden: GAMING is a plain button, no bar', (await menu()).some((x) => /^GAMING/.test(x)) && !(await menu()).some((x) => /^JACK IN/.test(x)) && (await h.js(`showView('gamehub'), document.querySelector('#mg-bar').hidden`)), (await menu()).join());
  await h.js(`document.querySelector('.nav[data-view="jackin"]').classList.remove('hidden')`); await h.wait(300);
  await h.js(`showView('gamehub'); document.querySelector('#mg-bar button[data-v="jackin"]').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 200, clientY: 100 }))`); await h.wait(200);
  await h.js(`[...document.querySelectorAll('button, [role=menuitem], div')].filter((e) => /^Give JACK IN its own menu button$/.test(e.textContent)).pop().click()`); await h.wait(300);
  ok('saved "own button" setting for JACK IN still works', (await menu()).some((x) => /^JACK IN/.test(x)) && (await J('hsMenuGroups.state()')).solo.includes('jackin'), (await menu()).join());
  await h.js(`hsMenuGroups.items('jackin')[0].run()`); await h.wait(300);
  ok('JACK IN goes back under GAMING', !(await menu()).some((x) => /^JACK IN/.test(x)) && !(await J('hsMenuGroups.state()')).solo.includes('jackin'), (await menu()).join());
  await h.js(`hsMenuGroups.off(true)`); await h.wait(300);
  const before = await menu();
  ok('groups off: every button is back', before.length > after.length && before.includes('GUITAR') && before.includes('BUDGET'), before.join());
  await shot('menu-off');
  await h.js(`hsMenuGroups.off(false); showView('nexus')`); await h.wait(400); await shot('menu-on');
  return { checks: list, before, after, groups: st.groups };
};
