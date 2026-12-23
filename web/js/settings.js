// 同じ設定を時間制御と描画に渡す。時間はミリ秒。
export const defaultSettings = Object.freeze({
  millisecondsPerYear: 1200,
  rankMoveMs: 300,
  appearanceMs: 400,
  valueInterpolation: 'linear',
  movementEasing: 'ease-in-out'
});

export function resolveSettings(options = {}) {
  const settings = {...defaultSettings, ...options};
  for (const key of ['millisecondsPerYear', 'rankMoveMs', 'appearanceMs']) {
    if (!Number.isFinite(settings[key]) || settings[key] <= 0) throw new RangeError(`${key} は正の有限数を指定してください。`);
  }
  if (settings.valueInterpolation !== 'linear' || settings.movementEasing !== 'ease-in-out') throw new RangeError('未対応の補間方式です。');
  return Object.freeze(settings);
}
