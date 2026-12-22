export function createTimeline(times, onChange, interval = 1200) {
  let index = 0, timer = null;
  const emit = () => onChange(times[index], index, timer !== null);
  const pause = () => { if (timer !== null) clearInterval(timer); timer = null; emit(); };
  return {
    seek(next) { if (!Number.isInteger(next) || next < 0 || next >= times.length) throw new RangeError('時点が範囲外です。'); index = next; emit(); },
    play() {
      if (timer !== null || times.length < 2) return;
      if (index === times.length - 1) index = 0;
      timer = setInterval(() => { index++; if (index >= times.length - 1) { index = times.length - 1; pause(); } else emit(); }, interval);
      emit();
    },
    pause,
    destroy() { if (timer !== null) clearInterval(timer); timer = null; }
  };
}
