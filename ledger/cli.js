#!/usr/bin/env node
// read: 대화 기록에서 새 말을 더한다 / check: 원장을 검사한다 / build: 페이지와 짧은 보고를 만든다
'use strict';
const fs = require('fs');
const path = require('path');
const store = require('./store');
const { findTranscript, readTranscript } = require('./transcript');
const { compute } = require('./compute');
const { check } = require('./check');
const { buildView, briefing, spokenLines } = require('./view');
const { render } = require('./page');

async function read() {
  const file = findTranscript(store.REPO);
  if (!file) throw new Error('대화 기록을 찾지 못했습니다. TRANSCRIPT 로 위치를 알려 주세요.');
  const found = await readTranscript(file);
  const known = new Map(store.readLines('messages.jsonl').map((m) => [m.line, m]));
  // 이미 나눈 갈래는 건드리지 않는다. 처음 보는 말은 갈래 없이 들어가 화면에 드러난다.
  const added = found.messages.filter((m) => !known.has(m.line));
  for (const m of added) known.set(m.line, { ...m, kind: null });
  store.writeLines('messages.jsonl', [...known.values()].sort((a, b) => a.line - b.line));
  store.writeLines('agents.jsonl', found.agents);
  store.writeJson('source.json', { read_at: new Date().toISOString(), unreadable_lines: found.unreadable });
  console.log(`하신 말 ${known.size}건(새로 더한 것 ${added.length}건), 맡긴 일 ${found.agents.length}건을 읽었습니다. 읽지 못한 줄은 ${found.unreadable}줄입니다.`);
}

// 날짜만 주면 한국 시각으로 그날 끝까지로 본다.
function parseUntil(value) {
  if (!value) return undefined;
  const t = new Date(/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T23:59:00+09:00` : value);
  if (Number.isNaN(t.getTime())) throw new Error('--until 은 2026-01-31 같은 날짜이거나 시각이어야 합니다.');
  return t.toISOString();
}

function build(ledger, until, out) {
  const model = compute(ledger, { until });
  const view = buildView(model, ledger);
  const text = briefing(view);
  if (text.length > 4) throw new Error('짧은 보고가 네 문장을 넘습니다.');
  const page = render(view);
  // 원장에 구어체 문장이 섞이면 페이지에 그대로 나온다. 만들기 전에 멈추고 알려 준다.
  const spoken = spokenLines(page + text.join('<br>'));
  if (spoken.length) throw new Error(`구어체 문장이 있습니다. 원장의 문장을 문어체로 고쳐 주세요.\n${spoken.join('\n')}`);
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'index.html'), page);
  fs.writeFileSync(path.join(out, 'briefing.txt'), text.join(' ') + '\n');
  if (!until) store.rememberShown(model.guesses, model.asOf);
  console.log(text.join(' '));
  console.log(`\n${path.join(out, 'index.html')}\n${path.join(out, 'briefing.txt')}`);
}

function option(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const command = process.argv[2];
  store.assertPrivate();
  if (command === 'read') return read();
  if (command !== 'check' && command !== 'build') {
    console.log('사용법: node ledger/cli.js read | check | build [--until 2026-01-31] [--out 폴더]');
    return undefined;
  }
  const ledger = store.load();
  const until = parseUntil(option('until'));
  const report = check(ledger);
  if (command === 'check') report.lines.forEach((l) => console.log(l));
  if (report.errors.length) {
    report.errors.forEach((e) => console.error(`고칠 것: ${e}`));
    process.exitCode = 1;
    return undefined;
  }
  if (command === 'check') { console.log('원장에서 어긋난 것을 찾지 못했습니다.'); return undefined; }
  const out = option('out') ? path.resolve(option('out')) : path.join(store.DATA, 'out');
  const inRepo = !path.relative(store.REPO, out).startsWith('..');
  if (inRepo && path.relative(store.DATA, out).startsWith('..')) throw new Error('페이지는 원장 폴더 밖의 저장소 안에 만들 수 없습니다.');
  return build(ledger, until, out);
}

main().catch((e) => { console.error(e.message); process.exitCode = 1; });
