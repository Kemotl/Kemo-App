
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
  pad.innerHTML='';for(const[l,dx,dy]of[['\u25C0',-1,0],['\u25B2',0,-1],['\u25BC',0,1],['\u25B6',1,0]]){const b=mk('button','',l);pad.append(b);b.onpointerdown=e=>{e.preventDefault();held=[dx,dy];wait=.24;go(dx,dy)};b.onpointerup=b.onpointercancel=b.onpointerleave=()=>held=null}
  const drink=mk('button','','');pad.append(drink);drink.onclick=()=>{if(g.over())return;if(!hero.pots){log='No potions left';return}if(hero.hp===hero.max){log='You are not hurt';return}hero.pots--;const n=Math.min(hero.max-hero.hp,Math.round(hero.max*.55));hero.hp+=n;say(me.x,me.y,'+'+n,'#5dff9b');burst(me.x,me.y,'#5dff9b');log='You feel better';hunt()};
  let from=null;cv.onpointerdown=e=>from=[e.clientX,e.clientY];cv.onpointerup=e=>{if(!from)return;const dx=e.clientX-from[0],dy=e.clientY-from[1];from=null;if(Math.hypot(dx,dy)<24)return;Math.abs(dx)>Math.abs(dy)?go(Math.sign(dx),0):go(0,Math.sign(dy))};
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
  return{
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
    const s=Math.min(3.4,60/rows),ox=W-12-cols*s,oy=52;rect(ox-2,oy-2,cols*s+4,rows*s+4,'rgba(255,255,255,.08)');for(let b=0;b<rows;b++)for(let a=0;a<cols;a++)if(seen[id(a,b)]&&open[id(a,b)])rect(ox+a*s,oy+b*s,s,s,'#8f7fc7');if(seen[id(...exit)])rect(ox+exit[0]*s-1,oy+exit[1]*s-1,s+2,s+2,'#5dff9b');if(key&&seen[id(key[0],key[1])])rect(ox+key[0]*s-1,oy+key[1]*s-1,s+2,s+2,'#ffd23f');rect(ox+me.x*s-1,oy+me.y*s-1,s+2,s+2,'#fff');
    drink.textContent=`\u2665 ${hero.pots}`;if(fade)rect(0,TOP,W,VH,`rgba(6,4,15,${fade})`);x.textBaseline='alphabetic';g.show(score(),'F'+hero.floor)}}},

 /* Buzz Jet: tap to climb, fly between the towers */
 jet(g){const{x,W,H,cv}=g;let y=H/2,v=0,t=0,score=0,go=false;const walls=[];
  cv.onpointerdown=()=>{go=true;v=-300};
  return{step(dt){if(!go)return g.show(0,'Tap to fly');v+=900*dt;y+=v*dt;if((t-=dt)<0){t=1.6;const gap=Math.max(140,200-score*2);walls.push({x:W,top:60+Math.random()*(H-gap-180),gap})}
    for(const w of walls){w.x-=150*dt;if(!w.done&&w.x+56<80){w.done=true;score++}if(w.x<94&&w.x+56>66&&(y-12<w.top||y+12>w.top+w.gap))g.end('Crashed')}while(walls[0]?.x<-60)walls.shift();if(y>H-20||y<0)g.end('Crashed');g.show(score)},
   draw(){x.fillStyle='#141036';x.fillRect(0,0,W,H);for(const w of walls){x.fillStyle='#8b5cf6';x.fillRect(w.x,0,56,w.top);x.fillRect(w.x,w.top+w.gap,56,H);x.fillStyle='#c4b5fd';x.fillRect(w.x-4,w.top-14,64,14);x.fillRect(w.x-4,w.top+w.gap,64,14)}
    x.save();x.translate(80,y);x.rotate(Math.max(-.4,Math.min(.6,v/700)));x.fillStyle='#c9ff3a';x.beginPath();x.moveTo(20,0);x.lineTo(-14,-12);x.lineTo(-7,0);x.lineTo(-14,12);x.fill();x.restore()}}},

 /* Desert Run: a runner at sunset. Hold the screen to jump higher */
 run(g){const{x,W,H,cv}=g,G=H*.7,PX=78;let y=0,v=0,d=0,next=1.1,down=false,air=false,dust=0;const list=[],puffs=[];
  const puff=(n,sp)=>{for(let i=0;i<n;i++)puffs.push({x:PX-8+Math.random()*16,y:G-2,vx:-sp*(.3+Math.random()*.5),vy:-Math.random()*40,r:2+Math.random()*4,age:0})};
  cv.onpointerdown=()=>{down=true;if(!y&&!g.over()){v=600;air=true;puff(8,160)}};cv.onpointerup=cv.onpointercancel=()=>{down=false;if(v>220)v=220};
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
  return{step(dt){const s=250+Math.min(260,d/14);d+=s*dt;v-=(down&&v>0?1350:1900)*dt;y=Math.max(0,y+v*dt);if(!y){v=Math.max(0,v);if(air){air=false;puff(14,s*.6)}}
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
