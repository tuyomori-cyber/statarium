import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {prepareDataset} from '../web/js/data.js';
import {createTimeline} from '../web/js/timeline.js';

const meta = JSON.parse(await readFile(new URL('../datasets/example/meta.json', import.meta.url)));
const data = JSON.parse(await readFile(new URL('../datasets/example/data.json', import.meta.url)));

test('指定指標と個別項目・その他を読み込み、小計・合計は表示しない', () => {
  const dataset = prepareDataset(meta, data);
  assert.deepEqual(dataset.times, [2020, 2021, 2022]);
  assert.deepEqual(dataset.frames.get(2020).map(x => [x.id, x.value]), [['a', 100], ['b', 70], ['c', 20], ['other', 10]]);
  assert.equal(dataset.frames.get(2021).find(x => x.id === 'other').value, 0);
});

test('未定義の参照、重複、欠損や分類付き入力を拒否する', () => {
  for (const record of [
    {...data.records[0], entity: 'unknown'},
    {...data.records[0], metric: 'unknown'},
    {...data.records[0]},
    {...data.records[0], time: 2023, value: null},
    {...data.records[0], time: 2023, category: 'x'}
  ]) {
    assert.throws(() => prepareDataset(meta, {...data, records: [...data.records, record]}));
  }
  assert.throws(() => prepareDataset({...meta, chart: {metric: 'unknown'}}, data));
  assert.throws(() => prepareDataset(meta, {...data, records: data.records.filter(r => !(r.time === 2021 && r.entity === 'a' && r.metric === 'area'))}));
  assert.throws(() => prepareDataset(meta, {...data, records: data.records.filter(r => r.time !== 2021)}));
});

test('スライダーと再生は同じ連続時点を共有し、停止位置を保つ', () => {
  const events = [];
  let callback, clock = 0;
  const timeline = createTimeline([2020, 2021, 2022], (...x) => events.push(x), {
    schedule: cb => { callback = cb; return 1; }, cancel: () => {}, secondsPerYear: 1
  });
  timeline.seek(2020.5);
  assert.deepEqual(events.at(-1), [2020.5, false]);
  timeline.play();
  callback(clock);
  clock = 250; callback(clock);
  assert.deepEqual(events.at(-1), [2020.75, true]);
  timeline.pause();
  assert.deepEqual(events.at(-1), [2020.75, false]);
  timeline.play();
  callback(clock);
  clock = 2000; callback(clock);
  assert.deepEqual(events.at(-1), [2022, false]);
  timeline.play();
  assert.deepEqual(events.at(-1), [2020, true]);
  assert.throws(() => timeline.seek(2023), RangeError);
  timeline.destroy();
});

test('初回フレームの時刻がボタン押下時より古くても再生が進む', () => {
  const events = [];
  let callback;
  const timeline = createTimeline([2020, 2021], (...event) => events.push(event), {
    schedule: cb => { callback = cb; return 1; }, cancel: () => {}, secondsPerYear: 1
  });
  timeline.play();
  callback(99);
  assert.deepEqual(events.at(-1), [2020, true]);
  callback(199);
  assert.deepEqual(events.at(-1), [2020.1, true]);
  timeline.destroy();
});

test('観測時点間の表示値を時間に比例させ、元データを変えない', async () => {
  const {valuesAt} = await import('../web/js/renderer.js');
  const dataset = prepareDataset(meta, data);
  assert.equal(valuesAt(dataset, 2020.5).find(x => x.id === 'a').value, 90);
  assert.equal(valuesAt(dataset, 2021).find(x => x.id === 'a').value, 80);
  assert.equal(dataset.frames.get(2020).find(x => x.id === 'a').value, 100);
  assert.throws(() => valuesAt(dataset, 2023), RangeError);
});

test('欠損の前後は掲載値を保ち、上下の位置を動かす', async () => {
  const {valuesAt, layoutAt, createRenderer} = await import('../web/js/renderer.js');
  const m = {...meta, chart: {metric: 'area'}};
  const d = {entities: [{id: 'a', name: 'A', kind: 'item'}, {id: 'b', name: 'B', kind: 'item'}], metrics: [{id: 'area', name: '面積', unit: 'ha'}], records: [
    {time: 2020, entity: 'a', metric: 'area', value: 80}, {time: 2020, entity: 'b', metric: 'area', value: 0},
    {time: 2021, entity: 'a', metric: 'area', value: null, status: 'unlisted'}, {time: 2021, entity: 'b', metric: 'area', value: 10},
    {time: 2022, entity: 'a', metric: 'area', value: 90}, {time: 2022, entity: 'b', metric: 'area', value: 20}
  ]};
  const ds = prepareDataset(m, d);
  assert.deepEqual(valuesAt(ds, 2020).find(x => x.id === 'b').value, 0);
  assert.deepEqual(valuesAt(ds, 2020.5).find(x => x.id === 'a'), {id: 'a', name: 'A', value: 80, sourceYear: 2020});
  assert.equal(valuesAt(ds, 2021).some(x => x.id === 'a'), false);
  assert.deepEqual(valuesAt(ds, 2021.5).find(x => x.id === 'a'), {id: 'a', name: 'A', value: 90, sourceYear: 2022});
  const before = layoutAt(ds, 2020.5).rows.find(x => x.id === 'a');
  const after = layoutAt(ds, 2021.5).rows.find(x => x.id === 'a');
  assert.ok(Math.abs(before.position - 1) < 1e-9);
  assert.ok(Math.abs(after.position - 1) < 1e-9);
  assert.deepEqual(layoutAt(ds, 2020.5), layoutAt(ds, 2020.5));
  const options = [];
  const renderer = createRenderer({}, {init: () => ({setOption: o => options.push(o), resize() {}, dispose() {}})}, ds);
  renderer.seek(2020.5);
  assert.ok(Math.abs(options.at(-1).series[0].data.find(x => x.id === 'a').value[1] - 1) < 1e-9);
  renderer.seek(2021);
  assert.equal(options.at(-1).series[0].data.some(x => x.id === 'a'), false);
  renderer.seek(2020.5);
  assert.ok(Math.abs(options.at(-1).series[0].data.find(x => x.id === 'a').value[1] - 1) < 1e-9);
  renderer.destroy();
});

test('描画は時点の値を順位順に渡し、対象IDを保持する', async () => {
  const {createRenderer} = await import('../web/js/renderer.js');
  const options = [];
  const chart = {setOption: value => options.push(value), resize() {}, dispose() {}};
  const renderer = createRenderer({}, {init: () => chart}, prepareDataset(meta, data));
  renderer.seek(2021);
  assert.deepEqual(options.at(-1).series[0].data.map(x => [x.id, x.value[0]]), [['b', 95], ['a', 80], ['c', 35], ['other', 0]]);
  renderer.destroy();
});

test('仕様書の数値形式の例は試作で読み込める', async () => {
  const spec = await readFile(new URL('../specification/specification_v0.1.0.md', import.meta.url), 'utf8');
  const section = spec.split('## 6.2 メタデータ')[1].split('## 6.4 項目識別子')[0];
  const blocks = [...section.matchAll(/```json\n([\s\S]*?)\n```/g)].map(match => JSON.parse(match[1]));
  assert.equal(blocks.length, 2);
  assert.deepEqual(prepareDataset(...blocks).times, [2020, 2021]);
});

test('アプリ起動時に最初の観測年を表示し、スライダー入力と描画が連動する', async () => {
  const nodes = new Map();
  const handlers = new Map();
  for (const id of ['title', 'description', 'source', 'chart', 'time', 'year', 'play', 'pause', 'error', 'controls']) {
    nodes.set(id, {textContent: '', value: '', hidden: false, setAttribute() {}, addEventListener(type, callback) { handlers.set(`${id}:${type}`, callback); }});
  }
  const options = [];
  let animationFrame;
  const saved = {document: globalThis.document, window: globalThis.window, fetch: globalThis.fetch, echarts: globalThis.echarts, requestAnimationFrame: globalThis.requestAnimationFrame, cancelAnimationFrame: globalThis.cancelAnimationFrame};
  try {
    globalThis.requestAnimationFrame = callback => { animationFrame = callback; return 1; };
    globalThis.cancelAnimationFrame = () => {};
    globalThis.document = {getElementById: id => nodes.get(id)};
    globalThis.window = {addEventListener() {}};
    globalThis.fetch = async url => ({ok: true, json: async () => url.endsWith('meta.json') ? meta : data});
    globalThis.echarts = {init: () => ({setOption: option => options.push(option), resize() {}, dispose() {}})};
    await import('../web/js/app.js');
    assert.equal(nodes.get('error').textContent, '');
    assert.equal(nodes.get('year').textContent, '2020年');
    assert.equal(Number(nodes.get('time').value), 2020);
    assert.equal(options.at(-1).series[0].data.find(row => row.id === 'a').value[0], 100);
    handlers.get('play:click')();
    assert.equal(nodes.get('play').disabled, true);
    animationFrame(99);
    animationFrame(219);
    assert.equal(Number(nodes.get('time').value), 2020.1);
    assert.match(nodes.get('year').textContent, /2020\.10年/);
    handlers.get('pause:click')();
    assert.equal(nodes.get('play').disabled, false);
    nodes.get('time').value = '2020.5';
    handlers.get('time:input')();
    assert.match(nodes.get('year').textContent, /2020\.50年（表示上の補間）/);
    assert.equal(options.at(-1).series[0].data.find(row => row.id === 'a').value[0], 90);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
  }
});

test('順位逆転の位置は時点に応じて連続し、観測年では値順になる', async () => {
  const {layoutAt} = await import('../web/js/renderer.js');
  const ds = {times: [2020, 2021], frames: new Map([
    [2020, [{id: 'a', name: 'A', value: 100}, {id: 'b', name: 'B', value: 20}]],
    [2021, [{id: 'a', name: 'A', value: 10}, {id: 'b', name: 'B', value: 90}]]
  ])};
  const positions = time => Object.fromEntries(layoutAt(ds, time).rows.map(row => [row.id, row.position]));
  assert.deepEqual(positions(2020), {a: 0, b: 1});
  assert.deepEqual(positions(2020.25), {a: 0, b: 1});
  const middle = positions(2020.5);
  assert.ok(Math.abs(middle.a - .5) < 1e-9);
  assert.ok(Math.abs(middle.b - .5) < 1e-9);
  assert.deepEqual(positions(2020.75), {b: 0, a: 1});
  assert.deepEqual(positions(2021), {b: 0, a: 1});
  assert.deepEqual(positions(2020.25), {a: 0, b: 1});
});

test('EChartsのSVG出力に棒・名前・実測ゼロを描き、出現前は未掲載を描かない', async () => {
  const echarts = await import('echarts');
  const {createRenderer} = await import('../web/js/renderer.js');
  const m = {...meta, chart: {metric: 'area'}};
  const d = {entities: [{id: 'a', name: 'Alpha', kind: 'item'}, {id: 'b', name: 'Beta', kind: 'item'}], metrics: [{id: 'area', name: 'Area', unit: 'ha'}], records: [
    {time: 2020, entity: 'a', metric: 'area', value: 0}, {time: 2020, entity: 'b', metric: 'area', value: null, status: 'unlisted'},
    {time: 2021, entity: 'a', metric: 'area', value: 2}, {time: 2021, entity: 'b', metric: 'area', value: 10}
  ]};
  let chart;
  const renderer = createRenderer(null, {init: () => chart = echarts.init(null, null, {renderer: 'svg', ssr: true, width: 900, height: 380})}, prepareDataset(m, d));
  renderer.seek(2020);
  assert.match(chart.renderToSVGString(), /Alpha/);
  assert.doesNotMatch(chart.renderToSVGString(), /Beta/);
  renderer.seek(2020.75);
  const svg = chart.renderToSVGString();
  assert.match(svg, /Beta/);
  assert.match(svg, /2021年の値/);
  assert.match(svg, /#5470c6/);
  renderer.destroy();
});

test('交差時点を中心に300msで順位を入れ替え、値は線形に変わる', async () => {
  const {layoutAt} = await import('../web/js/renderer.js');
  const ds = {times: [2020, 2021], frames: new Map([
    [2020, [{id: 'a', name: 'A', value: 100}, {id: 'b', name: 'B', value: 60}]],
    [2021, [{id: 'a', name: 'A', value: 20}, {id: 'b', name: 'B', value: 140}]]
  ])};
  const position = (t, id, options) => layoutAt(ds, t, options).rows.find(r => r.id === id).position;
  assert.equal(position(2020.125, 'a'), 0);
  assert.ok(Math.abs(position(2020.25, 'a') - .5) < 1e-9);
  assert.equal(position(2020.375, 'a'), 1);
  assert.equal(layoutAt(ds, 2020.25).rows.find(r => r.id === 'a').value, 80);
  assert.ok(Math.abs(position(2020.25, 'a', {rankMoveMs: 600}) - .5) < 1e-9);
  assert.ok(position(2020.125, 'a', {rankMoveMs: 600}) > 0);
  assert.deepEqual(layoutAt(ds, 2020.25), layoutAt(ds, 2020.25));
});

test('年境界付近の交差は年をまたいで300msを保つ', async () => {
  const {layoutAt} = await import('../web/js/renderer.js');
  const ds = {times: [2020, 2021, 2022], frames: new Map([
    [2020, [{id: 'a', name: 'A', value: 100}, {id: 'b', name: 'B', value: 5}]],
    [2021, [{id: 'a', name: 'A', value: 0}, {id: 'b', name: 'B', value: 5}]],
    [2022, [{id: 'a', name: 'A', value: -100}, {id: 'b', name: 'B', value: 5}]]
  ])};
  const position = layoutAt(ds, 2021).rows.find(row => row.id === 'a').position;
  assert.ok(position > .5 && position < 1);
  assert.equal(layoutAt(ds, 2021.1).rows.find(row => row.id === 'a').position, 1);
});

test('設定は時間を独立して指定し、不正値を拒否する', async () => {
  const {resolveSettings} = await import('../web/js/settings.js');
  assert.deepEqual(resolveSettings(), {millisecondsPerYear: 1200, rankMoveMs: 300, appearanceMs: 400, valueInterpolation: 'linear', movementEasing: 'ease-in-out'});
  assert.equal(resolveSettings({appearanceMs: 900}).rankMoveMs, 300);
  for (const settings of [{rankMoveMs: 0}, {millisecondsPerYear: Infinity}, {appearanceMs: -1}, {movementEasing: 'unknown'}]) assert.throws(() => resolveSettings(settings));
});

test('同時交差と連続する操作は安定し、同時点は同じ位置を返す', async () => {
  const {layoutAt} = await import('../web/js/renderer.js');
  const ds = {times: [2020, 2021], frames: new Map([
    [2020, [{id: 'a', name: 'A', value: 30}, {id: 'b', name: 'B', value: 20}, {id: 'c', name: 'C', value: 10}]],
    [2021, [{id: 'a', name: 'A', value: 10}, {id: 'b', name: 'B', value: 20}, {id: 'c', name: 'C', value: 30}]]
  ])};
  const start = layoutAt(ds, 2020.5);
  assert.deepEqual(start.rows.map(row => row.id), ['a', 'b', 'c']);
  for (const row of start.rows) assert.ok(Math.abs(row.position - 1) < 1e-9);
  layoutAt(ds, 2020.8);
  layoutAt(ds, 2020.2);
  assert.deepEqual(layoutAt(ds, 2020.5), start);
});

test('出現と消失は順位移動とは別の400msで滑らかに動く', async () => {
  const {layoutAt} = await import('../web/js/renderer.js');
  const ds = {times: [2020, 2021], frames: new Map([
    [2020, [{id: 'a', name: 'A', value: 80}]],
    [2021, [{id: 'b', name: 'B', value: 90}]]
  ])};
  assert.deepEqual(layoutAt(ds, 2020.3).rows.map(row => row.id), ['a']);
  const halfway = layoutAt(ds, 2020.5).rows;
  assert.equal(halfway.length, 2);
  assert.equal(halfway.find(row => row.id === 'a').value, 80);
  assert.equal(halfway.find(row => row.id === 'b').value, 90);
  assert.deepEqual(layoutAt(ds, 2020.7).rows.map(row => row.id), ['b']);
  assert.equal(layoutAt(ds, 2020.3, {appearanceMs: 800}).rows.length, 2);
});

test('可変軸は急増減・負値・欠損の値を含み、時点から連続して求まる', async () => {
  const {axisAt, valuesAt} = await import('../web/js/renderer.js');
  const ds = {times: [2020, 2021, 2022, 2023], frames: new Map([
    [2020, [{id: 'a', name: 'A', value: 0}]],
    [2021, [{id: 'a', name: 'A', value: 1000}]],
    [2022, [{id: 'a', name: 'A', value: -2000}, {id: 'b', name: 'B', value: 5000}]],
    [2023, []]
  ])};
  for (let i = 0; i <= 300; i++) {
    const time = 2020 + i / 100;
    const axis = axisAt(ds, time);
    assert.ok(axis.min < axis.max);
    for (const row of valuesAt(ds, time)) assert.ok(row.value >= axis.min && row.value <= axis.max);
  }
  const before = axisAt(ds, 2021 - 1e-7), at = axisAt(ds, 2021), after = axisAt(ds, 2021 + 1e-7);
  assert.ok(Math.abs(before.max - at.max) < .01 && Math.abs(after.max - at.max) < .01);
  axisAt(ds, 2022.5);
  assert.deepEqual(axisAt(ds, 2021.25), axisAt(ds, 2021.25));
  const zeros = {times: [2020, 2021], frames: new Map([[2020, [{id:'z', value:0}]], [2021, [{id:'z', value:0}]]])};
  assert.deepEqual(axisAt(zeros, 2020.5), {min: 0, max: 1});
  assert.throws(() => axisAt(ds, 2024), RangeError);
});

test('横軸線は棒の上ではなくグラフ下端に置かれる', async () => {
  const echarts = await import('echarts');
  const {createRenderer} = await import('../web/js/renderer.js');
  let chart;
  const renderer = createRenderer(null, {init: () => chart = echarts.init(null, null, {renderer:'svg', ssr:true, width:900, height:380})}, prepareDataset(meta, data));
  renderer.seek(2020);
  const svg = chart.renderToSVGString();
  assert.match(svg, /M120 342\.5L750 342\.5/);
  assert.doesNotMatch(svg, /M120 38\.5L750 38\.5/);
  renderer.seek(2020.1234);
  const labels = [...chart.renderToSVGString().matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map(match => match[1]);
  assert.ok(labels.every(label => !/\d\.\d{7,}/.test(label)));
  renderer.destroy();
});
