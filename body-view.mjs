import {esc} from './meal-view.mjs';
import {chart} from './chart.mjs';
import {compositionFields, measuredNumber, measurementBaseline, mobilityFields, rollingWeight, weightHistory} from './body.mjs';
import {fromKg, round, toKg} from './training.mjs';

export const units = ['lb','kg'];
const valueText = (value,unit) => `${round(fromKg(value,unit),2)} ${unit}`;
const signed = value => {
  const rounded = round(value,2);
  return `${rounded > 0 ? '+' : ''}${rounded}`;
};
const unitSelect = unit => `<select aria-label="Body weight unit" data-body-unit>${units.map(option =>
  `<option ${option === unit ? 'selected' : ''}>${option}</option>`).join('')}</select>`;

export function weighIn(body, date) {
  const unit = body.unit;
  const saved = body.weights[date];
  const previous = weightHistory(body.weights,date).filter(entry => entry.date < date).at(-1)?.value;
  const value = saved ?? previous;
  return `<section class="weigh-in"><h3>Weigh-in</h3>
    <p><small>Weigh after using the bathroom and before eating or drinking.</small></p>
    <form data-weigh-form class="actions">
      <button type="button" data-weigh-step="-1" aria-label="Decrease weight">−</button>
      <input type="number" min="0.01" max="2200" step="any" inputmode="decimal" aria-label="Body weight" data-weigh value="${value ? round(fromKg(value,unit),2) : ''}">
      <button type="button" data-weigh-step="1" aria-label="Increase weight">+</button>
      ${unitSelect(unit)}
      <button type="submit">${saved ? 'Update' : 'Log weight'}</button>
      ${saved ? '<button type="button" data-remove-weight>Remove entry</button>' : ''}
    </form>
    <small>${saved ? 'Recorded ' + valueText(saved,unit) : previous ? 'Suggested from your last weigh-in' : 'Optional'}</small>
  </section>`;
}

function measurementForm(kind, records, date, unit, baseline) {
  const fields = kind === 'composition' ? compositionFields : mobilityFields;
  const record = records[date] ?? {values:{}};
  return `<form data-measurement="${kind}">
    <label>Measurement date <input type="date" name="date" value="${date}" required></label>
    ${Object.entries(fields).map(([id,[label, measure, max]]) => {
      const value = record.values[id];
      const display = value == null ? '' : measure === 'mass' ? round(fromKg(value,unit),2) : value;
      return `<label class="field"><span>${label}${measure ? ` (${measure === 'mass' ? unit : measure})` : ''}</span>
        <input name="${id}" type="number" min="0" max="${max ?? (measure === 'mass' && unit === 'lb' ? 2200 : 1000)}" step="any" inputmode="decimal" value="${display}"></label>`;
    }).join('')}
    ${kind === 'mobility' ? `<label>Shoulder observations<textarea name="shoulderNote">${esc(record.shoulderNote)}</textarea></label>
      <label>Thoracic observations<textarea name="thoracicNote">${esc(record.thoracicNote)}</textarea></label>` : ''}
    <label>Notes<textarea name="note">${esc(record.note)}</textarea></label>
    ${kind === 'composition' ? `<label class="grocery-item"><input type="checkbox" name="provisional" ${record.provisional?'checked':''}> Provisional</label>
      <label class="grocery-item"><input type="checkbox" name="baseline" ${baseline===date?'checked':''}> Use as composition baseline</label>` : ''}
    <div class="actions"><button type="submit">Save measurement</button>
      ${records[date] ? `<button type="button" data-remove-measurement="${kind}">Remove entry</button>` : ''}</div>
  </form>`;
}

function measurements(kind, body, editDate) {
  const records = body[kind];
  const unit = body.unit;
  const fields = kind === 'composition' ? compositionFields : mobilityFields;
  const baseline = measurementBaseline(records,kind === 'composition' ? body.baselineDate : null);
  return `<details id="body-${kind}"><summary><strong>${kind === 'composition' ? 'Body composition' : 'Mobility measurements'}</strong></summary>
    ${measurementForm(kind,records,editDate,unit,body.baselineDate)}
    ${Object.keys(records).sort().reverse().map(date => {
      const record = records[date];
      return `<section class="measurement-record">
        <div class="row"><strong>${date}${date === baseline ? ' · Baseline' : ''}${record.provisional ? ' · Provisional' : ''}</strong>
          <button type="button" data-edit-measurement="${kind}" data-record-date="${date}">Edit</button></div>
        <dl>${Object.entries(fields).filter(([key]) => record.values[key] !== undefined).map(([key,[label, measure]]) => {
          const value = record.values[key];
          const mass = measure === 'mass';
          const baseValue = records[baseline]?.values[key];
          const diff = date !== baseline && Number.isFinite(baseValue) ? value - baseValue : null;
          const deltaUnit = mass ? unit : measure === '%' ? 'pp' : measure;
          return `<dt>${label}</dt><dd>${mass ? valueText(value,unit) : `${round(value,2)} ${esc(measure)}`}
            ${diff === null ? '' : `<small>(${signed(mass ? fromKg(diff,unit) : diff)} ${esc(deltaUnit)} vs baseline)</small>`}</dd>`;
        }).join('')}</dl>
        ${record.shoulderNote ? `<p>Shoulder: ${esc(record.shoulderNote)}</p>` : ''}
        ${record.thoracicNote ? `<p>Thoracic: ${esc(record.thoracicNote)}</p>` : ''}
        ${record.note ? `<p class="record-note">${esc(record.note)}</p>` : ''}
      </section>`;
    }).join('')}
  </details>`;
}

export function bodyHistory(body, today, range, editDates) {
  const unit = body.unit;
  const all = weightHistory(body.weights,today);
  const visible = weightHistory(body.weights,today,range);
  const latest = all.at(-1);
  const reference = body.reference ?? all[0]?.value;
  const validReference = Number.isFinite(reference);
  const roll = rollingWeight(all,today);
  const referenceField = (key,label) => `<label class="field"><span>${label} (${unit})</span>
    <input type="number" min="0.01" max="2200" step="any" inputmode="decimal" data-body-reference="${key}"
      value="${Number.isFinite(body[key]) ? round(fromKg(body[key],unit),2) : ''}"></label>`;
  return `<article><details id="body-history"><summary><strong>Body</strong></summary>
    <dl>
      <dt>Latest weight</dt><dd>${latest ? valueText(latest.value,unit) + ' · ' + latest.date : 'No weigh-ins yet'}</dd>
      <dt>Starting weight</dt><dd>${all.length ? valueText(all[0].value,unit) + ' · ' + all[0].date : 'No weigh-ins yet'}</dd>
      <dt>Change from baseline</dt><dd>${latest && validReference ? `${signed(fromKg(latest.value-reference,unit))} ${unit}` : 'No baseline comparison yet'}</dd>
      <dt>Seven-day average</dt><dd>${roll.average === null ? `Not enough data · ${roll.count} of the last 7 days recorded`
        : `${valueText(roll.average,unit)} · ${roll.count} entries in the last 7 days`}</dd>
    </dl>
    <div class="actions">${unitSelect(unit)}
      <label>View <select data-body-range aria-label="Weight history range">${[['30','30 days'],['90','90 days'],['all','All time']]
      .map(([value,label]) => `<option value="${value}" ${range===value?'selected':''}>${label}</option>`).join('')}</select></label>
    </div>
    ${chart(visible.map(point => ({...point,value:fromKg(point.value,unit)})), 'Body weight',unit)}
    <details id="weight-reference"><summary>Reference and target weights</summary>
      ${referenceField('reference','Reference weight')}${referenceField('target','Target weight')}
      <p><small>With no reference set, changes use your first recorded weight.</small></p>
    </details>
    <details id="weight-records"><summary>Daily weigh-ins</summary>
      <div class="actions"><input aria-label="Weigh-in date" type="date" data-pick-weight-date value="${today}"><button type="button" data-open-weight-date>Add or edit weigh-in</button></div>
      ${visible.length ? visible.slice().reverse().map(({date,value}) => `<p class="row"><span>${date} · ${valueText(value,unit)}</span>
        <button type="button" data-weigh-date="${date}">Edit</button></p>`).join('') : '<p>No weigh-ins in this period.</p>'}
    </details>
    ${measurements('composition',body,editDates.composition ?? today)}
    ${measurements('mobility',body,editDates.mobility ?? today)}
  </details></article>`;
}

export function readMeasurement(form, kind, unit) {
  const data = new FormData(form);
  const defs = kind === 'composition' ? compositionFields : mobilityFields;
  const values = {};
  for (const [key,[,measure,max]] of Object.entries(defs)) {
    const value = measuredNumber(data.get(key),max ?? (measure === 'mass' && unit === 'lb' ? 2200 : 1000));
    if (value !== null) values[key] = measure === 'mass' ? toKg(value,unit) : value;
  }
  return {date:data.get('date'), baseline:data.has('baseline'),
    record:{values, note:data.get('note').trim(), ...(kind === 'composition' ? {provisional:data.has('provisional')}
      : {shoulderNote:data.get('shoulderNote').trim(),thoracicNote:data.get('thoracicNote').trim()})}};
}
