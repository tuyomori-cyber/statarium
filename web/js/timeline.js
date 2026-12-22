// 時間を唯一の状態として、再生とスライダーの両方から同じ描画を呼ぶ。
export function createTimeline(times, onChange, options = {}) {
  const now = options.now ?? (() => performance.now());
  const schedule = options.schedule ?? (callback => requestAnimationFrame(callback));
  const cancel = options.cancel ?? (id => cancelAnimationFrame(id));
  const secondsPerYear = options.secondsPerYear ?? 1.2;
  const first = times[0], last = times.at(-1);
  let time = first, frame = null, playing = false, previous = null;
  const emit = () => onChange(time, playing);
  const tick = timestamp => {
    if (!playing) return;
    if (previous !== null) time = Math.min(last, time + (timestamp - previous) / (secondsPerYear * 1000));
    previous = timestamp;
    if (time >= last) { playing = false; frame = null; previous = null; emit(); return; }
    emit();
    frame = schedule(tick);
  };
  const pause = () => {
    if (frame !== null) cancel(frame);
    frame = null; playing = false; previous = null; emit();
  };
  return {
    seek(next) {
      if (!Number.isFinite(next) || next < first || next > last) throw new RangeError('時点が範囲外です。');
      time = next;
      if (playing) previous = now();
      emit();
    },
    play() {
      if (playing || first === last) return;
      if (time >= last) time = first;
      playing = true; previous = now(); emit(); frame = schedule(tick);
    },
    pause,
    destroy() { if (frame !== null) cancel(frame); frame = null; playing = false; previous = null; }
  };
}
