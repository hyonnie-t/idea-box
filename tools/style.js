#!/usr/bin/env node
// 문장 고르기(2026-11-29) — Claude가 효니 문체 가설을 문장 한 줄 단위로 시험하는 도구.
// 출처: 효니 말 «이거 효니 문체 학습에 적용하면 좋을 거 같아»(Matt Pocock 트윗: 문장 점수·둘 중 고르기로 가설 시험), «쪽지함 탭으로».
// 자료: users/{주인uid}/stylePicks/{id} — 쪽지(ideas)와 따로 둔다(inbox.js·실행기·받아 두기·숫자에 안 섞이게).
//   { k 'ab'(둘 중 고르기)|'sc'(점수 1~4), h 가설 id, q 상황(한 줄), c 앞 문장(선택), a 문장 A, b 문장 B(ab만),
//     hy 가설을 따른 쪽 'a'|'b'(ab만, 올릴 때 섞음), src 어느 글, at 올린 때,
//     p 효니 답(ab: 'a'|'b'|'='(비슷)|'x'(둘 다 별로), sc: 1~4), pat 답한 때, n 효니 한 마디(선택) }
// 쓰는 법(교사업무 폴더 아무 데서나):
//   node tools/style.js add <문장.json>     올리기. 파일은 [{h, q, yes, no?, c?, src?}] — yes = 가설을 따른 문장, no = 어긴 문장.
//                                           no가 있으면 둘 중 고르기(순서는 도구가 섞음), 없으면 yes 하나를 점수(1~4)로.
//   node tools/style.js list               남은 것·답한 것 수와 남은 문장
//   node tools/style.js pull [--write]     답을 가설별로 모아 보기. --write면 문체 폴더 문장고르기\결과.json에 씀
//   node tools/style.js drop <id…>         잘못 올린 문장 지우기
//   node tools/style.js --test             모으기 계산만 시험(아무 데도 안 씀)
// 지킬 것: 아이폰 메모(사적인 글) 문장은 올리지 않는다(쪽지함은 효니만 보지만 Firebase로 나감 — 스킬 hyonnie-style «사적인 메모는 PC 안에서 읽기만»).
//          학생 실명·열쇠 값처럼 보이는 문장은 올리지 않는다(add가 막음).
process.noDeprecation = true;
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const UID = 'uPzJdaRI9JSHxy0IX0PyUMeXR963';
const PROJECT = 'timetable-af612';
const BASE = `/users/${UID}/stylePicks`;
const NPX = process.platform === 'win32' ? 'npx.cmd' : 'npx';
// 결과·가설 장부는 문체 도구 폴더(OneDrive)에 둔다. 이 파일이 worktree 등 다른 곳에 있어도 교사업무 폴더를 찾아간다.
const WORK = (() => {
  for (const c of [process.env.HYONI_WORK, path.resolve(__dirname, '..', '..', '..'), path.join(os.homedir(), 'OneDrive - 대영중학교', '교사업무'), 'D:/OneDrive - 대영중학교/교사업무']) {
    if (c && fs.existsSync(path.join(c, '클로드작업', '도구', '블로그도우미', '문체'))) return c;
  }
  return '';
})();
const STYLE_DIR = WORK ? path.join(WORK, '클로드작업', '도구', '블로그도우미', '문체') : '';
const HYP_FILE = STYLE_DIR && path.join(STYLE_DIR, '가설.json');
const OUT_FILE = STYLE_DIR && path.join(STYLE_DIR, '문장고르기', '결과.json');

function fbcli(args) {
  const r = spawnSync(NPX, ['--yes', 'firebase-tools', ...args, '--project', PROJECT], {
    encoding: 'utf8', cwd: os.tmpdir(), maxBuffer: 64 * 1024 * 1024, shell: process.platform === 'win32', env: { ...process.env, MSYS_NO_PATHCONV: '1' },
  });
  if (r.status !== 0) {
    const err = (r.stderr || r.stdout || '').trim().split('\n').slice(-3).join('\n');
    console.error('firebase-tools 실패:', err);
    if (/login|auth|credentials/i.test(err)) console.error('→ 효니 터미널에서: npx firebase-tools login');
    process.exit(1);
  }
  return r.stdout;
}
const q = (s) => (process.platform === 'win32' ? `"${s}"` : s);
function readAll() {
  const out = fbcli(['database:get', BASE]).trim();
  try { return JSON.parse(out) || {}; } catch (e) { console.error('읽은 값이 JSON이 아니에요'); process.exit(1); }
}
function update(obj) {
  const tmp = path.join(os.tmpdir(), `stylepicks-${Date.now()}.json`);
  fs.writeFileSync(tmp, JSON.stringify(obj));
  try { fbcli(['database:update', q(BASE), q(tmp), '--force']); } finally { fs.rmSync(tmp, { force: true }); }
}

// ---------- 순수 함수(시험 가능) ----------
// 실명처럼 보이는 말(○○○ 학생)·열쇠·전화번호를 막는다. 완벽하지 않으니 올리는 쪽이 먼저 가린다.
// 세 글자 끝이 토씨(엔·은·는·이·가·을·를·의·도·에·과·와·고·서·로·며·들)면 이름이 아니다 — «이번 학기엔 학생들한테»를 막던 것(2026-11-29)
const BLOCK = [/\b(sk|AIza|ghp_|github_pat_)[\w-]{10,}/, /\d{2,3}-\d{3,4}-\d{4}/, /(^|[^가-힣])[가-힣]{2}(?![은는이가을를의도에엔과와고서로며들])[가-힣]\s?(학생|군(?![가-힣])|양(?![가-힣]))/, /password|비밀번호\s*[:=]/i];
function blockedReason(s) { const hit = BLOCK.find((r) => r.test(String(s || ''))); return hit ? `막음(${hit.source.slice(0, 16)}…)` : ''; }
const MAX = 300; // 문장 한 칸 글자 수 상한(폰 화면 카드)
// 올릴 파일의 한 줄 → 저장 칸. rnd는 0~1(시험에서 고정).
function toPick(row, now, rnd) {
  const yes = String(row.yes || '').trim();
  const no = String(row.no || '').trim();
  if (!row.h || !/^[\w-]+$/.test(row.h)) return { err: '가설 id(h)가 없거나 이상해요' };
  if (!yes) return { err: 'yes 문장이 비었어요' };
  if (yes.length > MAX || no.length > MAX) return { err: `문장이 ${MAX}자를 넘어요` };
  const bad = blockedReason([yes, no, row.c, row.q].join('\n'));
  if (bad) return { err: bad };
  const base = { h: row.h, q: String(row.q || '').slice(0, 80), at: now, ...(row.c ? { c: String(row.c).slice(0, MAX) } : {}), ...(row.src ? { src: String(row.src).slice(0, 60) } : {}) };
  if (!no) return { pick: { ...base, k: 'sc', a: yes } };
  const flip = rnd < 0.5;
  return { pick: { ...base, k: 'ab', a: flip ? no : yes, b: flip ? yes : no, hy: flip ? 'b' : 'a' } };
}
// 답한 문장을 가설별로 모은다. 반환 { [h]: { 맞음, 어김, 비슷, 둘다별로, 점수: [..], 평균, 한마디: [..], 답, 남음, 판정 } }
function aggregate(picks) {
  const out = {};
  for (const [id, x] of Object.entries(picks || {})) {
    if (!x || !x.h) continue;
    const g = out[x.h] || (out[x.h] = { 맞음: 0, 어김: 0, 비슷: 0, 둘다별로: 0, 점수: [], 한마디: [], 답: 0, 남음: 0 });
    if (x.p == null) { g.남음++; continue; }
    g.답++;
    if (x.k === 'sc') g.점수.push(Number(x.p));
    else if (x.p === '=') g.비슷++;
    else if (x.p === 'x') g.둘다별로++;
    else if (x.p === x.hy) g.맞음++;
    else g.어김++;
    if (x.n) g.한마디.push({ id, n: String(x.n), 고른: x.k === 'sc' ? `${x.p}점: ${x.a}` : x.p === 'a' ? x.a : x.p === 'b' ? x.b : x.p === '=' ? '(비슷)' : '(둘 다 별로)' });
  }
  for (const g of Object.values(out)) {
    g.평균 = g.점수.length ? Math.round((g.점수.reduce((s, v) => s + v, 0) / g.점수.length) * 10) / 10 : null;
    g.판정 = verdict(g);
  }
  return out;
}
// 판정: 고르기 답이 4개 넘을 때만. 맞음 비율 ≥ 0.75 → 맞음, ≤ 0.25 → 틀림, 나머지 반반. 점수만 있으면 평균 3 이상 맞음·2 아래 틀림.
function verdict(g) {
  const n = g.맞음 + g.어김;
  if (n >= 4) { const r = g.맞음 / n; return r >= 0.75 ? '맞음' : r <= 0.25 ? '틀림' : '반반'; }
  if (g.점수.length >= 4) return g.평균 >= 3 ? '맞음' : g.평균 < 2 ? '틀림' : '반반';
  return '더 물어야 함';
}

// ---------- 명령 ----------
function loadHyps() { try { return JSON.parse(fs.readFileSync(HYP_FILE, 'utf8')); } catch (e) { return []; } }
function cmdAdd(file) {
  if (!file || !fs.existsSync(file)) { console.error('올릴 파일이 없어요:', file); process.exit(1); }
  const rows = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!Array.isArray(rows)) { console.error('파일은 [ … ] 목록이어야 해요'); process.exit(1); }
  const hyps = new Set(loadHyps().map((h) => h.id));
  const now = Date.now();
  const obj = {};
  let i = 0;
  for (const r of rows) {
    const { pick, err } = toPick(r, now, Math.random());
    if (err) { console.error(`  건너뜀 ${i + 1}번: ${err}`); i++; continue; }
    if (hyps.size && !hyps.has(pick.h)) console.error(`  알림 ${i + 1}번: 가설 ${pick.h}가 가설.json에 없어요(그래도 올림)`);
    obj['s' + now.toString(36) + String(i).padStart(3, '0')] = pick;
    i++;
  }
  if (!Object.keys(obj).length) { console.error('올릴 문장이 없어요'); process.exit(1); }
  update(obj);
  console.log(`올림 ${Object.keys(obj).length}개 → 쪽지함 «✍️ 문장 고르기»에 떠요`);
}
function cmdList() {
  const all = readAll();
  const open = Object.entries(all).filter(([, x]) => x.p == null);
  console.log(`남음 ${open.length} · 답함 ${Object.keys(all).length - open.length}`);
  for (const [id, x] of open) console.log(`- ${id} [${x.h}] ${x.k === 'ab' ? `A «${x.a}» / B «${x.b}»` : `«${x.a}»`}`);
}
function cmdPull(write) {
  const all = readAll();
  const agg = aggregate(all);
  const hyps = Object.fromEntries(loadHyps().map((h) => [h.id, h]));
  for (const [h, g] of Object.entries(agg).sort()) {
    const name = hyps[h] ? hyps[h].말 : '(가설.json에 없음)';
    console.log(`\n[${h}] ${name}\n  판정 ${g.판정} · 고르기 맞음 ${g.맞음}/어김 ${g.어김}/비슷 ${g.비슷}/둘 다 별로 ${g.둘다별로}${g.점수.length ? ` · 점수 평균 ${g.평균}(${g.점수.length}개)` : ''} · 남음 ${g.남음}`);
    for (const m of g.한마디) console.log(`  💬 «${m.n}» ← ${m.고른}`);
  }
  if (write) {
    if (!OUT_FILE) { console.error('문체 폴더를 못 찾아 결과를 안 썼어요'); process.exit(1); }
    fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
    fs.writeFileSync(OUT_FILE, JSON.stringify({ at: new Date().toISOString(), 가설: agg }, null, 2));
    console.log(`\n씀: ${OUT_FILE}`);
  }
}
function cmdDrop(ids) {
  const bad = ids.filter((id) => !/^[\w-]+$/.test(id));
  if (!ids.length || bad.length) { console.error('지울 id가 없거나 이상해요'); process.exit(1); }
  update(Object.fromEntries(ids.map((id) => [id, null])));
  console.log(`지움 ${ids.length}개`);
}
function selfTest() {
  const assert = require('assert');
  const a = toPick({ h: 'h1', q: '맺음', yes: '좋았다...', no: '좋았다.' }, 1, 0.2);
  assert.equal(a.pick.k, 'ab'); assert.equal(a.pick.hy, 'b'); assert.equal(a.pick.b, '좋았다...');
  const b = toPick({ h: 'h1', yes: '좋았다...', no: '좋았다.' }, 1, 0.8);
  assert.equal(b.pick.hy, 'a'); assert.equal(b.pick.a, '좋았다...');
  assert.equal(toPick({ h: 'h2', yes: '한 줄' }, 1, 0).pick.k, 'sc');
  assert.ok(toPick({ h: 'h2', yes: '김철수 학생이 웃었다' }, 1, 0).err);
  assert.ok(toPick({ h: 'h2', yes: '연락처 010-1234-5678' }, 1, 0).err);
  assert.ok(!toPick({ h: 'h2', yes: '다들 어디까지 맡기는지 궁금하다', c: '이번 학기엔 학생들한테 맡겼다' }, 1, 0).err);
  assert.ok(toPick({ h: 'x y', yes: '가' }, 1, 0).err);
  assert.ok(toPick({ h: 'h2', yes: '' }, 1, 0).err);
  const g = aggregate({
    s1: { h: 'h1', k: 'ab', hy: 'a', p: 'a' }, s2: { h: 'h1', k: 'ab', hy: 'b', p: 'b' }, s3: { h: 'h1', k: 'ab', hy: 'a', p: 'a', n: '이게 나야', a: '가', b: '나' },
    s4: { h: 'h1', k: 'ab', hy: 'b', p: 'b' }, s5: { h: 'h1', k: 'ab', hy: 'a', p: '=' }, s6: { h: 'h1', k: 'ab', hy: 'a' },
    t1: { h: 'h2', k: 'sc', p: 1 }, t2: { h: 'h2', k: 'sc', p: 2 }, t3: { h: 'h2', k: 'sc', p: 1 }, t4: { h: 'h2', k: 'sc', p: 1 },
    u1: { h: 'h3', k: 'ab', hy: 'a', p: 'b' },
  });
  assert.equal(g.h1.맞음, 4); assert.equal(g.h1.비슷, 1); assert.equal(g.h1.남음, 1); assert.equal(g.h1.판정, '맞음');
  assert.equal(g.h1.한마디[0].고른, '가');
  assert.equal(g.h2.평균, 1.3); assert.equal(g.h2.판정, '틀림');
  assert.equal(g.h3.판정, '더 물어야 함');
  console.log('시험 통과 (문체 폴더:', STYLE_DIR || '못 찾음', ')');
}

if (require.main === module) {
  const [cmd, ...rest] = process.argv.slice(2);
  if (cmd === '--test') selfTest();
  else if (cmd === 'add') cmdAdd(rest[0]);
  else if (cmd === 'list') cmdList();
  else if (cmd === 'pull') cmdPull(rest.includes('--write'));
  else if (cmd === 'drop') cmdDrop(rest);
  else { console.log(fs.readFileSync(__filename, 'utf8').split('\n').slice(1, 17).join('\n')); }
}
module.exports = { toPick, aggregate, verdict, blockedReason };
