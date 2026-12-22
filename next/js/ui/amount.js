// Transaction amounts (Samuel, Dec 22): a charge is red, and the bigger the charge the darker the red; money in is green.
// The steps are the Spending map's ($10, $20, $40, $80), so a purchase reads the same in a list and on the map.
// Colours: --amount-charge-1…5 in css/tokens.css. The minus sign stays, so colour is never the only cue.
import { h, money } from '../util.js';

const STEPS = [1000, 2000, 4000, 8000];   // cents
export function amountClass(cents) {
  const v = Number(cents);
  if (!v) return 'amt';
  return v > 0 ? 'amt pos' : `amt charge-${1 + STEPS.filter(s => -v >= s).length}`;
}
export const amount = cents => (cents == null || cents === '' ? '' : h('span', { class: amountClass(cents) }, money(cents)));
