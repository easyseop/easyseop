#!/usr/bin/env node
/*
 * thread — AI 세션이 Thread에 직접 읽고 쓰는 명령 도구. 의존성 없음(Node 22+).
 *   THREAD_URL  서버 주소 (기본 http://127.0.0.1:8770)
 *   THREAD_USER 기록하는 주체의 사용자 id (예: ai_claude)
 * 코드 변경 번호와 시험 결과는 사람이나 AI가 적지 않는다. 이 도구가 저장소와 시험 명령에서 직접 읽어 붙인다.
 */
'use strict';
const { execSync, spawnSync } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const URL_BASE = (process.env.THREAD_URL || 'http://127.0.0.1:8770').replace(/\/+$/, '');
const USER = process.env.THREAD_USER || '';
const STATUS = { todo: '시작 전', doing: '진행 중', blocked: '막힘', hold: '보류', done: '완료' };

const HELP = `thread — Thread에 읽고 쓰는 명령 도구

읽기
  thread inbox                         나에게 온 결정 대기·인계받은 업무
  thread show <업무>                   업무 하나의 인계 내용, 검증 단계와 근거, 결정 대기 내용, 최근 기록
  thread changes                       미확인 변경(요구사항별). 읽기만 하며 확인 처리하지 않는다
  thread projects                      내가 속한 프로젝트 목록
  thread project <프로젝트>            요구사항과 업무 목록(요구사항 id 포함)
  thread people <프로젝트>             구성원 목록(사용자 id 포함)

쓰기
  thread new --req <요구사항> --title "…" --goal "…" --criteria "…" [--criteria "…"] --next "…" [--check]
  thread note <업무> "내용"            메모(업무 안에만 남고 변경 목록에는 올라가지 않음)
  thread state <업무> "진행 상황" [--next "다음 조치"] [--status doing|blocked|hold --reason "사유"]
                                       완료된 업무를 다시 열 때는 --status doing --next "다음 조치"를 함께 적는다.
  thread impl <업무> "내용" [--evidence "근거"] [--test "시험 명령"]
                                       업무 담당자만 남길 수 있다. 마지막 show 뒤에 나온 통과나 완료를 되돌리게 되면 먼저 알리고 멈춘다.
  thread verify <업무> pass|fail "내용" --evidence "근거" [--test "시험 명령"]
                                       --evidence는 꼭 적는다(무엇을 어떻게 확인했는지).
  thread request-review <업무> --to <사용자> ["메모"] [--do "요청 내용"]
                                       실사용자 검증·운영 배포가 실패한 업무에서는 그 단계를 다시 요청한다(사람에게만).
  thread handoff <업무> --to <사용자> --do "인계 후 조치" ["메모"]
  thread ask <업무> --question "…" --reason "막힘 사유" --owner <사람> --option "이름|영향|선택 시 다음 조치|담당자" … [--recommend 1] [--why "결정이 필요한 이유"]
                                       --recommend는 추천할 선택지의 차례(1부터).
  thread done <업무> [--allow-mismatch] 완료로 변경(제3자 검증이 통과해 있어야 함)
                                       통과가 구현 보고와 다른 코드 변경 번호에서 나왔거나, 같은 구현에 다른 사람의 실패가 남아 있으면 먼저 알리고 멈춘다.
  thread import <세션 파일> --req <요구사항> [--title "…"] [--criteria "…"] [--confirm]
                                       기존 Claude Code 세션(.jsonl)의 작업을 업무 한 건으로 가져온다.
                                       --confirm 없이는 가져올 내용만 보여 주고 저장하지 않는다.

<업무>는 업무 id 또는 제목의 일부, <프로젝트>는 id 또는 이름, <요구사항>은 id 또는 이름의 일부, <사용자>는 id 또는 이름("김지수(정보보안팀)"처럼 소속을 붙일 수 있음).
여러 건이 맞으면 후보를 보여 주고 멈춘다. 추측해서 고르지 않는다.
verify는 thread show로 확인한 완료 조건과 구현 보고에 대해서만 남길 수 있다. 확인한 뒤 바뀌었으면 다시 show 한다.
응답을 받지 못한 명령을 다시 실행하면 반영 여부를 먼저 확인하고, 반영되어 있었으면 다시 저장하지 않는다. 같은 내용을 새로 저장하려면 --again.
구현 보고와 검증은 커밋되지 않은 변경이 있으면 거절한다(근거가 실제 변경과 달라지기 때문). 넘기려면 --allow-dirty. 넘긴 사실은 근거에 남는다.
--test는 명령을 실행해 그 명령과 종료 코드를 근거에 남긴다. 시험 건수는 알아볼 수 있는 시험 도구의 요약이 있고 0으로 끝났을 때만 남는다.
검증한 코드 변경 번호가 구현 보고의 것과 다르면 저장은 되지만, 다르다는 사실이 결과와 기록에 보인다.`;

const AGAIN = process.argv.includes('--again');
// 저장된 글이나 세션 파일에 든 제어 문자가 터미널에서 실행되지 않게, 출력할 때 모두 뺀다(줄바꿈과 탭만 남김).
const plain = (x) => (typeof x === 'string' ? x.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '') : x);
for (const k of ['log', 'error']) { const o = console[k].bind(console); console[k] = (...a) => o(...a.map(plain)); }
function fail(msg, code) { console.error(msg); process.exit(code || 1); }

function parse(argv) {
  const pos = [], opt = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--again') continue;
    if (a.startsWith('--')) {
      const k = a.slice(2), nxt = argv[i + 1];
      const v = ['allow-dirty', 'allow-mismatch', 'check', 'confirm'].includes(k) || nxt === undefined || nxt.startsWith('--') ? true : argv[++i]; // 값을 받지 않는 옵션은 뒤의 글을 삼키지 않는다
      if (k in opt) opt[k] = [].concat(opt[k], v); else opt[k] = v;
    } else pos.push(a);
  }
  return { pos, opt };
}
const list = (v) => (v === undefined ? [] : [].concat(v));

async function api(method, path, body, key) {
  const headers = { 'x-thread-user': USER };
  if (body) headers['content-type'] = 'application/json';
  if (key) headers['idempotency-key'] = key;
  let res;
  try { res = await fetch(URL_BASE + '/api/' + path, { method, headers, body: body ? JSON.stringify(body) : undefined }); }
  catch { const e = new Error('network'); e.network = true; throw e; }
  let data = {};
  try { data = await res.json(); } catch { /* 본문 없음 */ }
  // 중간 서버가 대신 답한 5xx(본문에 Thread의 오류 문장이 없음)는 응답을 받지 못한 것으로 다룬다. 반영 여부를 모른다.
  // Thread 서버가 직접 한 답에는 x-thread 표시가 있다. 표시가 없으면(중간 서버의 오류·로그인·차단 화면, 상태 코드와 무관) 반영 여부를 모른다.
  if (!res.headers.get('x-thread')) { const e = new Error('network'); e.network = true; throw e; }
  if (!res.ok) { const e = new Error(data.error || `요청 실패(${res.status})`); e.status = res.status; e.body = data; throw e; }
  return data;
}

// 저장마다 새 요청 키를 쓴다. 응답을 받지 못한 저장만 그 키를 기억해 두었다가, 같은 명령을 다시 실행하면
// 서버에 반영 여부를 묻고(반영됐으면 다시 보내지 않고) 반영되지 않았으면 같은 키로 다시 보낸다.
const PENDING_FILE = path.join(os.tmpdir(), `thread-cli-pending-${USER || 'x'}.json`);
// show로 본 시점의 완료 조건 차수와 구현 보고를 기억한다. verify는 "내가 본 것"에 대한 결과만 남긴다.
const SEEN_FILE = path.join(os.tmpdir(), `thread-cli-seen-${USER || 'x'}.json`);
const readSeen = () => { try { return JSON.parse(fs.readFileSync(SEEN_FILE, 'utf8')); } catch { return {}; } };
const markSeen = (t) => { const m = readSeen(); m[URL_BASE + '|' + t.id] = { criteria_version: t.criteria_version, latest_impl: t.latest_impl || null, rev: t.rev }; try { fs.writeFileSync(SEEN_FILE, JSON.stringify(m)); } catch { /* 기억하지 못하면 verify가 다시 show를 요구한다 */ } };
const readPending = () => { try { return JSON.parse(fs.readFileSync(PENDING_FILE, 'utf8')); } catch { return {}; } };
const writePending = (p) => { try { fs.writeFileSync(PENDING_FILE, JSON.stringify(p)); } catch { /* 기억하지 못해도 동작한다 */ } };
async function write(method, apiPath, body, task) {
  const stable = JSON.parse(JSON.stringify(body));
  delete stable.rev; delete stable.criteria_version; delete stable.seen_impl;
  const sig = crypto.createHash('sha256').update(URL_BASE + USER + method + apiPath + JSON.stringify(stable)).digest('hex').slice(0, 32);
  const pending = readPending();
  const prev = pending[sig];
  let key = prev ? prev.key : 'cli-' + crypto.randomUUID(); // 응답을 못 받은 시도가 있으면 그 키를 끝까지 쓴다
  try {
    if (prev && !AGAIN) {
      const r = await api('GET', 'saves/' + prev.key);
      if (r.applied) {
        delete pending[sig]; writePending(pending);
        const title = task ? task.title : typeof body.title === 'string' ? body.title : '';
        console.log(`지난번 실행(응답을 받지 못함)은 반영되어 있었습니다. 이번에는 다시 저장하지 않았습니다${title ? `: ${title}` : ''}.${r.summary ? '\n  당시 결과: ' + r.summary : ''}`);
        if (r.voided) console.log('  그 뒤 이 결과는 효력을 잃었습니다. thread show로 현재 상태를 확인해 주세요.');
        else if (r.changed_since) console.log('  그 뒤 업무가 바뀌었습니다. thread show로 현재 상태를 확인하고, 같은 내용을 새로 저장하려면 --again을 붙여 다시 실행해 주세요.');
        return null;
      }
    }
    if (prev && AGAIN) { key = 'cli-' + crypto.randomUUID(); }
    const out = await api(method, apiPath, body, key);
    if (prev) { delete pending[sig]; writePending(pending); }
    return out;
  } catch (e) {
    if (e.network) {
      pending[sig] = { key, rev: task ? task.rev : null }; writePending(pending);
      const title = task ? task.title : typeof body.title === 'string' ? body.title : '';
      fail(`서버에 연결하지 못했습니다. 반영 여부가 확인되지 않았습니다${title ? `: ${title}` : ''}. 같은 명령을 다시 실행하면 중복 없이 처리됩니다.`, 2);
    }
    if (prev) { delete pending[sig]; writePending(pending); }
    throw e;
  }
}

// 기존 Claude Code 세션 파일에서 사람이 요청한 것, 바뀐 파일, 마지막 보고를 뽑는다. 해석하지 않고 적힌 것만 옮긴다.
function readSession(file) {
  let raw; try { raw = fs.readFileSync(file, 'utf8'); } catch { fail(`세션 파일을 읽지 못했습니다: ${file}`); }
  const one = (x, n) => { const v = String(x).replace(/\s+/g, ' ').trim(); return v.length > n ? v.slice(0, n - 1) + '…' : v; };
  const s = { title: '', requests: [], firstRequest: '', files: [], commits: [], last: '', first: '', lastAt: '', branch: '', cwd: '', lines: 0 };
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (!o || typeof o !== 'object') continue;
    s.lines++;
    if (o.type === 'ai-title' && o.aiTitle) s.title = one(o.aiTitle, 200);
    if (o.isSidechain || !o.message) continue;
    if (o.timestamp) { if (!s.first) s.first = o.timestamp; s.lastAt = o.timestamp; }
    if (o.gitBranch) s.branch = o.gitBranch;
    if (o.cwd && !s.cwd) s.cwd = o.cwd;
    const c = o.message.content;
    const parts = typeof c === 'string' ? [{ type: 'text', text: c }] : Array.isArray(c) ? c : [];
    for (const part of parts) {
      if (o.type === 'user' && part.type === 'text' && !o.isMeta) {
        const t = String(part.text || '').trim();
        // 사람이 친 말만. 시스템이 끼워 넣은 알림·요약·명령 출력은 뺀다.
        if (t && !t.startsWith('<') && !t.startsWith('[') && !t.startsWith('This session is being continued') && !t.startsWith('Caveat:')) { if (!s.requests.length) s.firstRequest = t.slice(0, 4000); s.requests.push(one(t, 140)); }
      }
      if (o.type === 'user' && part.type === 'tool_result') {
        const t = typeof part.content === 'string' ? part.content : Array.isArray(part.content) ? part.content.map((x) => x.text || '').join('\n') : '';
        for (const m of t.matchAll(/^\[[^\]\s]+(?: \([^)]*\))? ([0-9a-f]{7,12})\] /gm)) if (!s.commits.includes(m[1])) s.commits.push(m[1]);
      }
      if (o.type === 'assistant' && part.type === 'tool_use' && part.input && typeof part.input.file_path === 'string' && /^(Edit|Write|NotebookEdit)$/.test(part.name)) {
        const f = s.cwd && part.input.file_path.startsWith(s.cwd + '/') ? part.input.file_path.slice(s.cwd.length + 1) : part.input.file_path;
        if (!s.files.includes(f)) s.files.push(f);
      }
      if (o.type === 'assistant' && part.type === 'text' && String(part.text || '').trim()) s.last = String(part.text).trim();
    }
  }
  if (!s.lines || (!s.requests.length && !s.last)) fail('Claude Code 세션 파일로 읽히지 않습니다. 사람이 요청한 내용과 AI의 보고를 찾지 못했습니다.');
  return s;
}
// 긴 글을 n자 안으로 줄일 때 낱말이나 문장 중간이 아니라 문장·줄이 끝나는 자리에서 자르고, 잘랐다는 표시(…)를 남긴다.
function cutWhole(text, n) {
  const lines = String(text).split(/\n+/).map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const all = lines.join(' ');
  if (all.length <= n) return all;
  let out = '';
  for (const u of lines.flatMap((l) => l.split(/(?<=[.!?。])\s+/))) { if ((out ? out.length + 1 : 0) + u.length > n - 2) break; out += (out ? ' ' : '') + u; }
  if (!out) { const head = all.slice(0, n - 2), sp = head.lastIndexOf(' '); out = sp > n / 2 ? head.slice(0, sp) : head; }
  return out + ' …';
}
function importBody(s, file) {
  const day = (x) => (x ? x.slice(0, 10) : '?');
  const L = [`기존 Claude Code 세션에서 가져옴 — ${path.basename(file)} (${day(s.first)}~${day(s.lastAt)}${s.branch ? `, 브랜치 ${s.branch}` : ''})`,
    '세션에 적힌 내용을 옮긴 것이며 확인된 결과가 아니다. 검증 단계는 채우지 않았다.', ''];
  L.push(`사람이 요청한 것 ${s.requests.length}건${s.requests.length > 8 ? '(처음 3건과 마지막 5건)' : ''}`);
  (s.requests.length > 8 ? s.requests.slice(0, 3).concat(s.requests.slice(-5)) : s.requests).forEach((r) => L.push(`- ${r}`));
  if (s.files.length) L.push('', `바뀐 파일 ${s.files.length}개: ${s.files.slice(0, 12).join(', ')}${s.files.length > 12 ? ' 외' : ''}`);
  if (s.commits.length) L.push(`세션에 보인 코드 변경 번호: ${s.commits.slice(-8).join(', ')}`);
  let body = L.join('\n');
  if (s.last) { const room = 1950 - body.length - 20; if (room > 80) body += '\n\nAI의 마지막 보고\n' + (s.last.length > room ? s.last.slice(0, room - 1) + '…' : s.last); }
  return body.slice(0, 2000);
}

// 이름으로 찾기. 여러 건이 맞으면 후보를 보여 주고 멈춘다.
async function resolveProject(ref) {
  const ps = (await api('GET', 'home')).projects;
  if (!ref) fail('프로젝트를 지정해 주세요.\n' + ps.map((p) => `  ${p.name} (id ${p.id})`).join('\n'));
  const hit = ps.filter((p) => p.id === ref || p.name === ref);
  const found = hit.length ? hit : ps.filter((p) => p.name.includes(ref));
  if (found.length === 1) return found[0];
  fail((found.length ? '여러 프로젝트가 해당합니다.' : `‘${ref}’에 해당하는 프로젝트를 찾지 못했습니다. 내 프로젝트:`) + '\n' + (found.length ? found : ps).map((p) => `  ${p.name} (id ${p.id})`).join('\n'));
}
// pool은 지정할 수 있는 사람. pool에는 없지만 구성원(all) 가운데 있는 사람을 지정하면 그대로 보내, 안 되는 이유를 서버가 답하게 한다.
// 요구사항: id 또는 이름의 일부. 여러 건이 맞으면 후보를 보여 주고 멈춘다.
async function resolveReq(ref) {
  const ps = (await api('GET', 'home')).projects, all = [], off = [];
  for (const p of ps) { const d = await api('GET', 'projects/' + p.id); d.milestones.forEach((m) => m.requirements.forEach((r) => all.push({ id: r.id, title: r.title, project: p.name }))); (d.later || []).forEach((r) => all.push({ id: r.id, title: r.title, project: p.name })); d.cancelled.forEach((r) => off.push({ id: r.id, title: r.title, project: p.name })); }
  const pick = (list) => { const hit = list.filter((r) => r.id === ref || r.title === ref); return hit.length ? hit : list.filter((r) => r.title.includes(ref)); };
  const live = pick(all), found = live.length ? live : pick(off); // 취소된 요구사항은 다른 것이 없을 때만 가리킨다. 거절 사유는 서버가 답한다
  if (found.length === 1) return found[0].id;
  if (!found.length) return ref; // 서버가 사유와 함께 거절한다
  fail('여러 요구사항이 해당합니다. 이름을 더 길게 적거나 id를 쓰세요.\n' + found.map((r) => `  ${r.title} — ${r.project} (요구사항 id ${r.id})`).join('\n'));
}
async function resolveUser(ref, pool, what, all) {
  if (ref && all) {
    const match = (list) => { const hit = list.filter((u) => u.id === ref || `${u.name}(${u.team})` === ref); return hit.length ? hit : list.filter((u) => u.name === ref); };
    if (!match(pool).length && match(all).length === 1) return match(all)[0].id;
  }
  if (!pool.length) fail(`${what}로 지정할 수 있는 사람이 없습니다. 이 업무를 열람할 수 있는 사람이 모두 이 업무를 맡았던 사람입니다.`);
  if (!ref) fail(`${what}를 지정해 주세요.\n` + pool.map((u) => `  ${u.name}(${u.team}) (id ${u.id})`).join('\n'));
  const hit = pool.filter((u) => u.id === ref || `${u.name}(${u.team})` === ref);
  const found = hit.length ? hit : pool.filter((u) => u.name === ref);
  if (found.length === 1) return found[0].id;
  fail((found.length ? `‘${ref}’ 이름이 여러 명입니다. 소속을 붙이거나 id를 쓰세요.` : `‘${ref}’에 해당하는 사람이 없습니다. 지정할 수 있는 사람:`) + '\n' + (found.length ? found : pool).map((u) => `  ${u.name}(${u.team}) (id ${u.id})`).join('\n'));
}

async function resolveTask(ref) {
  if (!ref) fail('업무를 지정해 주세요.');
  try { return (await api('GET', 'tasks/' + encodeURIComponent(ref))).task; } catch (e) { if (e.network) throw e; }
  const found = (await api('GET', 'search?q=' + encodeURIComponent(ref))).results.filter((t) => t.title.toLowerCase().includes(ref.toLowerCase()));
  if (found.length === 1) return (await api('GET', 'tasks/' + found[0].id)).task;
  if (!found.length) fail(`‘${ref}’에 해당하는 업무를 찾지 못했습니다.`);
  fail('여러 업무가 해당합니다. 제목을 더 길게 적거나 id를 쓰세요.\n' + found.map((t) => `  ${t.requirement.cancelled ? '[취소된 요구사항] ' : t.requirement.later ? '[후순위 요구사항] ' : ''}${t.title} (${t.id})`).join('\n'));
}

const sh = (cmd) => { try { return execSync(cmd, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return ''; } };
function gitProof(opt, optional, what) {
  const commit = sh('git rev-parse --short HEAD');
  if (optional && !opt.test) return null; // 코드와 무관한 검수에는 코드 변경 번호를 붙이지 않는다
  if (!commit) fail(`${what}에는 코드 변경 번호가 붙는데, 지금 위치는 git 저장소가 아니어서 읽을 수 없습니다. ${what === '검증 기록' ? '검증한' : '구현한'} 코드가 있는 git 저장소 안에서 다시 실행해 주세요. 기록은 남기지 않았습니다.`);
  if (sh('git status --porcelain') && !opt['allow-dirty']) {
    fail('커밋되지 않은 변경이 있습니다. 코드 변경 번호가 실제 변경을 가리키지 않게 되므로 먼저 커밋해 주세요. (넘기려면 --allow-dirty)');
  }
  return sh('git status --porcelain') ? { commit, dirty: true } : { commit }; // 넘겼다는 사실을 근거에 남긴다
}
// 시험 명령을 실행해 그 명령과 종료 코드를 근거로 삼는다. 건수는 알아볼 수 있는 시험 도구의 요약(node --test, pytest)이 있고
// 명령이 0으로 끝났을 때만 읽는다. 출력에 숫자가 보인다는 것만으로 건수를 지어내지 않는다.
function runTest(cmd) {
  console.log(`시험 실행: ${cmd}`);
  const r = spawnSync(cmd, { shell: true, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  if (r.status === null) fail('시험 명령이 끝까지 실행되지 않았습니다(중단됨). 기록을 남기지 않았습니다.');
  const out = (r.stdout || '') + '\n' + (r.stderr || '');
  const proof = { test_cmd: cmd, test_exit: r.status };
  const one = (re) => { const m = [...out.matchAll(re)]; return m.length === 1 ? +m[0][1] : null; };
  let passed = null, total = null;
  const nt = one(/^[#ℹ] tests (\d+)$/gm), np = one(/^[#ℹ] pass (\d+)$/gm), nf = one(/^[#ℹ] fail (\d+)$/gm);
  const py = [...out.matchAll(/^=+ (.*\b\d+ passed\b.*) in [\d.]+s.*=+$/gm)];
  if (nt !== null && np !== null && nf !== null && nt >= 1 && np + nf <= nt) { // node --test 요약
    passed = np; total = nt - (one(/^[#ℹ] skipped (\d+)$/gm) || 0) - (one(/^[#ℹ] todo (\d+)$/gm) || 0);
  } else if (py.length === 1) { // pytest 요약
    const n = (w) => +((py[0][1].match(new RegExp('(\\d+) ' + w + '\\b')) || [])[1] || 0);
    passed = n('passed'); total = passed + n('failed') + n('errors?');
  }
  if (passed === null || total < 1 || passed > total) {
    console.log(`시험 건수를 알아볼 수 없는 명령입니다. 근거에는 시험 건수 없이 명령과 종료 코드(${r.status})만 남습니다.`);
    return { proof, ok: r.status === 0 };
  }
  console.log(`시험 ${total}건 중 ${passed}건 통과 · 종료 코드 ${r.status}`);
  if (r.status === 0) Object.assign(proof, { test_passed: passed, test_total: total }); // 0으로 끝나지 않은 명령의 건수는 남기지 않는다
  return { proof, ok: r.status === 0 && passed === total };
}

const stamp = (iso) => iso.slice(0, 16).replace('T', ' ') + ' UTC';
// 진척 한마디. 현재 범위에 요구사항이 없는 것은 완료가 아니다.
const progressText = (g) => (g.state === 'none' ? '현재 범위의 요구사항 없음' : `요구사항 ${g.total}개 중 ${g.done}개 완료`);
const who = (u) => (u ? `${u.name}(${u.team})` : '없음');
// 완료의 근거가 될 통과가 구현 보고와 다른 코드 변경 번호에서 나왔으면, 저장하기 전에 알리고 멈춘다. 막지는 않는다.
function offCheck(t, opt) {
  if (t.status === 'done' || opt['allow-mismatch']) return;
  const of = (t.stages || []).find((s) => s.current && s.current.over_fail);
  if (of) fail(`‘${of.label}’ 통과는 같은 구현에 ${who(of.current.over_fail.by)} 님이 남긴 실패 결과가 있는 채로 나왔습니다(구현은 다시 보고되지 않았습니다). 완료로 바꾸지 않았습니다.\n실패한 점을 고쳐 다시 보고·검증받거나, 이대로 완료하려면 --allow-mismatch 를 붙여 다시 실행해 주세요(그 사실이 기록에 남습니다).`);
  const f = (t.stages || []).find((s) => s.key === 'func'), ag = f && f.state === 'pass' && f.current && f.current.against;
  if (ag && ag.mismatch) fail(`‘${f.label}’ 통과는 구현 보고(${ag.impl_commit.slice(0, 10)})와 다른 코드 변경 번호(${ag.commit.slice(0, 10)})에서 나온 결과입니다. 완료로 바꾸지 않았습니다.\n같은 코드에서 다시 검증받거나, 이대로 완료하려면 --allow-mismatch 를 붙여 다시 실행해 주세요(그 사실이 기록에 남습니다).`);
}
// 기록에 붙은 근거 한 줄: 코드 변경 번호, 시험 건수, 근거가 된 명령과 종료 코드, 구현 보고의 코드 변경 번호와 같은지.
function proofLine(x) {
  const p = x.proof || {}, parts = [];
  if (p.commit) parts.push(`코드 변경 번호 ${p.commit.slice(0, 10)}${p.dirty ? '(커밋되지 않은 변경 포함)' : ''}`);
  // 효력을 잃은 기록의 대조는 그 기록이 남겨질 때의 구현 보고가 기준이다.
  const then = x.void || x.is_current_criteria === false ? '당시 ' : '';
  if (x.against) parts.push(x.against.mismatch ? `${then}구현 보고(${x.against.impl_commit.slice(0, 10)})와 다름` : x.against.dirty ? `${then}구현 보고와 번호는 같으나 커밋되지 않은 변경이 섞여 있음` : `${then}구현 보고와 같음`);
  if (x.over_fail) parts.push(`같은 구현에 ${who(x.over_fail.by)} 님의 실패 결과가 있음(구현은 다시 보고되지 않음)`);
  if (p.test_total != null) parts.push(`시험 ${p.test_total}건 중 ${p.test_passed}건 통과`);
  if (p.basis) parts.push(p.basis);
  if (x.evidence && typeof x.kind === 'string') parts.push(x.evidence);
  return parts.join(' · ');
}
function printTask(t) {
  if (t.cancelled) { // 취소된 요구사항의 업무: 지금 할 일로 읽히지 않게 다음 조치를 적지 않는다
    console.log(`${t.title}\n  상위 요구사항이 취소되었습니다. 이어서 작업하지 마세요. 프로젝트의 사람 구성원이 요구사항을 복원하면 계속할 수 있습니다.\n  ${who(t.cancelled.by)} 취소 · ${stamp(t.cancelled.at)} · 취소 사유: ${t.cancelled.reason}\n  업무 담당자 ${who(t.assignee)} · ${t.project.name} › ${t.requirement.title}\n  (id ${t.id})`);
    return;
  }
  console.log(`${t.title}\n  상태 ${STATUS[t.status]} · 업무 담당자 ${who(t.assignee)} · ${t.project.name} › ${t.requirement.title}${t.milestone ? '' : ' (후순위 요구사항 · 현재 범위 외)'}`);
  if (t.blocked_reason) console.log(`  ${t.status === 'hold' ? '보류' : '막힘'} 사유: ${t.blocked_reason}`);
  if (t.status !== 'done') console.log(`  다음 조치: ${t.next_action} — ${who(t.next_owner)}`);
  console.log(`  (id ${t.id})`);
}

const CMD = {
  async inbox() {
    const h = await api('GET', 'home');
    console.log(`${h.me.name}(${h.me.team})의 처리할 업무 ${h.decisions.length + h.handoffs.length}건`);
    if (h.decisions.length) { console.log('\n결정 대기'); h.decisions.forEach((t) => console.log(`- ${t.question}\n    업무: ${t.title} (id ${t.id})`)); }
    if (h.handoffs.length) { console.log('\n인계받은 업무'); h.handoffs.forEach((t) => console.log(`- ${t.title}\n    다음 조치: ${t.next_action}\n    상태 ${STATUS[t.status]}${t.handoff_from ? ` · ${who(t.handoff_from)}에게서 옴` : ''} (id ${t.id})`)); }
  },
  async show({ pos }) {
    const t = await resolveTask(pos[0]);
    markSeen(t);
    printTask(t);
    console.log(`  상위 요구사항 id ${t.requirement.id} · 프로젝트 id ${t.project.id}`);
    console.log(`\n목표: ${t.goal}\n진행 상황: ${t.current_state}\n완료 조건(현행 기준 ${t.criteria_version}차):`);
    t.done_criteria.forEach((c) => console.log(`  - ${c}`));
    if (t.rationale.length) { console.log('판단 근거:'); t.rationale.forEach((r) => console.log(`  - ${r.text}`)); }
    console.log('검증 단계:');
    const im = t.stages.find((s) => s.key === 'impl'), implCommit = im && im.current && im.current.proof && im.current.proof.commit;
    if (implCommit && t.stages.some((s) => s.current && s.current.against)) console.log(`  (최신 구현 보고의 코드 변경 번호 ${implCommit.slice(0, 10)})`);
    t.stages.forEach((s) => console.log(`  - ${s.label}: ${s.text}${s.current && proofLine(s.current) ? ` · ${proofLine(s.current)}` : ''}${s.previous ? ` (${s.previous.void_reason ? '직전 결과는 효력 없음' : s.previous.was_void ? `종전 기준 ${s.previous.version}차의 ‘${s.previous.text}’ 결과는 효력 없음` : `종전 기준 ${s.previous.version}차에서는 ${s.previous.text}`})` : ''}`));
    if (t.decision && !t.decision.chosen) {
      const d = t.decision;
      console.log(`${t.cancelled ? '취소 전의 결정 요청' : '결정 대기'}: ${d.question} — 결정권자 ${who(d.owner)}${d.why ? `\n  결정이 필요한 이유: ${d.why}` : ''}`);
      d.options.forEach((o, i) => console.log(`  ${i + 1}. ${o.label}${d.recommended === o.id ? ` [${who(d.requested_by)} 추천]` : ''}\n     영향: ${o.effect}\n     선택 시 다음 조치: ${o.next_action} — ${who(o.next_owner)}`));
    }
    if (t.materials.length) { console.log('자료:'); t.materials.forEach((m) => console.log(`  - [${m.kind}] ${m.title}: ${m.summary}`)); }
    if (!t.cancelled) console.log(`지정할 수 있는 사람: ${t.members.map((u) => `${u.name}(${u.team})`).join(', ')}`);
    console.log('최근 기록:');
    t.records.slice(0, 5).forEach((r) => console.log(`  - [${r.kind_label}${r.outcome && r.kind !== 'impl' ? ' ' + (r.outcome === 'pass' ? '통과' : '실패') : ''}${r.void ? ' · 효력 없음' : ''}${r.is_stage && r.is_current_criteria === false ? ` · 종전 기준 ${r.criteria_version}차` : ''}] ${r.kind === 'edit' ? r.body.split('\n').join(' / ') : r.body.split('\n')[0]} — ${who(r.author)}${proofLine(r) ? `\n      근거: ${proofLine(r)}` : ''}`));
  },
  async changes() {
    const h = await api('GET', 'home'), sc = h.since;
    console.log(`${sc.at ? '미확인 변경' : '최근 변경'}: 요구사항 ${sc.req_total}개(변경 ${sc.total}건)${sc.at ? ` — ${sc.at.slice(0, 16).replace('T', ' ')} UTC 이후` : ''}`);
    sc.requirements.forEach((g) => {
      console.log(`\n${g.project.name} › ${g.requirement.title}${g.requirement.cancelled ? ' [취소된 요구사항]' : g.requirement.later ? ' [후순위 요구사항]' : ''}\n  ${g.level === 'me' ? '[나에게 온 것] ' : g.level === 'issue' ? '[이상] ' : ''}${g.headline}${g.count > 1 ? ` 외 ${g.count - 1}건` : ''} (요구사항 id ${g.requirement.id})`);
      g.changes.forEach((c) => console.log(`    - ${c.text} — ${who(c.actor)} · ${c.at.slice(0, 16).replace('T', ' ')}\n      ${c.task_id ? `업무: ${c.task_title} (id ${c.task_id})` : '요구사항 자체의 변경'}`));
    });
    if (sc.total) console.log('\n읽기만 했습니다. 확인 처리는 화면의 ‘확인 처리’에서 사람이 합니다.');
  },
  async project({ pos }) {
    const p = await api('GET', 'projects/' + (await resolveProject(pos[0])).id);
    console.log(`${p.name}: ${progressText(p.progress)}\n목표: ${p.goal}`);
    p.milestones.forEach((m) => { console.log(`\n${m.title}${m.requirements.length ? '' : '\n  요구사항 없음'}`); m.requirements.forEach((r) => { console.log(`  [${STATUS[r.status]}] ${r.title} (요구사항 id ${r.id})`); r.tasks.forEach((t) => console.log(`      - [${STATUS[t.status]}] ${t.title} (id ${t.id})`)); if (r.hidden_tasks) console.log(`      - 열람 제한 업무 ${r.hidden_tasks}건 (내용은 볼 수 없음)`); }); });
    if (p.later.length) { console.log('\n후순위 요구사항(현재 범위 외 · 진척에서 제외)'); p.later.forEach((r) => { console.log(`  ${r.title} (요구사항 id ${r.id})`); r.tasks.forEach((t) => console.log(`      - [${STATUS[t.status]}] ${t.title} (id ${t.id})`)); }); }
    if (p.cancelled.length) { console.log('\n취소된 요구사항(진척에서 제외 · 이어서 작업하지 않음)'); p.cancelled.forEach((r) => { console.log(`  ${r.title} (요구사항 id ${r.id})\n      ${who(r.cancelled.by)} 취소 · ${stamp(r.cancelled.at)} · 취소 사유: ${r.cancelled.reason}`); r.tasks.forEach((t) => console.log(`      - ${t.title} (id ${t.id})`)); }); }
  },
  async projects() {
    const h = await api('GET', 'home');
    h.projects.forEach((p) => console.log(`${p.name}: ${progressText(p.progress)} (id ${p.id})`));
    if (!h.projects.length) console.log('속한 프로젝트가 없습니다.');
  },
  async people({ pos }) {
    const p = await api('GET', 'projects/' + (await resolveProject(pos[0])).id);
    console.log(`${p.name} 구성원`);
    p.members.forEach((u) => console.log(`  ${u.name}(${u.team}) · ${u.kind === 'ai' ? 'AI' : '사람'} (id ${u.id})`));
  },
  async new({ opt }) {
    if (typeof opt.req === 'string') opt.req = await resolveReq(opt.req);
    const out = await write('POST', 'tasks', { requirement_id: opt.req, title: opt.title, goal: opt.goal, done_criteria: list(opt.criteria), next_action: opt.next, track: opt.check ? 'check' : 'build' });
    if (out) { console.log('업무를 등록했습니다.'); printTask(out.task); }
  },
  async note({ pos }) {
    const t = await resolveTask(pos[0]);
    if (await write('POST', `tasks/${t.id}/records`, { kind: 'note', body: pos[1] }, t)) console.log(`메모를 남겼습니다: ${t.title}`);
  },
  async state({ pos, opt }) {
    const t = await resolveTask(pos[0]);
    const fields = { current_state: pos[1] };
    if (opt.next) fields.next_action = opt.next;
    if (opt.status) { fields.status = opt.status; if (opt.reason) fields.blocked_reason = opt.reason; }
    if (opt.status === 'done') offCheck(t, opt);
    // 완료된 업무를 다시 열면 다음 조치는 업무 담당자에게 돌아간다.
    if (t.status === 'done' && opt.status && opt.status !== 'done' && t.assignee) fields.next_owner_id = t.assignee.id;
    const out = await write('PATCH', `tasks/${t.id}`, { rev: t.rev, fields }, t);
    if (out) console.log(`${out.saved.summary} ${t.title}`);
  },
  async impl({ pos, opt }) {
    const t = await resolveTask(pos[0]);
    if (t.track === 'check') fail('이 업무는 만드는 업무가 아니라서 구현 완료 보고를 남기지 않습니다. 결과는 note로 남기고 request-review로 검수를 요청하세요.');
    const proof = gitProof(opt, false, '구현 완료 보고');
    if (opt.test) { const r = runTest(opt.test); if (!r.ok) fail('시험이 모두 통과하지 않았습니다. 구현 완료 보고를 남기지 않았습니다.'); Object.assign(proof, r.proof); }
    const out = await write('POST', `tasks/${t.id}/records`, { kind: 'impl', body: pos[1], evidence: typeof opt.evidence === 'string' ? opt.evidence : '', proof, criteria_version: t.criteria_version, rev: (readSeen()[URL_BASE + '|' + t.id] || {}).rev }, t); // 마지막으로 확인(show)한 시점. 그 뒤의 통과나 완료를 되돌리게 되면 서버가 멈춘다
    if (out) console.log(`${out.saved.summary} ${t.title} (코드 변경 번호 ${proof.commit})`);
  },
  async verify({ pos, opt }) {
    const t = await resolveTask(pos[0]);
    if (!['pass', 'fail'].includes(pos[1])) fail('결과를 pass 또는 fail로 적어 주세요.');
    if (typeof opt.evidence !== 'string' || !opt.evidence.trim()) fail('--evidence "근거"를 붙여 주세요. 검증 결과에는 무엇을 어떻게 확인했는지 근거를 적어야 합니다.');
    const seen = readSeen()[URL_BASE + '|' + t.id];
    if (!seen) fail(`먼저 thread show로 이 업무의 완료 조건과 구현 보고를 확인해 주세요. 확인한 내용에 대한 결과만 남길 수 있습니다: ${t.title}`);
    if (seen.criteria_version !== t.criteria_version || seen.latest_impl !== (t.latest_impl || null)) {
      fail(`마지막으로 확인(show)한 뒤 ${seen.criteria_version !== t.criteria_version ? (t.criteria_cause === 'requirement' ? '상위 요구사항이 바뀌었습니다' : '완료 조건이 바뀌었습니다') : '구현이 다시 보고되었습니다'}. thread show로 다시 확인한 뒤 결과를 남겨 주세요: ${t.title}`);
    }
    const proof = gitProof(opt, t.track === 'check', '검증 기록') || {};
    const evidence = opt.evidence;
    if (opt.test) {
      const r = runTest(opt.test);
      if (pos[1] === 'pass' && !r.ok) fail('시험이 모두 통과하지 않았는데 통과로 남길 수 없습니다. fail로 남겨 주세요.');
      Object.assign(proof, r.proof);
    }
    const out = await write('POST', `tasks/${t.id}/records`, { kind: 'func', outcome: pos[1], body: pos[2], evidence, proof: Object.keys(proof).length ? proof : undefined, criteria_version: seen.criteria_version, seen_impl: seen.latest_impl, rev: seen.rev }, t);
    if (out) console.log(`${out.saved.summary} ${t.title}`);
  },
  async 'request-review'({ pos, opt }) {
    const t = await resolveTask(pos[0]);
    const f = t.stages.find((x) => x.key === 'func') || {};
    // 제3자 단계가 통과해 있고 뒤 단계(실사용자 검증·운영 배포)가 실패했으면, 그 단계를 다시 요청한다. 사람에게만 요청할 수 있다.
    const later = f.state === 'pass' ? (t.stages.find((x) => !['impl', 'func'].includes(x.key) && x.state === 'fail') || t.stages.find((x) => !['impl', 'func'].includes(x.key) && x.state === 'redo')) : null;
    const label = later ? later.label : f.label || '제3자 검수';
    const eul = /[증수]$/.test(label) ? (label.endsWith('증') ? '을' : '를') : '를';
    const pool = later ? t.members.filter((u) => u.kind !== 'ai' && u.id !== USER) : t.members.filter((u) => !t.did_work.includes(u.id));
    const handoff = { next_owner_id: await resolveUser(opt.to, pool, `${label} 담당자`, t.members), next_action: opt.do || (later ? `보완 내용을 확인하고 ${label} 결과를 기록한다` : t.track === 'check' ? '결과를 검수하고 검수 결과를 기록한다' : '결과를 검증하고 검증 결과를 기록한다'), purpose: 'review' };
    if (later) handoff.stage = later.key;
    const out = await write('POST', `tasks/${t.id}/records`, { kind: 'note', body: pos[1] || `${label}${eul} ${later ? '다시 ' : ''}요청한다.`, rev: t.rev, handoff }, t);
    if (out) console.log(`${out.saved.summary} ${t.title}${later ? `\n  요청한 단계: ${label}(실패했거나 재검증이 필요한 단계를 다시 요청). 제3자 단계를 다시 요청하려면 먼저 구현 완료를 보고(thread impl)해 주세요.` : ''}`);
  },
  async handoff({ pos, opt }) {
    const t = await resolveTask(pos[0]);
    const out = await write('POST', `tasks/${t.id}/records`, { kind: 'note', body: pos[1] || '업무를 인계한다.', rev: t.rev, handoff: { next_owner_id: await resolveUser(opt.to, t.members.filter((u) => u.id !== USER), '인계받을 담당자'), next_action: opt.do, purpose: 'work' } }, t);
    if (out) console.log(`${out.saved.summary} ${t.title}`);
  },
  async ask({ pos, opt }) {
    const t = await resolveTask(pos[0]);
    const options = [];
    for (const o of list(opt.option)) { const [label, effect, next_action, owner] = String(o).split('|').map((x) => x.trim()); options.push({ label, effect, next_action, next_owner_id: await resolveUser(owner, t.members, '선택지의 다음 조치 담당자') }); }
    // 숫자가 아닌 값도 조용히 버리지 않고 보내, 서버가 선택지 범위와 함께 거절하게 한다.
    const recommended = opt.recommend === undefined ? null : /^\d+$/.test(String(opt.recommend)) ? Number(opt.recommend) - 1 : -1;
    const out = await write('POST', `tasks/${t.id}/decision-request`, { rev: t.rev, question: opt.question, reason: opt.reason, why: opt.why || '', owner_id: await resolveUser(opt.owner, t.members.filter((u) => u.kind === 'human'), '결정권자', t.members), options, recommended }, t);
    if (out) console.log(`${out.saved.summary} ${t.title} — 결정권자 ${who(out.task.decision.owner)}`);
  },
  async import({ pos, opt }) {
    if (!pos[0]) fail('가져올 세션 파일을 지정해 주세요. 예: thread import ~/.claude/projects/<폴더>/<세션>.jsonl --req <요구사항 id>');
    if (typeof opt.req !== 'string') fail('어느 요구사항 아래에 둘지 --req로 지정해 주세요. 요구사항 id는 thread project <프로젝트>로 확인합니다.');
    opt.req = await resolveReq(opt.req);
    const s = readSession(pos[0]);
    const clip = (x, n) => (x.length > n ? x.slice(0, n - 1) + '…' : x);
    const title = typeof opt.title === 'string' ? clip(opt.title, 200) : s.title ? clip(s.title, 200) : s.firstRequest ? cutWhole(s.firstRequest, 100) : path.basename(pos[0]);
    const criteria = list(opt.criteria).filter((x) => typeof x === 'string');
    const task = { requirement_id: opt.req, title, goal: cutWhole(s.firstRequest || title, 200),
      done_criteria: criteria.length ? criteria : ['세션에서 요청한 내용이 끝났는지 사람이 확인했다'],
      next_action: '가져온 기록을 읽고 완료 조건과 남은 일을 정한다', track: 'build' };
    const body = importBody(s, pos[0]);
    if (!opt.confirm) {
      // 저장할 때 거절될 요구사항이면 미리 알린다. 판단은 서버가 한다.
      let at;
      try { at = await api('GET', 'requirements/' + encodeURIComponent(opt.req)); } catch (e) { if (e.network) throw e; fail(`${e.message} (--req ${opt.req}) 요구사항 id는 thread project <프로젝트>로 확인합니다.`); }
      if (!at.can_add_task) fail(`${at.add_task_refusal} (--req ${opt.req}) 요구사항 id는 thread project <프로젝트>로 확인합니다.`);
      console.log(`가져올 내용(아직 저장하지 않았습니다)\n\n상위 요구사항: ${at.project.name} › ${at.requirement.title}\n업무 제목: ${task.title}\n목표: ${task.goal}\n완료 조건:`);
      task.done_criteria.forEach((c) => console.log(`  - ${c}`));
      console.log(`다음 조치: ${task.next_action}\n상태: 시작 전 · 검증 단계는 모두 미실시로 둠\n\n메모로 남길 내용(서술 근거)\n${body.split('\n').map((l) => '  ' + l).join('\n')}`);
      if (!criteria.length) console.log('\n완료 조건을 직접 정하려면 --criteria "…"를 붙여 주세요. 제목은 --title "…"로 바꿉니다.');
      console.log('\n이대로 저장하려면 같은 명령에 --confirm을 붙여 다시 실행해 주세요.');
      return;
    }
    // 같은 세션 파일·같은 요구사항·같은 제목의 가져오기는 언제 다시 실행해도 같은 요청 키를 쓴다.
    // 서버가 그 키로 이미 저장한 것을 그대로 돌려주므로, 제목으로 업무를 짐작해 찾지 않는다.
    let real = pos[0]; try { real = fs.realpathSync(pos[0]); } catch { /* 그대로 쓴다 */ }
    const id = crypto.createHash('sha256').update([URL_BASE, USER, real, opt.req, JSON.stringify(task)].join('\n')).digest('hex').slice(0, 40);
    const again = '같은 명령을 다시 실행하면 이어서 처리합니다. 두 번 저장되지 않습니다.';
    let out;
    try { out = await api('POST', 'tasks', task, 'import-task-' + id); } catch (e) {
      if (e.network) fail(`서버에 연결하지 못했습니다. 업무 등록의 반영 여부가 확인되지 않았습니다. ${again}`, 2);
      if (e.status === 409) fail(`${e.message} 이 세션을 따로 가져오려면 --title "…"로 다른 제목을 지정해 주세요.`);
      throw e;
    }
    const t = out.task;
    console.log(out.replayed ? `지난번 실행에서 업무는 등록되어 있었습니다: ${t.title} (id ${t.id})` : `업무를 등록했습니다: ${t.title} (id ${t.id})`);
    try {
      const m = await api('POST', `tasks/${t.id}/records`, { kind: 'note', body }, 'import-memo-' + id);
      console.log(m.replayed ? '이 세션의 내용은 이미 메모로 남아 있습니다. 다시 저장하지 않았습니다.' : '세션 내용을 메모로 남겼습니다. 검증 단계는 채우지 않았습니다.');
    } catch (e) {
      if (e.network) fail(`서버에 연결하지 못했습니다. 메모의 반영 여부가 확인되지 않았습니다. ${again}`, 2);
      if (e.status === 422 && /요청 키/.test(e.message)) return console.log('이 세션은 이미 가져왔습니다. 그 뒤 세션 파일의 내용이 달라졌지만 다시 저장하지 않았습니다. 달라진 내용을 따로 가져오려면 --title "…"로 다른 제목을 지정해 주세요.');
      throw e;
    }
  },
  async done({ pos, opt }) {
    const t = await resolveTask(pos[0]);
    offCheck(t, opt);
    const out = await write('PATCH', `tasks/${t.id}`, { rev: t.rev, fields: { status: 'done' } }, t);
    if (out) console.log(out.saved.changes && out.saved.changes.length ? `완료로 변경했습니다: ${t.title}${out.saved.notice ? '\n알림: ' + out.saved.notice : ''}` : `이미 완료된 업무입니다. 바뀐 것이 없습니다: ${t.title}`);
  },
};

(async () => {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === 'help' || cmd === '--help') return console.log(HELP);
  if (!CMD[cmd]) fail(`알 수 없는 명령입니다: ${cmd}\n\n${HELP}`);
  if (!USER) fail('THREAD_USER에 기록하는 주체의 사용자 id를 지정해 주세요. 예: THREAD_USER=ai_claude');
  try { await CMD[cmd](parse(rest)); } catch (e) {
    if (e.network) fail(`Thread 서버(${URL_BASE})에 연결하지 못했습니다.`, 2);
    // 그 사이 누가 무엇을 바꿨는지 서버가 알려 주면 함께 적는다.
    const since = (e.body && e.body.changes_since && e.body.changes_since.lines) || [];
    fail(e.message + since.map((l) => '\n  ' + l).join('') + (e.body && e.body.undo ? '\nthread show로 현재 상태를 확인한 뒤 다시 실행해 주세요.' : ''));
  }
})();
