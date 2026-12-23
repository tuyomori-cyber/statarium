import {prepareDataset} from './data.js';
import {createTimeline} from './timeline.js';
import {createRenderer} from './renderer.js';
import {resolveSettings} from './settings.js';

const byId = id => document.getElementById(id);
try {
  const responses = await Promise.all(['../datasets/example/meta.json', '../datasets/example/data.json'].map(url => fetch(url)));
  if (responses.some(r => !r.ok)) throw new Error('データを読み込めません。');
  const [meta, data] = await Promise.all(responses.map(r => r.json()));
  const dataset = prepareDataset(meta, data);
  if (!globalThis.echarts) throw new Error('描画ライブラリを読み込めません。npm install を実行してください。');
  byId('title').textContent = meta.title;
  byId('description').textContent = meta.description || '';
  byId('source').textContent = `出典：${meta.source?.publisher || '未設定'} ${meta.source?.title || ''}`;
  const settings = resolveSettings(meta.chart?.animation);
  const renderer = createRenderer(byId('chart'), globalThis.echarts, dataset, settings);
  const slider = byId('time');
  slider.min = dataset.times[0];
  slider.max = dataset.times.at(-1);
  slider.step = 'any';
  const timeline = createTimeline(dataset.times, (time, playing) => {
    renderer.seek(time);
    slider.value = time;
    const observed = dataset.frames.has(time);
    const label = observed ? `${time}年` : `${time.toFixed(2)}年（表示上の補間）`;
    slider.setAttribute('aria-valuetext', label);
    byId('year').textContent = label;
    byId('play').disabled = playing;
    byId('pause').disabled = !playing;
  }, settings);
  slider.addEventListener('input', () => timeline.seek(Number(slider.value)));
  byId('play').addEventListener('click', () => timeline.play());
  byId('pause').addEventListener('click', () => timeline.pause());
  window.addEventListener('resize', () => renderer.resize());
  timeline.seek(dataset.times[0]);
} catch (error) {
  byId('error').textContent = error.message;
  byId('controls').hidden = true;
}
