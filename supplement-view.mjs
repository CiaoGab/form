import {esc} from './meal-view.mjs';
import {standaloneCreatine, supplements} from './supplements.mjs';

export function supplementDetails(activity, entry) {
  const plan = entry.supplementPlan ?? {};
  const records = entry.supplements ?? {};
  const rows = Object.entries(supplements).filter(([key, def]) => def.activity === activity
    && (plan[key] > 0 || records[key]?.done));
  if (!rows.length) return '';
  return `<details id="supplements-${activity}"><summary>Supplements</summary>
    ${rows.map(([key, def]) => {
      const record = records[key];
      const currentTarget = key === 'creatine' ? standaloneCreatine(records.pre?.amount) : plan[key];
      const target = currentTarget ?? record?.amount;
      const amount = record?.done ? record.amount : entry.supplementDraft?.[key] ?? target;
      const creatineTotal = (records.creatine?.amount ?? 0) + (records.pre?.creatineG ?? 0);
      return `<section><h3>${esc(record?.name ?? def.name)}</h3><p><small>${esc(def.detail)}</small></p>
        ${currentTarget !== undefined ? `<p>Planned: ${+target.toFixed(2)} ${def.unit}.</p>` : ''}
        ${key === 'creatine' && record?.done ? `<p>Standalone creatine already recorded: ${record.amount} g. Combined with recorded pre-workout: ${+creatineTotal.toFixed(2)} g. The saved dose stays as recorded.</p>` : ''}
        ${key === 'pre' && record?.done ? `<p>${record.caffeineMg} mg caffeine from pre-workout. Other sources aren’t tracked here.</p>` : ''}
        <label class="field"><span>Amount taken (${def.unit})</span><input type="number" min="0" max="${def.max}" step="${def.step}" data-dose="${key}" value="${esc(amount)}"></label>
        <label class="grocery-item"><input type="checkbox" data-supplement="${key}" ${record?.done ? 'checked' : ''}> Taken</label>
      </section>`;
    }).join('')}</details>`;
}

export function supplementSettings(settings) {
  return `<article><details id="supplement-settings"><summary>Supplements</summary>
    ${Object.entries(supplements).map(([key, def]) => `<label class="grocery-item"><input type="checkbox"
      data-supplement-setting="${key}" ${settings[key] ? 'checked' : ''}> <span>${esc(def.name)}</span></label>`).join('')}
    ${settings.pre ? `<label class="field"><span>Pre-workout scoops</span><select data-supplement-amount="preAmount">
      ${[0.5,1].map(value => `<option value="${value}" ${settings.preAmount === value ? 'selected' : ''}>${value}</option>`).join('')}
      </select></label><p><small>Midday lifting from week 3.</small></p>` : ''}
    ${settings.psyllium ? `<label class="field"><span>Psyllium (g)</span><input type="number" min="2.5" max="5" step="any"
      data-supplement-amount="psylliumAmount" value="${esc(settings.psylliumAmount)}"></label>` : ''}
    <p><small>Optional supplements are tracked separately from daily activity completion.</small></p>
  </details></article>`;
}
