// 문장 고르기(2026-11-29) — 클로드가 효니 문체 가설을 문장 한 줄씩 묻고, 효니가 폰에서 고른다.
// 출처: 효니 말 «이거 효니 문체 학습에 적용하면 좋을 거 같아»(Matt Pocock 트윗), «쪽지함 탭으로».
// 자료 stylePicks/{id}: k 'ab'(둘 중 고르기)|'sc'(점수 1~4), q 상황, c 앞 문장, a·b 문장, p 답, pat 답한 때, n 한 마디.
// 올리기·모으기는 tools/style.js. 화면은 «내 차례» 띠의 한 줄 → 이 창.
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const SCORE = [[1, '전혀 아니에요'], [2, '조금 어색'], [3, '거의 나'], [4, '딱 나']];
const SWIPE = 80; // 점수 카드: 이만큼 옆으로 밀면 ← 1점 / 4점 →
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

let store = null;
let picks = {};
let cur = ''; // 지금 보이는 문장 id
let last = null; // 방금 답한 것 { id, before } — «방금 것 되돌리기»
let busy = false;
let toast = () => {};
let changed = () => {};

export const styleCount = () => Object.values(picks).filter((x) => x && x.p == null).length;
const queue = () => Object.entries(picks).filter(([, x]) => x && x.p == null).sort((a, b) => (a[1].at || 0) - (b[1].at || 0) || (a[0] < b[0] ? -1 : 1));

// app.js가 저장소를 연 뒤 한 번 부른다. onChange는 «내 차례» 띠를 다시 그리게.
export function startStyle(s, { onChange, say }) {
  store = s; changed = onChange || changed; toast = say || toast;
  bind();
  if (!s.watchStyle) return;
  s.watchStyle((v) => {
    picks = v || {};
    changed();
    const d = $('#style');
    if (d.open && !busy && (!cur || !picks[cur] || picks[cur].p != null)) show(); // 다른 기기에서 답했거나 새로 올라옴
    else if (d.open) prog();
  }, () => {}).catch(() => {});
}

let bound = false;
function bind() {
  if (bound) return; bound = true;
  $('#style-close').addEventListener('click', () => $('#style').close());
  $('#style-undo').addEventListener('click', undo);
  $('#style-card').addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (b && !b.disabled) answer(b.dataset.p); });
  // 카드를 갈아 끼우면 누른 단추가 사라져 포커스가 body로 빠진다 → 창이 아니라 문서에서 듣고 창이 열렸을 때만 받는다
  document.addEventListener('keydown', (e) => {
    if (!$('#style').open || e.target.closest?.('textarea, input') || e.altKey || e.ctrlKey || e.metaKey) return;
    const x = picks[cur]; if (!x) return;
    const k = e.key.toLowerCase();
    if (x.k === 'sc' && /^[1-4]$/.test(k)) { e.preventDefault(); answer(k); }
    if (x.k !== 'sc' && (k === 'a' || k === 'b')) { e.preventDefault(); answer(k); }
  });
  swipe($('#style-card'));
}

export function openStyle() {
  last = null;
  show();
  const d = $('#style');
  if (!d.open) d.showModal();
}

function prog() {
  const n = styleCount();
  $('#style-prog').textContent = n ? `남은 ${n}개` : '';
  $('#style-undo').hidden = !last;
}

function show(dir = 0) {
  const q = queue();
  const card = $('#style-card');
  const note = $('#style-note');
  note.value = '';
  $('#style-note-box').hidden = !q.length;
  $('#style-note-box').open = false; // 카드마다 한 마디 칸을 닫고 비운다
  if (!q.length) {
    cur = '';
    card.className = 'st-card st-empty';
    card.innerHTML = `<p class="st-done">다 골랐어요 🎉</p><p class="st-sub">클로드가 다음 초안을 쓰기 전에 읽어 가요.</p>`;
    prog();
    return;
  }
  const [id, x] = q[0];
  cur = id;
  card.className = 'st-card' + (dir && !calm() ? ' st-in' : '');
  const head = `${x.q ? `<p class="st-q">${esc(x.q)}</p>` : ''}${x.c ? `<p class="st-c">${esc(x.c)}</p>` : ''}`;
  if (x.k === 'sc') {
    card.innerHTML = `${head}<blockquote class="st-one" data-swipe>${esc(x.a)}</blockquote>
      <p class="st-ask">내가 쓴 문장 같나요?</p>
      <div class="st-score">${SCORE.map(([v, l]) => `<button type="button" class="st-sc" data-p="${v}"><b>${v}</b><span>${l}</span></button>`).join('')}</div>
      <p class="st-hint">카드를 옆으로 밀어도 돼요: ← 1점 · 4점 →</p>`;
  } else {
    card.innerHTML = `${head}<p class="st-ask">어느 쪽이 더 나 같아요?</p>
      <div class="st-ab">
        <button type="button" class="st-opt" data-p="a"><span class="st-k">A</span><span class="st-t">${esc(x.a)}</span></button>
        <button type="button" class="st-opt" data-p="b"><span class="st-k">B</span><span class="st-t">${esc(x.b)}</span></button>
      </div>
      <div class="st-more"><button type="button" class="text-btn" data-p="=">둘 다 비슷해요</button><button type="button" class="text-btn" data-p="x">둘 다 나 같지 않아요</button></div>`;
  }
  prog();
}

async function answer(raw) {
  if (busy || !cur) return;
  const x = picks[cur]; if (!x) return;
  const p = x.k === 'sc' ? Number(raw) : raw;
  const n = $('#style-note').value.trim().slice(0, 300);
  const id = cur;
  busy = true;
  for (const b of document.querySelectorAll('#style-card [data-p]')) b.disabled = true;
  const chosen = document.querySelector(`#style-card [data-p="${CSS.escape(String(raw))}"]`);
  chosen?.classList.add('st-chosen');
  const card = $('#style-card');
  const out = x.k === 'sc' ? (p >= 3 ? 'st-out-r' : 'st-out-l') : 'st-out-up';
  const anim = calm() ? Promise.resolve() : new Promise((r) => { setTimeout(() => card.classList.add(out), 120); setTimeout(r, 340); });
  try {
    await Promise.all([store.patchStyle(id, { p, pat: Date.now(), n: n || null }), anim]);
    last = { id };
    picks = { ...picks, [id]: { ...x, p, pat: Date.now(), ...(n ? { n } : {}) } }; // 실시간 값이 오기 전에도 다음 카드로
    busy = false;
    show(1);
    changed();
  } catch (e) {
    busy = false;
    toast('저장하지 못했어요. 인터넷을 확인하고 다시 골라 주세요.');
    show();
  }
}

async function undo() {
  if (!last || busy) return;
  const { id } = last;
  busy = true;
  try {
    await store.patchStyle(id, { p: null, pat: null, n: null });
    const x = picks[id];
    if (x) { const y = { ...x }; delete y.p; delete y.pat; delete y.n; picks = { ...picks, [id]: y }; }
    last = null;
    busy = false;
    show(); // 되돌린 것이 가장 오래된 것이라 다시 맨 앞에 온다
    changed();
    toast('되돌렸어요. 다시 골라 주세요.');
  } catch (e) { busy = false; toast('되돌리지 못했어요. 다시 눌러 주세요.'); }
}

// 점수 카드 밀기(손가락·마우스). 세로 스크롤은 그대로 두고 옆으로 민 것만 잡는다.
function swipe(card) {
  let sx = 0, sy = 0, on = false, el = null;
  card.addEventListener('pointerdown', (e) => {
    el = e.target.closest('[data-swipe]');
    if (!el || busy) return;
    on = true; sx = e.clientX; sy = e.clientY; el.style.transition = 'none';
  });
  card.addEventListener('pointermove', (e) => {
    if (!on) return;
    const dx = e.clientX - sx, dy = e.clientY - sy;
    if (Math.abs(dy) > Math.abs(dx) && Math.abs(dx) < 12) return;
    el.style.transform = `translateX(${dx}px) rotate(${dx / 30}deg)`;
    el.dataset.lean = dx > SWIPE / 2 ? 'r' : dx < -SWIPE / 2 ? 'l' : '';
  });
  const end = (e) => {
    if (!on) return;
    on = false;
    const dx = e.clientX - sx;
    el.style.transition = ''; el.style.transform = ''; el.dataset.lean = '';
    if (e.type === 'pointerup' && Math.abs(dx) >= SWIPE) answer(dx > 0 ? '4' : '1');
  };
  card.addEventListener('pointerup', end);
  card.addEventListener('pointercancel', end);
}
