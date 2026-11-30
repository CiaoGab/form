import {ingredients, nutrients} from './nutrition.mjs';

export const supplementDefaults = {
  omega:true, whey:true, creatine:true, pre:false, psyllium:false, magnesium:false, theanine:false,
  preAmount:0.5, psylliumAmount:2.5,
};
export const supplements = {
  omega:{activity:'breakfast', name:'Nutricost Omega-3', short:'Omega-3', optional:true, unit:'softgel', max:1, step:1, basis:1,
    macros:{kcal:12, fat:1.17}, detail:'Take with food if fish intake is low.'},
  whey:{activity:'smoothie', name:'Optimum Nutrition Gold Standard Whey · Vanilla Ice Cream', short:'Whey', unit:'scoops', max:99, step:'any', basis:1,
    detail:'Mix into the smoothie. Each scoop weighs 31 g.'},
  creatine:{activity:'smoothie', name:'Nutricost Creatine Monohydrate', short:'Creatine', unit:'g', max:5, step:'any', basis:1,
    detail:'Mix into the smoothie. The 5 g daily target includes creatine from any pre-workout you record.'},
  pre:{activity:'lift', name:'Gorilla Mode pre-workout', short:'Gorilla Mode', optional:true, unit:'scoops', max:1, step:'any', basis:1,
    macros:{kcal:10, carbs:1}, detail:'Take about 30 minutes before midday lifting from week 3. Half a scoop contains 100 mg caffeine and 1.25 g creatine.'},
  psyllium:{activity:'snack', name:'Nutricost Psyllium Husk', short:'Psyllium', optional:true, unit:'g', max:5, step:'any', basis:5,
    macros:{kcal:10, carbs:4, fiber:4}, detail:'Mix 2.5–5 g with at least 240 mL (8 fl oz) of water and drink promptly. Keep it at least 2 hours apart from oral medicines unless your pharmacist advises a different interval.'},
  magnesium:{activity:'dinner', name:'Nutricost Extra-Strength Magnesium+', short:'Magnesium+', optional:true, unit:'capsule', max:1, step:1, basis:1,
    detail:'Take with the evening meal. One capsule has 210 mg elemental magnesium. With impaired kidney function, use only if your clinician clears it.'},
  theanine:{activity:'sleep', name:'Nutricost L-Theanine', short:'L-Theanine', optional:true, unit:'mg', max:200, step:'any', basis:200,
    detail:'Take at wind down if tolerated.'},
};

export function standaloneCreatine(preAmount = 0) {
  return 5 - 2.5 * Math.min(1, Math.max(0, preAmount));
}

export function supplementTarget(entry, key) {
  const planned = entry.supplementPlan?.[key];
  return key === 'creatine' && planned > 0 ? standaloneCreatine(entry.supplements?.pre?.amount) : planned;
}

export function pendingSupplementAmount(entry, key) {
  const fraction = key === 'whey' ? entry.meals?.smoothie?.snapshot?.fraction : 0;
  return entry.supplementDraft?.[key] ?? (supplementTarget(entry,key) ?? 0) * (fraction ? fraction / 100 : 1);
}

export function pendingSupplements(entry, activity) {
  return Object.entries(supplements).filter(([key, def]) => (activity === undefined || def.activity === activity)
    && supplementTarget(entry,key) > 0 && !entry.supplements?.[key]?.done);
}

export function pendingSmoothieSupplements(entry) {
  return pendingSupplements(entry,'smoothie').map(([key]) => key);
}

export function planSupplements(settings = supplementDefaults, week, slot) {
  return {
    ...(settings.omega ? {omega:1} : {}), ...(settings.creatine ? {creatine:5} : {}),
    ...(settings.whey ? {whey:2} : {}),
    ...(settings.pre && week >= 3 && slot === 'midday' ? {pre:settings.preAmount} : {}),
    ...(settings.psyllium ? {psyllium:settings.psylliumAmount} : {}),
    ...(settings.magnesium ? {magnesium:1} : {}), ...(settings.theanine ? {theanine:200} : {}),
  };
}

export function supplementValues(key, amount, wheyValues = ingredients.whey.values) {
  const def = supplements[key];
  const macros = key === 'whey' ? wheyValues : def.macros;
  if (!macros || amount === 0) return null;
  return Object.fromEntries(nutrients.map(n => [n, {
    known:macros[n] == null ? 0 : macros[n] * amount / def.basis,
    complete:macros[n] != null,
  }]));
}

export function supplementRecord(key, amount, {automatic = false, wheyValues} = {}) {
  const def = supplements[key];
  return {version:1, name:def.name, unit:def.unit, amount, done:amount > 0, automatic,
    values:supplementValues(key, amount, wheyValues),
    ...(key === 'pre' ? {caffeineMg:amount * 200, creatineG:amount * 2.5} : {}),
  };
}
