import {esc} from './meal-view.mjs';
import {isDate, monday} from './routine.mjs';

export const defaultHydrationTarget = 3000;
const drinks = {water:'Plain water', suerox:'Suerox', electrolyte:'Other electrolyte drink', coke:'Coke Zero'};

export function hydrationAmount(value) {
  const ml = Number(value);
  return Number.isSafeInteger(ml) && ml > 0 ? ml : null;
}

export function hydrationEntry(type, amount) {
  const ml = hydrationAmount(amount);
  return Object.hasOwn(drinks,type) && ml !== null ? {type,ml} : null;
}

export function hydrationTotals(entries = []) {
  let water = 0, electrolytes = 0, coke = 0;
  for (const {type,ml} of entries) {
    if (type === 'water') water += ml;
    else if (type === 'coke') coke += ml;
    else if (type === 'suerox' || type === 'electrolyte') electrolytes += ml;
  }
  return {water,electrolytes,coke,nonSoda:water + electrolytes,total:water + electrolytes + coke};
}

export function hydrationHistoryData(days, today) {
  const daily = [], weekly = new Map([[monday(today),[]]]);
  for (const [date, day] of Object.entries(days)) {
    if (!isDate(date) || date > today || !day.hydration?.length) continue;
    daily.push([date,hydrationTotals(day.hydration)]);
    const start = monday(date);
    if (!weekly.has(start)) weekly.set(start,[]);
    for (const entry of day.hydration) weekly.get(start).push(entry);
  }
  const newestFirst = ([a],[b]) => b.localeCompare(a);
  return {daily:daily.sort(newestFirst), weekly:[...weekly].sort(newestFirst).map(([date, entries]) => [date,hydrationTotals(entries)])};
}

const formatAmount = new Intl.NumberFormat();
const volume = ml => `${formatAmount.format(ml)} ml`;
const dateFormat = new Intl.DateTimeFormat(undefined,{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});
const displayDate = date => dateFormat.format(new Date(date + 'T00:00:00Z'));

export function hydrationProgress(totals, target) {
  return `${formatAmount.format(totals.nonSoda)} of ${volume(target)} non-soda`;
}

function drinkSummary({water,electrolytes,coke,total}) {
  return `Plain water ${volume(water)} · Electrolytes ${volume(electrolytes)} · Coke Zero ${volume(coke)} · Total ${volume(total)}`;
}

function entryForm(index, entry) {
  return `<form data-hydration-form="${index}">
    <label class="field"><span>Drink</span><select name="type">
      ${Object.entries(drinks).map(([key,label]) => `<option value="${key}" ${entry?.type === key ? 'selected' : ''}>${label}</option>`).join('')}
    </select></label>
    <label class="field"><span>Amount (ml)</span><input name="amount" type="number" required min="1" step="1" inputmode="numeric" value="${esc(entry?.ml)}"></label>
    <div class="actions"><button type="submit">${entry ? 'Save edit' : 'Log drink'}</button>
      ${entry ? `<button type="button" data-hydration-remove="${index}">Remove entry</button>` : ''}</div>
  </form>`;
}

export function hydrationTracker(entries = [], target, totals) {
  const quick = (type, ml, label) => `<button type="button" data-hydration-type="${type}" data-hydration-ml="${ml}"
    aria-label="Log ${volume(ml)} ${drinks[type].toLowerCase()}">${label}</button>`;
  return `<section aria-label="Hydration tracker">
    <p>${drinkSummary(totals)}</p>
    <progress aria-label="Non-soda hydration" max="${target}" value="${Math.min(totals.nonSoda,target)}"></progress>
    <div class="actions" role="group" aria-label="Quick water logging">
      ${[250,500,750,1000].map(ml => quick('water',ml,volume(ml))).join('')}
    </div>
    <div class="actions">${quick('suerox',630,'Suerox · 630 ml')}
      ${entries.length ? `<button type="button" data-hydration-remove="${entries.length - 1}">Undo last entry</button>` : ''}</div>
    <details id="hydration-custom"><summary>Custom drink or amount</summary>${entryForm('new')}</details>
    ${entries.map((entry,index) => `<details id="hydration-entry-${index}"><summary>${esc(drinks[entry.type])} · ${volume(entry.ml)}</summary>
      ${entryForm(index,entry)}</details>`).reverse().join('')}
  </section>`;
}

export function hydrationSettings(target) {
  return `<article><details id="hydration-settings"><summary>Hydration</summary>
    <label class="field"><span>Daily non-soda target (ml)</span><input type="number" min="1" step="1" inputmode="numeric" data-hydration-target value="${target}"></label>
  </details></article>`;
}

export function hydrationHistory(days, today) {
  const {daily,weekly} = hydrationHistoryData(days,today);
  const rows = (periods,prefix = '') => `<ul>${periods.map(([date,totals]) =>
    `<li><strong>${prefix}${displayDate(date)}</strong><br><small>${drinkSummary(totals)}</small></li>`).join('')}</ul>`;
  return `<article><details id="hydration-history"><summary><div><strong>Hydration</strong>
    <small>Today · ${volume(hydrationTotals(days[today]?.hydration).total)} total</small></div></summary>
    <h3>Daily intake</h3>${daily.length ? rows(daily) : '<p>No drinks logged.</p>'}
    <h3>Weekly intake</h3>${rows(weekly,'Week of ')}
  </details></article>`;
}
