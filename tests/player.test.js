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
});

test('時点移動と再生・一時停止・終点が一貫する', async () => {
  const events = [];
  const timeline = createTimeline([2020, 2021, 2022], (...x) => events.push(x), 15);
  timeline.seek(1);
  assert.deepEqual(events.at(-1), [2021, 1, false]);
  timeline.play();
  await new Promise(resolve => setTimeout(resolve, 40));
  assert.deepEqual(events.at(-1), [2022, 2, false]);
  timeline.play();
  assert.deepEqual(events.at(-1), [2020, 0, true]);
  timeline.pause();
  assert.deepEqual(events.at(-1), [2020, 0, false]);
  assert.throws(() => timeline.seek(3), RangeError);
  timeline.destroy();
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
