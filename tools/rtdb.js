// Realtime Database를 firebase CLI 없이 직접(REST) 읽고 쓰고 듣는다(2026-11-30, 실행기 «연결 하나로 듣기»).
// 왜: 실행기가 1분마다 `npx firebase-tools database:get/update`를 여러 번 새로 띄웠다. 램 8GB 노트북(DESKTOP-FB6H3JJ)에선
// 한 번에 약 21초씩 CPU·램을 잡아 PC가 늘 무거웠다(효니 결정 2026-11-30 «PC 3대 모두 연결 하나로 듣기», 결정-기록.md).
// 로그인: 새 열쇠 파일을 만들지 않는다. 이 PC가 이미 해 둔 firebase CLI 로그인(사용자 폴더 .config/configstore/firebase-tools.json의
// 갱신 토큰)으로 액세스 토큰(1시간)을 받아 메모리에만 들고, 5분 남으면 다시 받는다. 토큰 값은 로그·오류 글에 넣지 않는다.
// CLI의 OAuth 클라이언트 id는 설치된 firebase-tools 안(lib/api.js)에서 읽는다(레포에 적지 않음).
// 못 하면(로그인 없음·firebase-tools 못 찾음) available()이 false → 실행기는 예전처럼 CLI로 한다.
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');

const DB = 'https://timetable-af612-default-rtdb.firebaseio.com';
const CONF = path.join(os.homedir(), '.config', 'configstore', 'firebase-tools.json');

function readConf() { try { return JSON.parse(fs.readFileSync(CONF, 'utf8')); } catch (e) { return null; } }

// 설치된 firebase-tools의 lib/api.js에서 클라이언트 id·비밀(설치형 앱용 공개 값)을 읽는다
function findApiJs() {
  const cands = [];
  const npxDir = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'npm-cache', '_npx');
  try { for (const d of fs.readdirSync(npxDir)) cands.push(path.join(npxDir, d, 'node_modules', 'firebase-tools', 'lib', 'api.js')); } catch (e) {}
  cands.push(path.join(process.env.APPDATA || '', 'npm', 'node_modules', 'firebase-tools', 'lib', 'api.js'));
  const ok = cands.filter((f) => { try { return fs.statSync(f).isFile(); } catch (e) { return false; } });
  ok.sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return ok[0] || '';
}
let client = null;
function oauthClient() {
  if (client) return client;
  if (process.env.FIREBASE_CLIENT_ID && process.env.FIREBASE_CLIENT_SECRET) return (client = { id: process.env.FIREBASE_CLIENT_ID, secret: process.env.FIREBASE_CLIENT_SECRET });
  const f = findApiJs();
  if (!f) return null;
  const src = fs.readFileSync(f, 'utf8');
  const id = (src.match(/FIREBASE_CLIENT_ID",\s*"([^"]+)"/) || [])[1];
  const secret = (src.match(/FIREBASE_CLIENT_SECRET",\s*"([^"]+)"/) || [])[1];
  return id && secret ? (client = { id, secret }) : null;
}

function available() {
  const c = readConf();
  return typeof fetch === 'function' && !!(c && c.tokens && c.tokens.refresh_token && oauthClient()); // fetch는 Node 18+
}

let tok = { v: '', exp: 0 };
let tokP = null;
async function token(force = false) {
  if (!force && tok.v && tok.exp - Date.now() > 5 * 60e3) return tok.v;
  if (tokP) return tokP;
  tokP = (async () => {
    const c = readConf();
    const t = c && c.tokens;
    if (!t || !t.refresh_token) throw new Error('firebase CLI 로그인이 없어요(효니 터미널에서 npx firebase-tools login)');
    // CLI가 막 받아 둔 토큰이 아직 넉넉하면 그대로 쓴다
    if (!force && t.access_token && (t.expires_at || 0) - Date.now() > 10 * 60e3) { tok = { v: t.access_token, exp: t.expires_at }; return tok.v; }
    const cl = oauthClient();
    if (!cl) throw new Error('firebase-tools 설치를 못 찾아 토큰을 받을 수 없어요');
    const body = new URLSearchParams({ refresh_token: t.refresh_token, client_id: cl.id, client_secret: cl.secret, grant_type: 'refresh_token' });
    const r = await fetch('https://www.googleapis.com/oauth2/v3/token', { method: 'POST', body, signal: AbortSignal.timeout(30000) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || typeof j.access_token !== 'string') throw new Error(`토큰 받기 실패(${r.status} ${j.error || ''})`); // 응답 본문(토큰)은 적지 않음
    tok = { v: j.access_token, exp: Date.now() + (Number(j.expires_in) || 3600) * 1000 };
    return tok.v;
  })();
  try { return await tokP; } finally { tokP = null; }
}

const urlOf = (p) => DB + String(p).split('/').filter(Boolean).map(encodeURIComponent).map((s) => '/' + s).join('') + '.json';

let calls = 0; // 몇 번 불렀나(부하 비교용)
async function req(method, p, body) {
  for (let i = 0; i < 2; i++) {
    calls++;
    const r = await fetch(urlOf(p), {
      method, headers: { Authorization: `Bearer ${await token(i > 0)}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(60000),
    });
    if (r.status === 401 && i === 0) continue; // 토큰이 막 끝남 → 새로 받아 한 번 더
    const txt = await r.text();
    if (!r.ok) throw new Error(`데이터베이스 ${method} 실패(${r.status}): ${txt.slice(0, 120)}`);
    return txt ? JSON.parse(txt) : null;
  }
}
const get = (p) => req('GET', p);
const update = (p, obj) => req('PATCH', p, obj); // 여러 칸을 한 번에(키에 «a/b» 경로 가능), null은 지움

// 받은 put/patch를 손 안 사본(tree)에 적용
function apply(tree, p, data, isPatch) {
  const keys = String(p || '/').split('/').filter(Boolean);
  if (!keys.length) {
    if (!isPatch) return data == null ? {} : data;
    const t = tree && typeof tree === 'object' ? tree : {};
    for (const [k, v] of Object.entries(data || {})) apply(t, k, v, false);
    return t;
  }
  const root = tree && typeof tree === 'object' ? tree : {};
  let cur = root;
  for (const k of keys.slice(0, -1)) {
    if (!cur[k] || typeof cur[k] !== 'object') cur[k] = {};
    cur = cur[k];
  }
  const last = keys[keys.length - 1];
  if (isPatch) cur[last] = apply(cur[last], '/', data, true);
  else if (data == null) delete cur[last];
  else cur[last] = data;
  return root;
}

// 연결 하나로 듣기(SSE). onData(tree, why)는 처음 받은 때와 바뀔 때마다. 끊기면 다시 붙는다(5초→최대 1분).
// 서버는 30초마다 keep-alive를 보낸다 → 90초 동안 아무것도 안 오면 끊긴 것으로 보고 다시 붙는다.
// 토큰이 끝나면 서버가 auth_revoked를 보낸다 → 새 토큰으로 다시 붙는다. 50분마다는 미리 새로 붙는다.
function listen(p, { onData, onState = () => {} } = {}) {
  let tree = {};
  let req0 = null, dog = null, renew = null, closed = false, wait = 5e3, ready = false;
  // 세대 번호: 연결마다 하나. 옛 연결(끊으면서 ECONNRESET을 내는 것 포함)의 핸들러는 아무것도 하지 않는다 —
  // 안 그러면 끊을 때마다 again()이 두 번 불려 연결이 하나씩 새던 것(2026-11-30 검토자가 가짜 서버로 재현)
  let gen = 0, pending = null;
  const stop = () => { gen++; clearTimeout(dog); clearTimeout(renew); if (req0) { const r = req0; req0 = null; try { r.destroy(); } catch (e) {} } };
  const again = (why) => {
    if (closed || pending) return; // 다시 붙기는 한 번만 예약
    stop();
    ready = false;
    onState('끊김', why);
    pending = setTimeout(() => { pending = null; open(); }, wait);
    wait = Math.min(wait * 2, 60e3);
  };
  const pet = (g) => { if (g !== gen) return; clearTimeout(dog); dog = setTimeout(() => { if (g === gen) again('90초 동안 소식 없음'); }, 90e3); };
  function connect(url, tk, hops, g) {
    const mine = () => g === gen;
    const r = https.get(url, { headers: { Accept: 'text/event-stream', Authorization: `Bearer ${tk}` } }, (res) => {
      if (!mine()) { res.resume(); return; }
      if ([301, 302, 307, 308].includes(res.statusCode) && res.headers.location && hops < 3) { res.resume(); return connect(res.headers.location, tk, hops + 1, g); }
      if (res.statusCode !== 200) { res.resume(); if (res.statusCode === 401) tok.exp = 0; return again(`응답 ${res.statusCode}`); }
      res.setEncoding('utf8');
      let buf = '';
      pet(g);
      res.on('data', (chunk) => {
        if (!mine()) return;
        pet(g);
        buf += chunk;
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i);
          buf = buf.slice(i + 2);
          let ev = '', data = '';
          for (const line of block.split('\n')) {
            if (line.startsWith('event:')) ev = line.slice(6).trim();
            else if (line.startsWith('data:')) data += line.slice(5).trim();
          }
          if (ev === 'put' || ev === 'patch') {
            let d; try { d = JSON.parse(data); } catch (e) { continue; }
            tree = apply(tree, d.path, d.data, ev === 'patch');
            if (!ready) { ready = true; wait = 5e3; onState('연결됨'); }
            onData(tree, ev);
          } else if (ev === 'auth_revoked') { tok.exp = 0; again('토큰 만료'); return; }
          else if (ev === 'cancel') { tok.exp = 0; again('서버가 끊음(권한)'); return; }
        }
      });
      res.on('end', () => { if (mine()) again('서버가 연결을 닫음'); });
      res.on('error', (e) => { if (mine()) again('읽기 오류 ' + String(e.code || e.message).slice(0, 60)); });
    });
    r.on('error', (e) => { if (mine()) again('연결 오류 ' + String(e.code || e.message).slice(0, 60)); });
    req0 = r;
  }
  async function open() {
    if (closed) return;
    let tk;
    try { tk = await token(); } catch (e) { return again(String(e.message).slice(0, 80)); }
    if (closed) return;
    stop(); // 혹시 남은 연결이 있으면 닫고 새 세대
    const g = gen;
    connect(urlOf(p), tk, 0, g);
    renew = setTimeout(() => { if (g === gen) again('토큰 바꾸러 다시 붙기'); }, 50 * 60e3);
  }
  open();
  return { close() { closed = true; clearTimeout(pending); stop(); }, tree: () => tree, ready: () => ready, _open: () => (req0 ? 1 : 0) };
}

module.exports = { available, token, get, update, listen, apply, urlOf, calls: () => calls };

// 시험: node tools/rtdb.js --test(사본 적용 판정만) / --live(진짜로 토큰·읽기 한 번, 값은 안 찍음)
if (require.main === module) {
  if (process.argv.includes('--test')) {
    const assert = require('assert');
    let t = apply({}, '/', { a: { x: 1 }, b: { y: 2 } }, false);
    t = apply(t, '/a/x', 5, false);
    t = apply(t, '/b', { z: 3, y: null }, true);
    t = apply(t, '/c/run', { n: 'wait' }, false);
    t = apply(t, '/a', null, false);
    assert.deepStrictEqual(t, { b: { z: 3 }, c: { run: { n: 'wait' } } });
    assert.deepStrictEqual(apply(t, '/', null, false), {});
    assert.strictEqual(urlOf('/users/u/ideaRunners/신영현-학생자치'), DB + '/users/u/ideaRunners/' + encodeURIComponent('신영현-학생자치') + '.json');
    console.log('rtdb 시험 통과');
  } else if (process.argv.includes('--live')) {
    (async () => {
      console.log('쓸 수 있음:', available());
      const t0 = Date.now();
      const v = await get('/users/uPzJdaRI9JSHxy0IX0PyUMeXR963/ideaRunners');
      console.log(`켜짐 신호 ${Object.keys(v || {}).length}개 읽음, ${Date.now() - t0}ms`);
    })().catch((e) => { console.error('실패:', e.message); process.exit(1); });
  }
}
