import {prepareDataset} from './data.js';
import {createTimeline} from './timeline.js';
import {createRenderer} from './renderer.js';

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
  const renderer = createRenderer(byId('chart'), globalThis.echarts, dataset);
  const slider = byId('time');
  slider.max = dataset.times.length - 1;
  const timeline = createTimeline(dataset.times, (time, index, playing) => {
    renderer.seek(time);
    slider.value = index;
    slider.setAttribute('aria-valuetext', `${time}年`);
    byId('year').textContent = `${time}年`;
    byId('play').disabled = playing;
    byId('pause').disabled = !playing;
  });
  slider.addEventListener('input', () => timeline.seek(Number(slider.value)));
  byId('play').addEventListener('click', () => timeline.play());
  byId('pause').addEventListener('click', () => timeline.pause());
  window.addEventListener('resize', () => renderer.resize());
  timeline.seek(0);
} catch (error) {
  byId('error').textContent = error.message;
  byId('controls').hidden = true;
}
