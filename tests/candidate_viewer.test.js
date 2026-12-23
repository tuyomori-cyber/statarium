import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';

const script = await readFile(new URL('../tools/candidate_viewer/viewer.js', import.meta.url), 'utf8');
const valid = (overrides = {}) => ({id:'p11-t1', pdf_page:11, title:'水稲 <img onerror=alert(1)>', year_heading_raw:'平成３０年産', years:[{raw:'平成３０年産', year:2018, kind:'産'}], warnings:[], format_supported:true, path:'workspace/extracted/source/page-11.txt', ...overrides});

function mockUI() {
  class Element {
    constructor(tag = '') { this.tag=tag; this.events={}; this.children=[]; this.attributes={}; this.textContent=''; this.value=''; this.hidden=false; this.disabled=false; }
    addEventListener(type, callback) { this.events[type]=callback; }
    append(...children) { this.children.push(...children); }
    replaceChildren(...children) { this.children=[...children]; }
    querySelectorAll(selector) { return selector === 'button' ? this.children.filter(child => child.tag === 'button') : []; }
    setAttribute(key, value) { this.attributes[key]=value; }
    set innerHTML(value) { throw new Error(`unsafe HTML: ${value}`); }
    focus() {} select() {}
  }
  const ids = ['file','message','filename','candidates','empty','detail','detail-id','detail-name','detail-heading-text','detail-years','detail-warnings','detail-path','detail-status','source','output','copy','command','copy-status'];
  const nodes = Object.fromEntries(ids.map(id => [id, new Element()]));
  const context = {document:{getElementById:id=>nodes[id], createElement:tag=>new Element(tag)}, navigator:{}, console};
  vm.runInNewContext(script, context);
  return {nodes, api:context.CandidateViewer};
}

async function load(nodes, data) {
  await nodes.file.events.change({target:{files:[{name:'候補.json', text:async()=>JSON.stringify(data)}]}});
}

test('一覧表示・詳細選択・コマンド生成は文字列をHTMLとして扱わない', async () => {
  const {nodes} = mockUI();
  const extracted = "workspace/extracted/a'b $(echo test)";
  await load(nodes, [valid({path: `${extracted}/page-11.txt`}), valid({id:'p11-t2', path: `${extracted}/page-11.txt`, title:'下段', years:[{raw:'令和４年産',year:2022,kind:'産'}]}), {pdf_page:12,path:'page-12.txt',status:'対象候補なし'}]);
  assert.equal(nodes.candidates.children.length, 3);
  assert.equal(nodes.candidates.children[0].children[1].textContent, '水稲 <img onerror=alert(1)>');
  assert.match(nodes.candidates.children[2].textContent, /対象候補なし/);
  nodes.candidates.children[0].events.click();
  assert.equal(nodes['detail-id'].textContent, 'PDF 11ページ / p11-t1');
  assert.equal(nodes['detail-heading-text'].textContent, '平成３０年産');
  assert.equal(nodes.source.value, extracted);
  nodes.source.value = extracted;
  nodes.output.value = 'workspace/extracted/新しい 出力';
  nodes.source.events.input();
  const expectedSource = "'workspace/extracted/a'\\''b $(echo test)'";
  assert.equal(nodes.command.value, `python3 tools/gifu_table_candidates.py format ${expectedSource} --candidate 'p11-t1' --output 'workspace/extracted/新しい 出力'`);
  assert.equal(nodes.copy.disabled, false);
  nodes.candidates.children[1].events.click();
  assert.match(nodes.command.value, /p11-t2/);
  nodes.source.value = '別のフォルダ'; nodes.source.events.input();
  assert.equal(nodes.command.value, '');
  assert.match(nodes['copy-status'].textContent, /一致しません/);
  assert.match(nodes['detail-years'].textContent, /2022年/);
  nodes.candidates.children[0].events.click();
  assert.equal(nodes.source.value, '別のフォルダ');
});

test('不正な抽出元パスは自動入力しない', async () => {
  const {nodes} = mockUI();
  await load(nodes, [valid({path:'bad\npath/page-11.txt'})]);
  nodes.candidates.children[0].events.click();
  assert.equal(nodes.source.value, '');
});

test('警告・未対応・不正JSONは整形コマンドを作らない', async () => {
  const {nodes, api} = mockUI();
  await load(nodes, [valid({format_supported:false,warnings:['年不明']})]);
  nodes.candidates.children[0].events.click();
  nodes.source.value='source'; nodes.output.value='output'; nodes.source.events.input();
  assert.equal(nodes.command.value, '');
  assert.equal(nodes.copy.disabled, true);
  assert.match(nodes['detail-warnings'].textContent, /年不明/);
  for (const data of [[valid({id:'p11-t1;rm'})], [valid(),valid()], [valid({years:[{raw:'x',year:'2018',kind:'産'}]})], [valid({pdf_page:10})], {}]) {
    assert.throws(() => api.validateCandidates(data));
  }
  for (const path of ['','-option','bad\npath','bad\0path']) assert.throws(() => api.shellQuote(path));
  await nodes.file.events.change({target:{files:[{name:'broken.json',text:async()=>'{'}]}});
  assert.match(nodes.message.textContent, /読み込めません/);
  assert.equal(nodes.candidates.children.length, 0);
});
