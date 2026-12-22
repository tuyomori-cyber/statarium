const requiredString = value => typeof value === 'string' && value.trim().length > 0;

export function prepareDataset(meta, data) {
  if (!meta || !requiredString(meta.id) || !requiredString(meta.title) || meta.timeGranularity !== 'year' || meta.chartType !== 'bar-race' || !requiredString(meta.chart?.metric)) throw new Error('メタデータが不正です。');
  if (!data || !Array.isArray(data.entities) || !Array.isArray(data.metrics) || !Array.isArray(data.records)) throw new Error('データの形式が不正です。');
  const index = (items, label, check) => {
    const result = new Map();
    for (const item of items) {
      if (!item || !requiredString(item.id) || !requiredString(item.name) || !check(item) || result.has(item.id)) throw new Error(`${label}の定義が不正または重複しています。`);
      result.set(item.id, item);
    }
    return result;
  };
  const entities = index(data.entities, '対象', e => ['item', 'other', 'subtotal', 'total'].includes(e.kind));
  const metrics = index(data.metrics, '指標', m => requiredString(m.unit));
  if (!metrics.has(meta.chart.metric)) throw new Error('表示指標が存在しません。');
  const keys = new Set();
  const frames = new Map();
  for (const r of data.records) {
    if (!r || !Number.isSafeInteger(r.time) || !entities.has(r.entity) || !metrics.has(r.metric)) throw new Error('記録の値または参照が不正です。');
    const missing = r.value === null && (r.status === 'unlisted' && !Object.hasOwn(r, 'raw') || r.status === 'blank' && r.raw === '' || r.status === 'symbol' && requiredString(r.raw) && requiredString(r.meaning));
    if (!missing && (typeof r.value !== 'number' || !Number.isFinite(r.value) || Object.hasOwn(r, 'status'))) throw new Error('記録の値または欠損状態が不正です。');
    if (Object.hasOwn(r, 'category')) throw new Error('分類付きデータは未対応です。');
    const key = JSON.stringify([r.time, r.entity, r.metric]);
    if (keys.has(key)) throw new Error('記録が重複しています。');
    keys.add(key);
    if (r.metric === meta.chart.metric && ['item', 'other'].includes(entities.get(r.entity).kind)) {
      if (!frames.has(r.time)) frames.set(r.time, []);
      if (!missing) frames.get(r.time).push({id: r.entity, name: entities.get(r.entity).name, value: r.value});
    }
  }
  if (!frames.size) throw new Error('表示できる記録がありません。');
  const times = [...frames.keys()].sort((a, b) => a - b);
  if (times.some((time, index) => index > 0 && time !== times[index - 1] + 1)) throw new Error('連続しない観測年の扱いは未対応です。');
  // 未指定の組を欠損として推測しない。
  const expected = [...entities.values()].filter(e => ['item', 'other'].includes(e.kind)).map(e => e.id);
  if (times.some(time => expected.some(id => !keys.has(JSON.stringify([time, id, meta.chart.metric]))))) throw new Error('時点ごとの対象が一致しません。欠損を明示してください。');
  if (!times.some(time => frames.get(time).length)) throw new Error('表示できる数値がありません。');
  return {times, frames, metric: metrics.get(meta.chart.metric)};
}
