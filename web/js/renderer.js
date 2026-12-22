export function createRenderer(element, echarts, dataset) {
  const chart = echarts.init(element);
  chart.setOption({
    grid: {left: 100, right: 85, top: 28, bottom: 38},
    xAxis: {type: 'value', name: dataset.metric.unit},
    yAxis: {type: 'category', inverse: true, animationDurationUpdate: 700},
    series: [{type: 'bar', realtimeSort: true, label: {show: true, position: 'right', valueAnimation: true}, data: []}],
    animationDuration: 0, animationDurationUpdate: 700, animationEasingUpdate: 'linear'
  });
  return {
    seek(time) {
      const rows = [...dataset.frames.get(time)].sort((a,b) => b.value - a.value || a.id.localeCompare(b.id));
      chart.setOption({yAxis: {data: rows.map(r => r.name)}, series: [{data: rows.map(r => ({id: r.id, name: r.name, value: r.value}))}]});
    },
    resize() { chart.resize(); },
    destroy() { chart.dispose(); }
  };
}
