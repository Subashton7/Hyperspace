// Phone bridges for optional add-ons whose code is not in the public export (personal/*): the phone page asks by name, and this
// answers only if the add-on is on this laptop. Without it: "no such call" and the phone shows no tab for it.
// Each is read only. What each one hands the phone is trimmed inside the add-on (see docs/phone-new-calls.md).
module.exports = function phoneExtra({ api }) {
  // arguments: at most 2, each a plain string (64 characters at most), finite number or boolean. Nothing else gets through.
  const plain = (a) => a.length <= 2 && a.every((x) => (typeof x === 'string' && x.length <= 64) || (typeof x === 'number' && Number.isFinite(x)) || typeof x === 'boolean');
  const bridge = (own, theirs) => async (...a) => {
    if (!plain(a)) throw new Error(`${own}: bad arguments`);
    if (!Object.hasOwn(api, theirs) || typeof api[theirs] !== 'function') throw new Error(`no such call: ${own}`);
    return api[theirs](...a);
  };
  return {
    phoneMaps: bridge('phoneMaps', 'phoneMaps'), // personal/chipmap: audio / network / startup maps, read only
    phoneGig: bridge('phoneGig', 'gigradarPhone'), // personal/gigradar: today + pipeline, read only
  };
};
