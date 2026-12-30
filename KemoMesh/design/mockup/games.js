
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
const best=k=>+kept('hi:'+k,0),saveBest=(k,n)=>{if(n>best(k))keep('hi:'+k,n)};
const meTitle=$('#me h1')||$('#me header b');let taps=0,tapAt=0;
meTitle?.addEventListener('click',()=>{taps=Date.now()-tapAt<700?taps+1:1;tapAt=Date.now();if(taps<5)return;taps=0;kept('arcade',0)?arcadeSheet():puzzleSheet()});
const arcadeRow=mk('button','row','<span class="m"><b>Secret games</b><div class="sm mut">No internet needed</div></span>');arcadeRow.id='r-arcade';arcadeRow.hidden=!kept('arcade',0);$('#r-glass').after(arcadeRow);arcadeRow.onclick=()=>arcadeSheet();
/* slide the tiles into order; it is shuffled by real moves, so it can always be solved */
function puzzleSheet(){const s=sheet('Secret puzzle',`<p class="mut" style="margin-bottom:12px">Put the numbers in order. Tap a tile next to the gap.</p><div class="puz"></div>`),g=s.querySelector('.puz'),a=[1,2,3,4,5,6,7,8,0];
 const near=i=>{const z=a.indexOf(0);return Math.abs(Math.floor(i/3)-Math.floor(z/3))+Math.abs(i%3-z%3)===1},swap=i=>{const z=a.indexOf(0);[a[z],a[i]]=[a[i],a[z]]},solved=()=>a.every((v,i)=>v===(i+1)%9);
 let last=-1;for(let n=0;n<60||solved();n++){const c=[0,1,2,3,4,5,6,7,8].filter(i=>near(i)&&i!==last);last=a.indexOf(0);swap(c[Math.floor(Math.random()*c.length)])}
 const paint=()=>g.innerHTML=a.map((v,i)=>`<button data-i="${i}" class="${v?'':'gap'}">${v||''}</button>`).join('');paint();
 g.onclick=e=>{const b=e.target.closest('[data-i]');if(!b||!near(+b.dataset.i))return;swap(+b.dataset.i);paint();if(solved()){keep('arcade',1);arcadeRow.hidden=false;closeSheet().then(()=>{toast('Secret games unlocked');arcadeSheet()})}}}
function arcadeSheet(){const s=sheet('Secret games',ARCADE.map(([k,n])=>`<button class="big q" data-k="${k}" style="margin-bottom:8px">${n} <span class="sm mut">best ${best(k)}</span></button>`).join('')+'<button class="big a" id="board">Scores with friends</button>');
 s.querySelectorAll('[data-k]').forEach(b=>b.onclick=()=>closeSheet().then(()=>playGame(b.dataset.k)));s.querySelector('#board').onclick=()=>closeSheet().then(boardSheet)}
const SCORE=/^\u{1F3AE} (.+): (\d{1,9})$/u;
function boardSheet(){const rows=ARCADE.map(([k,n])=>{const l=[['You',best(k)]];for(const c of Object.values(CH)){if(c.group)continue;const top=Math.max(0,...c.msgs.filter(m=>!m.me).map(m=>{const x=SCORE.exec(m.txt||'');return x&&x[1]===n?+x[2]:0}));if(top)l.push([c.name,top])}
  return`<div class="lab">${n}</div>`+l.sort((a,b)=>b[1]-a[1]).map((x,i)=>`<div class="pick"><span class="m"><b>${i+1}. ${esc(x[0])}</b></span><b>${x[1]}</b></div>`).join('')}).join('');sheet('Scores',`<p class="mut" style="margin-bottom:10px">Friends appear after they send you a score.</p>${rows}`)}
const sendScore=(name,n)=>whoSheet('Send your score',c=>{const m=M('text',{me:1,txt:`\u{1F3AE} ${name}: ${n}`,st:0});add(c.id,m);post(c.id,m);toast(`Sent to ${c.name}`)});

/* one full screen for every game: a canvas, the score, and buttons under the thumbs */
function playGame(k){$('#game')?.remove();const name=ARCADE.find(x=>x[0]===k)[1];
 const d=mk('div','',`<canvas></canvas><div class="gtop"><button class="rbc" data-x aria-label="Close">${ic('x')}</button><b class="gsc"></b></div><div class="gpad"></div><div class="gend" hidden><h2></h2><p></p><button class="big a" data-again>Play again</button><button class="big q" data-send>Send score to a friend</button></div>`);d.id='game';$('#app').append(d);
 const cv=d.querySelector('canvas'),W=360,H=Math.round(360*(d.clientHeight/d.clientWidth||2)),k2=Math.min(2,devicePixelRatio||1);cv.width=W*k2;cv.height=H*k2;const x=cv.getContext('2d');x.scale(k2,k2);
 let raf=0,score=0,over=false;const pad=d.querySelector('.gpad'),end=d.querySelector('.gend');
 const api={x,W,H,pad,cv,held:{},show:(n,extra='')=>{score=n;d.querySelector('.gsc').textContent=n+(extra?'  '+extra:'')},
  end:(title='Game over')=>{if(over)return;over=true;saveBest(k,score);end.querySelector('h2').textContent=title;end.querySelector('p').textContent=`Score ${score}. Best ${best(k)}.`;end.hidden=false},
  hold:(key,label)=>{const b=mk('button','',label);pad.append(b);const set=v=>e=>{e.preventDefault();api.held[key]=v};b.onpointerdown=set(true);b.onpointerup=b.onpointercancel=b.onpointerleave=set(false);return b},
  over:()=>over};
 const game=GAMES[k](api);let t0=performance.now();
 const frame=t=>{if(!d.isConnected)return;const dt=Math.min(.05,(t-t0)/1000);t0=t;if(!over&&!document.hidden)game.step(dt);game.draw();raf=requestAnimationFrame(frame)};raf=requestAnimationFrame(frame);
 d.close=()=>{cancelAnimationFrame(raf);saveBest(k,score);d.remove()};d.querySelector('[data-x]').onclick=d.close;
 end.querySelector('[data-again]').onclick=()=>{d.close();playGame(k)};end.querySelector('[data-send]').onclick=()=>{d.close();sendScore(name,score)}}
const gameBack=goBack;goBack=()=>{const g=$('#game');if(g){g.close();return true}return gameBack()};

const GAMES={
 /* a road in true perspective: every point has a place ahead of the car and is projected onto the screen */
 race(g){const{x,W,H}=g,HZ=H*.34,CAM=1.6,F=W*.9,ROAD=2.6;let car=0,speed=0,dist=0,lives=3,hit=0,next=40,curve=0,aim=0,change=0,score=0;const others=[],trees=[];
  g.hold('left','\u25C0');g.hold('brake','Brake');g.hold('right','\u25B6');
  const P=(px,py,z)=>{const bend=curve*z*z*.0016,s=F/z;return[W/2+(px+bend-car*.85)*s,HZ+(CAM-py)*s,s]};
  const poly=(c,pts)=>{x.fillStyle=c;x.beginPath();pts.forEach((p,i)=>i?x.lineTo(p[0],p[1]):x.moveTo(p[0],p[1]));x.fill()};
  /* a box with a back, a roof and the side that faces the camera */
  const box=(cx,y,z,w,h,len,back,top,side)=>{const l=cx-w/2,r=cx+w/2;const a=P(l,y,z),b=P(r,y,z),c=P(r,y+h,z),e=P(l,y+h,z),f=P(l,y+h,z+len),h2=P(r,y+h,z+len);poly(top,[e,c,h2,f]);const sx=cx>car*.85?l:r;poly(side,[P(sx,y,z),P(sx,y,z+len),P(sx,y+h,z+len),P(sx,y+h,z)]);poly(back,[a,b,c,e])};
  const vehicle=(px,z,col,dark)=>{box(px,.05,z+.1,1.05,.16,1.5,'#111','#111','#111');box(px,.18,z,1,.3,1.7,col,col,dark);box(px,.48,z+.35,.72,.26,.8,'#9fd8ff',col,dark);for(const s of[-.34,.34])box(px+s,.3,z-.02,.2,.09,.04,'#ff3b30','#ff3b30','#ff3b30')};
  return{step(dt){const top=g.held.brake?12:22+Math.min(26,dist/90);speed+=(top-speed)*Math.min(1,dt*(g.held.brake?3:.7));dist+=speed*dt;
    if((change-=dt)<0){change=2+Math.random()*3;aim=Math.random()<.35?0:(Math.random()*2-1)*1.4}curve+=(aim-curve)*dt*.8;
    car+=((g.held.right?1:0)-(g.held.left?1:0))*dt*3.2-curve*dt*speed*.018;if(Math.abs(car)>2.3)speed*=1-dt*1.6;car=Math.max(-3.2,Math.min(3.2,car));
    if((next-=speed*dt)<0){next=Math.max(11,26-dist/160);const c=[['#f5a623','#a86c0c'],['#3ddc84','#1f8a50'],['#4aa8ff','#22609c'],['#e14eca','#8b2a7d']][Math.floor(Math.random()*4)];others.push({x:[-1.7,0,1.7][Math.floor(Math.random()*3)],z:70,v:8+Math.random()*7,c,passed:false})}
    if(Math.random()<dt*speed*.12)trees.push({x:(Math.random()<.5?-1:1)*(3.6+Math.random()*3),z:70});
    for(const t of trees)t.z-=speed*dt;hit-=dt;
    for(const o of others){o.z-=(speed-o.v)*dt;if(!o.passed&&o.z<2.2){o.passed=true;score+=50}if(hit<=0&&o.z<4.6&&o.z>2.2&&Math.abs(o.x-car*.85)<.95){hit=1.6;speed*=.35;lives--;navigator.vibrate?.(120)}}
    for(const l of[others,trees])for(let i=l.length;i--;)if(l[i].z<1.6||l[i].z>90)l.splice(i,1);
    g.show(Math.round(dist)+score,'\u2764'.repeat(Math.max(0,lives)));if(lives<=0)g.end('Crashed')},
   draw(){const sky=x.createLinearGradient(0,0,0,HZ);sky.addColorStop(0,'#1b1145');sky.addColorStop(1,'#ff8a5c');x.fillStyle=sky;x.fillRect(0,0,W,HZ);x.fillStyle='#ffd36b';x.beginPath();x.arc(W*.7-curve*26,HZ-34,22,0,7);x.fill();x.fillStyle='#1f6b3a';x.fillRect(0,HZ,W,H-HZ);
    const step=3,off=dist%(step*2);for(let i=26;i>=0;i--){const z0=i?Math.max(.8,i*step-off+1.5):.8,z1=(i+1)*step-off+1.5;if(z1<=z0)continue;const odd=(i+Math.floor(off/step))%2,q=(a,b)=>[P(a,0,z0),P(b,0,z0),P(b,0,z1),P(a,0,z1)];
     poly(odd?'#23753f':'#1d6436',[[0,P(0,0,z1)[1]],[W,P(0,0,z1)[1]],[W,P(0,0,z0)[1]],[0,P(0,0,z0)[1]]]);poly(odd?'#444a55':'#3c414b',q(-ROAD,ROAD));for(const e of[-ROAD,ROAD])poly(odd?'#fff':'#e33',q(e-.14,e+.14));if(odd)for(const e of[-.87,.87])poly('#ddd',q(e-.04,e+.04))}
    const things=[...others.map(o=>({z:o.z,f:()=>vehicle(o.x,o.z,...o.c)})),...trees.map(t=>({z:t.z,f:()=>{box(t.x,0,t.z,.3,.8,.3,'#6b4226','#6b4226','#4d2f1b');const a=P(t.x-.9,.7,t.z),b=P(t.x+.9,.7,t.z),c=P(t.x,3,t.z);poly('#0f4d2a',[a,b,c])}}))].sort((a,b)=>b.z-a.z);
    things.filter(t=>t.z>3).forEach(t=>t.f());if(hit<=0||Math.floor(hit*10)%2)vehicle(car*.85,3,'#8b5cf6','#4c2a9e');things.filter(t=>t.z<=3).forEach(t=>t.f())}}},

 /* a small dungeon: walk, bump into monsters to fight, find the stairs. A boss waits on every fifth floor */
 rpg(g){const{x,W,H}=g,N=9,R=11,C=W/N,TOP=92;let hero={hp:30,max:30,atk:6,lv:1,xp:0,gold:0,pots:1,floor:0},pos,walls,things,log='Find the stairs';
  const key=(a,b)=>a+','+b,rnd=n=>Math.floor(Math.random()*n),score=()=>(hero.floor-1)*100+hero.gold+hero.lv*20;
  function floor(){hero.floor++;const boss=hero.floor%5===0;for(;;){walls=new Set();for(let i=0;i<22;i++)walls.add(key(rnd(N),rnd(R)));walls.delete(key(0,0));const end=key(N-1,R-1);walls.delete(end);
     const seen=new Set([key(0,0)]),q=[[0,0]];while(q.length){const[a,b]=q.shift();for(const[u,v]of[[a+1,b],[a-1,b],[a,b+1],[a,b-1]])if(u>=0&&v>=0&&u<N&&v<R&&!walls.has(key(u,v))&&!seen.has(key(u,v))){seen.add(key(u,v));q.push([u,v])}}
     if(!seen.has(end))continue;pos=[0,0];things=new Map([[end,{t:'stairs'}]]);const free=[...seen].filter(k=>k!==end&&k!=='0,0'),take=()=>free.splice(rnd(free.length),1)[0],f=hero.floor;
     const put=(n,make)=>{for(let i=0;i<n&&free.length;i++)things.set(take(),make())};
     put(Math.min(8,3+Math.floor(f/2)),()=>{const big=Math.random()<.25;return{t:'foe',e:big?'\u{1F479}':['\u{1F400}','\u{1F987}','\u{1F577}\uFE0F','\u{1F480}'][rnd(4)],hp:(big?14:7)+f*3,atk:(big?5:3)+Math.floor(f*1.2),xp:(big?14:7)+f}});
     if(boss)put(1,()=>({t:'foe',e:'\u{1F409}',boss:true,hp:30+f*9,atk:6+Math.floor(f*1.6),xp:40+f*4}));
     put(2,()=>({t:'gold'}));put(1,()=>({t:'pot'}));if(Math.random()<.5)put(1,()=>({t:'sword'}));log=boss?'A dragon guards this floor':`Floor ${f}`;return}}
  floor();
  function go(dx,dy){if(g.over())return;const a=pos[0]+dx,b=pos[1]+dy,k=key(a,b);if(a<0||b<0||a>=N||b>=R||walls.has(k))return;const o=things.get(k);
   if(o?.t==='foe'){const hurt=hero.atk+rnd(4);o.hp-=hurt;if(o.hp>0){const back=Math.max(1,o.atk-rnd(3));hero.hp-=back;log=`You hit ${hurt}, it hits ${back}`}else{things.delete(k);hero.xp+=o.xp;hero.gold+=o.boss?100:5+rnd(10);log='Monster beaten';while(hero.xp>=hero.lv*25){hero.xp-=hero.lv*25;hero.lv++;hero.max+=8;hero.hp=hero.max;hero.atk+=2;log=`Level ${hero.lv}!`}}}
   else if(o?.t==='stairs'){if([...things.values()].some(t=>t.boss))log='Beat the dragon first';else{pos=[a,b];floor()}}
   else{pos=[a,b];if(o){things.delete(k);if(o.t==='gold'){const n=10+rnd(20);hero.gold+=n;log=`Found ${n} gold`}if(o.t==='pot'){hero.pots++;log='Found a potion'}if(o.t==='sword'){hero.atk+=2;log='A sharper sword!'}}}
   if(hero.hp<=0){hero.hp=0;g.show(score());g.end('You fell')}}
  for(const[l,dx,dy]of[['\u25C0',-1,0],['\u25B2',0,-1],['\u25BC',0,1],['\u25B6',1,0]])g.pad.appendChild(mk('button','',l)).onclick=()=>go(dx,dy);
  g.pad.appendChild(mk('button','','\u{1F9EA}')).onclick=()=>{if(g.over())return;if(!hero.pots)return log='No potions';hero.pots--;hero.hp=Math.min(hero.max,hero.hp+Math.round(hero.max*.6));log='You feel better'};
  return{step(){g.show(score())},draw(){x.fillStyle='#0d0a1d';x.fillRect(0,0,W,H);x.textAlign='center';x.textBaseline='middle';x.fillStyle='#fff';x.font='700 14px sans-serif';x.fillText(`\u2764 ${hero.hp}/${hero.max}   \u2694 ${hero.atk}   Lv ${hero.lv}   \u{1F9EA} ${hero.pots}   \u{1FA99} ${hero.gold}`,W/2,TOP-30);x.fillStyle='#b9a8ff';x.fillText(log,W/2,TOP-10);
    for(let a=0;a<N;a++)for(let b=0;b<R;b++){x.fillStyle=walls.has(key(a,b))?'#4a3f75':(a+b)%2?'#1c1735':'#201a3d';x.fillRect(a*C+1,TOP+b*C+1,C-2,C-2)}
    x.font=`${C*.68}px sans-serif`;for(const[k,o]of things){const[a,b]=k.split(',').map(Number);x.fillText(o.t==='foe'?o.e:{stairs:'\u{1FA9C}',gold:'\u{1FA99}',pot:'\u{1F9EA}',sword:'\u{1F5E1}\uFE0F'}[o.t],a*C+C/2,TOP+b*C+C/2)}
    x.fillText('\u{1F9D9}',pos[0]*C+C/2,TOP+pos[1]*C+C/2)}}},

 /* Buzz Jet: tap to climb, fly between the towers */
 jet(g){const{x,W,H,cv}=g;let y=H/2,v=0,t=0,score=0,go=false;const walls=[];
  cv.onpointerdown=()=>{go=true;v=-300};
  return{step(dt){if(!go)return g.show(0,'Tap to fly');v+=900*dt;y+=v*dt;if((t-=dt)<0){t=1.6;const gap=Math.max(140,200-score*2);walls.push({x:W,top:60+Math.random()*(H-gap-180),gap})}
    for(const w of walls){w.x-=150*dt;if(!w.done&&w.x+56<80){w.done=true;score++}if(w.x<94&&w.x+56>66&&(y-12<w.top||y+12>w.top+w.gap))g.end('Crashed')}while(walls[0]?.x<-60)walls.shift();if(y>H-20||y<0)g.end('Crashed');g.show(score)},
   draw(){x.fillStyle='#141036';x.fillRect(0,0,W,H);for(const w of walls){x.fillStyle='#8b5cf6';x.fillRect(w.x,0,56,w.top);x.fillRect(w.x,w.top+w.gap,56,H);x.fillStyle='#c4b5fd';x.fillRect(w.x-4,w.top-14,64,14);x.fillRect(w.x-4,w.top+w.gap,64,14)}
    x.save();x.translate(80,y);x.rotate(Math.max(-.4,Math.min(.6,v/700)));x.fillStyle='#c9ff3a';x.beginPath();x.moveTo(20,0);x.lineTo(-14,-12);x.lineTo(-7,0);x.lineTo(-14,12);x.fill();x.restore()}}},

 /* Desert Run: jump over what is in the way */
 run(g){const{x,W,H,cv}=g,G=H*.68;let y=0,v=0,d=0,next=1.2;const list=[];cv.onpointerdown=()=>{if(!y)v=560};
  return{step(dt){const s=240+Math.min(260,d/12);d+=s*dt;v-=1500*dt;y=Math.max(0,y+v*dt);if(!y)v=Math.max(0,v);if((next-=dt)<0){next=.75+Math.random()*.9;list.push({x:W,w:16+Math.random()*22,h:28+Math.random()*26})}
    for(const o of list){o.x-=s*dt;if(o.x<78&&o.x+o.w>52&&y<o.h-4)g.end('Ouch')}while(list[0]?.x<-60)list.shift();g.show(Math.floor(d/10))},
   draw(){x.fillStyle='#f6d7a7';x.fillRect(0,0,W,H);x.fillStyle='#d9a66a';x.fillRect(0,G,W,H-G);x.fillStyle='#b07d45';for(let i=0;i<9;i++)x.fillRect((i*53-d%53),G+18+(i%3)*26,18,3);
    x.fillStyle='#2f7d4a';for(const o of list){x.fillRect(o.x+o.w/3,G-o.h,o.w/3,o.h);x.fillRect(o.x,G-o.h*.7,o.w,6);x.fillRect(o.x,G-o.h*.9,5,o.h*.25);x.fillRect(o.x+o.w-5,G-o.h*.85,5,o.h*.2)}
    const by=G-y;x.fillStyle='#5b3df5';x.fillRect(52,by-40,26,30);x.beginPath();x.arc(68,by-46,10,0,7);x.fill();x.fillStyle='#fff';x.fillRect(70,by-49,4,4);x.fillStyle='#3a259e';const a=y?0:Math.floor(d/18)%2*6;x.fillRect(54,by-10,7,10-a);x.fillRect(68,by-10,7,4+a)}}}};
