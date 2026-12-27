// 대화 기록 파일의 형식을 아는 유일한 곳이다. 형식은 내부용이라 도구 버전에 따라 바뀔 수 있다.
// 바뀌면 이 파일만 고친다. 여기서 나가는 값에는 소유자의 말 본문이 들어가지 않는다.
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');

// 환경변수가 없으면 저장소 폴더 이름으로 가장 최근 기록을 찾는다.
function findTranscript(repo) {
  if (process.env.TRANSCRIPT) return process.env.TRANSCRIPT;
  const base = process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
  const dir = path.join(base, 'projects', path.resolve(repo).replace(/[^A-Za-z0-9]/g, '-'));
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => path.join(dir, f));
  return files.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs)[0] || null;
}

async function* rows(file) {
  let line = 0;
  for await (const raw of readline.createInterface({ input: fs.createReadStream(file), crlfDelay: Infinity })) {
    line += 1;
    if (!raw.trim()) continue;
    let row = null;
    try { row = JSON.parse(raw); } catch { /* 아래에서 읽지 못한 줄로 센다 */ }
    yield { line, row };
  }
}

const isBlock = (type) => (c) => c && c.type === type;
const iso = (t) => new Date(t).toISOString();

function ownerMessage(line, o) {
  // 차례에 맞춰 보낸 말
  if (o.type === 'user' && o.origin?.kind === 'human' && !o.isMeta && !o.isCompactSummary) {
    return { key: o.uuid, line, at: iso(o.timestamp), client: o.clientPlatform || '기록 없음', interrupted: false };
  }
  // AI가 일하는 도중에 끼어든 말은 다른 종류의 줄에 있다
  const a = o.attachment;
  if (o.type === 'attachment' && a?.type === 'queued_command' && a.origin?.kind === 'human') {
    return { key: a.source_uuid || o.uuid, line, at: iso(a.timestamp || o.timestamp), client: o.clientPlatform || '기록 없음', interrupted: true };
  }
  return null;
}

// 소유자의 말, AI에게 맡긴 일, 그 결과 보고의 위치를 읽는다. 본문은 돌려주지 않는다.
async function readTranscript(file) {
  const messages = [];
  const agents = [];
  const seen = new Set();
  const launches = new Map();
  const reports = new Map();
  let unreadable = 0;
  for await (const { line, row: o } of rows(file)) {
    if (!o) { unreadable += 1; continue; }
    const m = ownerMessage(line, o);
    if (m) {
      if (!seen.has(m.key)) { seen.add(m.key); delete m.key; messages.push(m); }
      continue;
    }
    if (o.type === 'assistant' && Array.isArray(o.message?.content)) {
      for (const c of o.message.content.filter(isBlock('tool_use'))) {
        if (c.name === 'Agent' || c.name === 'Task') launches.set(c.id, { line, at: iso(o.timestamp), purpose: c.input?.description || '', model: c.input?.model || '' });
      }
    }
    const back = (o.origin?.handback && o.origin) || (o.attachment?.origin?.handback && o.attachment.origin);
    if (back) {
      const list = reports.get(back.from) || [];
      if (!list.length || list[list.length - 1].text !== back.handbackReportText) list.push({ line, at: iso(o.timestamp), text: back.handbackReportText });
      reports.set(back.from, list);
    }
  }
  const dir = path.join(file.replace(/\.jsonl$/, ''), 'subagents');
  const metas = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => f.endsWith('.meta.json')) : [];
  for (const f of metas) {
    const id = f.slice('agent-'.length, -'.meta.json'.length);
    const meta = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const start = launches.get(meta.toolUseId) || {};
    agents.push({
      launched_line: start.line ?? null,
      launched_at: start.at ?? null,
      purpose: start.purpose || meta.description || '',
      model: start.model || meta.model || '기록 없음',
      finished: Boolean(meta.finished),
      reports: (reports.get(id) || []).map(({ line, at }) => ({ line, at })),
    });
  }
  agents.sort((a, b) => (a.launched_line || 0) - (b.launched_line || 0));
  messages.sort((a, b) => a.line - b.line);
  return { messages, agents, unreadable };
}

module.exports = { findTranscript, readTranscript };
