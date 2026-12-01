import {esc} from './meal-view.mjs';
import {round} from './training.mjs';

export function chart(points, label, unit) {
  if (!points.length) return '';
  const width = 350, height = 150, left = 55, right = 330, top = 14, bottom = 111;
  const values = points.map(point => point.value);
  const lo = Math.min(...values), hi = Math.max(...values);
  const first = Date.parse(points[0].date), last = Date.parse(points.at(-1).date);
  const x = date => last === first ? (left+right)/2 : left+(right-left)*(Date.parse(date)-first)/(last-first);
  const y = value => hi === lo ? (top+bottom)/2 : bottom-(bottom-top)*(value-lo)/(hi-lo);
  const path = points.map(({date,value}) => `${x(date)},${y(value)}`).join(' ');
  const ticks = hi === lo ? [lo] : [lo,hi];
  return `<svg class="progress-chart" role="img" aria-label="${esc(label)}. ${points.length} recorded ${points.length === 1 ? 'point' : 'points'}." viewBox="0 0 ${width} ${height}">
    ${ticks.map(value => `<text x="${left-5}" y="${y(value)+4}" text-anchor="end">${round(value,2)} ${esc(unit)}</text>
      <line x1="${left}" x2="${right}" y1="${y(value)}" y2="${y(value)}" class="chart-grid"/>`).join('')}
    <polyline points="${path}" fill="none" class="chart-line"/>
    ${points.map(({date,value}) => `<circle cx="${x(date)}" cy="${y(value)}" r="3"><title>${date.replace('T',' ').replace(/Z$/,'')} · ${round(value,2)} ${esc(unit)}</title></circle>`).join('')}
    <text x="${left}" y="135">${points[0].date.slice(0,10)}</text>
    ${points.at(-1).date.slice(0,10) !== points[0].date.slice(0,10) ? `<text x="${right}" y="135" text-anchor="end">${points.at(-1).date.slice(0,10)}</text>` : ''}
  </svg>`;
}
