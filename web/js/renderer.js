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

export function layoutAt(dataset, time) {
  const rows = valuesAt(dataset, time);
  const count = Math.max(1, ...dataset.times.map(t => dataset.frames.get(t).length));
  if (dataset.frames.has(time)) {
    const sorted = rows.sort(rank);
    return {rows: sorted.map((r, position) => ({...r, position})), count};
  }
  const nextIndex = dataset.times.findIndex(t => t > time);
  const first = dataset.times[nextIndex - 1], last = dataset.times[nextIndex];
  const yearProgress = (time - first) / (last - first);
  const progress = Math.max(0, Math.min(1, (yearProgress - 0.4) / 0.2));
  const left = [...dataset.frames.get(first)].sort(rank), right = [...dataset.frames.get(last)].sort(rank);
  const leftRank = new Map(left.map((r, i) => [r.id, i]));
  const rightRank = new Map(right.map((r, i) => [r.id, i]));
  const entering = right.filter(r => !leftRank.has(r.id));
  const leaving = left.filter(r => !rightRank.has(r.id));
  entering.forEach((r, i) => leftRank.set(r.id, count + i));
  leaving.forEach((r, i) => rightRank.set(r.id, count + i));
  return {count, rows: rows.map(r => ({...r, position: leftRank.get(r.id) * (1 - progress) + rightRank.get(r.id) * progress})).sort(rank)};
}

export function createRenderer(element, echarts, dataset) {
  const chart = echarts.init(element);
  let currentRows = [];
  chart.setOption({
    grid: {left: 120, right: 150, top: 28, bottom: 38},
    xAxis: {type: 'value', name: dataset.metric.unit},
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
      const layout = layoutAt(dataset, time);
      currentRows = layout.rows;
      chart.setOption({yAxis: {max: layout.count - 0.5}, series: [{data: currentRows.map(r => ({id: r.id, value: [r.value, r.position]}))}]});
    },
    resize() { chart.resize(); },
    destroy() { chart.dispose(); }
  };
}
