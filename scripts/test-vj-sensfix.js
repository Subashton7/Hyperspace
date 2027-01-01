// VISUALS: a saved SENSITIVITY pinned at the slider's bottom (0.2) is put back to 1 once, a deliberate 0.7 is kept, and the stamp stops a second reset.
//   (profile folder must hold a config.json with vj.sensitivity = 0.2 and no sensFix: see the driver call in the commit message)
module.exports = async (h) => {
  const list = [], ok = (name, pass, detail) => list.push({ name, pass: !!pass, detail: pass ? undefined : String(detail) });
  await h.wait(7000);
  const cfg = JSON.parse(await h.js(`hs.call('config').then((c) => JSON.stringify(c.vj || {}))`));
  const want = Number(process.env.VJ_EXPECT_SENS);
  ok('sensitivity after load is ' + want, cfg.sensitivity === want, JSON.stringify({ sens: cfg.sensitivity, sensFix: cfg.sensFix }));
  ok('stamp saved', cfg.sensFix === 1, JSON.stringify(cfg));
  return { checks: list, cfg };
};
