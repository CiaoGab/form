import { addDays, meals, weekday } from './routine.mjs';

export const nutrients = ['kcal', 'protein', 'carbs', 'fat', 'fiber'];
export const nutrientNames = {kcal: 'Calories', protein: 'Protein', carbs: 'Carbohydrates', fat: 'Fat', fiber: 'Fiber'};
export const groceryGroups = ['Protein and dairy', 'Carbohydrates and fruit', 'Vegetables', 'Sauces and extras'];
export const ingredientVersion = 1;
const [protein, carbs, vegetables, extras] = groceryGroups;

// Generic food composition estimates at the listed basis. Overrides apply per nutrient.
function food(name, basis, unit, group, estimated, confirmed = {}, detail = '') {
  return {name, basis, unit, group, values: Object.fromEntries(nutrients.map((key, i) =>
    [key, confirmed[key] ?? estimated[i] ?? null])), confirmed, detail};
}

export const ingredients = {
  egg: food('Endy extra-large whole egg', 1, 'egg', protein, [72, 6, 0.4, 5, 0], {kcal:70, protein:8, fat:4.5}),
  whites: food('Egg whites', 100, 'g', protein, [52, 10.9, 0.7, 0.2, 0]),
  ham: food('Turkey ham', 100, 'g', protein, [124, 19.6, 3.2, 3.8, 0]),
  mozzarella: food('Kraft part-skim mozzarella', 28, 'g', protein, [80, 7, 1, 5, 0], {kcal:90}),
  peppers: food('Bell peppers', 100, 'g', vegetables, [31, 1, 6, 0.3, 2.1]),
  salsa: food('Tostitos chunky salsa', 30, 'g', extras, [11, 0.5, 2.2, 0.1, 0.5]),
  bread: food('Bread', 1, 'slice', carbs, [80, 3, 15, 1, 1]),
  juice: food('Orange juice', 250, 'ml', carbs, [112, 1.7, 26, 0.5, 0.5]),
  oil: food('Cooking oil', 1, 'tsp', extras, [40, 0, 0, 4.5, 0]),
  queso: food('Tostitos salsa con queso', 30, 'g', extras, [40, 1, 3, 2.5, 0]),
  guacamole: food('Guacamole', 100, 'g', extras, [150, 2, 8, 13, 6]),
  whey: food('Optimum Nutrition Gold Standard Whey, Vanilla Ice Cream', 1, 'scoop', protein, [],
    {kcal:120, protein:24, carbs:4, fat:1.5}, 'Verified package label. One scoop weighs 31 g, and the default 2 scoops weigh 62 g.'),
  berries: food('Mixed berries', 100, 'g', carbs, [50, 0.8, 12, 0.4, 4]),
  banana: food('Banana', 1, 'medium', carbs, [105, 1.3, 27, 0.4, 3.1]),
  oats: food('Oats', 100, 'g', carbs, [379, 13.2, 67.7, 6.5, 10.1]),
  spinach: food('Spinach', 100, 'g', vegetables, [23, 2.9, 3.6, 0.4, 2.2]),
  creatine: food('Creatine monohydrate', 5, 'g', extras, [0, 0, 0, 0, 0]),
  milk: food('Low-fat milk', 250, 'ml', protein, [105, 8.5, 12.5, 2.5, 0]),
  apple: food('Apple', 1, 'medium', carbs, [95, 0.5, 25, 0.3, 4.4]),
  yogurt: food('Oikos vanilla bean blended Greek yogurt', 1, 'container', protein, [140, 14, 17, 2, 0], {protein:14}),
  chips: food('Hershey’s semi-sweet chocolate chips', 14, 'g', extras, [70, 0.6, 8.5, 4.4, 0.8], {}, 'Generic estimate by weight. Package lists 70 kcal per serving. Serving weight is unconfirmed.'),
  chicken: food('Chicken breast (cooked)', 100, 'g', protein, [165, 31, 0, 3.6, 0]),
  rice: food('White rice (cooked)', 100, 'g', carbs, [130, 2.7, 28.2, 0.3, 0.4]),
  blackBeans: food('Black beans (cooked)', 100, 'g', carbs, [132, 8.9, 23.7, 0.5, 8.7]),
  habichuelas: food('Habichuelas (cooked, generic red beans)', 100, 'g', carbs, [127, 8.7, 22.8, 0.5, 6.4]),
  beef: food('Lean ground beef (cooked)', 100, 'g', protein, [217, 26, 0, 12, 0]),
  corn: food('Small corn tortilla', 1, 'tortilla', carbs, [52, 1.4, 10.8, 0.7, 1.5]),
  flour: food('Medium flour tortilla', 1, 'tortilla', carbs, [140, 4, 24, 3.5, 1.5]),
  potato: food('Potato with skin (cooked)', 100, 'g', carbs, [93, 2.5, 21.2, 0.1, 2.2]),
  lettucePico: food('Lettuce and pico de gallo', 100, 'g', vegetables, [23, 1.2, 4.5, 0.3, 1.5]),
  peppersPico: food('Bell peppers and pico de gallo', 100, 'g', vegetables, [26, 1, 5, 0.3, 1.6]),
  cucumberSalad: food('Lettuce and cucumber salad', 100, 'g', vegetables, [15, 0.9, 3, 0.2, 1.1]),
  mixedSalad: food('Lettuce, cucumber and tomato', 100, 'g', vegetables, [17, 0.9, 3.5, 0.2, 1.2]),
  pico: food('Pico de gallo', 100, 'g', vegetables, [27, 1, 5.5, 0.3, 1.4]),
  veg: food('Mixed vegetables', 100, 'g', vegetables, [55, 2.5, 11, 0.5, 3.5]),
  sausage: food('Bravo sausage (cooked)', 100, 'g', protein, [], {}, 'Product label unavailable. Values remain incomplete until supplied.'),
  coke: food('Coke Zero', 1, 'serving', extras, [], {kcal:0}),
};

function recipe(name, parts, steps, reference = null) {
  return {name, parts, steps, reference, version: 1};
}
export const recipes = {
  scramble: recipe('Cheesy egg and turkey ham scramble', [
    ['egg',5], ['ham',100], ['mozzarella',28], ['peppers',75], ['salsa',30], ['bread',1], ['juice',250], ['oil',1],
  ], ['Chop bell peppers and turkey ham. Sauté lightly in the measured oil.', 'Beat and scramble the eggs. Add the mozzarella near the end.', 'Top with the selected salsa. Serve with toast and orange juice.'], [820, 65, 70]),
  shake: recipe('Protein smoothie and creatine', [
    ['whey',2], ['berries',150], ['banana',1], ['oats',60], ['spinach',30],
  ], ['Blend the oats first for a smoother texture.', 'Add the remaining ingredients and water or the selected milk. Add ice as needed and blend until smooth. Use the creatine amount shown in the supplement section.'], [652, 55, 65]),
  fruit: recipe('Afternoon snack', [['apple',1]], ['Prepare the selected fruit or yogurt and record any additional snack.'], [95]),
  burrito: recipe('Chicken burrito bowl', [
    ['chicken',200], ['rice',200], ['blackBeans',100], ['guacamole',60], ['mozzarella',28], ['lettucePico',150], ['queso',30], ['oil',1],
  ], ['Heat the chicken, rice and beans. Use the measured oil to warm or brown the chicken.', 'Layer in a bowl. Top with mozzarella, lettuce, pico, guacamole and queso.'], [988, 83, 83, 15]),
  tacos: recipe('Ground beef tacos', [
    ['beef',200], ['corn',4], ['blackBeans',100], ['guacamole',60], ['mozzarella',28], ['lettucePico',150], ['salsa',30], ['oil',1],
  ], ['Warm the cooked beef with the measured oil. Warm the tortillas and beans.', 'Fill tortillas with beef, cheese and toppings. Serve beans on the side or in the tacos.'], [1023, 69, 69, 18]),
  potatoes: recipe('Loaded chicken potatoes', [
    ['chicken',200], ['potato',350], ['mozzarella',28], ['queso',30], ['guacamole',60], ['peppersPico',150], ['oil',1],
  ], ['Bake or microwave skin-on potatoes until tender. Warm the chicken and peppers in the measured oil.', 'Split the potatoes and add chicken, mozzarella and queso. Top with pico and guacamole.'], [911, 78, 78, 13]),
  quesadillas: recipe('Chicken quesadillas', [
    ['chicken',200], ['flour',2], ['mozzarella',56], ['guacamole',60], ['peppers',75], ['salsa',60], ['cucumberSalad',150], ['oil',1],
  ], ['Sauté peppers in the measured oil. Layer cooked chicken, peppers and cheese inside folded tortillas.', 'Toast both sides until the cheese melts. Serve with salsa, guacamole and salad.'], [1011, 88, 88, 10]),
  dominican: recipe('Dominican chicken plate', [
    ['chicken',200], ['rice',200], ['habichuelas',150], ['guacamole',60], ['mixedSalad',150], ['oil',1],
  ], ['Warm cooked chicken, rice and habichuelas. Use the measured oil to reheat the chicken or dress the salad.', 'Plate together with guacamole and the chopped vegetables.'], [951, 81, 81, 16]),
  bravo: recipe('Bravo sausage plate', [['sausage',150], ['rice',200], ['pico',75], ['veg',150]], [
    'Prepare the sausage according to its package and weigh the cooked serving.', 'Serve with your selected starch and sides. The starting sausage portion is editable.',
  ]),
  flexible: recipe('Flexible meal', [], ['Describe the meal and optionally add estimates for the full portion.']),
  yogurtDessert: recipe('Yogurt with chocolate chips', [['yogurt',1], ['chips',14]], ['Measure the chocolate chips and stir them into the yogurt.'], [210, 15, 15]),
};
export const dinnerOptions = ['burrito','tacos','potatoes','quesadillas','dominican','bravo','flexible'];
const rotation = ['flexible','burrito','tacos','potatoes','quesadillas','dominican','bravo'];
export const defaultRecipe = (id, date) => id === 'dinner' ? rotation[weekday(date)] :
  {breakfast:'scramble', smoothie:'shake', snack:'fruit', dessert:'yogurtDessert'}[id];
export const recipeId = (id, date, state) => id === 'dinner' && dinnerOptions.includes(state.recipe) ?
  state.recipe : defaultRecipe(id, date);

export function mealParts(id, recipe, state, smoothie = {}) {
  let parts = recipes[recipe].parts.map(part => [...part]);
  const options = state.options ?? {};
  if (id === 'breakfast') {
    if (options.eggs === 'whites') parts.splice(0, 1, ['egg',3], ['whites',150]);
    if (options.salsa === 'queso') parts = parts.map(part => part[0] === 'salsa' ? ['queso',30] : part);
    if (options.guac === 'yes') parts.push(['guacamole',30]);
  }
  if (id === 'smoothie') {
    if (state.wheyEnabled === false) parts = parts.filter(([key]) => key !== 'whey');
    if (options.banana === 'snack') parts = parts.filter(([key]) => key !== 'banana');
    if (options.liquid === 'milk') parts.push(['milk',250]);
  }
  if (id === 'snack') {
    const snack = options.snack ?? 'apple';
    const moved = smoothie.options?.banana === 'snack';
    parts = [];
    if (snack === 'apple' || snack === 'both') parts.push(['apple',1]);
    if (!moved && (snack === 'banana' || snack === 'both')) parts.push(['banana',1]);
    if (moved) parts.push(['banana', smoothie.amounts?.banana ?? 1]);
    if (snack === 'yogurt') parts.push(['yogurt',1]);
  }
  if (recipe === 'bravo') {
    const side = options.side ?? 'rice';
    parts = parts.filter(([key]) => key !== 'rice');
    if (side !== 'none') parts.push([side, {rice:200, potato:350, corn:4}[side]]);
    if (options.guac === 'yes') parts.push(['guacamole',60]);
  }
  return parts.map(([key, amount]) => [key, state.amounts?.[key] ?? amount]);
}

export function ingredientValue(key, nutrient, overrides = {}) {
  const override = overrides[key]?.[nutrient];
  return Number.isFinite(override) ? override : ingredients[key].values[nutrient];
}

export function snapshotMeal(id, date, meal = {}, smoothie = {}, overrides = {}) {
  const recipe = recipeId(id, date, meal);
  const definition = recipes[recipe];
  const rows = mealParts(id, recipe, meal, smoothie).filter(([, amount]) => amount > 0).map(([key, amount]) => ({
    key, amount, name: ingredients[key].name, unit: ingredients[key].unit, group: ingredients[key].group,
    values: Object.fromEntries(nutrients.map(n => {
      const value = ingredientValue(key, n, overrides);
      return [n, value === null ? null : amount * value / ingredients[key].basis];
    })),
  }));
  const hasCustom = recipe === 'flexible' || (id === 'snack' && (meal.options?.snack === 'none' || Boolean(meal.custom?.description?.trim())));
  function total(items) {
    return Object.fromEntries(nutrients.map(n => {
      const values = items.map(row => row.values[n]);
      if (hasCustom) values.push(meal.custom?.values?.[n] ?? null);
      return [n, {known:values.reduce((sum, val) => sum + (val ?? 0), 0), complete:!values.includes(null)}];
    }));
  }
  const totals = total(rows);
  return {recipe, version:definition.version, ingredientVersion, name:definition.name, steps:definition.steps,
    rows, totals, ...(id === 'smoothie' ? {withoutWhey:total(rows.filter(row => row.key !== 'whey'))} : {}),
    custom:hasCustom ? (meal.custom?.description ?? '') : '', fraction:meal.fraction ?? 0};
}

export function nutritionTotals(snapshots, consumed = false, extras = [], wheyRecord = false) {
  const totals = Object.fromEntries(nutrients.map(n => [n, {known:0, complete:true}]));
  function add(values, fraction) {
    if (!values || !fraction) return;
    for (const n of nutrients) {
      totals[n].known += fraction * values[n].known;
      totals[n].complete &&= values[n].complete;
    }
  }
  for (const meal of snapshots) {
    const fraction = consumed ? meal.fraction / 100 : 1;
    add(consumed && wheyRecord && meal.withoutWhey ? meal.withoutWhey : meal.totals, fraction);
  }
  for (const values of extras) add(values, 1);
  return totals;
}

export function groceryList(start, days, overrides = {}, wheyEnabled = true) {
  const totals = new Map();
  const custom = [];
  for (let i = 0; i < 7; i++) {
    const date = addDays(start, i);
    const day = days[date]?.meals ?? {};
    for (const id of meals) {
      const state = day[id] ?? (id === 'smoothie' ? {wheyEnabled} : {});
      const meal = state.snapshot ?? snapshotMeal(id, date, state, day.smoothie, overrides);
      for (const row of meal.rows) {
        const old = totals.get(row.key);
        totals.set(row.key, {...row, amount:row.amount + (old?.amount ?? 0)});
      }
      if (meal.custom) custom.push(`${date} · ${meal.custom}`);
    }
  }
  return {rows:[...totals.values()].sort((a,b) => a.name.localeCompare(b.name)), custom};
}
