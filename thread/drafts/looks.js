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
