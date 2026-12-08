import {esc} from './meal-view.mjs';
import {pendingSmoothieSupplements, pendingSupplementAmount, pendingSupplements, supplements, supplementTarget} from './supplements.mjs';

export function supplementStatus(activity, entry) {
  const pending = pendingSupplements(entry,activity);
  return pending.length ? `<small class="supplement-status">Supplements · ${pending.map(([,def]) => def.short).join(', ')} pending</small>` : '';
}

export function supplementDetails(activity, entry, compact=false) {
  const records = entry.supplements ?? {};
  const rows = Object.entries(supplements).filter(([key, def]) => def.activity === activity
    && (supplementTarget(entry,key) > 0 || records[key]?.done));
  if (!rows.length) return '';
  const confirm = !compact && activity === 'smoothie' && pendingSmoothieSupplements(entry).length > 0;
  return `<section class="supplement-panel${compact ? ' supplement-compact' : ''}" aria-labelledby="supplements-${activity}">
    <h3 id="supplements-${activity}" ${compact ? 'class="sr-only"' : ''}>Supplements</h3>
    ${rows.map(([key, def]) => {
      const record = records[key];
      const target = supplementTarget(entry,key);
      const amount = record?.done ? record.amount : pendingSupplementAmount(entry,key);
      const creatineTotal = (records.creatine?.amount ?? 0) + (records.pre?.creatineG ?? 0);
      const planned = target === undefined ? '' : ` · ${+target.toFixed(2)} ${def.unit}${key === 'whey' ? ` (${+(target * 31).toFixed(2)} g)` : ''}`;
      return `<section class="supplement-row">
        <label class="supplement-check"><input type="checkbox" data-supplement="${key}" ${record?.done ? 'checked' : ''}>
          <span><strong>${esc(record?.name ?? def.name)}</strong>${compact ? '' : `<small>${def.optional ? 'Optional' : 'Daily'}${planned} · ${record?.done ? 'Taken' : 'Pending'}${key === 'pre' && !target ? ' · Outside current plan' : ''}</small>`}</span>
        </label>
        ${compact ? '' : `<p><small>${esc(def.detail)}</small></p>`}
        ${!compact && key === 'creatine' && record?.done ? `<small>${+creatineTotal.toFixed(2)} g total with recorded pre-workout.</small>` : ''}
        ${!compact && key === 'pre' && record?.done ? `<small>${record.caffeineMg} mg caffeine recorded from pre-workout.</small>` : ''}
        <label class="field"><span>${compact ? def.unit : 'Amount taken ('+def.unit+')'}</span><input aria-label="${def.short} amount taken (${def.unit})" type="number" min="0" max="${def.max}"
          step="${def.step}" inputmode="${def.step === 1 ? 'numeric' : 'decimal'}" data-dose="${key}" value="${esc(amount)}"></label>
      </section>`;
    }).join('')}
    ${confirm ? `<button type="button" data-confirm-smoothie>${entry.meals?.smoothie?.snapshot?.fraction > 0
      ? 'Confirm remaining smoothie doses' : 'Log full smoothie and shown doses'}</button>` : ''}
  </section>`;
}

export function supplementSettings(settings) {
  return `<article><details id="supplement-settings"><summary>Supplements</summary>
    ${Object.entries(supplements).map(([key, def]) => `<label class="grocery-item"><input type="checkbox"
      data-supplement-setting="${key}" ${settings[key] ? 'checked' : ''}> ${esc(def.name)}${def.optional ? ' (optional)' : ' (daily)'}</label>`).join('')}
    ${settings.pre ? `<label class="field"><span>Pre-workout scoops</span><select data-supplement-amount="preAmount">
      ${[0.5,1].map(value => `<option value="${value}" ${settings.preAmount === value ? 'selected' : ''}>${value}</option>`).join('')}
      </select></label><p><small>Midday lifting from week 3.</small></p>` : ''}
    ${settings.psyllium ? `<label class="field"><span>Psyllium (g)</span><input type="number" min="2.5" max="5" step="any"
      data-supplement-amount="psylliumAmount" value="${esc(settings.psylliumAmount)}"></label>` : ''}
    <p><small>Optional supplements are tracked separately from daily activity completion.</small></p>
  </details></article>`;
}
