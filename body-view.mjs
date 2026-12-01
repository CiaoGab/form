import {esc} from './meal-view.mjs';
import {chart} from './chart.mjs';
import {measuredNumber, measurementBaseline, mobilityFields, rollingWeight, weightHistory} from './body.mjs';
import {fromKg, round} from './training.mjs';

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

function mobilityForm(records, date) {
  const record = records[date] ?? {values:{}};
  return `<form data-measurement="mobility">
    <label>Measurement date <input type="date" name="date" value="${date}" required></label>
    ${Object.entries(mobilityFields).map(([id,[label, measure, max]]) => {
      const value = record.values[id];
      return `<label class="field"><span>${label} (${measure})</span>
        <input name="${id}" type="number" min="0" max="${max}" step="any" inputmode="decimal" value="${value ?? ''}"></label>`;
    }).join('')}
    <label>Shoulder observations<textarea name="shoulderNote">${esc(record.shoulderNote)}</textarea></label>
    <label>Thoracic observations<textarea name="thoracicNote">${esc(record.thoracicNote)}</textarea></label>
    <label>Notes<textarea name="note">${esc(record.note)}</textarea></label>
    <div class="actions"><button type="submit">Save measurement</button>
      ${records[date] ? '<button type="button" data-remove-measurement="mobility">Remove entry</button>' : ''}</div>
  </form>`;
}

function mobilityMeasurements(records, editDate) {
  const dates = Object.keys(records).sort().reverse();
  const baseline = measurementBaseline(records);
  return `<details id="body-mobility"><summary><strong>Mobility measurements</strong></summary>
    ${mobilityForm(records,editDate)}
    ${dates.map(date => {
      const record = records[date];
      return `<section class="measurement-record">
        <div class="row"><strong>${date}${date === baseline ? ' · Baseline' : ''}${record.provisional ? ' · Provisional' : ''}</strong>
          <button type="button" data-edit-measurement="mobility" data-record-date="${date}">Edit</button></div>
        <dl>${Object.entries(mobilityFields).filter(([key]) => record.values[key] !== undefined).map(([key,[label, measure]]) => {
          const value = record.values[key];
          const baseValue = records[baseline]?.values[key];
          const diff = date !== baseline && Number.isFinite(baseValue) ? value - baseValue : null;
          return `<dt>${label}</dt><dd>${round(value,2)} ${esc(measure)}
            ${diff === null ? '' : `<small>(${signed(diff)} ${esc(measure)} vs baseline)</small>`}</dd>`;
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
    ${mobilityMeasurements(body.mobility,editDates.mobility ?? today)}
  </details></article>`;
}

export function readMeasurement(form) {
  const data = new FormData(form);
  const values = {};
  for (const [key,[,,max]] of Object.entries(mobilityFields)) {
    const value = measuredNumber(data.get(key),max);
    if (value !== null) values[key] = value;
  }
  return {date:data.get('date'), record:{values, note:data.get('note').trim(),
    shoulderNote:data.get('shoulderNote').trim(),thoracicNote:data.get('thoracicNote').trim()}};
}
