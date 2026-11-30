import {groceryGroups, groceryList, ingredients, mealParts, nutrientNames, nutrients, nutritionTotals, recipes, dinnerOptions} from './nutrition.mjs';
import {addDays, meals, monday, timeLabels} from './routine.mjs';
import {standaloneCreatine, supplements, supplementValues} from './supplements.mjs';

export const esc = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'})[char]);
const rounded = value => Math.round(value * 10) / 10;
const units = key => key === 'kcal' ? ' kcal' : ' g';
const ranges = {kcal:'2,500–2,700 kcal', protein:'190–220 g', carbs:'250–300 g', fat:'70–90 g', fiber:'30–38 g'};
const format = (n, info) => info.complete ? rounded(info.known) + units(n)
  : info.known ? `${rounded(info.known)}${units(n)} + unknown` : 'Incomplete';

function field(label, control) {
  return `<label class="field"><span>${label}</span>${control}</label>`;
}
function choices(label, attrs, options, selected) {
  return field(label, `<select ${attrs}>${options.map(([value,text]) =>
    `<option value="${esc(value)}" ${String(value) === String(selected) ? 'selected' : ''}>${esc(text)}</option>`).join('')}</select>`);
}

export function mealDetails(id, state, smoothie, editable) {
  const meal = state.snapshot;
  if (!meal) return '<p>No meal recorded for this date.</p>';
  const def = recipes[meal.recipe];
  const num = (key, quantity) => `<input type="number" min="0" max="9999" step="any" data-amount="${key}" data-meal="${id}" value="${esc(quantity)}">`;
  const choose = (title, key, choicesList) => choices(title, `data-option="${key}" data-meal="${id}"`, choicesList,
    state.options?.[key] ?? choicesList[0][0]);
  const yesNo = [['no','No'], ['yes','Yes']];
  let controls = '';
  if (editable && id === 'dinner') controls += choices('Dinner recipe', 'data-recipe="dinner"',
    dinnerOptions.map(key => [key, recipes[key].name]), meal.recipe);
  if (editable && id === 'breakfast') {
    controls += choose('Eggs', 'eggs', [['whole','Five whole eggs'],['whites','Three eggs and egg whites']]);
    controls += choose('Topping', 'salsa', [['chunky','Chunky salsa'],['queso','Salsa con queso']]);
    controls += choose('Add guacamole', 'guac', yesNo);
  }
  if (editable && id === 'smoothie') {
    controls += choose('Liquid', 'liquid', [['water','Water and ice'],['milk','Low-fat milk']]);
    controls += choose('Banana', 'banana', [['smoothie','In smoothie'],['snack','Move to snack']]);
  }
  if (editable && id === 'snack') {
    controls += choose('Snack', 'snack', [['apple','Apple'],['banana','Banana'],['both','Apple and banana'],['yogurt','Oikos yogurt'],['none','Custom only']]);
    if (smoothie.options?.banana === 'snack') controls += '<p><small>Banana moved here from the smoothie.</small></p>';
  }
  if (editable && meal.recipe === 'bravo') {
    controls += choose('Side', 'side', [['rice','Rice'],['potato','Potatoes'],['corn','Corn tortillas'],['none','No starch']]);
    controls += choose('Add guacamole', 'guac', yesNo);
  }
  const amounts = editable ? mealParts(id, meal.recipe, state, smoothie).map(([key, quantity]) => {
    const ingredient = ingredients[key];
    if (id === 'dessert' && (key === 'yogurt' || key === 'chips')) {
      const values = key === 'yogurt' ? [1,2] : [7,14,21,28];
      return choices(esc(ingredient.name), `data-amount="${key}" data-meal="${id}"`,
        values.map(value => [value, `${value} ${ingredient.unit}`]), quantity);
    }
    return field(`${key === 'whey' ? 'Planned whey' : esc(ingredient.name)} (${esc(ingredient.unit)})`, num(key, quantity));
  }).join('') : meal.rows.map(row => `<p>${esc(row.name)} · ${rounded(row.amount)} ${esc(row.unit)}</p>`).join('');
  const custom = editable && (id === 'snack' || meal.recipe === 'flexible') ? `
    <details id="custom-${id}"><summary>${id === 'snack' ? 'Additional or custom snack' : 'Custom meal details'}</summary>
      <label>Description<input type="text" maxlength="160" data-custom="description" data-meal="${id}" value="${esc(state.custom?.description)}"></label>
      <p><small>Optional estimates for the full custom portion.</small></p>
      ${nutrients.map(n => field(nutrientNames[n] + units(n), `<input type="number" min="0" max="9999" step="any"
        data-custom="${n}" data-meal="${id}" value="${esc(state.custom?.values?.[n])}">`)).join('')}
    </details>` : meal.custom ? `<p>${esc(meal.custom)}</p>` : '';
  const ref = def?.reference;
  const actual = meal.totals;
  const difference = ref && (Math.abs(actual.kcal.known - ref[0]) >= 50
    || (ref.length > 1 && (actual.protein.known < ref[1] - 5 || actual.protein.known > ref[2] + 5))
    || (ref[3] && Math.abs(actual.fiber.known - ref[3]) >= 3));
  const reference = difference ? `<p><small>Recipe reference: ${ref[0]} kcal${ref[1] ?
    `, ${ref[1] === ref[2] ? ref[1] : ref[1] + '–' + ref[2]} g protein` : ''}${ref[3] ?
    `, ${ref[3]} g fiber` : ''}. Current portions and ingredient values are shown above.</small></p>` : '';
  const fraction = meal.fraction;
  const typical = [0,25,50,75,100];
  const portion = choices('Consumed', `data-fraction="${id}"`, [
    ...typical.map(value => [value, value ? value + '%' : 'None']), ['custom','Custom %'],
  ], typical.includes(fraction) ? fraction : 'custom');
  return `${controls}
    ${meal.recipe !== 'flexible' ? `<details id="ingredients-${id}"><summary>Ingredients and portions</summary>${amounts}
      ${meal.rows.filter(row => ingredients[row.key]?.detail).map(row => `<p><small>${esc(ingredients[row.key].detail)}</small></p>`).join('')}</details>` : ''}
    <ol>${meal.steps.map(step => `<li>${esc(step)}</li>`).join('')}</ol>
    ${custom}
    <p><small>Full portion · ${nutrients.map(n => `${nutrientNames[n]} ${format(n, actual[n])}`).join(' · ')}</small></p>
    ${reference}
    ${portion}
    ${field('Custom consumed %', `<input type="number" min="0" max="100" step="any" id="custom-fraction-${id}" data-custom-fraction="${id}" value="${fraction}">`)}`;
}

export function nutritionSummary(day) {
  const snapshots = meals.map(id => day.meals?.[id]?.snapshot).filter(Boolean);
  if (!snapshots.length) return '';
  const plannedExtras = day.supplementPlannedValues ?? Object.entries(day.supplementPlan ?? {}).filter(([key]) => key !== 'whey')
    .map(([key, amount]) => supplementValues(key,amount));
  const consumedExtras = Object.values(day.supplements ?? {}).filter(row => row.done).map(row => row.values);
  const planned = nutritionTotals(snapshots, false, plannedExtras);
  const explicitWhey = Boolean(day.meals?.smoothie?.explicitWhey || day.supplements?.whey);
  const consumed = nutritionTotals(snapshots, true, consumedExtras, explicitWhey);
  const remaining = meals.filter(id => day.meals?.[id]?.snapshot && !day.tasks[id]?.done);
  return `<article><details id="nutrition-summary">
    <summary><div><strong>Daily nutrition</strong><small>${format('kcal',consumed.kcal)} consumed · ${format('kcal',planned.kcal)} planned</small></div></summary>
    <table><thead><tr><th scope="col">Nutrient</th><th scope="col">Planned</th><th scope="col">Consumed</th></tr></thead>
    <tbody>${nutrients.map(n => `<tr><th scope="row">${nutrientNames[n]}</th><td>${format(n,planned[n])}</td><td>${format(n,consumed[n])}</td></tr>`).join('')}</tbody></table>
    <p><small>Flexible daily references · ${nutrients.map(n => ranges[n]).join(' · ')} · About 3 L water, adjusted for activity. Increase fiber gradually. Eat regular meals and adjust to appetite.</small></p>
    ${day.supplements?.pre?.done ? `<p><small>Caffeine recorded from pre-workout: ${day.supplements.pre.caffeineMg} mg.</small></p>` : ''}
    <p>${remaining.length ? 'Remaining meals · ' + remaining.map(id => timeLabels[id]).join(', ') : 'Meals recorded for the day.'}</p>
  </details></article>`;
}

export function groceryData(today, db, planFor) {
  const start = monday(today);
  const list = groceryList(start, db.days, db.ingredients, db.supplementSettings?.whey !== false);
  const supplies = {};
  for (let i = 0; i < 7; i++) {
    const date = addDays(start, i);
    for (const [key, value] of Object.entries(planFor(date))) {
      if (key === 'whey') continue;
      const amount = key === 'creatine' ? standaloneCreatine(db.days[date]?.supplements?.pre?.amount) : value;
      supplies[key] = (supplies[key] ?? 0) + amount;
    }
  }
  return {start, ...list, supplies};
}

export function grocerySection(today, db, planFor) {
  const list = groceryData(today, db,planFor);
  const checks = db.grocery?.week === list.start ? db.grocery.checked : {};
  return `<article><details id="grocery"><summary>Weekly grocery checklist</summary>
    <p><small>Week of ${list.start}. Meat, rice, beans and potatoes are listed as cooked amounts where marked. Use package yields when shopping by raw weight.</small></p>
    ${groceryGroups.map(group => `<h3>${group}</h3>${list.rows.filter(row => row.group === group).map(row =>
      `<label class="grocery-item"><input type="checkbox" data-grocery="${row.key}" ${checks[row.key] ? 'checked' : ''}>
        <span>${esc(row.name)} · ${rounded(row.amount)} ${esc(row.unit)}</span></label>`).join('')}`).join('')}
    ${list.custom.length ? `<h3>Custom meals</h3><ul>${list.custom.map(item => `<li>${esc(item)}</li>`).join('')}</ul>` : ''}
    ${Object.keys(list.supplies).length ? `<h3>Supplement replenishment</h3>${Object.entries(list.supplies).map(([key, amount]) =>
      `<label class="grocery-item"><input type="checkbox" data-grocery="supplement-${key}" ${checks['supplement-'+key] ? 'checked' : ''}>
        <span>${esc(supplements[key].name)} · ${rounded(amount)} ${supplements[key].unit}</span></label>`).join('')}` : ''}
    <div class="actions"><button data-action="copy-groceries">Copy list</button><button data-action="reset-groceries">Reset checklist</button></div>
    <p role="status" id="grocery-status"></p>
  </details></article>`;
}

export function groceryText(today, db, planFor) {
  const list = groceryData(today, db,planFor);
  const groups = groceryGroups.map(group => [group, ...list.rows.filter(row => row.group === group).map(row =>
    `- ${row.name} · ${rounded(row.amount)} ${row.unit}`)].join('\n'));
  const supplies = Object.entries(list.supplies).map(([key, amount]) => `- ${supplements[key].name} · ${rounded(amount)} ${supplements[key].unit}`);
  return [`FORM grocery list · Week of ${list.start}`, 'Cooked amounts are marked. Use package yields for raw purchases.',
    ...groups, ...(list.custom.length ? [['Custom meals', ...list.custom].join('\n')] : []),
    ...(supplies.length ? [['Supplement replenishment', ...supplies].join('\n')] : [])].join('\n\n');
}

export function ingredientSettings(overrides, selected) {
  const item = ingredients[selected];
  return `<article><details id="ingredient-settings"><summary>Ingredient nutrition</summary>
    <p><small>Values are per ${item.basis} ${item.unit}. Product label values and generic food estimates are identified below. Corrections apply to unconsumed current and future meals.</small></p>
    ${choices('Ingredient', 'data-ingredient-select', Object.entries(ingredients).map(([key, value]) => [key,value.name]), selected)}
    ${item.detail ? `<p><small>${esc(item.detail)}</small></p>` : ''}
    ${nutrients.map(n => {
      const origin = Object.hasOwn(item.confirmed,n) ? 'Package label' : item.values[n] === null ? 'Unavailable' : 'Generic estimate';
      return `${field(nutrientNames[n] + units(n), `<input type="number" step="any" min="0" max="9999" data-nutrient="${n}"
        value="${esc(overrides[selected]?.[n])}" placeholder="${esc(item.values[n] ?? 'Unknown')}">`)}<small>${origin}${overrides[selected]?.[n] !== undefined ? ' · Custom value saved' : ''}</small>`;
    }).join('')}
  </details></article>`;
}
