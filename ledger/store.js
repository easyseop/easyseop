// 원장 파일과 git을 읽는다. 계산은 하지 않는다.
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const REPO = path.resolve(__dirname, '..');
const DATA = path.resolve(process.env.LEDGER_DATA || path.join(REPO, 'ledger-data'));
const file = (name) => path.join(DATA, name);

function git(...args) {
  return execFileSync('git', ['-C', REPO, '-c', 'core.quotepath=off', ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
}

// 원장은 대화에서 나온 자료다. 저장소에 올라갈 수 있는 자리이면 쓰지 않는다.
function assertPrivate() {
  const rel = path.relative(REPO, DATA);
  if (rel.startsWith('..') || path.isAbsolute(rel)) return;
  try { git('check-ignore', '-q', `${rel}/x`); } catch {
    throw new Error(`${rel}/ 가 버전 관리에서 빠져 있지 않습니다. .git/info/exclude 에 "${rel}/" 를 넣은 뒤 다시 실행해 주세요.`);
  }
  if (git('ls-files', '--', rel)) throw new Error(`${rel}/ 의 파일이 이미 저장소에 들어 있습니다. 먼저 빼 주세요.`);
}

function readLines(name) {
  if (!fs.existsSync(file(name))) return [];
  return fs.readFileSync(file(name), 'utf8').split('\n').map((s, i) => [s, i + 1]).filter(([s]) => s.trim()).map(([s, n]) => {
    try { return JSON.parse(s); } catch { throw new Error(`${name} ${n}번째 줄을 읽을 수 없습니다.`); }
  });
}
function writeLines(name, list) {
  fs.mkdirSync(DATA, { recursive: true });
  fs.writeFileSync(file(name), list.map((x) => JSON.stringify(x)).join('\n') + '\n');
}
const readJson = (name) => (fs.existsSync(file(name)) ? JSON.parse(fs.readFileSync(file(name), 'utf8')) : {});
const writeJson = (name, value) => { fs.mkdirSync(DATA, { recursive: true }); fs.writeFileSync(file(name), JSON.stringify(value, null, 2) + '\n'); };

// 짧은 변경 번호 → 시각. 시각은 원장에 적지 않고 git에서 읽는다.
function commitTimes(refs) {
  const times = {};
  for (const ref of new Set(refs.filter(Boolean))) {
    try { times[ref] = new Date(git('show', '-s', '--format=%cI', `${ref}^{commit}`)).toISOString(); } catch { times[ref] = null; }
  }
  return times;
}

function load() {
  const ledger = {
    project: readJson('project.json'),
    source: readJson('source.json'),
    messages: readLines('messages.jsonl'),
    asks: readLines('asks.jsonl'),
    requirements: readLines('requirements.jsonl'),
    results: readLines('results.jsonl'),
    checks: readLines('checks.jsonl'),
    decisions: readLines('decisions.jsonl'),
    guesses: readLines('guesses.jsonl'),
    agents: readLines('agents.jsonl'),
  };
  const times = commitTimes([...ledger.results.map((r) => r.commit), ...ledger.checks.map((c) => c.commit)]);
  ledger.results = ledger.results.map((r) => ({ ...r, at: r.commit ? times[r.commit] : r.at }));
  ledger.checks = ledger.checks.map((c) => ({ ...c, commit_at: c.commit ? times[c.commit] : null }));
  return ledger;
}

module.exports = { REPO, DATA, file, git, assertPrivate, readLines, writeLines, readJson, writeJson, load };
