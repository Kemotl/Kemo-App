/* ---------------- navigation and the bottom menu ----------------
   The menu is one small canvas under real buttons. Its shape, size, colour, marker and tabs are the user's choice (S.dock).
   The surface is 41 water columns joined by springs; the marker, the drops and the lifted drop are springs drawn over it. */
P.spark='M12 3l1.900 5.600L19.500 10.500l-5.600 1.900L12 18l-1.900-5.600L4.500 10.500l5.600-1.900zM19 16.500l.8 2.200 2.200.8-2.200.8L19 22.500l-.8-2.200-2.200-.8 2.200-.8z';
P.pad='M7.500 7h9a5.500 5.500 0 0 1 5.300 6.900l-.8 2.900a2.600 2.600 0 0 1-4.600.9L15 16H9l-1.400 1.700a2.600 2.600 0 0 1-4.600-.9l-.8-2.900A5.500 5.500 0 0 1 7.500 7zM8 10v3.500M6.200 11.700h3.500M15.500 10.500h.01M17.500 13h.01';
const TABS={chats:['chat','Chats'],nearby:['near','Nearby'],ai:['spark','AI'],calls:['phone','Calls'],games:['pad','Games'],style:['brush','Style'],me:['me','Me']};
const DOCK={shape:[['pill','Liquid'],['soft','Soft'],['tile','Tile'],['bar','Full width'],['hill','Hill'],['notch','Notch'],['isles','Islands'],['bare','Floating']],size:[['s','Small'],['m','Medium'],['l','Large']],mark:[['glass','Glass'],['solid','Filled'],['glow','Glow'],['line','Line'],['dot','Dot'],['none','None']],tone:[['glass','Glass'],['solid','Solid'],['accent','Colour'],['dark','Black'],['light','White']],label:[['all','All names'],['one','Only the open tab'],['no','Icons only']],tabs:['chats','nearby','ai','calls','style','me']};
const DOCK_START={shape:'pill',size:'m',mark:'glass',tone:'glass',label:'all',tabs:DOCK.tabs};
/* what is saved may come from another version, so every choice is checked; Me always stays, or settings could not be reached */
const dockNow=()=>{const s=S.dock||{},o={};for(const k of['shape','size','mark','tone','label'])o[k]=DOCK[k].some(x=>x[0]===s[k])?s[k]:DOCK_START[k];const t=[...new Set(Array.isArray(s.tabs)?s.tabs:DOCK.tabs)].filter(x=>TABS[x]).slice(0,6);if(!t.includes('me'))t[Math.min(5,t.length)]='me';o.tabs=t.length>1?t:DOCK.tabs;return o};
const dk=$('#dock');let tabs=[],B=[],order=[],here=null;
const parts=s=>({chat:()=>[$('.chead'),...[...$$('.msgs>*')].slice(-9),$('.comp')],chats:()=>[...$$('#chats>.top,#chats>.search,#reqs>*,#chats .pin,#rows'),...[...$$('#rows .row')].slice(0,9)],style:()=>[$('#style .top'),...$$('.prev .bub'),$('.sheet')],sign:()=>[$('.mark'),...$$('#sign .w1'),...$$('#sign>p,#sign>button,#sign>div')]}[s]||(()=>[...$('#'+s).children].slice(0,12)))();
function go(s){if(s===here)return;const old=here&&$('#'+here),dir=Math.sign(order.indexOf(s)-order.indexOf(here||s));here=s;
 $$('.scr').forEach(x=>{if(x!==old)x.classList.toggle('on',x.id===s)});
 if(old){old.style.pointerEvents='none';const done=()=>{old.style.pointerEvents='';if(here!==old.id)old.classList.remove('on')};const l=L();if(l.amp)old.animate([{opacity:1,translate:'0 0',scale:1},{opacity:0,translate:`${-dir*46*l.amp}px 0`,scale:.96}],{duration:190,easing:'ease-in',fill:'forwards'}).onfinish=e=>{done();e.target.cancel()};else done()}
 if(s==='chats'&&chatsStale)renderChats();if(s==='style')previews();$('#app').classList.toggle('nodock',['chat','sign','call','code','user'].includes(s));markTab();enter(parts(s),dir);if(window.wake)wake()}
function markTab(){B.forEach(b=>{const o=b.dataset.tab===here;b.classList.toggle('on',o);if(o)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')})}
document.addEventListener('click',e=>{const b=e.target.closest('[data-go]');if(b)go(b.dataset.go)});

(()=>{const N=41,H=new Float32Array(N),V=new Float32Array(N),cv=$('#dk-cv'),x=cv.getContext('2d'),tip=$('#dk-tip'),PAD=24,AIR=100,BELOW=44;
 const sp=v=>({x:v,v:0}),step=(s,to,k,c,d)=>{s.v+=((to-s.x)*k-s.v*c)*d;s.x+=s.v*d};
 const X=sp(0),A=sp(0),Z=sp(0),PR=sp(0),UP=sp(0);let W=0,HT=68,C=[],BW=70,down=false,fx=0,t0=0,last=0,raf=0,idx=-1,ready=false,drops=[],D=dockNow(),ink={},built='';
 const near=v=>C.reduce((b,c,i)=>Math.abs(c-v)<Math.abs(C[b]-v)?i:b,0);
 /* buttons are made again only when the tabs or names change */
 function build(){D=dockNow();const key=JSON.stringify(D);if(key===built)return;built=key;
  tabs=D.tabs.map(t=>[t,...TABS[t]]);order=['sign','code','user',...D.tabs,...Object.keys(TABS).filter(t=>!D.tabs.includes(t)),'chat','call'];
  dk.querySelectorAll('button').forEach(b=>b.remove());dk.insertAdjacentHTML('beforeend',tabs.map(t=>`<button data-tab="${t[0]}" aria-label="${t[2]}">${ic(t[1])}<span>${t[2]}</span></button>`).join(''));
  B=[...dk.querySelectorAll('button')];B.forEach(b=>b.addEventListener('click',()=>go(b.dataset.tab)));
  for(const k of['shape','size','mark','tone','label'])dk.dataset[k]=D[k];HT={s:56,m:68,l:80}[D.size];$('#app').style.setProperty('--dh',HT+'px');markTab();W=0;ready=false;idx=-1}
 function measure(){W=dk.offsetWidth;if(!W)return;C=B.map(b=>b.offsetLeft+b.offsetWidth/2);BW=B[0].offsetWidth;const k=Math.min(document.documentElement.dataset.gfx==='low'?1.5:2,devicePixelRatio||1),w=Math.round((W+PAD*2)*k),h=Math.round((AIR+HT+BELOW)*k);if(cv.width!==w||cv.height!==h){cv.width=w;cv.height=h;cv.style.width=W+PAD*2+'px';cv.style.height=AIR+HT+BELOW+'px'}x.setTransform(k,0,0,k,PAD*k,AIR*k)}
 /* colours are read once for each look, not for each frame */
 function colours(){const s=getComputedStyle(root),v=n=>s.getPropertyValue(n).trim(),tint=v('--tint'),a=v('--a'),a2=v('--a2'),glass=root.classList.contains('lg')&&root.dataset.gfx==='high',edge=v('--edge');
  const fill={glass:`rgba(${tint},${glass?.42:.86})`,solid:`rgb(${tint})`,accent:a2,dark:'rgba(4,3,10,.94)',light:'rgba(250,249,255,.95)'}[D.tone],text=D.tone==='accent'?v('--on-a'):D.tone==='dark'?'#fff':D.tone==='light'?'#1b1732':v('--fg');
  ink={fill,a,a2,pop:v('--pop'),on:v('--on-a'),pale:D.tone==='light'?'20,12,50':edge,accent:D.tone==='accent'};
  const lit=D.shape==='isles'||D.shape==='notch'||D.mark==='solid';dk.style.setProperty('--dt',text);dk.style.setProperty('--di',lit?(ink.accent?'#1b1732':ink.on):text);ink.lit=ink.accent?'#fff':null;
  /* blur behind the menu is only for strong phones, and only where the menu keeps one simple outline */
  const b=$('.dsurf');b.hidden=!(glass&&D.tone==='glass'&&['pill','soft','tile'].includes(D.shape));b.style.borderRadius={pill:HT/2,soft:24,tile:12}[D.shape]+'px'}
 function outline(){const bar=D.shape==='bar'||D.shape==='notch',r={pill:HT/2,hill:HT/2,soft:24,tile:12,notch:6}[D.shape]??26,l=bar?-12:0,R=bar?W+12:W,bot=bar?HT+BELOW:HT,s=(R-l-2*r)/(N-1);
  const top=i=>{const px=l+r+i*s,edge=Math.sin(Math.PI*i/(N-1))**.5,q=(px-X.x);let y=-H[i]*edge;if(D.shape==='hill')y-=17*Math.exp(-q*q/1500)*Math.min(1,edge*2);if(D.shape==='notch')y+=30*Math.exp(-((q/34)**4));return y};
  x.beginPath();x.moveTo(l+r,top(0));for(let i=1;i<N;i++){const px=l+r+(i-1)*s;x.quadraticCurveTo(px,top(i-1),px+s/2,(top(i-1)+top(i))/2)}x.lineTo(R-r,top(N-1));x.arcTo(R,0,R,r,r);
  if(bar){x.lineTo(R,bot);x.lineTo(l,bot)}else{x.lineTo(R,HT-r);x.arcTo(R,HT,R-r,HT,r);for(let i=N-1;i>=0;i--)x.lineTo(l+r+i*s,HT+Math.max(-4,Math.min(10,H[i]*.2))*Math.sin(Math.PI*i/(N-1))**.5);x.arcTo(l,HT,l,HT-r,r)}
  x.lineTo(l,r);x.arcTo(l,0,l+r,0,r);x.closePath()}
 const accent=(y0,y1)=>{if(ink.lit)return ink.lit;const g=x.createLinearGradient(0,y0,0,y1);g.addColorStop(0,ink.a);g.addColorStop(1,ink.a2);return g};
 const disc=(cx,cy,r,f)=>{if(r<=.3)return;x.fillStyle=f;x.beginPath();x.arc(cx,cy,r,0,7);x.fill()};
 const pillPath=(cx,cy,w,h,r)=>{x.beginPath();x.roundRect(cx-w/2,cy-h/2,w,h,Math.min(r,h/2,w/2))};
 function draw(w,h,tx,uy,u,amp){x.clearRect(-PAD,-AIR,W+PAD*2,AIR+HT+BELOW);const mid=HT/2,pale=k=>`rgba(${ink.pale},${k})`;
  if(D.shape==='isles'){const r=Math.min(BW/2-3,HT/2-2);C.forEach((c,i)=>{const near=Math.max(0,1-Math.abs(c-X.x)/BW),y=mid-near*7;disc(c,y,r+near*3,ink.fill);x.strokeStyle=pale(.28);x.lineWidth=1.2;x.stroke();if(near>.02){x.globalAlpha=near;disc(c,y,r+near*3,accent(y-r,y+r));x.globalAlpha=1}})}
  else if(D.shape!=='bare'){outline();x.fillStyle=ink.fill;x.fill();const g=x.createLinearGradient(0,-10,0,HT);g.addColorStop(0,pale(.2));g.addColorStop(.45,pale(.03));g.addColorStop(1,pale(.09));x.fillStyle=g;x.fill();x.strokeStyle=pale(.34);x.lineWidth=1.3;x.stroke()}
  if(!B.some(b=>b.classList.contains('on'))&&!down)return; // a screen that has no tab here
  if(D.shape==='notch')disc(X.x,-2+PR.x*2,26,accent(-28,24));
  else if(D.shape!=='isles'){
   const far=Math.min(1,Math.abs(A.x-X.x)/26)*(amp?1:0),far2=Math.min(1,Math.abs(Z.x-X.x)/40)*(amp?1:0);
   if(D.mark==='glass'||D.mark==='solid'){const solid=D.mark==='solid',f=solid?accent(mid-h/2,mid+h/2):pale(.17),r=D.shape==='tile'?10:99;disc(A.x,mid,21*far,f);disc(Z.x,mid,13*far2,f);pillPath(X.x,mid,w,h,r);x.fillStyle=f;x.fill();
     if(!solid){const g=x.createLinearGradient(0,mid-h/2,0,mid+h/2);g.addColorStop(0,pale(.42));g.addColorStop(.5,pale(.02));g.addColorStop(1,pale(.16));x.fillStyle=g;x.fill();x.strokeStyle=pale(.6);x.lineWidth=1.2;x.stroke()}}
   else if(D.mark==='glow'){const g=x.createRadialGradient(X.x,mid,2,X.x,mid,w*.62);g.addColorStop(0,ink.accent?'#fff':ink.a);g.addColorStop(1,'rgba(0,0,0,0)');x.globalAlpha=.75;x.fillStyle=g;x.fillRect(X.x-w,-AIR/3,w*2,HT+AIR/2);x.globalAlpha=1}
   else if(D.mark==='line'){pillPath(X.x,HT-5,w*.46,4,2);x.fillStyle=ink.accent?'#fff':ink.pop;x.fill();disc(A.x,HT-5,2*far,x.fillStyle)}
   else if(D.mark==='dot'){disc(X.x,HT-6,3.4,ink.accent?'#fff':ink.pop);disc(A.x,HT-6,2.4*far,x.fillStyle)}}
  /* the lifted drop: a neck of liquid that thins until it lets go */
  if(u>.02){const f=accent(uy-31,uy+31),n=Math.max(0,24*(1.05-u)),y1=uy+16*u;if(amp&&n>1){x.fillStyle=f;x.beginPath();x.moveTo(X.x-26,4);x.quadraticCurveTo((X.x+tx)/2-n*.4,(y1+4)/2,tx-20*u,y1);x.lineTo(tx+20*u,y1);x.quadraticCurveTo((X.x+tx)/2+n*.4,(y1+4)/2,X.x+26,4);x.fill()}disc(tx,uy,31*Math.max(0,u),f);x.strokeStyle='rgba(255,255,255,.45)';x.lineWidth=1.3;x.stroke()}
  for(const p of drops)disc(p.x,p.y,p.r/2,ink.lit||ink.a)}
 function tick(now){raf=0;const l=L(),dt=Math.min(.033,(now-last)/1000||.016);last=now;const on=B.findIndex(b=>b.classList.contains('on')),goal=down?Math.max(BW/2,Math.min(W-BW/2,fx)):C[Math.max(0,on)],n=4,d=dt/n,held=down&&now-t0>130;
  for(let q=0;q<n;q++){step(X,goal,down?l.fk:l.k,down?l.fc:l.c,d);step(A,X.x,170,21,d);step(Z,A.x,120,18,d);step(PR,down?1:0,380,l.amp?17:40,d);step(UP,held&&S.clone?1:0,l.amp?270:500,l.amp?(S.motion==='high'?12:18):45,d);
   if(l.amp){const s=(W-68)/(N-1);for(let i=0;i<N;i++){const q=(34+i*s-X.x)/40,g=Math.exp(-q*q),nb=(H[i-1]??H[i])+(H[i+1]??H[i])-2*H[i];let f=1500*nb-110*H[i]-(S.motion==='high'?2.600:4.200)*V[i];f+=Math.max(-3000,Math.min(3000,X.v*3))*q*g*.55*l.amp;if(down)f+=(12*l.amp-H[i])*g*620;V[i]+=f*d}for(let i=0;i<N;i++)H[i]=Math.max(-20,Math.min(26,H[i]+V[i]*d))}else H.fill(0)}
  const sq=Math.min(1,Math.abs(X.v)/1500)*(l.amp?1:0),breath=held&&l.amp?Math.sin(now/170)*1.600*l.amp:0,w=BW+sq*44*l.amp**.5+PR.x*7+breath,h=HT-10-sq*15+PR.x*9*(l.amp?1:0)-breath,u=UP.x,uy=HT/2-u*82,tx=X.x+(A.x-X.x)*.6*(l.amp?1:0);
  draw(w,h,tx,uy,u,l.amp);
  tip.style.transform=`translate(${tx}px,${uy}px) scale(${Math.max(0,u)}) rotate(${Math.max(-22,Math.min(22,(X.x-A.x)*.8))*(l.amp?1:0)}deg)`;tip.style.opacity=Math.max(0,Math.min(1,u*1.500));
  const i0=near(X.x);if(i0!==idx){idx=i0;tip.innerHTML=ic(tabs[i0][1]);if(down){if(navigator.vibrate)navigator.vibrate(5);if(l.amp)tip.firstChild.animate([{scale:.3,rotate:'-40deg'},{scale:1,rotate:'0deg'}],{duration:420,easing:SP})}}
  const lift=D.shape==='notch'?HT/2+(D.label==='all'?-7:2):D.shape==='isles'?7:D.shape==='hill'?8:0;
  B.forEach((b,i)=>{const q=(C[i]-X.x)/(BW*.95),g=Math.exp(-q*q),m=PR.x*l.amp,near=Math.max(0,1-Math.abs(C[i]-X.x)/BW),wave=l.amp&&W>68?H[Math.max(0,Math.min(N-1,Math.round((C[i]-34)/(W-68)*(N-1))))]*.25:0;b.classList.toggle('in',Math.abs(q)<.5);b.style.transform=`translate(${(q*g*9*m).toFixed(1)}px,${(-g*3*m-wave-near*lift).toFixed(1)}px) scale(${(1+g*.16*m).toFixed(3)})`});
  drops=drops.filter(p=>{p.vy+=1500*dt;p.x+=p.vx*dt;p.y+=p.vy*dt;if(p.y>30&&p.vy>0){const k=Math.round((p.x-34)/(W-68)*(N-1));if(k>0&&k<N)V[k]-=150;return false}return true});
  let en=Math.abs(X.v)+Math.abs(X.x-goal)*5+Math.abs(Z.x-X.x)+Math.abs(PR.v)*9+Math.abs(UP.v)*9+UP.x*5;for(let i=0;i<N;i++)en+=Math.abs(V[i])*.2+Math.abs(H[i]);
  if(down||drops.length||en>9)raf=requestAnimationFrame(tick);else{H.fill(0);V.fill(0)}}
 window.wake=()=>{if(!W||dk.offsetWidth!==W){measure();if(!ready&&W){const o=B.findIndex(b=>b.classList.contains('on'));X.x=A.x=Z.x=C[Math.max(0,o)];ready=true}}if(!W)return;if(!raf){if(performance.now()-last>60)last=performance.now()-16;raf=requestAnimationFrame(tick)}};
 /* called whenever the look changes */
 window.dressDock=()=>{build();colours();wake()};
 function splash(at,f){const l=L();if(!l.amp)return;const s=(W-68)/(N-1);for(let i=0;i<N;i++){const q=(34+i*s-at)/26;V[i]-=Math.exp(-q*q)*f*l.amp}for(let i=0;i<l.bits;i++)drops.push({x:at+(Math.random()-.5)*34,y:4,vx:(Math.random()-.5)*260*l.amp,vy:-(210+Math.random()*190)*l.amp**.5,r:9+Math.random()*11})}
 dk.addEventListener('pointerdown',e=>{if(e.button>0)return;measure();fx=e.clientX-dk.getBoundingClientRect().left;down=true;t0=performance.now();dk.setPointerCapture(e.pointerId);wake()});
 dk.addEventListener('pointermove',e=>{if(down)fx=e.clientX-dk.getBoundingClientRect().left});
 const end=e=>{if(!down)return;down=false;const i=near(fx);if(e.type==='pointerup'){splash(C[i],420);go(tabs[i][0]);if(performance.now()-t0>250)emit('dock');if(L().amp)B[i].querySelector('svg').animate([{scale:1},{scale:1.450,rotate:'-10deg',translate:'0 -5px',offset:.3},{scale:.92,offset:.6},{scale:1}],{duration:560,easing:'ease-out'})}wake()};
 ['pointerup','pointercancel','lostpointercapture'].forEach(t=>dk.addEventListener(t,end));dk.addEventListener('contextmenu',e=>e.preventDefault());
 addEventListener('resize',()=>{measure();wake()});document.addEventListener('visibilitychange',()=>{if(document.hidden)down=false;else wake()});
 build();
})();

/* ---- choosing the menu: everything changes on the real menu below while you tap ---- */
function dockPane(){const p=$('#dockpane'),D=dockNow(),seg=(k,name)=>`<div class="lab">${name}</div><div class="seg wrap" role="radiogroup" aria-label="${name}">${DOCK[k].map(([v,n])=>`<button role="radio" aria-checked="${D[k]===v}" class="${D[k]===v?'on':''}" data-dk="${k}" data-v2="${v}">${n}</button>`).join('')}</div>`;
 p.innerHTML=seg('shape','Shape')+seg('size','Size')+seg('mark','Marker')+seg('tone','Colour')+seg('label','Names')+`<div class="lab">Tabs</div><p class="sm mut" style="margin-bottom:8px">Choose up to 6. Use the arrow to move a tab to the left.</p>`+
  [...D.tabs,...Object.keys(TABS).filter(t=>!D.tabs.includes(t))].map(t=>{const on=D.tabs.includes(t),i=D.tabs.indexOf(t);return`<div class="tabrow"><button class="tg" role="switch" aria-checked="${on}" data-dtab="${t}" ${t==='me'?'disabled':''}><span>${TABS[t][1]}</span><span class="sw"></span></button><button class="rb" data-dup="${t}" aria-label="Move ${TABS[t][1]} left" ${on&&i>0?'':'disabled'}>${ic('back')}</button></div>`}).join('')}
const setDock=ch=>{const scroll=$('#dockpane').scrollTop;set({dock:{...dockNow(),...ch}});dockPane();$('#dockpane').scrollTop=scroll};
$('#dockpane').addEventListener('click',e=>{const c=e.target.closest('[data-dk]'),t=e.target.closest('[data-dtab]'),u=e.target.closest('[data-dup]'),D=dockNow();
 if(c)setDock({[c.dataset.dk]:c.dataset.v2});
 if(t){const k=t.dataset.dtab,on=D.tabs.includes(k);if(on&&D.tabs.length<3)return toast('Keep at least two tabs');if(!on&&D.tabs.length>5)return toast('Turn one off first. Six is the most that fits.');setDock({tabs:on?D.tabs.filter(x=>x!==k):[...D.tabs.slice(0,-1),k,D.tabs.at(-1)]})}
 if(u){const l=[...D.tabs],i=l.indexOf(u.dataset.dup);[l[i-1],l[i]]=[l[i],l[i-1]];setDock({tabs:l})}});
