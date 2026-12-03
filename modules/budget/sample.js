// Made-up sample data for demo.html and the web demo. Nobody's real numbers.
(function (root) {
  'use strict';
  root.hsBudgetSample = function (today) {
    const B = root.hsBudgetCore;
    const y = Number(today.slice(0, 4)), m = today.slice(0, 7), next = B.addMonths(m, 1), later = B.addMonths(m, 2);
    const first = `${y}-01`;
    let d = B.empty();
    const op = (o) => { d = B.apply(d, o); };
    const cat = (id, name, cap, parent, per) => op({ op: 'cat.add', id, name, cap, year: y, parent, per });
    const item = (id, c, name, price, o = {}) => op({ op: 'item.add', item: { id, cat: c, name, price, kind: 'once', year: y, side: 'want', ...o } });
    op({ op: 'name.set', name: 'SAMPLE BUDGET' });
    op({ op: 'total.set', year: y, total: 24000 });
    op({ op: 'permonth.set', amount: 2400 });
    cat('home', 'Home', 16000); cat('studio', 'Studio', 3500); cat('desk', 'Desk', 900, 'studio'); cat('trip', 'Trips', 1800);
    cat('misc', 'Miscellaneous', 350, null, 'month');
    op({ op: 'misc.set', id: 'misc' });
    item('rent', 'home', 'Rent', 950, { kind: 'monthly', start: first, side: 'budget', due: 1 });
    item('power', 'home', 'Power and internet', 140, { kind: 'monthly', start: first, side: 'budget', due: 12 });
    item('dog', 'home', 'Dog food', 55, { kind: 'monthly', start: first, side: 'budget', due: 28 });
    item('rug', 'home', 'Custom rug', 420, { tags: { when: 'payday' } });
    item('lamp', 'home', 'Floor lamp', 90);
    item('mon', 'studio', 'Studio monitors', 600, { month: next });
    item('midi', 'studio', 'MIDI controller', 250, { month: m });
    item('mic', 'studio', 'Microphone', 180, { tags: { after: `${later}-01` } });
    item('arm', 'desk', 'Monitor arm', 70, { month: m });
    item('chair', 'desk', 'Desk chair', 320, { month: later, tags: { by: `${later}-20` } });
    item('flight', 'trip', 'Flights', 640, { month: later, side: 'budget' });
    item('tent', 'trip', 'New tent', 210, { year: null, tags: { when: 'season' } });
    for (let mm = first; mm < m; mm = B.addMonths(mm, 1)) {
      for (const id of ['rent', 'power', 'dog']) op({ op: 'occ', id, month: mm, paid: { date: `${mm}-02` } });
      op({ op: 'spend.add', spend: { id: `a${mm}`, date: `${mm}-09`, amount: 80 + (Number(mm.slice(5)) % 4) * 22, kind: 'Groceries', cat: 'misc' } });
      op({ op: 'spend.add', spend: { id: `b${mm}`, date: `${mm}-18`, amount: 35 + (Number(mm.slice(5)) % 3) * 14, kind: 'Food out', cat: 'misc' } });
    }
    op({ op: 'occ', id: 'rent', month: m, paid: { date: `${m}-01` } });
    const kinds = [['Coffee', 'Coffee shop', 6.5], ['Gas', 'Car', 41], ['Food out', 'Lunch', 14.25], ['Games', 'Game', 29.99], ['Parts', 'Electronics', 18]];
    kinds.forEach(([kind, sub, amount], i) => {
      const date = B.addDays(today, -i);
      if (date.slice(0, 7) === m) op({ op: 'spend.add', spend: { id: `n${i}`, date, amount, kind, sub, cat: 'misc' } });
    });
    // WISH LIST areas: money for one part of life over time
    op({ op: 'area.add', id: 'astudio', name: 'Studio build', plan: 2500, note: 'Room treatment and a second pair of monitors' });
    op({ op: 'area.add', id: 'acar', name: 'Car', plan: 1800 });
    op({ op: 'area.add', id: 'atrip', name: 'Summer trip' });
    for (const id of ['mon', 'midi', 'mic']) op({ op: 'item.set', id, patch: { area: 'astudio' } });
    for (const id of ['flight', 'tent']) op({ op: 'item.set', id, patch: { area: 'atrip' } });
    item('panels', null, 'Acoustic panels', 300, { year: null, area: 'astudio' });
    item('tyres', null, 'New tyres', 640, { year: null, area: 'acar' });
    op({ op: 'buy', id: 'panels', date: B.addDays(today, -20), price: 285 });
    op({ op: 'spend.add', spend: { id: 'cab', date: B.addDays(today, -1), amount: 38, kind: 'Music gear', sub: 'Cables', note: 'XLR cables', cat: 'studio', area: 'astudio' } });
    op({ op: 'spend.add', spend: { id: 'oil', date: B.addDays(today, -3), amount: 89, kind: 'Parts', sub: 'Car', note: 'Oil change', cat: 'misc', area: 'acar' } });
    return d;
  };
})(typeof window !== 'undefined' ? window : globalThis);
