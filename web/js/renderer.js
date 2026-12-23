import {resolveSettings} from './settings.js';

const rank = (a, b) => b.value - a.value || a.id.localeCompare(b.id);

// 位置も値も時点だけから算出し、逆再生や任意位置への移動で同じ結果にする。
export function valuesAt(dataset, time) {
  const times = dataset.times;
  if (!Number.isFinite(time) || time < times[0] || time > times.at(-1)) throw new RangeError('時点が範囲外です。');
  if (dataset.frames.has(time)) return dataset.frames.get(time).map(row => ({...row}));
  const nextIndex = times.findIndex(t => t > time);
  const leftTime = times[nextIndex - 1], rightTime = times[nextIndex];
  const ratio = (time - leftTime) / (rightTime - leftTime);
  const left = new Map(dataset.frames.get(leftTime).map(row => [row.id, row]));
  const right = new Map(dataset.frames.get(rightTime).map(row => [row.id, row]));
  return [...new Set([...left.keys(), ...right.keys()])].map(id => {
    const a = left.get(id), b = right.get(id);
    if (a && b) return {...a, value: a.value + (b.value - a.value) * ratio};
    return {...(a || b), sourceYear: a ? leftTime : rightTime};
  });
}

const cache = new WeakMap();
const ease = x => { const t = Math.max(0, Math.min(1, x)); return t * t * (3 - 2 * t); };
const idOrder = (a, b) => a.localeCompare(b);
const pairKey = (a, b) => JSON.stringify([a, b]);

// 年ごとの交差を事前計算する。同時点の折り返しは前後の順位が同じなら相殺する。
function crossingEvents(dataset) {
  if (cache.has(dataset)) return cache.get(dataset);
  const groups = new Map();
  for (let i = 0; i < dataset.times.length - 1; i++) {
    const t0 = dataset.times[i], t1 = dataset.times[i + 1];
    const left = new Map(dataset.frames.get(t0).map(r => [r.id, r.value]));
    const right = new Map(dataset.frames.get(t1).map(r => [r.id, r.value]));
    const ids = [...left.keys()].filter(id => right.has(id)).sort(idOrder);
    for (let a = 0; a < ids.length; a++) for (let b = a + 1; b < ids.length; b++) {
      const first = ids[a], second = ids[b];
      const d0 = left.get(first) - left.get(second), d1 = right.get(first) - right.get(second);
      const before = d0 >= 0, after = d1 >= 0; // 同値はID順
      if (before === after) continue;
      const fraction = d0 === 0 ? 0 : d1 === 0 ? 1 : d0 / (d0 - d1);
      const time = t0 + fraction * (t1 - t0);
      const key = pairKey(first, second);
      if (!groups.has(key)) groups.set(key, []);
      const events = groups.get(key), previous = events.at(-1);
      if (previous && Math.abs(previous.time - time) < 1e-10) previous.after = after;
      else events.push({time, before, after});
    }
  }
  for (const [key, events] of groups) groups.set(key, events.filter(e => e.before !== e.after));
  cache.set(dataset, groups);
  return groups;
}

export function layoutAt(dataset, time, options = {}) {
  const settings = resolveSettings(options);
  const rows = valuesAt(dataset, time);
  const count = Math.max(1, ...dataset.times.map(t => dataset.frames.get(t).length));
  const currentIndex = dataset.times.findIndex(t => t > time);
  const first = currentIndex < 0 ? null : dataset.times[currentIndex - 1];
  const last = currentIndex < 0 ? null : dataset.times[currentIndex];
  const motionWidth = settings.appearanceMs / settings.millisecondsPerYear;
  const previous = first === null ? null : new Set(dataset.frames.get(first).map(r => r.id));
  const next = last === null ? null : new Set(dataset.frames.get(last).map(r => r.id));
  const weighted = rows.map(row => {
    let presence = 1;
    if (row.sourceYear !== undefined) {
      const phase = ease((time - (first + (last - first) / 2)) / motionWidth + .5);
      presence = previous.has(row.id) ? 1 - phase : phase;
    }
    return {...row, presence};
  }).filter(row => row.presence > 0);
  const events = crossingEvents(dataset);
  const rankWidth = settings.rankMoveMs / settings.millisecondsPerYear;
  const ids = weighted.map(r => r.id).sort(idOrder);
  const positions = weighted.map(row => {
    let position = 0;
    for (const other of weighted) {
      if (other.id === row.id) continue;
      const [a, b] = [row.id, other.id].sort(idOrder);
      const aIsRow = a === row.id;
      const aValue = aIsRow ? row.value : other.value;
      const bValue = aIsRow ? other.value : row.value;
      let aAhead = aValue >= bValue ? 1 : 0;
      // 同じ組の移動が重なる場合も、各イベントの寄与を重ねて連続性を保つ。
      if (row.sourceYear === undefined && other.sourceYear === undefined) {
        const active = (events.get(pairKey(a, b)) || []).filter(event => Math.abs(time - event.time) <= rankWidth / 2);
        if (active.length) {
          aAhead = Number(active[0].before);
          for (const event of active) {
            const phase = ease((time - event.time) / rankWidth + .5);
            aAhead += (Number(event.after) - Number(event.before)) * phase;
          }
        }
      }
      aAhead = Math.max(0, Math.min(1, aAhead));
      position += other.presence * (aIsRow ? 1 - aAhead : aAhead);
    }
    const offscreen = count + ids.indexOf(row.id);
    return {...row, position: row.presence * position + (1 - row.presence) * offscreen};
  });
  return {count, rows: positions.sort(rank)};
}

// 隣接年の値を包む範囲を各年に用意し、その間を補間する。
// 出入りする値も範囲内に入り、再生方向に依存しない。
const axisCache = new WeakMap();
export function axisAt(dataset, time) {
  if (!Number.isFinite(time) || time < dataset.times[0] || time > dataset.times.at(-1)) throw new RangeError('時点が範囲外です。');
  if (!axisCache.has(dataset)) {
    const extents = dataset.times.map(t => {
      const values = dataset.frames.get(t).map(row => row.value);
      return {min: Math.min(0, ...values), max: Math.max(0, ...values)};
    });
    const globalMin = Math.min(...extents.map(e => e.min));
    const globalMax = Math.max(...extents.map(e => e.max));
    const floor = Math.max(Math.abs(globalMin), globalMax) * .01 || 1;
    const nodes = extents.map((_, i) => {
      const neighbors = extents.slice(Math.max(0, i - 1), i + 2);
      return {
        min: Math.min(globalMin < 0 ? -floor : 0, ...neighbors.map(e => e.min * 1.12)),
        max: Math.max(globalMax > 0 || globalMin === 0 ? floor : 0, ...neighbors.map(e => e.max * 1.12))
      };
    });
    axisCache.set(dataset, nodes);
  }
  const nodes = axisCache.get(dataset);
  const next = dataset.times.findIndex(t => t > time);
  if (next < 0) return {...nodes.at(-1)};
  if (next === 0) return {...nodes[0]};
  const left = next - 1;
  const ratio = (time - dataset.times[left]) / (dataset.times[next] - dataset.times[left]);
  return {min: nodes[left].min * (1 - ratio) + nodes[next].min * ratio,
          max: nodes[left].max * (1 - ratio) + nodes[next].max * ratio};
}

export function createRenderer(element, echarts, dataset, options = {}) {
  const settings = resolveSettings(options);
  const chart = echarts.init(element);
  let currentRows = [];
  chart.setOption({
    grid: {left: 120, right: 150, top: 28, bottom: 38},
    xAxis: {type: 'value', name: dataset.metric.unit, axisLine: {onZero: false},
      axisLabel: {formatter: value => Number(value).toLocaleString('ja-JP', {maximumSignificantDigits: 5})}},
    yAxis: {type: 'value', inverse: true, min: -0.5, max: 0.5, show: false},
    series: [{type: 'custom', dimensions: ['value', 'position'], encode: {x: 0, y: 1}, clip: false,
      renderItem(params, api) {
        const row = currentRows[params.dataIndex];
        if (!row) return null;
        const coords = params.coordSys;
        const [zero, y] = api.coord([0, row.position]);
        const [end] = api.coord([row.value, row.position]);
        const barHeight = Math.min(26, Math.abs(api.size([0, 1])[1]) * .65);
        // グラフ下端より外側の棒・文字を、行単位で一緒に隠す。
        const clipY = Math.max(coords.y, y - barHeight / 2);
        const clipBottom = Math.min(coords.y + coords.height, y + barHeight / 2);
        if (clipBottom <= clipY) return null;
        const number = Number(row.value.toFixed(1)).toLocaleString();
        const label = `${number}${row.sourceYear ? `（${row.sourceYear}年の値）` : ''}`;
        return {type: 'group', clipPath: {type: 'rect', shape: {x: 0, y: coords.y, width: api.getWidth(), height: coords.height}}, children: [
          {type: 'rect', shape: {x: Math.min(zero, end), y: y - barHeight / 2, width: Math.abs(end - zero), height: barHeight}, style: {fill: '#5470c6'}},
          {type: 'text', style: {x: coords.x - 8, y, text: row.name, align: 'right', verticalAlign: 'middle', fill: '#333', font: '12px sans-serif'}},
          {type: 'text', style: {x: end + (row.value < 0 ? -8 : 8), y, text: label, align: row.value < 0 ? 'right' : 'left', verticalAlign: 'middle', fill: '#333', font: '12px sans-serif'}}
        ]};
      }, data: []}], animation: false
  });
  return {
    seek(time) {
      const layout = layoutAt(dataset, time, settings);
      currentRows = layout.rows;
      const axis = axisAt(dataset, time);
      chart.setOption({xAxis: {min: axis.min, max: axis.max}, yAxis: {max: layout.count - 0.5}, series: [{data: currentRows.map(r => ({id: r.id, value: [r.value, r.position]}))}]});
    },
    resize() { chart.resize(); },
    destroy() { chart.dispose(); }
  };
}
