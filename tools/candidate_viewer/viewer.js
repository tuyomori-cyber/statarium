'use strict';

// CLIの出力をデータとして扱い、画面からコマンドを実行しない。
(function () {
  function validateCandidates(data) {
    if (!Array.isArray(data)) throw new Error('候補一覧はJSON配列である必要があります。');
    const ids = new Set();
    return data.map((item, index) => {
      if (!item || typeof item !== 'object' || Array.isArray(item) || !Number.isSafeInteger(item.pdf_page) || item.pdf_page < 1 || typeof item.path !== 'string') {
        throw new Error(`${index + 1}件目のページ情報が不正です。`);
      }
      if (item.status === '対象候補なし' && item.id === undefined) return {pdf_page: item.pdf_page, path: item.path, status: item.status};
      if (typeof item.id !== 'string' || !/^p[1-9]\d*-t[1-9]\d*$/.test(item.id) || Number(item.id.match(/^p(\d+)-/)[1]) !== item.pdf_page || ids.has(item.id)) {
        throw new Error(`${index + 1}件目の候補IDが不正または重複しています。`);
      }
      ids.add(item.id);
      if (typeof item.title !== 'string' || typeof item.year_heading_raw !== 'string' || !Array.isArray(item.years) || !Array.isArray(item.warnings) || !item.warnings.every(x => typeof x === 'string') || typeof item.format_supported !== 'boolean') {
        throw new Error(`${item.id} の候補情報が不正です。`);
      }
      if (!item.years.every(y => y && typeof y === 'object' && !Array.isArray(y) && typeof y.raw === 'string' && (y.year === null || Number.isSafeInteger(y.year)) && typeof y.kind === 'string')) {
        throw new Error(`${item.id} の年情報が不正です。`);
      }
      return {id: item.id, pdf_page: item.pdf_page, title: item.title, year_heading_raw: item.year_heading_raw, years: item.years.map(y => ({raw:y.raw, year:y.year, kind:y.kind})), warnings: [...item.warnings], format_supported: item.format_supported, path: item.path};
    });
  }
  function shellQuote(value) {
    if (typeof value !== 'string' || !value.trim()) throw new Error('抽出済みページのフォルダと新規出力フォルダを入力してください。');
    if (/[\x00-\x1f\x7f]/.test(value)) throw new Error('フォルダ名に改行や制御文字は使えません。');
    if (value.startsWith('-')) throw new Error('「-」で始まるフォルダ名は ./ を付けて指定してください。');
    return "'" + value.replace(/'/g, "'\\''") + "'";
  }
  function sourceDirectory(candidate) {
    if (typeof candidate.path !== 'string') throw new Error('候補の抽出元ページを確認できません。');
    const slash = candidate.path.lastIndexOf('/');
    const filename = candidate.path.slice(slash + 1);
    if (filename !== 'page.txt' && filename !== `page-${candidate.pdf_page}.txt`) throw new Error('候補のページファイル名を確認できません。');
    return slash < 0 ? '.' : slash === 0 ? '/' : candidate.path.slice(0, slash);
  }
  function buildCommand(candidate, source, output) {
    if (!candidate || typeof candidate.id !== 'string' || !/^p[1-9]\d*-t[1-9]\d*$/.test(candidate.id) || candidate.format_supported !== true || candidate.warnings.length) throw new Error('整形対応の候補を選択してください。');
    const quotedSource = shellQuote(source), quotedOutput = shellQuote(output);
    const normalized = value => /^\/+$/u.test(value) ? '/' : value.replace(/\/+$/, '').replace(/^\.\//, '') || '.';
    const parent = sourceDirectory(candidate);
    if (normalized(source) !== normalized(parent)) throw new Error('抽出済みページのフォルダが候補の抽出元と一致しません。候補の詳細にあるページの親フォルダを入力してください。');
    return `python3 tools/gifu_table_candidates.py format ${quotedSource} --candidate ${shellQuote(candidate.id)} --output ${quotedOutput}`;
  }
  globalThis.CandidateViewer = Object.freeze({validateCandidates, shellQuote, buildCommand});
  if (typeof document === 'undefined') return;

  const el = id => document.getElementById(id);
  const state = {items: [], selected: null, loadId: 0};
  const text = (id, value) => { el(id).textContent = value; };
  const yearsText = item => item.years.length ? item.years.map(y => y.year === null ? '不明' : `${y.year}年${y.kind === '産' ? '産' : y.kind === '度' ? '度' : ''}`).join('・') : '不明';
  const canFormat = item => item && item.format_supported && item.warnings.length === 0;
  function refreshCommand() {
    el('copy').disabled = true; el('command').value = ''; text('copy-status', '');
    if (!state.selected || !el('source').value || !el('output').value) return;
    try { el('command').value = buildCommand(state.selected, el('source').value, el('output').value); el('copy').disabled = false; }
    catch (error) { text('copy-status', error.message); }
  }
  function select(item, button) {
    state.selected = item;
    if (!el('source').value) {
      try { const source = sourceDirectory(item); shellQuote(source); el('source').value = source; }
      catch { /* 不正なパスは自動入力しない。 */ }
    }
    for (const node of el('candidates').querySelectorAll('button')) node.setAttribute('aria-pressed', String(node === button));
    el('detail').hidden = false;
    text('detail-id', `PDF ${item.pdf_page}ページ / ${item.id}`);
    text('detail-name', item.title);
    text('detail-heading-text', item.year_heading_raw);
    text('detail-years', item.years.length ? item.years.map(y => `${y.raw} → ${y.year === null ? '不明' : y.year + '年'}`).join(' / ') : '不明');
    text('detail-warnings', item.warnings.length ? item.warnings.join(' / ') : 'なし（原本との照合は必要）');
    text('detail-path', item.path);
    const label = canFormat(item) ? '整形に対応' : item.warnings.length ? '警告あり・要確認' : '整形は未対応';
    text('detail-status', label); el('detail-status').className = `badge${canFormat(item) ? '' : item.warnings.length ? ' warn' : ' unsupported'}`;
    refreshCommand();
  }
  function show(items) {
    state.items = items; state.selected = null; el('detail').hidden = true;
    el('candidates').replaceChildren(); el('empty').hidden = items.length > 0;
    if (!items.length) { text('empty', '候補はありません。'); refreshCommand(); return; }
    for (const item of items) {
      if (!item.id) {
        const div = document.createElement('div'); div.className = 'empty'; div.textContent = `PDF ${item.pdf_page}ページ：対象候補なし`; el('candidates').append(div); continue;
      }
      const button = document.createElement('button'); button.type = 'button'; button.className = 'candidate'; button.setAttribute('aria-pressed', 'false');
      const page = document.createElement('span'); page.className = 'candidate-page'; page.textContent = `PDF ${item.pdf_page}ページ / ${item.id}`;
      const title = document.createElement('span'); title.className = 'candidate-title'; title.textContent = item.title;
      const years = document.createElement('span'); years.className = 'candidate-years'; years.textContent = yearsText(item);
      const badge = document.createElement('span'); badge.className = `badge${canFormat(item) ? '' : item.warnings.length ? ' warn' : ' unsupported'}`;
      badge.textContent = canFormat(item) ? '整形に対応' : item.warnings.length ? '警告あり・要確認' : '整形は未対応';
      button.append(page, title, years, badge); button.addEventListener('click', () => select(item, button)); el('candidates').append(button);
    }
    refreshCommand();
  }
  el('file').addEventListener('change', async event => {
    const id = ++state.loadId, file = event.target.files[0];
    show([]); text('message', ''); text('filename', file ? file.name : '未選択');
    if (!file) return;
    try {
      const items = validateCandidates(JSON.parse(await file.text()));
      if (id !== state.loadId) return;
      show(items); el('message').className = 'message ok'; text('message', `${items.length}件のページ・候補情報を読み込みました。`);
    } catch (error) {
      if (id !== state.loadId) return;
      el('message').className = 'message'; text('message', `読み込めません：${error.message}`);
    }
  });
  for (const id of ['source', 'output']) el(id).addEventListener('input', refreshCommand);
  el('copy').addEventListener('click', async () => {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('コピー機能を利用できません。');
      await navigator.clipboard.writeText(el('command').value); text('copy-status', 'コピーしました。');
    } catch { el('command').focus(); el('command').select(); text('copy-status', 'テキストを選択しました。手動でコピーしてください。'); }
  });
})();
