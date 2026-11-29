// 시안 전환 막대와, 시안에서만 쓰는 작은 움직임. 앱 코드는 건드리지 않는다.
(function () {
  const LOOKS = [['', '지금 화면'], ['a', '움직이는 실'], ['b', '관제실'], ['c', '이어진 공간']];
  const root = document.documentElement;
  let saved = '';
  try { saved = localStorage.getItem('thread.look') || ''; } catch (e) { /* 저장소가 없어도 동작한다 */ }
  const fromHash = (location.search.match(/look=([abc])/) || [])[1];
  const bar = document.createElement('div');
  bar.id = 'look-bar'; bar.setAttribute('role', 'group'); bar.setAttribute('aria-label', '디자인 시안 고르기');
  function apply(v) {
    if (v) root.setAttribute('data-look', v); else root.removeAttribute('data-look');
    try { localStorage.setItem('thread.look', v); } catch (e) { /* 무시 */ }
    bar.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.v === v)));
    window.dispatchEvent(new Event('resize')); // 진척선을 다시 그려 그리기 움직임을 한 번 보여 준다
  }
  LOOKS.forEach(([v, label]) => { const b = document.createElement('button'); b.type = 'button'; b.dataset.v = v; b.textContent = label; b.addEventListener('click', () => apply(v)); bar.appendChild(b); });
  document.body.appendChild(bar);
  apply(fromHash || saved);

  // 화면을 옮길 때 본문이 한 번 들어오는 움직임
  function enter() { const m = document.querySelector('main'); if (!m) return; m.classList.remove('enter'); void m.offsetWidth; m.classList.add('enter'); setTimeout(() => m.classList.remove('enter'), 900); }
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

  // 관제실: 위쪽 띠에 지금 시각
  function clock() {
    const top = document.querySelector('.top'); if (!top) return;
    let c = document.getElementById('look-clock');
    if (!c) { c = document.createElement('span'); c.id = 'look-clock'; const v = top.querySelector('.viewer'); top.insertBefore(c, v || null); }
    const d = new Date(); const p = (n) => String(n).padStart(2, '0');
    c.textContent = `수신 중 ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }
  setInterval(clock, 1000); clock();
})();
