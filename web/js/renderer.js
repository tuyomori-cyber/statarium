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
    return {...(a || b), opacity: a ? 1 - ratio : ratio, sourceYear: a ? leftTime : rightTime};
  });
}

export function createRenderer(element, echarts, dataset) {
  const chart = echarts.init(element);
  chart.setOption({
    grid: {left: 100, right: 85, top: 28, bottom: 38},
    xAxis: {type: 'value', name: dataset.metric.unit},
    yAxis: {type: 'category', inverse: true},
    series: [{type: 'bar', label: {show: true, position: 'right', formatter: p => `${Number(p.value.toFixed(1)).toLocaleString()}${p.data.sourceYear ? `（${p.data.sourceYear}年の値）` : ''}`}, data: []}],
    animation: false
  });
  return {
    seek(time) {
      const rows = valuesAt(dataset, time).sort((a,b) => b.value - a.value || a.id.localeCompare(b.id));
      chart.setOption({yAxis: {data: rows.map(r => ({value: r.name, textStyle: {color: `rgba(51,51,51,${r.opacity ?? 1})`}}))}, series: [{data: rows.map(r => ({id: r.id, name: r.name, value: r.value, sourceYear: r.sourceYear, itemStyle: {opacity: r.opacity ?? 1}, label: {color: `rgba(51,51,51,${r.opacity ?? 1})`}}))}]});
    },
    resize() { chart.resize(); },
    destroy() { chart.dispose(); }
  };
}
