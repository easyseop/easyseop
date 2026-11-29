// v2: '이어진 공간' 모습을 기본으로 쓴다. 화면이 다시 그려질 때마다 움직임과 접힘을 덧붙인다.
(function () {
  const root = document.documentElement;
  root.setAttribute('data-look', 'c');
  const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function enter() { const m = document.querySelector('main'); if (!m) return; m.classList.remove('enter'); void m.offsetWidth; m.classList.add('enter'); setTimeout(() => m.classList.remove('enter'), 1100); }
  window.addEventListener('hashchange', () => setTimeout(enter, 60));
  setTimeout(enter, 300);

  // 이어진 공간: 글을 줄인 보기. 앱이 화면을 다시 그릴 때마다 덧붙인다(앱 코드는 그대로).
  function compact() {
    const spec = document.querySelector('.spec');
    if (spec && !spec.dataset.look) {
      spec.dataset.look = '1'; spec.classList.add('compact');
      if (spec.children.length > 2) {
        const b = document.createElement('button'); b.type = 'button'; b.className = 'look-more'; b.textContent = '진행 상황·판단 근거 보기';
        b.addEventListener('click', () => { const c = spec.classList.toggle('compact'); b.textContent = c ? '진행 상황·판단 근거 보기' : '접기'; });
        spec.after(b);
      }
    }
    const st = document.querySelector('.stages');
    if (st && !st.dataset.look) {
      st.dataset.look = '1';
      const box = document.createElement('div'); box.className = 'sg-detail'; box.setAttribute('aria-live', 'polite'); st.after(box);
      const show = (li) => {
        const was = li.classList.contains('on'); st.querySelectorAll('.sg').forEach((x) => x.classList.remove('on')); if (!was) li.classList.add('on');
        box.innerHTML = '';
        if (li.classList.contains('on')) li.querySelectorAll(':scope > p').forEach((p) => box.appendChild(p.cloneNode(true)));
        if (li.classList.contains('on') && !box.children.length) { const p = document.createElement('p'); p.textContent = '아직 기록이 없습니다.'; box.appendChild(p); }
      };
      st.querySelectorAll('.sg').forEach((li) => { li.tabIndex = 0; li.setAttribute('role', 'button');
        li.addEventListener('click', (e) => { if (!e.target.closest('button')) show(li); });
        li.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); show(li); } }); });
      const first = st.querySelector('.sg.sg-fail, .sg.sg-redo') || [...st.querySelectorAll('.sg')].find((x) => x.querySelector(':scope > p'));
      if (first && root.getAttribute('data-look') === 'c') show(first);
    }
    document.querySelectorAll('.timeline li').forEach((li) => { if (li.dataset.look) return; li.dataset.look = '1'; li.addEventListener('click', (e) => { if (!e.target.closest('button, a')) li.classList.toggle('open'); }); });
  }
  new MutationObserver(() => compact()).observe(document.getElementById('app'), { childList: true, subtree: true });
  compact();
  document.addEventListener('pointermove', (e) => { const el = e.target.closest && e.target.closest('.item, .proj'); if (!el) return; const r = el.getBoundingClientRect(); el.style.setProperty('--mx', (e.clientX - r.left) + 'px'); el.style.setProperty('--my', (e.clientY - r.top) + 'px'); }, { passive: true });


  // 홈의 큰 숫자: 0에서 올라온다
  function countUp() {
    document.querySelectorAll('.now-n[data-count]').forEach((el) => {
      if (el.dataset.done) return; el.dataset.done = '1';
      const to = Number(el.dataset.count) || 0; if (calm || to < 1) return;
      let i = 0; el.textContent = '0'; const t = setInterval(() => { i += 1; el.textContent = String(i); if (i >= to) clearInterval(t); }, Math.max(60, 420 / to));
    });
  }
  new MutationObserver(countUp).observe(document.getElementById('app'), { childList: true, subtree: true }); countUp();
  // 가장 먼저 할 일 카드: 포인터 쪽으로 살짝 기운다
  document.addEventListener('pointermove', (e) => {
    const el = e.target.closest && e.target.closest('.now-card'); if (!el || calm) return;
    const r = el.getBoundingClientRect(); const x = (e.clientX - r.left) / r.width - .5, y = (e.clientY - r.top) / r.height - .5;
    el.style.setProperty('--rx', (-y * 5).toFixed(2) + 'deg'); el.style.setProperty('--ry', (x * 6).toFixed(2) + 'deg');
    el.style.setProperty('--mx', (e.clientX - r.left) + 'px'); el.style.setProperty('--my', (e.clientY - r.top) + 'px');
  }, { passive: true });
  document.addEventListener('pointerout', (e) => { const el = e.target.closest && e.target.closest('.now-card'); if (el && !el.contains(e.relatedTarget)) { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); } });
  // 변화 목록: 바깥을 누르면 닫힌다
  document.addEventListener('click', (e) => { const d = document.querySelector('.chg[open]'); if (d && !d.contains(e.target)) d.open = false; });
})();
