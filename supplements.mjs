import {ingredients, nutrients} from './nutrition.mjs';

export const supplementDefaults = {
  omega:true, whey:true, creatine:true, pre:false, psyllium:false, magnesium:false, theanine:false,
  preAmount:0.5, psylliumAmount:2.5,
};
export const supplements = {
  omega:{activity:'breakfast', name:'Nutricost Omega-3', unit:'softgel', max:1, step:1, basis:1,
    macros:{kcal:12, fat:1.17}, detail:'Optional. Take with food. Per softgel: EPA 400 mg, DHA about 283 mg, total omega-3 about 833 mg.'},
  whey:{activity:'smoothie', name:'Optimum Nutrition Gold Standard Whey · Vanilla Ice Cream', unit:'scoops', max:99, step:'any', basis:1,
    detail:'Verified package label per 31 g scoop: 120 kcal, 24 g protein, 4 g carbohydrates and 1.5 g fat. Two scoops weigh 62 g.'},
  creatine:{activity:'smoothie', name:'Nutricost Creatine Monohydrate', unit:'g', max:5, step:'any', basis:1,
    detail:'Daily target: 5 g total on lifting and rest days. No loading phase. Use the dose shown after recording any pre-workout you consumed.'},
  pre:{activity:'lift', name:'Gorilla Mode pre-workout', unit:'scoops', max:1, step:'any', basis:1,
    macros:{kcal:10, carbs:1}, detail:'Optional at about 11:00 AM, 30 minutes before midday lifting, from week 3. One scoop (20.3 g) has 200 mg caffeine, 2.5 g creatine, 5 g L-citrulline, 2.5 g L-tyrosine, 2 g betaine, 25 mg magnesium and 10 mg vitamin B6.'},
  psyllium:{activity:'snack', name:'Nutricost Psyllium Husk', unit:'g', max:5, step:'any', basis:5,
    macros:{kcal:10, carbs:4, fiber:4}, detail:'Optional. Mix with at least 240 mL water right before drinking. Keep it at least 2 hours apart from oral medicines unless your pharmacist advises a different interval. Use for fiber, and eat regular meals.'},
  magnesium:{activity:'dinner', name:'Nutricost Extra-Strength Magnesium+', unit:'capsule', max:1, step:1, basis:1,
    detail:'Optional. One capsule provides 210 mg elemental magnesium from magnesium oxide and glycinate. With impaired kidney function, use only if your clinician clears it.'},
  theanine:{activity:'sleep', name:'Nutricost L-Theanine', unit:'mg', max:200, step:'any', basis:200,
    detail:'Optional at wind down. Use 200 mg if tolerated.'},
};

export function standaloneCreatine(preAmount = 0) {
  return 5 - 2.5 * Math.min(1, Math.max(0, preAmount));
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
