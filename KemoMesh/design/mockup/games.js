
/* ---- chess with a friend: the phone's engine checks every move, the screen only shows the board ---- */
const CHESS={k:'\u265A',q:'\u265B',r:'\u265C',b:'\u265D',n:'\u265E',p:'\u265F'};
const chessSel=new Map();
function chessBubble(m){const t=m.txt,mine=t[1],white=mine==='X',turn=t[2]===mine,state=t[9],b=t.slice(10),over='wbd'.includes(state);
 const line=state==='d'?'Draw':over?((state==='w')===white?'Checkmate, you won':'Checkmate, you lost'):(state==='k'?'Check! ':'')+(turn?`Your turn (${white?'white':'black'})`:'Waiting for their move');
 const d=mk('div','bub glass chessb'+(m.me?' me':''),`<b>Chess</b><div class="sm">${line}</div><div class="chess"></div><span class="meta">${esc(m.t)} ${ticks(m)}</span>`);d.dataset.id=m.id;d.tabIndex=0;
 const g=d.querySelector('.chess'),paint=()=>{const sel=chessSel.get(m.id);g.innerHTML=[...Array(64)].map((_,n)=>{const i=white?n:63-n,p=b[i],w=p!=='-'&&p===p.toUpperCase();return`<button data-q="${i}" class="${(Math.floor(i/8)+i)%2?'dk':'lt'}${sel===i?' on':''}${p==='-'?'':w?' wp':' bp'}" aria-label="${'abcdefgh'[i%8]}${8-Math.floor(i/8)}">${p==='-'?'':CHESS[p.toLowerCase()]+'\uFE0E'}</button>`}).join('')};
 paint();g.onclick=async e=>{const c=e.target.closest('[data-q]');if(!c||sup||rx||over||!turn)return;const i=+c.dataset.q,p=b[i],own=p!=='-'&&(p===p.toUpperCase())===white,from=chessSel.get(m.id);
  if(own){chessSel.set(m.id,i);return paint()}if(from===undefined)return;const r=await nat({c:'game_move',id:m.id,i:from*64+i});if(r.ok)chessSel.delete(m.id);else toast('That move is not allowed')};
 if(m.r){d.classList.add('has');d.append(chip(m))}return d}
const boardBubble=bubble;bubble=m=>m.k==='game'&&m.txt?.[0]==='H'?chessBubble(m):boardBubble(m);
const gameList=chatOptions;chatOptions=(s,c)=>{gameList(s,c);const x=s.querySelector('#xg');if(!x)return;const open=x.onclick;x.onclick=async()=>{await open();setTimeout(()=>{const t=$('#modal .ms');if(t.querySelector('[data-g=chess]'))return;const b=mk('button','big q','Chess');b.dataset.g='chess';b.style.marginBottom='8px';b.onclick=async()=>{closeSheet();const r=await nat({c:'game_new',chat:c.id,id:id()+id(),kind:'chess'});if(!r.ok)toast(why(r.error))};t.append(b)},260)}};

/* ---- the hidden arcade: tap the "Me" title five times, solve the puzzle once. Everything here works with no internet ---- */
const ARCADE=[['race','Turbo Road'],['rpg','Deep Dungeon'],['jet','Buzz Jet'],['run','Desert Run']];
const best=k=>+kept('hi:'+k,0),saveBest=(k,n)=>{if(n>best(k))keep('hi:'+k,n);weekly(k,n)};
const meTitle=$('#me h1')||$('#me header b');let taps=0,tapAt=0;
meTitle?.addEventListener('click',()=>{taps=Date.now()-tapAt<700?taps+1:1;tapAt=Date.now();if(taps<5)return;taps=0;kept('arcade',0)?arcadeSheet():puzzleSheet()});
/* nothing in the settings gives the games away: only the taps on the title open them */
/* slide the tiles into order; it is shuffled by real moves, so it can always be solved */
function puzzleSheet(){const s=sheet('Secret puzzle',`<p class="mut" style="margin-bottom:12px">Put the numbers in order. Tap a tile next to the gap.</p><div class="puz"></div>`),g=s.querySelector('.puz'),a=[1,2,3,4,5,6,7,8,0];
 const near=i=>{const z=a.indexOf(0);return Math.abs(Math.floor(i/3)-Math.floor(z/3))+Math.abs(i%3-z%3)===1},swap=i=>{const z=a.indexOf(0);[a[z],a[i]]=[a[i],a[z]]},solved=()=>a.every((v,i)=>v===(i+1)%9);
 let last=-1;for(let n=0;n<60||solved();n++){const c=[0,1,2,3,4,5,6,7,8].filter(i=>near(i)&&i!==last);last=a.indexOf(0);swap(c[Math.floor(Math.random()*c.length)])}
 const paint=()=>g.innerHTML=a.map((v,i)=>`<button data-i="${i}" class="${v?'':'gap'}">${v||''}</button>`).join('');paint();
 g.onclick=e=>{const b=e.target.closest('[data-i]');if(!b||!near(+b.dataset.i))return;swap(+b.dataset.i);paint();if(solved()){keep('arcade',1);closeSheet().then(()=>{toast('Secret games unlocked');arcadeSheet()})}}}
function arcadeSheet(){const s=sheet('Secret games',ARCADE.map(([k,n])=>`<button class="big q" data-k="${k}" style="margin-bottom:8px">${n} <span class="sm mut">best ${best(k)}</span></button>`).join('')+'<button class="big q" id="ctls" style="margin-bottom:8px">Game controls</button><button class="big a" id="board">Scores with friends</button>');
 s.querySelectorAll('[data-k]').forEach(b=>b.onclick=()=>closeSheet().then(()=>playGame(b.dataset.k)));s.querySelector('#ctls').onclick=()=>closeSheet().then(ctlSheet);s.querySelector('#board').onclick=()=>closeSheet().then(boardSheet)}
const SCORE=/^\u{1F3AE} (.+): (\d{1,9})$/u;
function boardSheet(){const rows=ARCADE.map(([k,n])=>{const l=[['You',best(k)]];for(const c of Object.values(CH)){if(c.group)continue;const top=Math.max(0,...c.msgs.filter(m=>!m.me).map(m=>{const x=SCORE.exec(m.txt||'');return x&&x[1]===n?+x[2]:0}));if(top)l.push([c.name,top])}
  return`<div class="lab">${n}</div>`+l.sort((a,b)=>b[1]-a[1]).map((x,i)=>`<div class="pick"><span class="m"><b>${i+1}. ${esc(x[0])}</b></span><b>${x[1]}</b></div>`).join('')}).join('');sheet('Scores',`<p class="mut" style="margin-bottom:10px">Friends appear after they send you a score.</p>${rows}`)}
const sendScore=(name,n)=>whoSheet('Send your score',c=>{const m=M('text',{me:1,txt:`\u{1F3AE} ${name}: ${n}`,st:0});add(c.id,m);post(c.id,m);toast(`Sent to ${c.name}`)});

/* ---- controls: each game has a few ways to play; the pick is remembered and can be changed any time ---- */
const CTL={
 race:[['slide','Slide','Drag anywhere and the car follows your thumb. A second finger brakes.'],['buttons','Pedals','Steer with your left thumb, brake with your right.'],['lanes','Lanes','Swipe or tap a side to jump one lane.']],
 rpg:[['stick','Joystick','Touch anywhere and push the way you want to walk.'],['dpad','Arrow cross','Arrows like a game pad, bottom left.'],['swipe','Swipe','Swipe to step. Keep your finger down to keep walking.']],
 run:[['tap','Tap anywhere','Tap to jump, hold to jump higher, swipe down to drop.'],['button','Two buttons','Jump under one thumb, drop under the other.']],
 jet:[['tap','Tap to climb','Every tap is one push up.'],['hold','Hold to climb','Hold to rise, let go to fall.']]};
const ctlOf=k=>{const v=kept('ctl:'+k,null);return CTL[k].some(c=>c[0]===v)?v:null};
const ctlButtons=(k,now)=>CTL[k].map(([id,n,t])=>`<button class="gopt${id===now?' on':''}" data-c="${id}" data-g="${k}" aria-pressed="${id===now}"><b>${n}</b><span>${t}</span></button>`).join('');
function ctlSheet(){const s=sheet('Game controls',ARCADE.map(([k,n])=>`<div class="lab">${n}</div>${ctlButtons(k,ctlOf(k)||CTL[k][0][0])}`).join(''));
 s.onclick=e=>{const b=e.target.closest('[data-c]');if(!b)return;keep('ctl:'+b.dataset.g,b.dataset.c);s.querySelectorAll(`[data-g="${b.dataset.g}"]`).forEach(o=>{o.classList.toggle('on',o===b);o.setAttribute('aria-pressed',o===b)})}}
const gearSvg='<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2.5"/><circle cx="8" cy="17" r="2.5"/></svg>';
const bump=n=>{try{navigator.vibrate?.(n)}catch(e){}};

/* one full screen for every game: a canvas, the score, and the controls the player picked */
function playGame(k){$('#game')?.remove();const name=ARCADE.find(x=>x[0]===k)[1];
 const d=mk('div','',`<canvas></canvas><div class="gtop"><span class="gbtns"><button class="rbc" data-x aria-label="Close">${ic('x')}</button><button class="rbc" data-ctl aria-label="Controls">${gearSvg}</button></span><b class="gsc"></b></div><div class="gpad"></div><div class="gpick" hidden></div><div class="gend" hidden><h2></h2><p></p><button class="big a" data-again>Play again</button><button class="big q" data-send>Send score to a friend</button></div>`);d.id='game';$('#app').append(d);
 const cv=d.querySelector('canvas'),W=360,H=Math.round(360*(d.clientHeight/d.clientWidth||2)),k2=Math.min(2,devicePixelRatio||1);cv.width=W*k2;cv.height=H*k2;const x=cv.getContext('2d');x.scale(k2,k2);
 let raf=0,score=0,over=false,paused=false,handlers={};const pad=d.querySelector('.gpad'),end=d.querySelector('.gend'),pick=d.querySelector('.gpick'),fingers=new Set();
 const at=e=>{const r=cv.getBoundingClientRect();return{x:(e.clientX-r.left)*W/r.width,y:(e.clientY-r.top)*H/r.height}};
 cv.onpointerdown=e=>{e.preventDefault();try{cv.setPointerCapture(e.pointerId)}catch(_){}fingers.add(e.pointerId);if(!over&&!paused)handlers.down?.(at(e),e.pointerId,fingers.size)};
 cv.onpointermove=e=>{if(fingers.has(e.pointerId)&&!over&&!paused)handlers.move?.(at(e),e.pointerId)};
 cv.onpointerup=cv.onpointercancel=e=>{if(!fingers.delete(e.pointerId))return;handlers.up?.(at(e),e.pointerId,fingers.size)};
 d.oncontextmenu=e=>e.preventDefault();
 const api={x,W,H,pad,cv,k2,held:{},show:(n,extra='')=>{score=n;const t=n+(extra?'  '+extra:''),el=d.querySelector('.gsc');if(el.textContent!==t)el.textContent=t},
  end:(title='Game over')=>{if(over)return;over=true;bump(90);saveBest(k,score);end.querySelector('h2').textContent=title;end.querySelector('p').textContent=`Score ${score}. Best ${best(k)}.`;end.hidden=false},
  touch:h=>{handlers=h},
  /* a button that stays pressed only while a finger is really on it */
  key:(label,cls,down,up)=>{const b=mk('button',cls,label);pad.append(b);let id=null;const off=e=>{if(e.pointerId!==id)return;id=null;b.classList.remove('down');up?.()};
   b.onpointerdown=e=>{e.preventDefault();if(over||paused)return;id=e.pointerId;try{b.setPointerCapture(id)}catch(_){}b.classList.add('down');bump(8);down(e,b)};b.onpointerup=b.onpointercancel=b.onlostpointercapture=off;return b},
  over:()=>over};
 const game=GAMES[k](api);
 const use=mode=>{pad.innerHTML='';pad.className='gpad '+k+'-'+mode;d.dataset.mode=mode;handlers={};api.held={};fingers.clear();game.controls(mode)};
 const choose=first=>{paused=true;const now=ctlOf(k);pick.innerHTML=`<div><h2>${first?'How do you want to play?':'Controls'}</h2>${ctlButtons(k,now)}<p class="sm">${first?'You can change this later with the button next to Close, or in Me.':''}</p>${first?'':'<button class="big a" data-ok>Back to the game</button>'}</div>`;pick.hidden=false;
  pick.onclick=e=>{const c=e.target.closest('[data-c]');if(c){keep('ctl:'+k,c.dataset.c);use(c.dataset.c)}else if(!e.target.closest('[data-ok]'))return;pick.hidden=true;paused=false}};
 use(ctlOf(k)||CTL[k][0][0]);if(!ctlOf(k))choose(true);d.querySelector('[data-ctl]').onclick=()=>{if(!over)choose(false)};
 let t0=performance.now();
 const frame=t=>{if(!d.isConnected)return;const dt=Math.max(0,Math.min(.05,(t-t0)/1000));t0=t;if(!over&&!paused&&!document.hidden)game.step(dt);game.draw();raf=requestAnimationFrame(frame)};raf=requestAnimationFrame(frame);
 d.close=()=>{cancelAnimationFrame(raf);saveBest(k,score);d.remove()};d.querySelector('[data-x]').onclick=d.close;
 end.querySelector('[data-again]').onclick=()=>{d.close();playGame(k)};end.querySelector('[data-send]').onclick=()=>{d.close();sendScore(name,score)}}
const gameBack=goBack;goBack=()=>{const g=$('#game');if(g){g.close();return true}return gameBack()};

const GAMES={
 /* a night highway in perspective: every point has a place ahead of the car and is projected onto the screen */
 race(g){const{x,W,H,k2}=g,HZ=Math.round(H*.46),CAM=1.7,F=W*.9,ROAD=2.8;let car=0,vx=0,speed=0,dist=0,lives=3,hit=0,next=40,curve=0,aim=0,change=0,score=0,coins=0,side=0,coinIn=30,propIn=0,nprop=0,mode='slide',want=0,steer=0,brake=false,slider=null,start=null,pan=0;const others=[],props=[],money=[],sparks=[];
  const TAU=Math.PI*2,fill=(c,pts)=>{x.fillStyle=c;x.beginPath();x.moveTo(pts[0][0],pts[0][1]);for(let i=1;i<pts.length;i++)x.lineTo(pts[i][0],pts[i][1]);x.fill()};
  const oval=(cx,cy,rx,ry,c)=>{x.fillStyle=c;x.beginPath();x.ellipse(cx,cy,rx,ry,0,0,TAU);x.fill()},box=(a,b,w,h,r,c)=>{x.fillStyle=c;x.beginPath();x.roundRect(a,b,w,h,r);x.fill()};
  const P=(px,py,z)=>{const s=F/z;return[W/2+(px+curve*z*z*.0017-car*.85)*s,HZ+(CAM-py)*s,s]};
  /* the far city is painted once, then only slid sideways */
  const city=document.createElement('canvas');city.width=W*k2;city.height=120*k2;{const c=city.getContext('2d');c.scale(k2,k2);
   c.fillStyle='#4a2a70';c.beginPath();c.moveTo(0,120);for(let i=0;i<=W;i+=12)c.lineTo(i,62+Math.sin(i/W*Math.PI*6)*16+Math.sin(i/W*Math.PI*14)*7);c.lineTo(W,120);c.fill();
   for(let layer=0;layer<2;layer++){let a=0;while(a<W){const w=18+Math.random()*30,h=layer?18+Math.random()*48:40+Math.random()*70,bw=Math.min(w,W-a);c.fillStyle=layer?'#1d1440':'#3a2466';c.fillRect(a,120-h,bw,h);
     for(let wy=126-h;wy<114;wy+=8)for(let wx=a+3;wx<a+bw-4;wx+=7)if(Math.random()<(layer?.22:.1)){c.fillStyle=Math.random()<.7?'#ffd98a':'#7fe7ff';c.globalAlpha=layer?.95:.55;c.fillRect(wx,wy,3,4);c.globalAlpha=1}a+=w+(layer?3:0)}}}
  const stars=[...Array(40)].map(()=>[Math.random()*W,Math.random()*HZ*.6,Math.random()<.2?2:1]);
  const sky=x.createLinearGradient(0,0,0,HZ);sky.addColorStop(0,'#0c0826');sky.addColorStop(.6,'#3b1d63');sky.addColorStop(1,'#ff6f91');
  const haze=x.createLinearGradient(0,HZ,0,HZ+90);haze.addColorStop(0,'rgba(255,111,145,.75)');haze.addColorStop(1,'rgba(255,111,145,0)');
  /* a car seen from behind: painted metal, glass, lamps and wheels, drawn once at one size and scaled by distance */
  const shots={},paintCar=(kind,col,dark,braking)=>{const key=kind+col+braking;if(shots[key])return shots[key];const c=document.createElement('canvas');c.width=320;c.height=320;const q=c.getContext('2d');q.translate(160,300);q.scale(220,220);
   const shade=(y0,y1,...s)=>{const g=q.createLinearGradient(0,y0,0,y1);s.forEach((v,i)=>g.addColorStop(i/(s.length-1),v));return g},rr=(a,b,w,h,r,f)=>{q.fillStyle=f;q.beginPath();q.roundRect(a,b,w,h,r);q.fill()},path=(f,d)=>{q.fillStyle=f;q.fill(new Path2D(d))};
   const o=q.createRadialGradient(0,0,.1,0,0,.72);o.addColorStop(0,'rgba(0,0,0,.75)');o.addColorStop(1,'rgba(0,0,0,0)');q.save();q.scale(1,.2);q.fillStyle=o;q.beginPath();q.arc(0,0,.72,0,7);q.fill();q.restore();
   for(const a of[-.6,.38]){rr(a,-.34,.22,.34,.07,shade(-.34,0,'#2b2b33','#08080b'));q.strokeStyle='#44444f';q.lineWidth=.012;for(let i=1;i<4;i++){q.beginPath();q.moveTo(a+i*.055,-.13);q.lineTo(a+i*.055,-.02);q.stroke()}}
   if(kind==='truck'){rr(-.57,-1.22,1.14,1.02,.06,shade(-1.22,-.2,'#ffffff55',col,dark));rr(-.57,-1.22,1.14,1.02,.06,shade(-1.22,-.2,col+'cc',dark));for(const a of[-.51,.015]){rr(a,-1.15,.495,.88,.02,'rgba(0,0,0,.18)');rr(a+(a<0?.42:.04),-.85,.03,.36,.01,'#cfd3e6')}rr(-.57,-.25,1.14,.13,.02,shade(-.25,-.12,'#565668','#17171f'))}
   else{const low=kind==='sport',top=low?-.8:-.94;
    path(shade(top,-.5,col,dark),`M-.46 -.52C-.38 -.62 -.36 ${top} -.24 ${top}L.24 ${top}C.36 ${top} .38 -.62 .46 -.52Z`);
    path(shade(top,-.54,'#0d1830','#3d6a9a'),`M-.36 -.55L-.25 ${top+.07}L.25 ${top+.07}L.36 -.55Z`);path('rgba(200,235,255,.35)',`M-.27 -.55L-.12 ${top+.07}L-.02 ${top+.07}L-.17 -.55Z`);
    path(shade(-.6,-.16,'#ffffff',col,col,dark),'M-.55 -.5C-.45 -.6 .45 -.6 .55 -.5C.62 -.42 .62 -.22 .55 -.17L-.55 -.17C-.62 -.22 -.62 -.42 -.55 -.5Z');
    for(const s of[-1,1])rr(s<0?-.66:.54,-.62,.12,.08,.03,shade(-.62,-.54,col,dark));
    rr(-.54,-.27,1.08,.14,.05,shade(-.27,-.13,'#2a2a36','#0c0c12'));
    if(low){for(const a of[-.4,.34])rr(a,-.66,.05,.12,.01,'#15151d');rr(-.6,-.72,1.2,.07,.03,shade(-.72,-.65,col,dark))}}
   for(const e of[-.5,.26]){q.save();q.shadowColor='#ff1744';q.shadowBlur=braking?38:14;rr(e,-.45,.24,.085,.04,braking?'#ffb3ad':'#ff2450');q.restore();rr(e+.02,-.437,.2,.02,.01,'rgba(255,255,255,.55)')}
   rr(-.14,-.37,.28,.11,.015,'#eef0f6');q.fillStyle='#23233a';q.font='900 .075px sans-serif';q.textAlign='center';q.fillText('BUZZ',0,-.29);
   for(const a of[-.34,.34]){rr(a-.06,-.2,.12,.06,.03,'#8b8b99');rr(a-.04,-.185,.08,.035,.017,'#111')}
   return shots[key]=c};
  function auto(px,z,kind,col,dark,lean=0,braking=false){const[sx,sy,s]=P(px,0,z),u=s*(kind==='truck'?1.3:1.14),k=u/220;x.save();x.translate(sx,sy);x.rotate(lean);x.drawImage(paintCar(kind,col,dark,braking),-160*k,-300*k,320*k,320*k);x.restore()}
  function prop(t){const[sx,sy,s]=P(t.x,0,t.z);if(sx<-s*3||sx>W+s*3)return;x.save();x.translate(sx,sy);x.scale(s,s);
   if(t.k==='lamp'){const to=t.x<0?1:-1;box(-.05,-3.2,.1,3.2,.03,'#8d8fb0');box(to>0?0:-.8,-3.2,.8,.09,.03,'#8d8fb0');oval(.8*to,-3.06,.34,.3,'rgba(255,225,150,.22)');oval(.8*to,-3.1,.15,.09,'#ffe9a8')}
   else if(t.k==='palm'){fill('#3a2340',[[-.1,0],[-.04,-2.2],[.14,-2.2],[.1,0]]);x.strokeStyle='#1c6b63';x.lineWidth=.17;x.lineCap='round';for(const[a,b]of[[-1,-1.9],[1,-1.9],[-.8,-2.8],[.8,-2.8],[0,-3]]){x.beginPath();x.moveTo(.04,-2.2);x.quadraticCurveTo(a*.6,b-.35,a+.04,b+.15);x.stroke()}}
   else{box(-.62,-1,.12,1,.02,'#55587a');box(.5,-1,.12,1,.02,'#55587a');box(-1.1,-2.3,2.2,1.35,.08,t.c);box(-1.02,-2.22,2.04,1.19,.05,'#140c2c');x.fillStyle=t.c;x.font='900 .62px sans-serif';x.textAlign='center';x.textBaseline='middle';x.fillText('BUZZ',0,-1.62)}x.restore()}
  return{controls(m){mode=m;steer=0;brake=false;slider=null;want=Math.round(car/2)*2;
     if(m==='buttons'){let l=false,r=false;const set=()=>steer=(r?1:0)-(l?1:0);g.key('\u25C0','gsteer',()=>{l=true;set()},()=>{l=false;set()});g.key('\u25B6','gsteer',()=>{r=true;set()},()=>{r=false;set()});g.key('BRAKE','gbrake',()=>brake=true,()=>brake=false)}
     else if(m==='slide')g.touch({down(p,id){if(slider===null){slider=id;start={x:p.x,car}}else brake=true},move(p,id){if(id===slider)want=Math.max(-3,Math.min(3,start.car+(p.x-start.x)/W*7.5))},up(p,id){if(id===slider){slider=null;brake=false}else brake=false}});
     else{const lane=n=>{want=Math.max(-2,Math.min(2,want+n*2));bump(8)};let from=null;g.touch({down(p){from={x:p.x,done:false}},move(p){if(from&&!from.done&&Math.abs(p.x-from.x)>30){lane(Math.sign(p.x-from.x));from.done=true}},up(p){if(from&&!from.done)lane(p.x<W/2?-1:1);from=null}});g.key('BRAKE','gbrake',()=>brake=true,()=>brake=false)}},
   step(dt){const top=brake?12:24+Math.min(26,dist/90);speed+=(top-speed)*Math.min(1,dt*(brake?3:.8));dist+=speed*dt;
    if((change-=dt)<0){change=2+Math.random()*3;aim=Math.random()<.35?0:(Math.random()*2-1)*1.4}curve+=(aim-curve)*dt*.8;pan+=curve*dt*speed*.35;
    /* the car eases toward what the thumb asks for, so it answers at once without twitching */
    let v;if(mode==='buttons')v=steer*4.6;else if(mode==='lanes'||slider!==null)v=Math.max(-7,Math.min(7,(want-car)*11));else v=0;
    vx+=(v-vx)*Math.min(1,dt*14);car+=vx*dt;if(mode==='buttons'||(mode==='slide'&&slider===null))car-=curve*dt*speed*.01;
    if(Math.abs(car)>2.5){speed*=1-dt*1.4;if(Math.random()<dt*30)sparks.push({x:car,a:0,dx:(Math.random()-.5)*2})}car=Math.max(-3.2,Math.min(3.2,car));
    if((next-=speed*dt)<0){next=Math.max(12,27-dist/160);const c=[['#ffb020','#a86c0c'],['#31d67b','#17764a'],['#3fa7ff','#1d5b99'],['#ff4fa3','#99245f'],['#eceef8','#8b8fae']][Math.floor(Math.random()*5)],kind=['sedan','sedan','sport','truck'][Math.floor(Math.random()*4)];others.push({x:[-1.7,0,1.7][Math.floor(Math.random()*3)],z:80,v:8+Math.random()*7,c,kind,passed:false})}
    if((coinIn-=speed*dt)<0){coinIn=45+Math.random()*50;const lane=[-1.7,0,1.7][Math.floor(Math.random()*3)];for(let i=0;i<4;i++)money.push({x:lane,z:80+i*3})}
    if((propIn-=speed*dt)<0){propIn=7;nprop++;side^=1;const s=side?1:-1;props.push({k:'lamp',x:s*(ROAD+.7),z:80},{k:nprop%9===0?'sign':'palm',x:-s*(ROAD+(nprop%9===0?2.4:1.6+Math.random()*2.5)),z:80,c:nprop%2?'#c9ff3a':'#3fe0ff'})}
    hit-=dt;for(const t of props)t.z-=speed*dt;
    for(const c of money){c.z-=speed*dt;if(!c.got&&c.z<4&&c.z>2&&Math.abs(c.x-car*.85)<.8){c.got=true;coins++;score+=20;bump(6)}}
    for(const o of others){o.z-=(speed-o.v)*dt;if(!o.passed&&o.z<2.4){o.passed=true;score+=50}if(hit<=0&&o.z<4.3&&o.z>2.3&&Math.abs(o.x-car*.85)<.95){hit=1.6;speed*=.35;lives--;bump(120);for(let i=0;i<16;i++)sparks.push({x:car,a:0,dx:(Math.random()-.5)*5})}}
    for(const l of[others,props,money])for(let i=l.length;i--;)if(l[i].z<1.7||l[i].z>100||l[i].got)l.splice(i,1);
    for(let i=sparks.length;i--;)if((sparks[i].a+=dt)>.45)sparks.splice(i,1);
    g.show(Math.round(dist)+score,'\u2764'.repeat(Math.max(0,lives)));if(lives<=0)g.end('Crashed')},
   draw(){x.save();if(hit>1.2)x.translate((Math.random()-.5)*10,(Math.random()-.5)*8);
    x.fillStyle=sky;x.fillRect(-10,-10,W+20,HZ+11);x.fillStyle='#fff';for(const s of stars)x.fillRect(s[0],s[1],s[2],s[2]);oval(W*.72-curve*14,HZ-62,26,26,'#ffe1a0');oval(W*.72-curve*14,HZ-62,40,40,'rgba(255,200,140,.16)');
    const off=((-pan%W)+W)%W;x.drawImage(city,off,HZ-120,W,120);x.drawImage(city,off-W,HZ-120,W,120);x.fillStyle='#14233f';x.fillRect(-10,HZ,W+20,H-HZ+10);
    const step=3,roll=dist%(step*2),flip=Math.floor(roll/step);for(let i=28;i>=0;i--){const z0=i?Math.max(1,i*step-roll+1.5):1,z1=(i+1)*step-roll+1.5;if(z1<=z0)continue;const odd=(i+flip)%2,a=P(0,0,z0),b=P(0,0,z1),q=(l,r)=>[P(l,0,z0),P(r,0,z0),P(r,0,z1),P(l,0,z1)];
     x.fillStyle=odd?'#1a2c4e':'#152541';x.fillRect(-10,b[1],W+20,a[1]-b[1]+1);fill(odd?'#35374a':'#31333f',q(-ROAD,ROAD));
     for(const e of[-ROAD,ROAD]){fill(odd?'#f4f4ff':'#ff3d6e',q(e-.16,e+.16))}for(const e of[-ROAD+.34,ROAD-.34])fill('#ffd23f',q(e-.03,e+.03));if(odd)for(const e of[-.87,.87])fill('#dfe2ff',q(e-.045,e+.045));
     if(i%2===0&&i<22)for(const e of[-ROAD-.35,ROAD+.35]){const p=P(e,0,z0),t=P(e,.45,z0);x.fillStyle='#8d8fb0';x.fillRect(p[0]-p[2]*.03,t[1],Math.max(1,p[2]*.06),p[1]-t[1]);x.fillStyle=odd?'#3fe0ff':'#c9ff3a';x.fillRect(p[0]-p[2]*.05,t[1],Math.max(1,p[2]*.1),Math.max(1,p[2]*.07))}}
    for(let i=0;i<70;i++){const z=1.8+((i*7.31-dist*.9)%22+22)%22,p=P(((i*.618)%1-.5)*ROAD*1.85,0,z);x.fillStyle=i%2?'rgba(255,255,255,.09)':'rgba(0,0,0,.22)';x.fillRect(p[0],p[1],p[2]*.035,p[2]*.012+1)}
    {const a=P(car*.85,0,3.3),b=P(car*.85,0,11),g2=x.createLinearGradient(0,a[1],0,b[1]);g2.addColorStop(0,'rgba(255,240,190,.22)');g2.addColorStop(1,'rgba(255,240,190,0)');fill(g2,[[a[0]-a[2]*.5,a[1]],[a[0]+a[2]*.5,a[1]],[b[0]+b[2]*1.3,b[1]],[b[0]-b[2]*1.3,b[1]]])}
    x.fillStyle=haze;x.fillRect(-10,HZ,W+20,90);
    const things=[...others.map(o=>({z:o.z,f:()=>auto(o.x,o.z,o.kind,...o.c)})),...props.map(t=>({z:t.z,f:()=>prop(t)})),...money.map(c=>({z:c.z,f:()=>{const p=P(c.x,.45,c.z),r=p[2]*.24,w=Math.abs(Math.cos(dist*.5+c.z*.4));oval(p[0],p[1],r*w+1,r,'#ffb800');oval(p[0],p[1],r*w*.6,r*.65,'#ffe680')}}))].sort((a,b)=>b.z-a.z);
    for(const t of things)if(t.z>3)t.f();
    if(hit<=0||Math.floor(hit*10)%2)auto(car*.85,3,'sport','#8b5cf6','#4c2a9e',Math.max(-.07,Math.min(.07,vx*.014)),brake);
    for(const t of things)if(t.z<=3)t.f();
    for(const s of sparks){const p=P(s.x*.85+s.dx*s.a,.2+s.a*1.4-s.a*s.a*3,3);oval(p[0],p[1],3,3,s.a<.2?'#fff2a8':'#ff8a3d')}
    if(speed>34){x.strokeStyle=`rgba(255,255,255,${Math.min(.4,(speed-34)/40)})`;x.lineWidth=2;for(let i=0;i<9;i++){const p=(dist*.09+i*.137)%1,l=i%2?-1:1,sx=W/2+l*(90+p*150),sy=HZ+40+((i*79)%260)*p+p*60;x.beginPath();x.moveTo(sx,sy);x.lineTo(sx+l*p*34,sy+p*22);x.stroke()}}
    x.restore();
    /* speed and coins, under the close button */
    box(12,86,108,42,12,'rgba(10,6,30,.6)');x.textBaseline='alphabetic';x.textAlign='left';x.fillStyle='#fff';x.font='800 24px sans-serif';x.fillText(Math.round(speed*4),22,114);x.font='700 10px sans-serif';x.fillStyle='#b9b4e0';x.fillText('km/h',72,114);
    box(128,86,66,42,12,'rgba(10,6,30,.6)');oval(146,107,9,9,'#ffb800');oval(146,107,5,6,'#ffe680');x.fillStyle='#fff';x.font='800 17px sans-serif';x.fillText(coins,161,113)}}},

 /* a maze in the dark: you only see what the torch reaches. Find the key, then the stairs. Monsters hunt you once you are near */
 rpg(g){const{x,W,H,pad,cv}=g,T=40,TOP=144,BOT=96,VH=H-TOP-BOT;
  const rnd=n=>Math.floor(Math.random()*n),D=[[1,0],[-1,0],[0,1],[0,-1]];
  const hero={hp:40,max:40,atk:7,def:0,lv:1,xp:0,gold:0,pots:2,floor:0};
  const KIND={rat:{hp:9,atk:4,xp:7,every:1},bat:{hp:7,atk:3,xp:6,every:1},skel:{hp:16,atk:6,xp:11,every:1},ogre:{hp:30,atk:9,xp:20,every:2},dragon:{hp:80,atk:11,xp:80,every:1}};
  let cols,rows,open,seen,lit,me,foes,items,traps,exit,key,torch=0,turn=0,log='',cam=null,shake=0,fade=1,held=null,wait=0,now=0,face=1;const fx=[];
  const id=(a,b)=>b*cols+a,floorAt=(a,b)=>a>=0&&b>=0&&a<cols&&b<rows&&open[id(a,b)];
  const foeAt=(a,b)=>foes.find(f=>f.x===a&&f.y===b),score=()=>(hero.floor-1)*150+hero.gold+hero.lv*25;
  const mob=(k,a,b)=>{const t=KIND[k],more=1+(hero.floor-1)*.22;return{k,x:a,y:b,px:a,py:b,hp:Math.round(t.hp*more),max:Math.round(t.hp*more),atk:Math.round(t.atk*(1+(hero.floor-1)*.16)),xp:t.xp+hero.floor,every:t.every,flash:0,bx:0,by:0}};
  function paths(a,b){const d=new Int16Array(cols*rows).fill(-1),q=[[a,b]];d[id(a,b)]=0;for(let i=0;i<q.length;i++){const[u,v]=q[i];for(const[dx,dy]of D){const p=u+dx,r=v+dy;if(floorAt(p,r)&&d[id(p,r)]<0){d[id(p,r)]=d[id(u,v)]+1;q.push([p,r])}}}return d}
  function build(){hero.floor++;cols=13+Math.min(5,hero.floor)*2;rows=cols+2;open=new Uint8Array(cols*rows);seen=new Uint8Array(cols*rows);
   const stack=[[1,1]];open[id(1,1)]=1;while(stack.length){const[a,b]=stack[stack.length-1],next=D.map(([dx,dy])=>[a+dx*2,b+dy*2,a+dx,b+dy]).filter(([p,r])=>p>0&&r>0&&p<cols-1&&r<rows-1&&!open[id(p,r)]);if(!next.length){stack.pop();continue}const[p,r,u,v]=next[rnd(next.length)];open[id(u,v)]=open[id(p,r)]=1;stack.push([p,r])}
   /* a few walls knocked through, so there is more than one way round */
   for(let n=0;n<cols*rows*.05;){const a=1+rnd(cols-2),b=1+rnd(rows-2);if((a+b)%2){open[id(a,b)]=1;n++}}
   me={x:1,y:1,px:1,py:1,bx:0,by:0,flash:0};const d=paths(1,1),all=[];for(let i=0;i<d.length;i++)if(d[i]>0)all.push([i%cols,Math.floor(i/cols),d[i]]);all.sort((a,b)=>b[2]-a[2]);
   exit=all[0].slice(0,2);const pool=all.slice(1),take=far=>{const near=pool.filter(c=>c[2]>far),c=near.length?near[rnd(near.length)]:pool[0];pool.splice(pool.indexOf(c),1);return c};
   key=take(all[0][2]*.55);items=new Map();traps=new Map();foes=[];const at=c=>id(c[0],c[1]),boss=hero.floor%5===0;
   for(let i=0;i<4+Math.min(3,hero.floor);i++)items.set(at(take(3)),'chest');items.set(at(take(3)),'potion');items.set(at(take(5)),'torch');
   for(let i=0;i<2+hero.floor;i++)traps.set(at(take(4)),false);
   const kinds=['rat','bat'].concat(hero.floor>1?['skel','skel']:['rat']).concat(hero.floor>2?['ogre']:[]);
   for(let i=0;i<Math.min(16,4+hero.floor*2);i++){const c=take(6);foes.push(mob(kinds[rnd(kinds.length)],c[0],c[1]))}
   if(boss)foes.push(mob('dragon',exit[0],exit[1]));torch=0;cam=null;fade=1;log=boss?'Something huge is breathing down here':`Floor ${hero.floor}: find the key`;look()}
  function sight(a,b){let u=me.x,v=me.y;const dx=Math.abs(a-u),dy=-Math.abs(b-v),sx=u<a?1:-1,sy=v<b?1:-1;let e=dx+dy;while(u!==a||v!==b){const e2=2*e;if(e2>=dy){e+=dy;u+=sx}if(e2<=dx){e+=dx;v+=sy}if((u!==a||v!==b)&&!floorAt(u,v))return false}return true}
  const reach=()=>torch>0?6.5:3.8;
  function look(){lit=new Uint8Array(cols*rows);const R=reach();for(let b=Math.max(0,me.y-7);b<Math.min(rows,me.y+8);b++)for(let a=Math.max(0,me.x-7);a<Math.min(cols,me.x+8);a++){const far=Math.hypot(a-me.x,b-me.y);if(far<=R&&(far<1.5||sight(a,b)))lit[id(a,b)]=seen[id(a,b)]=1}}
  const say=(a,b,text,col)=>fx.push({t:'text',x:a,y:b,text,col,age:0,life:.9});
  const burst=(a,b,col,n=14)=>{for(let i=0;i<n;i++)fx.push({t:'dot',x:a+.5,y:b+.5,vx:(Math.random()-.5)*4,vy:(Math.random()-.8)*4,col,age:0,life:.4+Math.random()*.4})};
  function hurt(n,why){n=Math.max(1,n-hero.def);hero.hp-=n;me.flash=.3;shake=.25;say(me.x,me.y,'-'+n,'#ff5c6c');navigator.vibrate?.(40);if(why)log=why;if(hero.hp<=0){hero.hp=0;g.show(score());g.end('You were lost in the maze')}}
  function hit(f){const crit=Math.random()<.15,n=(hero.atk+rnd(4))*(crit?2:1);f.hp-=n;f.flash=.25;me.bx=(f.x-me.x)*.45;me.by=(f.y-me.y)*.45;say(f.x,f.y,(crit?'CRIT ':'')+n,crit?'#ffd23f':'#fff');burst(f.x,f.y,'#e0455c',crit?18:8);log=`You strike the ${f.k}`;
   if(f.hp>0)return;foes.splice(foes.indexOf(f),1);burst(f.x,f.y,'#c9b8ff',22);const gold=f.k==='dragon'?200:3+rnd(9);hero.gold+=gold;hero.xp+=f.xp;say(f.x,f.y,'+'+gold+'g','#ffd23f');log=`The ${f.k} falls`;
   while(hero.xp>=hero.lv*28){hero.xp-=hero.lv*28;hero.lv++;hero.max+=9;hero.hp=hero.max;hero.atk+=2;log=`Level ${hero.lv}! Fully healed`;burst(me.x,me.y,'#c9ff3a',30)}}
  function hunt(){turn++;const d=paths(me.x,me.y);for(const f of foes){if(g.over())return;if(turn%f.every)continue;const far=d[id(f.x,f.y)];
     if(Math.abs(f.x-me.x)+Math.abs(f.y-me.y)===1){f.bx=(me.x-f.x)*.45;f.by=(me.y-f.y)*.45;hurt(f.atk-rnd(3),`The ${f.k} hits you`);continue}
     const chase=far>0&&far<(f.k==='dragon'?5:7);if(!chase&&(f.k==='dragon'||Math.random()<.65))continue;
     const to=D.map(([dx,dy])=>[f.x+dx,f.y+dy]).filter(([a,b])=>floorAt(a,b)&&!foeAt(a,b)&&!(a===me.x&&b===me.y)&&(!chase||d[id(a,b)]<far));if(to.length){const[a,b]=to[rnd(to.length)];f.x=a;f.y=b}}}
  function go(dx,dy){if(g.over())return;if(dx)face=dx;const a=me.x+dx,b=me.y+dy;if(!floorAt(a,b))return;const f=foeAt(a,b);
   if(f)hit(f);
   else{me.x=a;me.y=b;const k=id(a,b),o=items.get(k);
    if(traps.has(k)){traps.set(k,true);burst(a,b,'#ff8a3d');hurt(5+hero.floor*2,'A spike trap!')}
    if(o){items.delete(k);if(o==='potion'){hero.pots++;log='A potion'}else if(o==='torch'){torch=45;log='A bright torch: you see further'}else{burst(a,b,'#ffd23f');const n=rnd(5);if(n===0){hero.atk+=3;log='A sharper sword (+3 attack)'}else if(n===1){hero.def++;log='Better armour (+1 defence)'}else if(n===2){hero.pots++;log='A potion in the chest'}else{const gold=20+rnd(30)*hero.floor;hero.gold+=gold;log=`${gold} gold`}}}
    if(key&&a===key[0]&&b===key[1]){key=null;log='You have the key. Find the stairs';burst(a,b,'#ffd23f',24)}
    if(a===exit[0]&&b===exit[1]){if(key)log='The stairs are locked. Find the key';else if(foes.some(q=>q.k==='dragon'))log='The dragon still lives';else{hero.gold+=25*hero.floor;return build()}}
    if(torch>0)torch--}
   look();hunt()}
  let drink=null,mode='stick',origin=null,thumb=null,finger=null;
  const step=(dx,dy,w)=>{held=[dx,dy];wait=w;go(dx,dy)},stop=()=>{held=null;origin=null;finger=null};
  function sip(){if(g.over())return;if(!hero.pots){log='No potions left';return}if(hero.hp===hero.max){log='You are not hurt';return}hero.pots--;const n=Math.min(hero.max-hero.hp,Math.round(hero.max*.55));hero.hp+=n;say(me.x,me.y,'+'+n,'#5dff9b');burst(me.x,me.y,'#5dff9b');log='You feel better';hunt()}
  function controls(m){mode=m;stop();
   if(m==='dpad'){for(const[l,dx,dy,c]of[['\u25B2',0,-1,'up'],['\u25C0',-1,0,'lf'],['\u25B6',1,0,'rt'],['\u25BC',0,1,'dn']])g.key(l,'gd '+c,()=>step(dx,dy,.24),()=>held=null)}
   else g.touch({down(p,id){if(finger!==null)return;finger=id;origin=p;thumb=p},
     move(p,id){if(id!==finger)return;thumb=p;const dx=p.x-origin.x,dy=p.y-origin.y,flat=Math.abs(dx)>Math.abs(dy),far=Math.max(Math.abs(dx),Math.abs(dy));
      if(far<(mode==='swipe'?22:16)){if(mode==='stick')held=null;return}const to=flat?[Math.sign(dx),0]:[0,Math.sign(dy)],same=held&&held[0]===to[0]&&held[1]===to[1];
      if(mode==='swipe'){origin=p;if(!same){bump(6);step(...to,.34)}}else if(!same){bump(6);step(...to,.24)}},
     up(p,id){if(id===finger)stop()}});
   drink=g.key('','gpot',sip)}
  /* drawing: everything is shapes, so it looks the same on every phone */
  const oval=(cx,cy,rx,ry,c)=>{x.fillStyle=c;x.beginPath();x.ellipse(cx,cy,rx,ry,0,0,7);x.fill()},rect=(a,b,w,h,c)=>{x.fillStyle=c;x.fillRect(a,b,w,h)},tri=(c,...p)=>{x.fillStyle=c;x.beginPath();x.moveTo(p[0],p[1]);for(let i=2;i<p.length;i+=2)x.lineTo(p[i],p[i+1]);x.fill()};
  function knight(cx,cy,bob){oval(cx,cy+15,11,4,'rgba(0,0,0,.45)');cy+=bob;rect(cx-6,cy+6,4,9,'#3b2f63');rect(cx+2,cy+6,4,9,'#3b2f63');tri('#b91c4b',cx-9*face,cy-4,cx-15*face,cy+12,cx-3*face,cy+9);rect(cx-8,cy-5,16,13,'#8b5cf6');rect(cx-8,cy+3,16,2,'#ffd23f');oval(cx,cy-11,8,8,'#d7d9e4');rect(cx-6,cy-12,12,3,'#14102b');tri('#ff4d6d',cx-2,cy-18,cx+3,cy-18,cx-5*face,cy-24);
   x.save();x.translate(cx+9*face,cy+1);x.rotate(face*(.5+Math.hypot(me.bx,me.by)*3));rect(-1.5,-17,3,17,'#e8ecff');rect(-5,-1,10,2.5,'#ffd23f');x.restore()}
  function beast(f,cx,cy,t){const w=f.flash>0?'#fff':null,c=n=>w||n,s=Math.sin(t*5+f.x+f.y);oval(cx,cy+14,11,3.5,'rgba(0,0,0,.45)');
   if(f.k==='rat'){x.strokeStyle=c('#c98b8b');x.lineWidth=2;x.beginPath();x.moveTo(cx-9,cy+7);x.quadraticCurveTo(cx-18,cy+8+s*4,cx-16,cy-1);x.stroke();oval(cx-1,cy+6,10,7,c('#7a6a5e'));oval(cx+8,cy+3,6,5,c('#8d7b6d'));oval(cx+6,cy-2,3,3,c('#c98b8b'));oval(cx+10,cy+2,1.4,1.4,'#ff3344')}
   else if(f.k==='bat'){const y=cy-4+s*3,a=Math.sin(t*16)*7;tri(c('#5b3f8c'),cx-4,y,cx-18,y-8+a,cx-13,y+1,cx-9,y+6);tri(c('#5b3f8c'),cx+4,y,cx+18,y-8+a,cx+13,y+1,cx+9,y+6);oval(cx,y+1,6,7,c('#7c57b8'));tri(c('#7c57b8'),cx-5,y-3,cx-4,y-11,cx-1,y-4);tri(c('#7c57b8'),cx+5,y-3,cx+4,y-11,cx+1,y-4);oval(cx-2,y,1.4,1.4,'#ffef5c');oval(cx+2,y,1.4,1.4,'#ffef5c')}
   else if(f.k==='skel'){const y=cy+s;rect(cx-5,y+6,3,9,c('#cfc9b8'));rect(cx+2,y+6,3,9,c('#cfc9b8'));for(let i=0;i<3;i++)rect(cx-6,y-3+i*3.5,12,2,c('#e9e4d3'));rect(cx-1,y-4,2,12,c('#e9e4d3'));oval(cx,y-10,7,7,c('#f4f0e2'));oval(cx-2.6,y-11,1.8,2.2,'#2b0a14');oval(cx+2.6,y-11,1.8,2.2,'#2b0a14');rect(cx+8,y-10,2,18,c('#a9b0c4'))}
   else if(f.k==='ogre'){const y=cy+s;rect(cx-9,y+7,7,8,c('#3f5e35'));rect(cx+2,y+7,7,8,c('#3f5e35'));oval(cx,y+1,13,11,c('#5e8c4a'));oval(cx,y-11,8,7,c('#6fa057'));tri('#f4f0e2',cx-5,y-7,cx-3,y-12,cx-2,y-7);tri('#f4f0e2',cx+5,y-7,cx+3,y-12,cx+2,y-7);oval(cx-3,y-13,1.6,1.6,'#ff3344');oval(cx+3,y-13,1.6,1.6,'#ff3344');rect(cx+11,y-9,5,17,c('#7a5230'));oval(cx+13.5,y-11,6,6,c('#8d6238'))}
   else{const y=cy-2+s*2,a=Math.sin(t*4)*5;tri(c('#8c1f2c'),cx-6,y-2,cx-23,y-18+a,cx-19,y+4);tri(c('#8c1f2c'),cx+6,y-2,cx+23,y-18+a,cx+19,y+4);oval(cx,y+4,13,12,c('#d13a3a'));oval(cx,y+8,7,8,c('#f0a35e'));oval(cx,y-10,9,8,c('#d13a3a'));tri('#f4e3b2',cx-7,y-15,cx-10,y-25,cx-3,y-17);tri('#f4e3b2',cx+7,y-15,cx+10,y-25,cx+3,y-17);oval(cx-3.5,y-11,2,2,'#ffef5c');oval(cx+3.5,y-11,2,2,'#ffef5c')}
   if(f.hp<f.max){rect(cx-13,cy-23,26,4,'#000');rect(cx-13,cy-23,26*Math.max(0,f.hp/f.max),4,'#ff4d6d')}}
  function thing(o,cx,cy,t){if(o==='chest'){oval(cx,cy+11,12,3,'rgba(0,0,0,.4)');rect(cx-11,cy-3,22,13,'#8d5a2b');oval(cx,cy-3,11,6,'#a86d35');rect(cx-11,cy-4,22,3,'#ffd23f');rect(cx-2.5,cy-3,5,7,'#ffe58a')}
   else if(o==='potion'){const y=cy+Math.sin(t*3)*2;rect(cx-3,y-10,6,7,'#cfe8ff');rect(cx-4,y-12,8,3,'#a86d35');oval(cx,y+3,8,8,'#ff4d8d');oval(cx-3,y,2,3,'rgba(255,255,255,.7)')}
   else{rect(cx-2,cy-2,4,14,'#8d5a2b');const h=9+Math.sin(t*14)*2;tri('#ff8a3d',cx-6,cy-1,cx,cy-h-6,cx+6,cy-1);tri('#ffe58a',cx-3,cy-1,cx,cy-h,cx+3,cy-1)}}
  build();
  return{controls,
   step(dt){if(held&&(wait-=dt)<=0){wait=.16;go(...held)}},
   draw(){const t=performance.now()/1000,dt=Math.min(.05,now?t-now:0);now=t;const ease=1-Math.exp(-dt*18);
    for(const u of[me,...foes]){u.px+=(u.x-u.px)*ease;u.py+=(u.y-u.py)*ease;u.bx*=1-ease*.7;u.by*=1-ease*.7;u.flash-=dt}shake=Math.max(0,shake-dt);fade=Math.max(0,fade-dt*1.8);
    const goal=[(me.x+.5)*T-W/2,(me.y+.5)*T-VH/2];cam=cam?[cam[0]+(goal[0]-cam[0])*(1-Math.exp(-dt*9)),cam[1]+(goal[1]-cam[1])*(1-Math.exp(-dt*9))]:goal;
    rect(0,0,W,H,'#06040f');x.save();x.beginPath();x.rect(0,TOP,W,VH);x.clip();x.translate(-cam[0]+(shake?(Math.random()-.5)*shake*30:0),TOP-cam[1]+(shake?(Math.random()-.5)*shake*30:0));
    const a0=Math.max(0,Math.floor(cam[0]/T)-1),b0=Math.max(0,Math.floor(cam[1]/T)-1),a1=Math.min(cols,a0+Math.ceil(W/T)+3),b1=Math.min(rows,b0+Math.ceil(VH/T)+3);
    for(let b=b0;b<b1;b++)for(let a=a0;a<a1;a++){const k=id(a,b);if(!seen[k])continue;const X=a*T,Y=b*T,h=(a*7+b*13)%5;
     if(open[k]){rect(X,Y,T,T,['#2a2144','#2d2449','#272040','#2b2246','#30264d'][h]);rect(X,Y,T,1,'#1b1430');rect(X,Y,1,T,'#1b1430');if(h===2){oval(X+12,Y+27,2.5,1.5,'#453a68');oval(X+27,Y+11,1.5,1,'#453a68')}}
     else{rect(X,Y,T,T,'#4b3f78');rect(X,Y,T,6,'#6b5ca6');rect(X,Y+T-8,T,8,'#2b2350');x.fillStyle='#342a5e';x.fillRect(X,Y+19,T,2);x.fillRect(X+(b%2?12:27),Y+6,2,13);x.fillRect(X+(b%2?27:12),Y+21,2,11)}}
    for(let b=b0;b<b1;b++)for(let a=a0;a<a1;a++){const k=id(a,b);if(!seen[k])continue;const cx=(a+.5)*T,cy=(b+.5)*T;
     if(traps.get(k))for(let i=-1;i<2;i++)tri('#c8ccd8',cx+i*11-5,cy+10,cx+i*11,cy-6,cx+i*11+5,cy+10);
     if(a===exit[0]&&b===exit[1]){rect(cx-15,cy-15,30,30,'#05030c');for(let i=0;i<4;i++)rect(cx-13+i*2,cy-11+i*7,26-i*4,4,key?'#5a5470':'#c9b8ff')}
     if(items.has(k))thing(items.get(k),cx,cy,t);
     if(key&&a===key[0]&&b===key[1]){const y=cy+Math.sin(t*3)*3;x.strokeStyle='#ffd23f';x.lineWidth=3.5;x.beginPath();x.arc(cx-6,y,6,0,7);x.moveTo(cx,y);x.lineTo(cx+12,y);x.moveTo(cx+7,y);x.lineTo(cx+7,y+6);x.moveTo(cx+12,y);x.lineTo(cx+12,y+5);x.stroke()}
     if(!lit[k])rect(a*T,b*T,T,T,'rgba(6,4,15,.62)')}
    for(const f of foes)if(lit[id(f.x,f.y)])beast(f,(f.px+f.bx+.5)*T,(f.py+f.by+.5)*T,t);
    const mx=(me.px+me.bx+.5)*T,my=(me.py+me.by+.5)*T;knight(mx,my,Math.hypot(me.x-me.px,me.y-me.py)>.08?-Math.abs(Math.sin(t*22))*3:Math.sin(t*3)*.8);if(me.flash>0){x.globalAlpha=me.flash*2;oval(mx,my-2,13,17,'#ff2244');x.globalAlpha=1}
    const R=reach()*T*(1+Math.sin(t*9)*.015),glow=x.createRadialGradient(mx,my,T*.8,mx,my,R);glow.addColorStop(0,'rgba(255,170,60,.10)');glow.addColorStop(.55,'rgba(10,6,20,.12)');glow.addColorStop(1,'rgba(6,4,15,.82)');rect(cam[0]-40,cam[1]-40,W+80,VH+80,glow);
    for(let i=fx.length;i--;){const p=fx[i];p.age+=dt;if(p.age>p.life){fx.splice(i,1);continue}x.globalAlpha=1-p.age/p.life;
     if(p.t==='dot'){p.x+=p.vx*dt;p.y+=p.vy*dt;p.vy+=7*dt;rect(p.x*T-2,p.y*T-2,4,4,p.col)}else{x.font='800 15px sans-serif';x.textAlign='center';x.fillStyle='#000';const Y=(p.y+.3)*T-p.age*34;x.fillText(p.text,(p.x+.5)*T+1,Y+1);x.fillStyle=p.col;x.fillText(p.text,(p.x+.5)*T,Y)}x.globalAlpha=1}
    x.restore();
    /* the bars, what you carry and the map of where you have been */
    const bar=(y,part,c,label)=>{rect(12,y,190,13,'#221a3d');rect(12,y,190*Math.max(0,Math.min(1,part)),13,c);x.fillStyle='#fff';x.font='700 10px sans-serif';x.textAlign='left';x.textBaseline='middle';x.fillText(label,18,y+7)};
    bar(84,hero.hp/hero.max,'#e0455c',`HP ${hero.hp}/${hero.max}`);bar(100,hero.xp/(hero.lv*28),'#8b5cf6',`Level ${hero.lv}`);x.fillStyle='#d8ceff';x.font='700 11px sans-serif';x.fillText(`Attack ${hero.atk}  Defence ${hero.def}  Gold ${hero.gold}${key?'':'  KEY'}`,12,123);x.fillStyle='#ffd23f';x.fillText(log,12,137);
    const s=Math.min(3.4,60/rows),ox=W-12-cols*s,oy=84;rect(ox-2,oy-2,cols*s+4,rows*s+4,'rgba(255,255,255,.08)');for(let b=0;b<rows;b++)for(let a=0;a<cols;a++)if(seen[id(a,b)]&&open[id(a,b)])rect(ox+a*s,oy+b*s,s,s,'#8f7fc7');if(seen[id(...exit)])rect(ox+exit[0]*s-1,oy+exit[1]*s-1,s+2,s+2,'#5dff9b');if(key&&seen[id(key[0],key[1])])rect(ox+key[0]*s-1,oy+key[1]*s-1,s+2,s+2,'#ffd23f');rect(ox+me.x*s-1,oy+me.y*s-1,s+2,s+2,'#fff');
    if(mode==='stick'&&origin){const dx=thumb.x-origin.x,dy=thumb.y-origin.y,l=Math.min(1,34/(Math.hypot(dx,dy)||1));x.strokeStyle='rgba(255,255,255,.35)';x.lineWidth=2;x.beginPath();x.arc(origin.x,origin.y,44,0,7);x.stroke();oval(origin.x+dx*l,origin.y+dy*l,20,20,'rgba(255,255,255,.35)')}
    drink.textContent=`\u2665 ${hero.pots}`;if(fade)rect(0,TOP,W,VH,`rgba(6,4,15,${fade})`);x.textBaseline='alphabetic';g.show(score(),'F'+hero.floor)}}},

 /* Buzz Jet: fly between the towers of a night city */
 jet(g){const{x,W,H,cv,k2}=g;let y=H/2,v=0,t=0,score=0,go=false,mode='tap',hold=false,d=0;const walls=[],trail=[];
  const sky=x.createLinearGradient(0,0,0,H);sky.addColorStop(0,'#0b0824');sky.addColorStop(.6,'#2d1a5e');sky.addColorStop(1,'#d05c8c');
  const town=(col,max,lit)=>{const c=document.createElement('canvas');c.width=W*k2;c.height=200*k2;const q=c.getContext('2d');q.scale(k2,k2);let a=0;while(a<W){const w=Math.min(W-a,22+Math.random()*34),h=30+Math.random()*max;q.fillStyle=col;q.fillRect(a,200-h,w,h);for(let wy=206-h;wy<196;wy+=10)for(let wx=a+4;wx<a+w-5;wx+=9)if(Math.random()<lit){q.fillStyle='rgba(255,217,138,.6)';q.fillRect(wx,wy,3,4)}a+=w}return c};
  const far=town('#291a55',150,.1),near=town('#160f35',90,.18),stars=[...Array(50)].map(()=>[Math.random()*W,Math.random()*H*.6,Math.random()<.2?2:1]);
  const fill=(c,...p)=>{x.fillStyle=c;x.beginPath();x.moveTo(p[0],p[1]);for(let i=2;i<p.length;i+=2)x.lineTo(p[i],p[i+1]);x.fill()};
  function tower(a,top,h){x.fillStyle='#4b2f94';x.fillRect(a,top,56,h);x.fillStyle='#6d47c9';x.fillRect(a,top,9,h);x.fillStyle='#ffe29a';for(let wy=top+12;wy<top+h-8;wy+=18)for(let i=0;i<3;i++)if((i*7+Math.floor((wy-top)/18)*3)%4)x.fillRect(a+15+i*13,wy,6,8)}
  return{controls(m){mode=m;hold=false;g.touch({down(){go=true;hold=true;if(mode==='tap'){v=-300;bump(6)}},up(p,id,left){if(!left)hold=false}})},
   step(dt){if(!go)return g.show(0,mode==='tap'?'Tap to fly':'Hold to fly');d+=dt*150;v+=(mode==='tap'?900:hold?-850:750)*dt;if(mode==='hold')v=Math.max(-300,Math.min(330,v));y+=v*dt;if((t-=dt)<0){t=1.6;const gap=Math.max(145,205-score*2);walls.push({x:W,top:70+Math.random()*(H-gap-200),gap})}
    for(const w of walls){w.x-=150*dt;if(!w.done&&w.x+56<80){w.done=true;score++;bump(6)}if(w.x<92&&w.x+56>68&&(y-10<w.top||y+10>w.top+w.gap))g.end('Crashed')}while(walls[0]?.x<-70)walls.shift();if(y>H-20||y<0)g.end('Crashed');
    trail.push({x:62,y:y+(Math.random()-.5)*5,a:0});for(let i=trail.length;i--;){const p=trail[i];p.a+=dt;p.x-=150*dt;if(p.a>.4)trail.splice(i,1)}g.show(score)},
   draw(){x.fillStyle=sky;x.fillRect(0,0,W,H);x.fillStyle='#fff';for(const s of stars)x.fillRect(s[0],s[1],s[2],s[2]);for(const[c,sp]of[[far,.15],[near,.4]]){const off=-((d*sp)%W);x.drawImage(c,off,H-200,W,200);x.drawImage(c,off+W,H-200,W,200)}
    for(const w of walls){tower(w.x,0,w.top);tower(w.x,w.top+w.gap,H-w.top-w.gap);x.fillStyle='#c9ff3a';x.fillRect(w.x-4,w.top-10,64,10);x.fillRect(w.x-4,w.top+w.gap,64,10)}
    for(const p of trail){x.fillStyle=`rgba(120,220,255,${.55-p.a*1.3})`;x.beginPath();x.arc(p.x,p.y,3+p.a*14,0,7);x.fill()}
    x.save();x.translate(80,y);x.rotate(Math.max(-.4,Math.min(.55,v/700)));const fl=10+Math.random()*8+(hold?8:0);fill('#ff8a3d',-16,-4,-16-fl,0,-16,4);fill('#ffe58a',-16,-2,-16-fl*.55,0,-16,2);
    fill('#7a9410',-6,-3,-16,-16,-6,-15,6,-3);fill('#c9ff3a',24,0,8,-7,-16,-7,-16,7,8,7);fill('#9cc71e',24,0,8,7,-16,7,-16,2);fill('#8b5cf6',4,1,-10,15,-2,15,12,2);x.fillStyle='#bfeaff';x.beginPath();x.ellipse(7,-4,7,3.6,0,0,7);x.fill();x.restore()}}},

 /* Desert Run: a runner at sunset. Hold the screen to jump higher */
 run(g){const{x,W,H,cv}=g,G=H*.7,PX=78;let y=0,v=0,d=0,next=1.1,down=false,air=false,dust=0;const list=[],puffs=[];
  const puff=(n,sp)=>{for(let i=0;i<n;i++)puffs.push({x:PX-8+Math.random()*16,y:G-2,vx:-sp*(.3+Math.random()*.5),vy:-Math.random()*40,r:2+Math.random()*4,age:0})};
  let ask=0;const jump=()=>{v=600;air=true;ask=0;bump(6);puff(8,160)},press=()=>{down=true;if(!y)jump();else ask=.14},release=()=>{down=false;if(v>220)v=220},drop=()=>{if(y){v=Math.min(v,-760);down=false;ask=0}};
  function controls(m){down=false;
   if(m==='button'){g.key('DROP','gbig',drop);g.key('JUMP','gbig gjump',press,release)}
   else{let from=null;g.touch({down(p){from=p;press()},move(p){if(from&&p.y-from.y>34){from=null;drop()}},up(){from=null;release()}})}}
  const limb=(ax,ay,a1,l1,a2,l2,w,c)=>{const bx=ax+Math.sin(a1)*l1,by=ay+Math.cos(a1)*l1,cx=bx+Math.sin(a2)*l2,cy=by+Math.cos(a2)*l2;x.strokeStyle=c;x.lineCap=x.lineJoin='round';x.lineWidth=w;x.beginPath();x.moveTo(ax,ay);x.lineTo(bx,by);x.lineTo(cx,cy);x.stroke();return[cx,cy]};
  const oval=(cx,cy,rx,ry,c,rot=0)=>{x.fillStyle=c;x.beginPath();x.ellipse(cx,cy,rx,ry,rot,0,7);x.fill()};
  function runner(){const p=d/34,up=y>2,hipY=G-y-33+(up?0:Math.abs(Math.cos(p))*3),hx=PX,sx=hx+7,sy=hipY-25;
   oval(PX,G+2,Math.max(8,20-y/8),4,`rgba(60,25,10,${Math.max(.1,.35-y/500)})`);
   const leg=(q,c,shoe)=>{const t=up?(q?.9:-.35):Math.sin(p+q)*.85,k=up?(q?-.5:-1.4):t-(.25+Math.max(0,-Math.cos(p+q))*1.3),[fx,fy]=limb(hx,hipY,t,17,k,17,8,c);oval(fx+3,fy,7,3.6,shoe)};
   const arm=(q,c)=>{const t=up?(q?-1.8:1.6):Math.sin(p+q+Math.PI)*.95,[fx,fy]=limb(sx,sy+3,t,13,t+1.3,12,5.5,c);oval(fx,fy,3,3,'#c98a62')};
   arm(Math.PI,'#8f4a2f');leg(Math.PI,'#1f2a44','#5b1f16');
   x.strokeStyle='#e8542f';x.lineWidth=15;x.lineCap='round';x.beginPath();x.moveTo(hx,hipY-1);x.lineTo(sx,sy);x.stroke();x.strokeStyle='#ffb020';x.lineWidth=3;x.beginPath();x.moveTo(hx+1,hipY-7);x.lineTo(sx+2,sy+2);x.stroke();
   leg(0,'#2f3f66','#8a2f22');
   const nx=sx+4,ny=sy-13;oval(nx,ny,8.5,9.5,'#d9a074');oval(nx-1,ny-5,10,6,'#3a2015',-.15);oval(nx+5,ny-1,1.3,1.6,'#1b0f0a');
   x.strokeStyle='#2bd4c4';x.lineWidth=5;x.beginPath();x.moveTo(sx+2,sy-4);x.quadraticCurveTo(sx-16,sy-10+Math.sin(d/22)*7,sx-30,sy-3+Math.sin(d/17)*9);x.stroke();
   arm(0,'#d9764a')}
  function cactus(o){const cx=o.x+o.w/2,w=Math.min(14,o.w*.55);x.lineCap='round';x.lineJoin='round';const stem=(c,lw,off)=>{x.strokeStyle=c;x.lineWidth=lw;x.beginPath();x.moveTo(cx+off,G);x.lineTo(cx+off,G-o.h+w/2);x.moveTo(cx+off,G-o.h*.42);x.lineTo(cx-w+off,G-o.h*.42);x.lineTo(cx-w+off,G-o.h*.72);x.moveTo(cx+off,G-o.h*.55);x.lineTo(cx+w+off,G-o.h*.55);x.lineTo(cx+w+off,G-o.h*.85);x.stroke()};
   oval(cx,G+2,o.w*.9,4,'rgba(60,25,10,.3)');stem('#1f5c38',w,0);stem('#3f9a5c',w*.45,-w*.18)}
  function rock(o){const{x:a,w,h}=o;oval(a+w/2,G+2,w*.75,4,'rgba(60,25,10,.3)');x.fillStyle='#7c4a35';x.beginPath();x.moveTo(a,G);x.lineTo(a+w*.14,G-h*.65);x.lineTo(a+w*.45,G-h);x.lineTo(a+w*.8,G-h*.78);x.lineTo(a+w,G);x.fill();x.fillStyle='#a86a48';x.beginPath();x.moveTo(a+w*.14,G-h*.65);x.lineTo(a+w*.45,G-h);x.lineTo(a+w*.5,G-h*.35);x.lineTo(a+w*.2,G-h*.15);x.fill()}
  function ridge(col,base,amp,len,speed){x.fillStyle=col;x.beginPath();x.moveTo(0,G);for(let a=0;a<=W+8;a+=8){const u=(a+d*speed)/len;x.lineTo(a,base-amp*(.6*Math.sin(u)+.4*Math.sin(u*2.3+1.7)))}x.lineTo(W,G);x.fill()}
  return{controls,step(dt){const s=250+Math.min(260,d/14);d+=s*dt;v-=(down&&v>0?1350:1900)*dt;y=Math.max(0,y+v*dt);if(!y){v=Math.max(0,v);if(air){air=false;puff(14,s*.6)}if(ask>0)jump()}ask-=dt;
    if(!y&&(dust-=dt)<0){dust=.07;puff(1,s*.5)}
    if((next-=dt)<0){next=.8+Math.random()*.9;const r=Math.random()<.35;list.push(r?{x:W,w:30+Math.random()*18,h:20+Math.random()*16,rock:true}:{x:W,w:18+Math.random()*16,h:36+Math.random()*26})}
    for(const o of list){o.x-=s*dt;if(o.x+6<PX+10&&o.x+o.w-6>PX-10&&y<o.h-8){puff(24,120);navigator.vibrate?.(90);g.end('Ouch')}}while(list[0]?.x<-70)list.shift();
    for(let i=puffs.length;i--;){const p=puffs[i];p.age+=dt;p.x+=p.vx*dt;p.y+=p.vy*dt;if(p.age>.55)puffs.splice(i,1)}g.show(Math.floor(d/10))},
   draw(){const sky=x.createLinearGradient(0,0,0,G);sky.addColorStop(0,'#2a1c5c');sky.addColorStop(.55,'#c2506b');sky.addColorStop(1,'#ffc36b');x.fillStyle=sky;x.fillRect(0,0,W,G);
    const sun=x.createRadialGradient(W*.72,G-120,8,W*.72,G-120,90);sun.addColorStop(0,'rgba(255,244,200,1)');sun.addColorStop(.3,'rgba(255,214,120,.9)');sun.addColorStop(1,'rgba(255,170,90,0)');x.fillStyle=sun;x.fillRect(0,0,W,G);
    ridge('#8d3f5e',G-90,34,62,.04);ridge('#b35b4c',G-50,24,48,.12);ridge('#d9874e',G-18,14,34,.3);
    const sand=x.createLinearGradient(0,G,0,H);sand.addColorStop(0,'#e9a85c');sand.addColorStop(.12,'#c9813f');sand.addColorStop(1,'#6e3a21');x.fillStyle=sand;x.fillRect(0,G,W,H-G);x.fillStyle='#ffd48f';x.fillRect(0,G,W,3);
    /* pebbles and ripples, nearer ones bigger and faster */
    for(let i=0;i<46;i++){const depth=(Math.sin(i*91.7)*43758.5%1+1)%1,yy=G+8+depth*(H-G-16),sp=.8+depth*.7,xx=(((Math.sin(i*47.3)*24634.6%1+1)*W-d*sp)%(W+40)+W+40)%(W+40)-20,r=1+depth*3.4;oval(xx,yy,r*1.5,r*.8,'#8c4d28');oval(xx-r*.3,yy-r*.35,r*.8,r*.35,'#f0b670')}
    x.strokeStyle='rgba(255,220,160,.35)';x.lineWidth=2;for(let i=0;i<8;i++){const yy=G+20+i*i*4.5,xx=((i*131-d*(1+i*.08))%(W+90)+W+90)%(W+90)-60;x.beginPath();x.moveTo(xx,yy);x.quadraticCurveTo(xx+22,yy-4,xx+48,yy);x.stroke()}
    list.forEach(o=>o.rock?rock(o):cactus(o));x.save();x.translate(PX,G-y);x.scale(1.35,1.35);x.translate(-PX,y-G);runner();x.restore();for(const p of puffs){oval(p.x,p.y,p.r*(1+p.age*2.5),p.r*(1+p.age*2),`rgba(245,200,140,${Math.max(0,.6-p.age)})`)}}}}};
