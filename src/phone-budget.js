// The phone's two BUDGET calls. The budget itself is an optional add-on (personal/budget or modules/budget): with it,
// its budgetPhone / budgetPhoneOp answer; without it the phone is told there is none and shows no BUDGET tab.
// budgetPhoneOp only accepts the short list in the add-on's phoneOp() (spending, paid ticks, putting a wish on a month).
module.exports = function phoneBudget({ api }) {
  const need = (name) => { if (!Object.hasOwn(api, name)) throw new Error('no budget on this laptop'); return api[name]; };
  return {
    phoneBudget: () => need('budgetPhone')(),
    phoneBudgetOp: (op) => need('budgetPhoneOp')(op),
  };
};
