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

test('欠損の前後は掲載値の長さを保ち、透明度だけを変える', async () => {
  const {valuesAt, createRenderer} = await import('../web/js/renderer.js');
  const m = {...meta, chart: {metric: 'area'}};
  const d = {entities: [{id: 'a', name: 'A', kind: 'item'}, {id: 'b', name: 'B', kind: 'item'}], metrics: [{id: 'area', name: '面積', unit: 'ha'}], records: [
    {time: 2020, entity: 'a', metric: 'area', value: 80}, {time: 2020, entity: 'b', metric: 'area', value: 0},
    {time: 2021, entity: 'a', metric: 'area', value: null, status: 'unlisted'}, {time: 2021, entity: 'b', metric: 'area', value: 10},
    {time: 2022, entity: 'a', metric: 'area', value: 90}, {time: 2022, entity: 'b', metric: 'area', value: 20}
  ]};
  const ds = prepareDataset(m, d);
  assert.deepEqual(valuesAt(ds, 2020).find(x => x.id === 'b').value, 0);
  assert.deepEqual(valuesAt(ds, 2020.5).find(x => x.id === 'a'), {id: 'a', name: 'A', value: 80, opacity: .5, sourceYear: 2020});
  assert.equal(valuesAt(ds, 2021).some(x => x.id === 'a'), false);
  assert.deepEqual(valuesAt(ds, 2021.5).find(x => x.id === 'a'), {id: 'a', name: 'A', value: 90, opacity: .5, sourceYear: 2022});
  const options = [];
  const renderer = createRenderer({}, {init: () => ({setOption: o => options.push(o), resize() {}, dispose() {}})}, ds);
  renderer.seek(2020.5);
  const out = options.at(-1);
  assert.equal(out.series[0].data[0].itemStyle.opacity, .5);
  assert.match(out.series[0].data[0].label.color, /0\.5/);
  assert.match(out.yAxis.data[0].textStyle.color, /0\.5/);
  assert.equal(out.series[0].data[0].sourceYear, 2020);
  renderer.seek(2021);
  assert.equal(options.at(-1).series[0].data.some(x => x.id === 'a'), false);
  renderer.seek(2020.5);
  assert.equal(options.at(-1).series[0].data[0].itemStyle.opacity, .5);
  renderer.destroy();
});

test('描画は時点の値を順位順に渡し、対象IDを保持する', async () => {
  const {createRenderer} = await import('../web/js/renderer.js');
  const options = [];
  const chart = {setOption: value => options.push(value), resize() {}, dispose() {}};
  const renderer = createRenderer({}, {init: () => chart}, prepareDataset(meta, data));
  renderer.seek(2021);
  assert.deepEqual(options.at(-1).series[0].data.map(x => [x.id, x.value]), [['b', 95], ['a', 80], ['c', 35], ['other', 0]]);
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
    assert.equal(options.at(-1).series[0].data.find(row => row.id === 'a').value, 100);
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
    assert.equal(options.at(-1).series[0].data.find(row => row.id === 'a').value, 90);
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete globalThis[key]; else globalThis[key] = value;
    }
  }
});
