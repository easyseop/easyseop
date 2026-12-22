(function(){
'use strict';
const $=id=>document.getElementById(id), C=window.ThreadCore, state=C.seed();
const S={project:'p1',viewer:'u_me',sel:null,filter:'all',q:''};
const VIEWERS=[['u_me','한서윤'],['u_dev','박도현'],['ai_claude','Claude']];
const KEYS=['impl','func','field','deploy'];
const NAME={impl:'구현',func:'제3자 기능 검증',field:'실사용자 검증',deploy:'운영 배포'};
const PASS={impl:'보고',func:'통과',field:'통과',deploy:'배포'};
const calm=matchMedia('(prefers-reduced-motion:reduce)');
const get=path=>{const r=C.handle(state,{method:'GET',path,query:{},userId:S.viewer});return r.status>=400?null:r.body;};
const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
const day=d=>{const x=new Date(d);return `${x.getMonth()+1}월 ${x.getDate()}일`;};
const who=p=>p?p.name+(p.team&&p.kind!=='ai'?`(${p.team})`:''):'미정';
let P,reqs,mss,home,first=true;

/* ---------- 자료 정리 ---------- */
function load(){
  const visible=get('home').projects;
  home=get('home');P=get('projects/'+S.project);
  if(!P||!P.milestones){location.hash=(Array.isArray(visible)?visible:[{id:'p1'}])[0].id;return false;}
  const sample=(window.ThreadSample[S.project]||{reqs:{},cancelled:[]});
  const mine={};
  for(const k of ['decisions','handoffs'])for(const t of home[k])if(t.project&&t.project.id===P.id&&t.requirement&&!mine[t.requirement.id])mine[t.requirement.id]={task:t,kind:k==='decisions'?'결정 대기':'인계받은 업무'};
  const changed=new Set(home.since.changes.filter(c=>c.project&&c.project.id===P.id&&c.requirement).map(c=>c.requirement.id));
  reqs=[];mss=P.milestones.map((m,i)=>Object.assign({n:i+1,state:P.progress.milestones[i].state,done:P.progress.milestones[i].done,total:P.progress.milestones[i].total},{id:m.id,title:m.title,reqs:m.requirements}));
  mss.forEach(m=>m.reqs=m.reqs.map(r=>{
    const x=sample.reqs[r.id]||{},st={};r.stages.forEach(s=>st[s.key]=s.state);
    const need=KEYS.filter(k=>st[k]!=='na');
    const q=Object.assign({},r,{ms:m,x,st,need,mine:mine[r.id]||null,changed:changed.has(r.id)});
    q.issues=[];
    if(r.status!=='done')for(const k of need){if(st[k]==='fail')q.issues.push(NAME[k]+' 실패');if(st[k]==='redo')q.issues.push(NAME[k]+' 재검증 필요');}
    if(r.status==='blocked')q.issues.push('막힘');
    const seen=(x.checks||[]).some(c=>c.pass+c.fail>0);
    if(seen)for(const c of x.checks)if(c.need&&!(c.pass+c.fail))q.issues.push(`${c.type} 확인 0/${c.need}건`);
    if(x.followup)q.issues.push('완료 후 후속 조치');
    q.saidOnly=st.impl==='pass'&&['func','field','deploy'].every(k=>st[k]!=='pass'&&st[k]!=='fail'&&st[k]!=='part');
    reqs.push(q);return q;
  }));
  P.out=(P.cancelled||[]).map(c=>({title:c.title,reason:(c.cancelled&&c.cancelled.reason)||c.reason||c.note||''})).concat(sample.cancelled.map(c=>Object.assign({sample:true},c)));
  if(S.sel&&!reqs.some(r=>r.id===S.sel))S.sel=null;
  return visible;
}
const status=r=>C.STATUS[r.status];
function progressText(r){
  if(r.status==='done')return '완료';
  if(!r.need.length)return r.hidden_tasks?`열람 제한 업무 ${r.hidden_tasks}건`:'등록된 업무 없음';
  if(r.status==='todo')return '';
  const conf=r.need.filter(k=>k!=='impl'),ok=conf.filter(k=>r.st[k]==='pass').length;
  const impl=r.st.impl==='na'?'':r.st.impl==='pass'?'구현 보고, ':r.st.impl==='part'?'구현 일부 보고, ':r.status==='doing'?'구현 중, ':'구현 전, ';
  return `${impl}확인 ${ok}/${conf.length}단계`;
}
const FILTERS=[
  ['all','전체',()=>true],['mine','내가 처리할 것',r=>!!r.mine],['bad','문제 있음',r=>r.issues.length>0],
  ['said','구현 보고뿐, 확인 없음',r=>r.saidOnly],['left','남음',r=>r.status!=='done'],['done','완료',r=>r.status==='done'],['new','마지막 확인 이후 변경',r=>r.changed]];
function hit(r){
  if(!FILTERS.find(f=>f[0]===S.filter)[2](r))return false;
  const q=S.q.trim().toLowerCase();if(!q)return true;
  return [r.title,r.ms.title,status(r)].concat(r.x.deliverables||[]).concat(...r.tasks.map(t=>[t.title,t.assignee&&t.assignee.name,t.next_owner&&t.next_owner.name])).some(s=>s&&s.toLowerCase().includes(q));
}

/* ---------- 도형 ---------- */
const cv=document.createElement('canvas').getContext('2d');
let family;
const measure=(s,size,w)=>{cv.font=`${w} ${size}px ${family}`;return cv.measureText(s).width;};
function wrap(text,max,size,w){
  const out=[];let line='';
  for(const word of text.split(' ')){const t=line?line+' '+word:word;if(measure(t,size,w)<=max||!line)line=t;else{out.push(line);line=word;}}
  out.push(line);return out;
}
/* 각도 a: 0 = 왼쪽 끝, PI = 오른쪽 끝 */
const pt=(g,r,a)=>[g.cx-r*Math.cos(a),g.cy-r*Math.sin(a)];
const f=n=>n.toFixed(2);
function sector(g,a0,a1,r0,r1,gap){
  const o=r=>Math.min(Math.asin(Math.min(1,gap/r)),(a1-a0)/2-.002);
  const p=[pt(g,r1,a0+o(r1)),pt(g,r1,a1-o(r1)),pt(g,r0,a1-o(r0)),pt(g,r0,a0+o(r0))].map(q=>f(q[0])+' '+f(q[1]));
  return `M${p[0]}A${f(r1)} ${f(r1)} 0 0 1 ${p[1]}L${p[2]}A${f(r0)} ${f(r0)} 0 0 0 ${p[3]}Z`;
}
/* 가로 글상자가 부채꼴 조각 안에 온전히 들어가는 자리. 없으면 null */
function place(w,h,a0,a1,r0,r1,want){
  const am=(a0+a1)/2,c=Math.cos(am),s=Math.sin(am);let best=null;
  for(let r=r0;r<=r1;r+=3){
    const x=-r*c,y=-r*s;let ok=true;
    for(const dx of [-w/2,0,w/2])for(const dy of [-h/2,0,h/2]){
      const X=x+dx,Y=y+dy,R=Math.hypot(X,Y),A=Math.atan2(-Y,-X);
      if(R<r0+7||R>r1-7||(A-a0)*R<8||(a1-A)*R<8||-Y<4)ok=false;
    }
    if(ok&&(!best||Math.abs(r-want)<Math.abs(best-want)))best=r;
  }
  return best;
}
function geometry(){
  const W=$('stage').clientWidth,compact=W<760,wide=W>=1240;
  const side=wide?250:W>=900?160:compact?40:96;
  const top=wide?56:compact?96:W<900?132:104;
  let R=W/2-side;
  if(wide)R=Math.min(R,Math.max(380,innerHeight-56-48-72-top-116));
  R=Math.floor(R);
  const hub=Math.round(R*(compact?.36:.315)),band=compact?12:18,r0=hub+band+6,ring=(R-r0)/4;
  return {W,compact,wide,R,hub,band,r0,ring,cx:W/2,cy:top+R+(compact?16:26),pull:compact?14:24};
}
const passedAny=r=>r.need.some(k=>['pass','part','fail','redo'].includes(r.st[k]));
function wedgeText(g,r,a0,a1,labeled){
  // 채워지지 않은 쐐기만 낱말로 상태를 말한다. 채워진 쐐기는 모양이 말한다.
  const passed=r.need.filter(k=>['pass','part','fail'].includes(r.st[k])).length,done=r.status==='done';
  const single=r.need.length===1&&r.need[0]==='func';
  let word=!done&&!passed&&r.status==='doing'&&r.need.includes('impl')?'구현 중':done?'완료':passed&&r.need.length>1?'':!r.need.length?(r.hidden_tasks?'열람 제한':'업무 없음'):status(r);
  if(!word&&!labeled&&r.status==='blocked')word='막힘';
  const cls=done?'onproof':r.status==='blocked'?'badtext':'';
  const names=n=>!labeled&&!g.compact&&reqs.length<=8?n:[],am=(a0+a1)/2;
  const line=(t,k)=>({word:{t,s:16,w:800,c:cls,lh:22},sub:{t,s:12,w:400,c:done?'onproof':'soft',lh:18},name:{t,s:14,w:done?700:400,c:done?'onproof':'soft',lh:19}})[k];
  const fit=(lines,ra,rb,want,mask)=>{
    const w=Math.max(...lines.map(l=>measure(l.t,l.s,l.w))),h=lines.reduce((a,l)=>a+l.lh,0),at=place(w,h,a0,a1,ra,rb,want);
    if(at==null)return '';
    const [x,y]=pt(g,at,am);let yy=y-h/2;
    return `<g class="wtext${mask?' mask':''}" text-anchor="middle">`+lines.map(l=>{yy+=l.lh;return `<text class="${l.c} ${l.s===16?'t3 x':l.s===14?'t2'+(done?' b':''):'t1'}" x="${f(x)}" y="${f(yy-l.lh*.28)}">${esc(l.t)}</text>`;}).join('')+'</g>';
  };
  const wraps=max=>names([192,180,168,156,144,132,120,108,96,84].map(w=>wrap(r.title,w,14,done?700:400)).filter(L=>L.length<=max));
  if(done||single||!r.need.length||r.status==='hold'){       // 한 덩어리 쐐기: 가운데에 모아 적는다
    const head=word?[line(word,'word')]:[],sub=done?(!labeled&&r.issues.length?[line(r.issues[0],'sub')]:[]):single?[line('검수만 필요','sub')]:[],mid=(g.r0+g.R)/2+8;
    for(const L of wraps(5)){const t=fit(head.concat(sub,L.map(x=>line(x,'name'))),g.r0,g.R,mid);if(t)return t;}
    return fit(head.concat(sub),g.r0,g.R,mid)||fit(head,g.r0,g.R,mid);
  }
  if(!passed&&!labeled)for(const L of wraps(4)){const t=fit([line(word,'word'),...L.map(x=>line(x,'name'))],g.r0+g.ring,g.R,g.r0+2.7*g.ring,true);if(t)return t;}
  // 네 칸 쐐기: 글이 칸 경계를 넘지 않게 칸 하나에 하나씩
  const box=i=>[g.r0+i*g.ring-5,g.r0+(i+1)*g.ring+5,g.r0+(i+.5)*g.ring];
  let out='';
  if(!labeled&&(r.mine||r.issues.length)&&!g.compact)out+=fit([line(r.mine?r.mine.kind:r.issues[0],'sub')],...box(3));
  out+=word?fit([line(word,'word')],...box(2))||fit([line(word,'word')],...box(3)):'';
  if(!r.mine&&!r.issues.length)for(const L of wraps(3)){const t=fit(L.map(x=>line(x,'name')),...box(3));if(t){out+=t;break;}}
  return out;
}
function draw(intro,skip){
  const g=geometry(),{cx,cy,R,hub,band,r0,ring}=g,n=reqs.length,stage=$('stage');
  stage.classList.toggle('compact',g.compact);
  const mg=(g.compact?10:16)/R,w=(Math.PI-mg*(mss.length-1))/n;
  let a=0,wed='',bands='';const spots=[];
  // 이름표 우선순위: 내 차례 → 문제
  const ranked=reqs.filter(r=>r.mine).concat(reqs.filter(r=>!r.mine&&r.issues.length));
  const labeled=new Set(ranked.filter(r=>!(skip&&skip.has(r.id))).slice(0,g.compact?4:8).map(r=>r.id));
  mss.forEach((m,mi)=>{
    const m0=a;
    m.reqs.forEach(r=>{
      const a0=a,a1=a+=w,am=(a0+a1)/2,gap=n>30?1:2.5,mark=r.mine?'mine':r.issues.length?'bad':'';
      let track='',fill='',word='';
      const cell=(cls,ra,rb)=>`<path class="cell ${cls}" d="${sector(g,a0,a1,ra+1.5,rb-1.5,gap+1)}"/>`;
      const say=(t,ra,rb,c)=>{let z=14,at=null;for(z of [14,12]){at=place(measure(t,z,700),z-2,a0,a1,ra-6,rb+6,(ra+rb)/2);if(at!=null)break;}if(at==null)return;const [x,y]=pt(g,at,am);word+=`<text class="wtext ${z===14?'t2':'t1'} b ${c}" text-anchor="middle" x="${f(x)}" y="${f(y+5)}">${t}</text>`;};
      if(r.status==='done')fill=cell('proof',r0,R);
      else if(!r.need.length||(r.status==='hold'&&!passedAny(r)))track=cell('open',r0,R);
      else if(r.need.length===1)track=cell(r.status==='hold'?'open':'track',r0,R),fill=r.st[r.need[0]]==='pass'?cell('proof',r0,R):r.st[r.need[0]]==='fail'?cell('bad',r0,R):r.st[r.need[0]]==='part'?cell('proof',r0,(r0+R)/2):'';
      else KEYS.forEach((k,i)=>{
        const ra=r0+i*ring+(i?1.5:0),rb=r0+(i+1)*ring-(i<3?1.5:0),s=r.st[k];if(s==='na')return;
        track+=cell(r.status==='hold'?'open':'track',ra,rb);
        if(s==='pass')fill+=cell(k==='impl'?'said':'proof',ra,rb);
        if(s==='part'){fill+=cell(k==='impl'?'said':'proof',ra,(ra+rb)/2);say('일부',(ra+rb)/2-3,rb,'');}
        if(s==='fail'){fill+=cell('bad',ra,rb);say('실패',ra,rb,'onbad');}
        if(s==='redo'){track+=`<path class="cell open" style="stroke:var(--alarm)" d="${sector(g,a0,a1,ra+1.5,rb-1.5,gap+1)}"/>`;say('재검증',ra,rb,'badtext');}
      });
      const pull=mark?(r.mine?g.pull:g.pull/2):0,[ox,oy]=[-pull*Math.cos(am),-pull*Math.sin(am)];
      const off=Math.asin((gap+2)/(R+8)),p0=pt(g,R+8,a0+off),p1=pt(g,R+8,a1-off);
      const rim=mark?`<path class="rim ${mark}" d="M${f(p0[0])} ${f(p0[1])}A${R+8} ${R+8} 0 0 1 ${f(p1[0])} ${f(p1[1])}"/>`:'';
      const lab=labeled.has(r.id);
      const aria=[r.title,status(r),progressText(r),r.mine?'내가 처리할 '+r.mine.kind:'',...r.issues.filter(x=>x!=='막힘')].filter(Boolean).join('. ');
      wed+=`<g class="wedge${hit(r)?'':' dim'}" data-id="${r.id}" data-dx="${f(ox)}" data-dy="${f(oy)}" transform="translate(${f(ox)} ${f(oy)})" role="button" tabindex="0" aria-expanded="${S.sel===r.id}" aria-label="${esc(aria)}">${track}<g clip-path="url(#grow)">${fill}</g>${rim}${word}${wedgeText(g,r,a0,a1,lab)}<path class="halo" d="${sector(g,a0,a1,r0-1,R+(mark?13:1),gap-1)}"/></g>`;
      if(mark&&lab){const [x,y]=pt(g,R+12+pull,am),[ex,ey]=pt(g,R+pull+(g.compact?20:26),am);spots.push({r,mark,am,x,y,ex,ey});}
    });
    const bw=(a-m0)*(hub+band/2);
    const o=.5/hub;bands+=`<path class="msband ${m.state}" d="${sector(g,m0+o,a-o,hub,hub+band,2)}"><title>중간 목표 ${m.n}: ${esc(m.title)}</title></path>`;
    const txt=[`중간 목표 ${m.n}${m.state==='done'?'\u00a0\u00a0완료':m.state==='current'?'\u00a0\u00a0진행 중':''}`,`중간 목표 ${m.n}`,`${m.n}`].find(t=>measure(t,12,700)<bw-12);
    if(txt&&band>=16){bands+=`<path id="mp${mi}" fill="none" d="${(()=>{const rr=hub+band/2-4.2,u=pt(g,rr,m0),v=pt(g,rr,a);return `M${f(u[0])} ${f(u[1])}A${f(rr)} ${f(rr)} 0 0 1 ${f(v[0])} ${f(v[1])}`;})()}"/><text class="t1 b ${m.state==='upcoming'?'soft':'onproof'}" text-anchor="middle" aria-hidden="true"><textPath href="#mp${mi}" startOffset="50%">${txt}</textPath></text>`;}
    a+=mg;
  });
  // 고리 이름: 왼쪽 밑변이 눈금이 된다
  let axis='';const stair=ring<68;
  KEYS.forEach((k,i)=>{
    const needs=reqs.filter(r=>r.st[k]&&r.st[k]!=='na'),ok=needs.filter(r=>r.st[k]==='pass').length,count=`${ok}/${needs.length}개`;
    const rm=r0+(i+.5)*ring,x=cx-rm;
    if(stair){const y=cy+24+i*18,xl=cx-(r0+(i+1)*ring)+4;axis+=`<path class="tick" d="M${f(xl)} ${cy+6}V${y-4}h5" fill="none"/><text class="t1 soft" x="${f(xl+9)}" y="${y}">${NAME[k]} <tspan class="b" fill="var(--text)" style="fill:var(--text)">${count} ${PASS[k]}</tspan></text>`;}
    else{const nm={impl:['구현','보고'],func:['제3자 기능','검증 통과'],field:['실사용자','검증 통과'],deploy:['운영','배포']}[k];
      axis+=`<path class="tick" d="M${f(x-ring/2+5)} ${cy+8}H${f(x+ring/2-5)}"/><g text-anchor="middle"><text class="t3 x" x="${f(x)}" y="${cy+30}">${count}</text><text class="t1" x="${f(x)}" y="${cy+49}">${nm[0]}</text><text class="t1" x="${f(x)}" y="${cy+65}">${nm[1]}</text></g>`;}
  });
  const small=hub<130,big=small?'t5':'t6',pr=P.progress;
  const hubText=`<g text-anchor="middle"><text class="${small?'t1':'t3'} soft" x="${cx}" y="${cy-(small?44:62)}">요구사항 ${pr.total}개 중</text><text class="${big} x" x="${cx}" y="${cy-(small?14:18)}">${pr.done}개 완료</text></g>`;
  const cur=mss.find(m=>m.state==='current');
  const H=cy+(stair?152:112);
  stage.innerHTML=`<svg viewBox="0 0 ${g.W} ${H}" height="${H}" role="group" aria-label="요구사항 ${pr.total}개 중 ${pr.done}개 완료. 쐐기 하나가 요구사항 하나이고, 안쪽부터 구현, 제3자 기능 검증, 실사용자 검증, 운영 배포 순서로 채워진다.">
<defs><pattern id="hatch" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="var(--track)"/><rect width="2.6" height="7" fill="var(--proof)"/></pattern><clipPath id="grow"><circle id="growc" cx="${cx}" cy="${cy}" r="${R+4}"/></clipPath></defs>
<g id="leads"></g>${bands}${wed}${axis}${hubText}</svg>`;
  const add=(cls,html,css)=>{const d=document.createElement('div');d.className=cls;d.innerHTML=html;d.style.cssText=css;stage.append(d);return d;};
  const nowHtml=cur?`<small>지금 중간 목표 ${cur.n}/${mss.length}</small><b title="${esc(cur.title)}">${esc(cur.title)}</b>`:'<b>모든 중간 목표 완료</b>';
  const eta=P.pace&&P.pace.eta_days?`<small>최근 ${P.pace.window_days}일 속도로 약 ${P.pace.eta_days}일 뒤</small>`:'';
  const goal=`<small>성공 조건</small>${esc(P.finish)}${eta}`;
  const eg=reqs.some(r=>r.x.followup||r.issues.some(i=>/확인 0\//.test(i)))?'<small>후속 조치와 확인 건수는 예시 데이터</small>':'';
  if(stair){const e=add('end r',`<div class="now">${nowHtml}</div>${goal}${eg}`,`right:${Math.max(16,cx-R)}px;width:${R-28}px;top:${cy+10}px`),h=Math.max(H,cy+22+e.offsetHeight),v=stage.querySelector('svg');v.setAttribute('height',h);v.setAttribute('viewBox',`0 0 ${g.W} ${h}`);}
  else{
    const lw=Math.min(cx-R-44,230);
    add('now',nowHtml,`left:${cx-hub}px;width:${2*hub}px;top:${cy+12}px`);
    add('end',`<small>시작</small>${esc(P.start)}`,`left:32px;width:${lw}px;top:${cy+12}px`);
    add('end r',goal,`right:32px;width:${lw}px;top:${cy+12}px`);
    if(eg)add('end r',eg,`right:${cx-R+4}px;width:${R-hub-24}px;top:${cy+12}px`);
  }
  const dropped=labels(g,spots);
  if(dropped.length)return draw(intro,new Set([...(skip||[]),...dropped]));
  if(intro)grow(g);
}
/* 이름표: 원 바깥에서만, 같은 쪽끼리는 아래에서 위로 쌓는다 */
function labels(g,spots){
  const stage=$('stage'),pad=g.compact?12:g.W<1100?24:32,clear=g.R+g.pull+24,maxW=g.compact?168:g.wide?300:250,minW=g.compact?108:g.W<1000?160:176;
  const sides={l:[],r:[]};
  spots.forEach(s=>{const c=Math.cos(s.am);s.side=Math.abs(c)<.02?null:c>0?'l':'r';if(s.side)sides[s.side].push(s);});
  spots.filter(s=>!s.side).forEach(s=>{s.side=sides.r.length<=sides.l.length?'r':'l';sides[s.side].push(s);});
  let leads='';const dropped=[];
  const avail=y1=>{const dy=g.cy-y1;return Math.min(maxW,Math.floor((dy>=clear?g.cx-20:g.cx-Math.sqrt(clear*clear-dy*dy))-pad));};
  const size=(s,w)=>{s.el.style.width=w+'px';s.el.classList.toggle('narrow',w<216);return s.el.offsetHeight;};
  const flat=s=>s.am>1&&s.am<2.14;            // 꼭대기 쐐기는 이름표가 지시선 높이까지 올라와야 한다
  function upward(list){                        // 아래에서 위로: 쐐기 높이에 가까우면서 넓은 자리
    let floor=g.cy-6;const out=[];
    for(const s of list){let box=null,score=-1e9;
      for(let yb=Math.min(floor,s.ey+110);yb>50;yb-=4){
        const w=avail(yb);if(w<minW)continue;
        const h=size(s,w),y=yb-h;if(y<4||flat(s)&&y+16>s.ey)continue;
        const v=w-Math.abs(y+h/2-s.ey)*.7;if(v>score){score=v;box={w,h,y};}
      }
      if(!box)return null;out.push(box);floor=box.y-10;}
    return out;
  }
  function downward(list){                      // 자리가 모자라면 위에서부터 빈틈없이
    let ceil=6;const out=[];
    for(const s of [...list].reverse()){let box=null;
      for(let y=ceil;y<g.cy-60&&!box;y+=4){let w=Math.min(maxW,avail(y+70));for(let i=0;i<3&&w>=minW;i++){const h=size(s,w),a=avail(y+h);if(a>=w){box={w,h,y};break;}w=a;}
        if(!box&&avail(y+60)<minW)break;}
      if(!box||box.y+14>s.ey+30)return null;out.unshift(box);ceil=box.y+box.h+10;}
    return out;
  }
  for(const k of ['l','r']){
    let L=sides[k].sort((p,q)=>q.y-p.y);
    L.forEach(s=>{
      const el=s.el=document.createElement('button');el.type='button';el.tabIndex=-1;el.dataset.id=s.r.id;
      el.className=`label ${s.mark}${S.sel===s.r.id?' sel':''}${hit(s.r)?'':' dim'}`;el.setAttribute('aria-hidden','true');
      const other=s.r.issues.filter(i=>i!=='막힘');
      if(s.r.mine)el.innerHTML=`<b>${s.r.mine.kind}</b><span>${esc(s.r.title)}</span>`+(other.length?`<i class="warn">${esc(other.slice(0,2).join(' · '))}</i>`:`<i>${esc(s.r.mine.task.next_action)}</i>`);
      else el.innerHTML=`<b>${esc(s.r.issues[0])}</b><span>${esc(s.r.title)}</span>`;
      stage.append(el);
    });
    let boxes=null;
    while(L.length&&!(boxes=upward(L)||downward(L))){const drop=L.find(s=>s.mark==='bad')||L[0];drop.el.remove();dropped.push(drop.r.id);L=L.filter(s=>s!==drop);}
    L.forEach((s,i)=>{
      const box=boxes[i],x=k==='l'?pad:g.W-pad-box.w,dir=k==='l'?1:-1;size(s,box.w);
      Object.assign(s.el.style,{left:x+'px',top:box.y+'px'});
      const edge=k==='l'?x+box.w:x,b=box.y+box.h,near=(s.x-edge)*dir;let d;
      if(s.ey>b-4&&s.ex>x+1&&s.ex<x+box.w-6)d=`M${f(s.x)} ${f(s.y)}L${f(s.ex)} ${f(s.ey)}V${f(b)}`;
      else if(near<40)d=`M${f(s.x)} ${f(s.y)}L${f(edge)} ${f(Math.max(box.y+14,Math.min(b-12,s.y)))}`;
      else{const ty=Math.max(box.y+14,Math.min(b-12,s.ey));d=`M${f(s.x)} ${f(s.y)}L${f(s.ex)} ${f(s.ey)}`+(Math.abs(ty-s.ey)>1?`L${f(edge+14*dir)} ${f(ty)}`:'')+`H${f(edge)}`;}
      leads+=`<path class="lead ${s.mark}${hit(s.r)?'':' dim'}" pathLength="1" d="${d}"/>`;
    });
  }
  stage.querySelector('#leads').innerHTML=leads;
  return dropped;
}
/* 처음 한 번: 증명된 만큼 안에서 밖으로 차오르고, 내 차례·문제가 밀려 나온다 */
let run=0;
function grow(g){
  if(calm.matches)return;
  const id=++run,c=$('growc'),t0=performance.now(),W=[...$('stage').querySelectorAll('.wedge')].filter(w=>+w.dataset.dx||+w.dataset.dy),L=[...$('stage').querySelectorAll('.lead')];
  const ease=x=>1-Math.pow(1-Math.max(0,Math.min(1,x)),4);
  const lab=[...$('stage').querySelectorAll('.label')];
  (function step(now){
    if(id!==run||!c.isConnected)return;
    const t=now-t0,e=ease(t/900),p=ease((t-420)/520);
    c.setAttribute('r',g.r0+(g.R+4-g.r0)*e);
    W.forEach(w=>w.setAttribute('transform',`translate(${w.dataset.dx*p} ${w.dataset.dy*p})`));
    L.forEach(l=>{l.style.strokeDasharray=1;l.style.strokeDashoffset=1-p;});
    lab.forEach(l=>{l.style.opacity=l.classList.contains('dim')?'':Math.max(.15,p);});
    if(t<960)requestAnimationFrame(step);else{L.forEach(l=>l.style.cssText='');lab.forEach(l=>l.style.opacity='');}
  })(t0);
}

/* ---------- 목록 ---------- */
function strip(r){
  if(r.status==='done')return '<span class="strip" aria-hidden="true"><i class="proof"></i></span>';
  if(!r.need.length)return '<span class="strip" aria-hidden="true"><i class="open"></i></span>';
  return '<span class="strip" aria-hidden="true">'+r.need.map(k=>{const c=cls(k,r.st[k]);return `<i${c?` class="${c}"`:''}></i>`;}).join('')+'</span>';
}
const cls=(k,s)=>s==='pass'?(k==='impl'?'said':'proof'):s==='fail'||s==='redo'?'bad':s==='part'?'half':'';
function nextWho(r){const t=r.tasks.find(t=>t.status!=='done'&&t.next_owner);return t?`다음 조치 ${t.next_owner.name}`:'';}
function list(){
  $('chips').innerHTML=FILTERS.map(([k,n,fn])=>{const c=reqs.filter(fn).length;return c||k==='all'?`<button class="btn" type="button" data-f="${k}" aria-pressed="${S.filter===k}">${n} ${c}개</button>`:'';}).join('');
  let h='';
  mss.forEach(m=>{const rs=m.reqs.filter(hit);if(!rs.length)return;
    h+=`<h2>${m.n}. ${esc(m.title)} <small>중간 목표 · 요구사항 ${m.total}개 중 ${m.done}개 완료</small></h2>`+rs.map(r=>{
      const notes=r.mine?`<b class="me">${r.mine.kind}</b> · `:'';
      const iss=r.issues.filter(i=>i!=='막힘');
      const txt=r.status==='done'?`<b class="ok">완료</b> ${day(r.done_at)}`:`${r.status==='blocked'?'<b>막힘</b>':status(r)}${progressText(r)?', '+progressText(r):''}${iss.length||r.mine?'':nextWho(r)?' · '+nextWho(r):''}`;
      return `<button class="row" type="button" data-id="${r.id}" aria-expanded="${S.sel===r.id}"><span class="n">${esc(r.title)}</span>${strip(r)}<span class="w">${notes}${txt}${iss.length?' · <b>'+esc(iss.join(' · '))+'</b>':''}</span></button>`;}).join('');});
  if(!h)h='<p class="empty">맞는 요구사항이 없습니다. 찾는 말을 줄이거나 ‘전체’를 누르세요.</p>';
  if(S.filter==='all'&&!S.q&&(P.later.length||P.out.length))h+=`<details><summary>진척에서 제외: 후순위 ${P.later.length}개, 취소 ${P.out.length}개</summary>`+
    P.later.map(r=>`<div class="out"><span>${esc(r.title)}</span><p>후순위 · ${esc(r.note||'사유 미기록')}</p></div>`).join('')+
    P.out.map(r=>`<div class="out"><s>${esc(r.title)}</s><p>취소${r.sample?'(예시 데이터)':''} · ${esc(r.reason)}</p></div>`).join('')+'</details>';
  $('list').innerHTML=h;
}

/* ---------- 상세 ---------- */
function panel(anim){
  const p=$('panel'),r=reqs.find(r=>r.id===S.sel);
  $('shell').classList.toggle('open',!!r);p.hidden=!r;if(!r){p.innerHTML='';return;}
  const x=r.x,eg='<small>예시 데이터</small>',word={pass:null,fail:'실패',redo:'재검증 필요',part:'일부 통과',none:'미실시'};
  let h=`<div class="ptop"><span>중간 목표 ${r.ms.n} · 요구사항</span><button class="btn" type="button" id="close">닫기</button></div><h2 tabindex="-1" id="ptitle">${esc(r.title)}</h2>
  <p class="state">${r.status==='blocked'?'<em>막힘</em>':status(r)}${r.done_at?' · '+day(r.done_at):''}</p>`;
  if(r.mine){const t=r.mine.task;h+=`<div class="act"><span>${r.mine.kind}${t.handoff_from&&t.handoff_from.name?' · '+esc(t.handoff_from.name)+' 인계':''}</span><p>${esc(t.next_action)}</p><a class="btn" href="#${P.id}">${r.mine.kind==='결정 대기'?'결정하기':'업무 열기'}</a></div>`;}
  if(x.followup)h+=`<h3>완료 후 후속 조치 ${eg}</h3><p class="warn">${esc(x.followup.text)}</p><p>${esc(x.followup.state)} · ${esc(x.followup.owner)}</p>`;
  if(r.need.length){h+='<h3>검증 단계</h3><ul class="steps">'+r.need.map(k=>{const s=r.st[k],nm=r.need.length===1?'제3자 검수':NAME[k];return `<li class="${cls(k,s)}"><i aria-hidden="true"></i><b>${s==='pass'?(k==='impl'?'담당자 보고':k==='deploy'?'배포됨':'통과'):k==='impl'&&s==='part'?'일부 보고':word[s]}</b>${nm}</li>`;}).join('')+'</ul>';}
  if(x.change)h+=`<h3>요구사항 변경 ${eg}</h3><p class="warn">변경 전에 받은 검증은 효력 없음</p><dl class="ba" style="margin-top:8px"><dt>종전</dt><dd>${esc(x.change.from)}</dd><dt>현행</dt><dd class="new">${esc(x.change.to)}</dd></dl>`;
  if(x.checks&&x.checks.length)h+=`<h3>검증 종류별 확인 ${eg}</h3><ul class="kv">`+x.checks.map(c=>{const z=!(c.pass+c.fail),rest=c.need-c.pass-c.fail;return `<li><span>${esc(c.type)}</span><span>${z?`<b class="${r.st.impl==='pass'?'warn':''}">${c.need}건 중 확인 0건</b>`:`${c.need}건 중 <b>${c.pass}건 통과</b>${c.fail?` · <b class="warn">${c.fail}건 실패</b>`:''}${rest?` · ${rest}건 미실시`:''}`}</span></li>`;}).join('')+'</ul>';
  if(x.before)h+=`<h3>이전 → 이후 ${eg}</h3><dl class="ba"><dt>이전</dt><dd>${esc(x.before)}</dd><dt>이후</dt><dd class="new">${esc(x.after)}</dd></dl>`;
  if(x.deliverables)h+=`<h3>산출물 ${eg}</h3>`+(x.deliverables.length?'<ul class="kv">'+x.deliverables.map(d=>`<li><span>${esc(d)}</span></li>`).join('')+'</ul>':'<p>아직 없음</p>');
  h+=`<h3>업무 ${r.tasks.length}건${r.hidden_tasks?` · 열람 제한 업무 ${r.hidden_tasks}건`:''}</h3>`+(r.tasks.length?r.tasks.map(t=>`<div class="task"><a href="#${P.id}">${esc(t.title)}</a><p>${t.status==='blocked'?'<span class="warn">막힘</span>':C.STATUS[t.status]} · 업무 담당자 ${esc(who(t.assignee))}</p>${t.blocked_reason?`<p><b>${t.status==='hold'?'보류 사유':'막힘 사유'}</b> ${esc(t.blocked_reason)}</p>`:''}${t.status!=='done'&&t.next_action?`<p><b>다음 조치</b> ${esc(who(t.next_owner))}: ${esc(t.next_action)}</p>`:''}</div>`).join(''):r.hidden_tasks?'':'<p>등록된 업무 없음</p>');
  p.innerHTML=h;p.scrollTop=0;
  if(anim){p.classList.remove('in');void p.offsetWidth;p.classList.add('in');}
}
let back=null;
function open(id,from){
  const was=S.sel;if(id&&!was)back=from;
  S.sel=id;still=true;hideTip();panel(id&&!was);draw(false);list();
  if(id)$('ptitle').focus({preventScroll:true});
  else{const sel=back==='list'?`.row[data-id="${was}"]`:`.wedge[data-id="${was}"]`,e=document.querySelector(sel);if(e)e.focus({preventScroll:true});}
}
/* ---------- 올려놓기 ---------- */
function showTip(w){
  const r=reqs.find(r=>r.id===w.dataset.id),t=$('tip');
  t.innerHTML=`<b>${esc(r.title)}</b><span>${status(r)}${r.status==='done'||!progressText(r)?'':', '+progressText(r)}</span>`;t.hidden=false;
  const b=w.querySelector('.halo').getBoundingClientRect(),tb=t.getBoundingClientRect(),s=$('stage').getBoundingClientRect();
  t.style.left=Math.max(s.left+8,Math.min(s.right-tb.width-8,b.left+b.width/2-tb.width/2))+'px';
  t.style.top=Math.max(64,b.top-tb.height-8)+'px';
}
const hideTip=()=>{$('tip').hidden=true;};

function render(intro){
  const vis=load();if(!vis)return;
  document.title=P.name+' · Thread';
  $('projects').innerHTML=(Array.isArray(vis)?vis:[]).map(p=>`<a href="#${p.id}"${p.id===P.id?' aria-current="page"':''}>${esc(p.name)}</a>`).join('');
  $('name').textContent=P.name;$('goal').textContent=P.goal;
  panel(false);draw(intro);list();
}
family=getComputedStyle(document.documentElement).getPropertyValue('--font');
$('viewer').innerHTML=VIEWERS.map(v=>`<option value="${v[0]}">${v[1]}</option>`).join('');
$('viewer').onchange=e=>{S.viewer=e.target.value;S.sel=null;S.filter='all';render(true);};
$('q').oninput=e=>{S.q=e.target.value;draw(false);list();};
$('chips').onclick=e=>{const b=e.target.closest('[data-f]');if(!b)return;S.filter=S.filter===b.dataset.f?'all':b.dataset.f;draw(false);list();const n=document.querySelector(`[data-f="${S.filter}"]`);n&&n.focus({preventScroll:true});};
$('list').onclick=e=>{const b=e.target.closest('.row');if(b)open(S.sel===b.dataset.id?null:b.dataset.id,'list');};
const st=$('stage');
st.onclick=e=>{const b=e.target.closest('[data-id]');if(b)open(S.sel===b.dataset.id?null:b.dataset.id,'fig');};
st.onkeydown=e=>{const w=e.target.closest('.wedge');if(!w)return;
  if(e.key==='Enter'||e.key===' '){e.preventDefault();open(S.sel===w.dataset.id?null:w.dataset.id,'fig');}
  const d=e.key==='ArrowRight'?1:e.key==='ArrowLeft'?-1:0;if(d){e.preventDefault();const a=[...st.querySelectorAll('.wedge')];a[(a.indexOf(w)+d+a.length)%a.length].focus();}};
let still=false;st.onpointermove=()=>{still=false;};
st.onpointerover=e=>{if(still)return;const w=e.target.closest('.wedge');w?showTip(w):hideTip();};
st.onpointerleave=hideTip;
st.addEventListener('focusin',e=>{const w=e.target.closest('.wedge');if(w&&w.matches(':focus-visible'))showTip(w);});
st.addEventListener('focusout',hideTip);
addEventListener('scroll',hideTip,{passive:true});
$('panel').onclick=e=>{if(e.target.id==='close')open(null);};
addEventListener('keydown',e=>{if(e.key==='Escape'&&S.sel)open(null);});
function route(){const id=location.hash.slice(1);const same=S.project===id;S.project=/^p\d+$/.test(id)?id:'p1';if(!same||first){S.sel=null;S.filter='all';S.q='';$('q').value='';render(true);}first=false;}
addEventListener('hashchange',route);
let lw=0;addEventListener('resize',()=>{if(innerWidth+innerHeight*1e4!==lw){lw=innerWidth+innerHeight*1e4;draw(false);}});
S.project='';route();
})();
