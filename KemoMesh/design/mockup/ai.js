
/* ---------------- Buzz AI: chat, pictures, search ----------------
   The server answers with free models. What is written here is read by that server, unlike chats between friends, and the screen says so. */
Object.assign(WHY,{ai_resting:'Buzz AI used all its free answers for today. It wakes up again at midnight, London time.',ai_no_chats:'You used your questions for today. More tomorrow.',ai_no_images:'You made your pictures for today. More tomorrow. You can still chat.',ai_busy:'One moment, I am still answering.',ai_failed:'That did not work. Try again.',ai_refused:'I cannot make that picture. Try describing something else.',ai_off:'Buzz AI is not switched on yet.',bad_request:'I could not read that. Try again.',too_big:'That picture is too large.',login_first:'Log in with an email to use Buzz AI.',no_room:'Not enough free space on this phone.',damaged:'The download was damaged. Try again.',brain_failed:'The AI on this phone could not answer. Try again.',brain_memory:'This phone did not have enough free memory. Close other apps and try again.',no_brain:'Download the AI for this phone first.'});
const ai={log:[],busy:false,mode:'chat',style:'',pic:null,ready:false};
const AI_STYLES=[['','Free'],['photo','Photo'],['anime','Anime'],['glass','Glass'],['cartoon','3D cartoon'],['pixel','Pixel'],['paint','Painting']];
const AI_START=[['عايز فكرة خروجة حلوة وببلاش','chat'],['Draw a neon city on the moon','image'],['ezay azaker mn 8er ma azh2?','chat'],['آخر أخبار الفضاء','web']];
P.phone2='M8 3h8a1.500 1.500 0 0 1 1.500 1.500v15A1.500 1.500 0 0 1 16 21H8a1.500 1.500 0 0 1-1.500-1.500v-15A1.500 1.500 0 0 1 8 3zM11 18h2M12 7v5M9.800 10.200L12 12.400l2.200-2.200';
const aiS=$('#ai');
aiS.innerHTML=`<div class="top"><h1>Buzz AI</h1><button class="rb glass" id="ai-off" aria-label="AI without internet">${ic('phone2')}</button><button class="rb glass" id="ai-new" aria-label="Start a new chat">${ic('trash')}</button></div>
 <div id="ai-log" role="log" aria-live="polite"></div>
 <div id="ai-bar"><div class="chips" role="radiogroup" aria-label="What Buzz AI should do">${[['chat','Chat','chat'],['image','Draw','brush'],['web','Search','search']].map(m=>`<button role="radio" data-m="${m[0]}">${ic(P[m[2]]?m[2]:'spark')}${m[1]}</button>`).join('')}</div>
 <div class="chips" id="ai-styles" role="radiogroup" aria-label="Picture style" hidden>${AI_STYLES.map(s=>`<button role="radio" data-s="${s[0]}">${s[1]}</button>`).join('')}</div>
 <div id="ai-pic" hidden></div>
 <form class="glass"><button type="button" class="ic" id="ai-add" aria-label="Show Buzz AI a picture">${ic('image')}</button><textarea rows="1" maxlength="4000" dir="auto" aria-label="Message to Buzz AI"></textarea><button class="ic go" aria-label="Send">${ic('send')}</button></form></div>`;
const aiIn=aiS.querySelector('textarea'),aiLog=$('#ai-log');

/* the few marks a model writes, turned into real elements; everything else stays plain text */
function rich(t){const inline=s=>esc(s).replace(/`([^`\n]+)`/g,'<code>$1</code>').replace(/\*\*([^*\n]+)\*\*/g,'<b>$1</b>').replace(/(^|\s)\*([^*\n]+)\*(?=[\s.,!?]|$)/g,'$1<i>$2</i>');
 return t.split(/```/).map((part,i)=>{if(i%2)return`<pre dir="ltr">${esc(part.replace(/^\w*\n/,'').trimEnd())}</pre>`;
  return part.split('\n').map(l=>{const h=/^#{1,4}\s+(.*)/.exec(l),b=/^\s*[-*•]\s+(.*)/.exec(l);return h?`<p dir="auto"><b>${inline(h[1])}</b></p>`:b?`<p dir="auto" class="li">${inline(b[1])}</p>`:l.trim()?`<p dir="auto">${inline(l)}</p>`:''}).join('')}).join('')}
const aiPic=i=>`/media/${i}?type=image/jpeg`;
function aiNode(m,k){const d=mk('div','aim '+(m.who==='me'?'mine':'its'));
 if(m.seen)d.insertAdjacentHTML('beforeend',`<img class="seen" src="${m.seen}" alt="The picture you sent">`);
 if(m.text)d.insertAdjacentHTML('beforeend',m.who==='me'?`<p dir="auto">${esc(m.text)}</p>`:rich(m.text));
 if(m.image)d.insertAdjacentHTML('beforeend',`<button class="made" data-open="${m.image}"><img src="${aiPic(m.image)}" alt="${esc(m.prompt||'Picture made by Buzz AI')}"></button>`);
 if(m.found?.length)d.insertAdjacentHTML('beforeend',`<div class="src"><p class="sm mut">In your chats</p>${m.found.map(x=>`<button data-chat="${esc(x.chat)}" data-mid="${esc(x.id)}" dir="auto"><b>${esc(x.me?'You':x.who||'')}</b> ${esc(x.text)}</button>`).join('')}</div>`);
 if(m.local)d.insertAdjacentHTML('beforeend','<p class="sm mut">Answered on this phone, without internet. It can be wrong.</p>');
 if(m.offer)d.insertAdjacentHTML('beforeend','<button class="big a" data-brain style="margin-top:10px">Get the offline AI</button>');
 if(m.sources?.length)d.insertAdjacentHTML('beforeend',`<div class="src">${m.sources.map(s=>`<button data-url="${esc(s.url)}" dir="auto">${esc(s.title)}</button>`).join('')}</div>`);
 if(m.who==='ai'&&!m.bad)d.insertAdjacentHTML('beforeend',`<div class="act">${m.image?`<button data-a="send">${ic('send')}Send</button><button data-a="story">${ic('image')}Story</button><button data-a="save">${ic('down')}Save</button>`:`<button data-a="copy">${ic('copy')}Copy</button><button data-a="fwd">${ic('send')}Send to a friend</button>`}</div>`);
 if(m.bad)d.classList.add('bad');d.dataset.k=k;return d}
function aiDraw(){const e=!ai.log.length;aiLog.innerHTML=e?`<div class="hello"><span class="orb">${ic('spark')}</span><h2>What do you need?</h2><p class="mut">Ask in Egyptian, Franco or English. I can draw, look at your pictures, and search. Free, with a daily limit.</p>${AI_START.map((s,i)=>`<button class="glass" data-start="${i}" dir="auto">${esc(s[0])}</button>`).join('')}<p class="sm mut">To answer you, Buzz AI's server reads what you send it here. It never sees your chats with friends. It can be wrong, so check what matters.</p></div>`:'';
 if(e){aiLog.scrollTop=0;return}aiLog.append(...ai.log.map(aiNode));aiEnd()}
const aiEnd=()=>{aiLog.scrollTop=1e7};
const aiKeep=()=>{ai.log=ai.log.slice(-60);nat({c:'ai_log',log:ai.log.map(({seen,...m})=>m)})};
function aiMode(m,s){ai.mode=m;if(s!==undefined)ai.style=s;aiS.querySelectorAll('[data-m]').forEach(b=>b.setAttribute('aria-checked',b.dataset.m===m));aiS.querySelectorAll('[data-s]').forEach(b=>b.setAttribute('aria-checked',b.dataset.s===ai.style));$('#ai-styles').hidden=m!=='image';aiIn.placeholder={chat:'Ask anything',image:'Describe the picture',web:'What should I look for?'}[m]}
function aiGrow(){aiIn.style.height='auto';aiIn.style.height=Math.min(130,aiIn.scrollHeight)+'px'}
function aiShow(){const p=$('#ai-pic');p.hidden=!ai.pic;p.innerHTML=ai.pic?`<img src="${ai.pic}" alt="Picture to ask about"><button class="ic" aria-label="Remove the picture">${ic('x')}</button>`:'';if(ai.pic)p.querySelector('button').onclick=()=>{ai.pic=null;aiShow()}}
/* a small copy is enough to understand a picture, and it fits in one message */
async function smallCopy(url,side=768,max=150000){const i=new Image();i.src=url;await i.decode();const k=Math.min(1,side/Math.max(i.naturalWidth,i.naturalHeight)),c=document.createElement('canvas');c.width=Math.round(i.naturalWidth*k);c.height=Math.round(i.naturalHeight*k);c.getContext('2d').drawImage(i,0,0,c.width,c.height);for(const q of[.8,.65,.5,.35]){const d=c.toDataURL('image/jpeg',q);if(d.length<max)return d}return c.toDataURL('image/jpeg',.2)}

async function aiAsk(text,o={}){text=text.trim();const pic=o.pic??ai.pic;if(ai.busy)return toast(WHY.ai_busy);if(!text&&!pic)return;
 const mine={who:'me',text,seen:pic||undefined};if(!ai.log.length)aiLog.innerHTML='';ai.log.push(mine);aiLog.append(aiNode(mine,ai.log.length-1));ai.pic=null;aiShow();
 const mode=pic?'chat':o.mode||ai.mode,wait2=mk('div','aim its thinking',mode==='image'?'<span class="paint"></span><p>Drawing...</p>':mode==='web'?'<i></i><i></i><i></i><p>Looking it up...</p>':'<i></i><i></i><i></i>');aiLog.append(wait2);aiEnd();ai.busy=true;aiS.classList.add('busy');
 const turns=ai.log.filter(m=>!m.bad).slice(-12).map(m=>({who:m.who,text:m.text||(m.image?`(I drew: ${m.prompt||'a picture'})`:'(a picture)')})),n=id()+id();
 const r=await aiAnswer({c:'ai',id:n,turns,mode,style:ai.style,image:pic?.split(',')[1]},text,wait2);ai.busy=false;aiS.classList.remove('busy');wait2.remove();
 const m=r.ok?{who:'ai',text:r.text||(r.image?'':'...'),image:r.image,prompt:r.prompt,sources:r.sources,found:r.found,local:r.local}:{who:'ai',text:why(r.error),bad:true,offer:r.offer};
 ai.log.push(m);const d=aiNode(m,ai.log.length-1);aiLog.append(d);an(d,[{translate:'0 24px',opacity:0},{translate:'0 0',opacity:1}],{duration:460});aiEnd();d.querySelector('img')?.addEventListener('load',aiEnd,{once:true});aiKeep();if(r.left)ai.left=r.left;return m}
/* ---- without internet: a model that was downloaded once answers on this phone, and searching looks through your own chats ---- */

/* Franco, Arabic written in English letters and numbers, in Arabic letters. The model on the phone reads Arabic well and Franco badly. */
const FRANCO=Object.fromEntries("ezayak إزيك,ezayek إزيك,ezay إزاي,ezzay إزاي,eh إيه,eih إيه,ah آه,la2 لأ,la لا,aywa أيوه,ana أنا,enta إنت,anta إنت,enty إنتي,enti إنتي,howa هو,hya هي,e7na إحنا,da ده,dah ده,dy دي,di دي,dol دول,mn من,men من,f في,fe في,fy في,fi في,feh فيه,3la على,3ala على,w و,we و,ma ما,msh مش,mesh مش,mosh مش,leh ليه,fen فين,feen فين,emta إمتى,meen مين,min مين,kam كام,3ayz عايز,3ayez عايز,3ayza عايزة,3awz عاوز,8er غير,kda كده,keda كده,bs بس,bas بس,aw أو,lw لو,law لو,lma لما,3shan عشان,3ashan عشان,elnharda النهارده,enaharda النهارده,bokra بكرة,embar7 إمبارح,dlw2ty دلوقتي,delwa2ty دلوقتي,7aga حاجة,7agat حاجات,kol كل,kolo كله,awy أوي,gdn جدا,gedan جدا,tany تاني,tanya تانية,sa7by صاحبي,sa7bo صاحبه,3amel عامل,momken ممكن,yb2a يبقى,rabena ربنا,allah الله,masr مصر,bta3 بتاع,a7san أحسن,akl أكل,a3ml أعمل,a3mel أعمل,azaker أذاكر,t3raf تعرف,t3rf تعرف,2oly قولي,2olly قولي,2al قال,2abl قبل,ra2yak رأيك,mas2ala مسألة,so2al سؤال".split(',').map(x=>x.split(' ')));
function unfranco(t){const words=t.split(/(\s+|[.,!?؟]+)/),latin=words.filter(w=>/[a-z]/i.test(w)),low=w=>w.toLowerCase();if(!latin.length)return t;const sure=latin.filter(w=>FRANCO[low(w)]||/[a-z][235789]|[235789][a-z]/i.test(w)).length;if(!(sure>1||sure===latin.length||sure&&latin.length<4)||/\bmp[34]\b/i.test(t))return t;
 const two={sh:'ش',ch:'تش',kh:'خ',gh:'غ',th:'ث',aa:'ا',ee:'ي',oo:'و',ou:'و'},one={a:'ا',b:'ب',c:'ك',d:'د',f:'ف',g:'ج',h:'ه',i:'ي',j:'ج',k:'ك',l:'ل',m:'م',n:'ن',o:'و',p:'ب',q:'ق',r:'ر',s:'س',t:'ت',u:'و',v:'ف',w:'و',x:'كس',y:'ي',z:'ز',2:'ق',3:'ع',5:'خ',6:'ط',7:'ح',8:'غ',9:'ص'};
 const turn=w=>{let s=low(w);if(!/[a-z]/.test(s))return w;if(FRANCO[s])return FRANCO[s];let head='';if(/^el(?=..)/.test(s)&&!FRANCO[s]){head='ال';s=s.slice(2);if(FRANCO[s])return head+FRANCO[s]}let o='';for(let i=0;i<s.length;i++){const p=two[s.slice(i,i+2)];if(p){o+=p;i++;continue}const c=s[i],first=!i;if(c==='e'){o+=first&&!head?'ا':i===s.length-1?'ي':'';continue}if(c==='a'&&i===s.length-1&&i>1){o+='ا';continue}if(c==='a'&&!first&&i<s.length-2&&!/[aeiouy]/.test(s[i+2]||'')&&/[a-z\d]/.test(s[i+2]||'')){continue}o+=one[c]??c}return head+o};return words.map(turn).join('').replace(/(^|\s)ل\s+(?=[ء-ي])/g,'$1ل').replace(/\?/g,'؟')}
const BRAINS={smart:['Smart','Arabic, Franco and English. For strong phones',5400],light:['Light','English only. Smaller and faster',2600]};let brain={list:[]},brainWait=null;
async function aiAnswer(q,text,box){const only=kept('brainonly',false)&&brain.ready&&q.mode!=='image'&&!q.image,r=only?{ok:false,error:'offline'}:cloudOn||!hasOnline?await tryAi(q):{ok:false,error:'offline'};
 if(r.ok||q.mode==='image'||q.image||!['offline','connecting','login_first','ai_resting','ai_no_chats'].includes(r.error))return r.ok||r.error!=='offline'?r:{...r,error:q.mode==='image'?'draw_offline':'look_offline'};
 const found=q.mode==='web'?(await nat({c:'find_all',q:text})).list||[]:null;brain=await nat({c:'brain',do:'state'});
 if(!brain.ready){if(found?.length)return{ok:true,text:'No internet, so I looked in your own chats.',found};return{...r,error:r.error==='offline'||r.error==='connecting'?found?'none_offline':'no_net':r.error,offer:brain.able!==false}}
 const p=mk('p');p.dir='auto';box.querySelectorAll('p').forEach(x=>x.remove());brainWait={id:q.id,put:t=>{if(!p.isConnected)box.append(p);p.textContent=t;aiEnd()}};const a=await nat({c:'brain_ask',id:q.id,turns:brain.ready==='smart'?q.turns.map(t=>({...t,text:unfranco(t.text)})):q.turns});brainWait=null;return a.ok?{ok:true,text:a.text,local:true,found}:found?.length?{ok:true,text:'I looked in your own chats.',found}:a}
Object.assign(WHY,{no_net:'No internet now. The AI for this phone can answer without it.',none_offline:'No internet now, and nothing like that in your chats.',draw_offline:'Drawing needs the internet.',look_offline:'Looking at pictures needs the internet.'});
EV.brain_part=e=>{if(brainWait?.id===e.id)brainWait.put(e.text)};
async function openFound(chat,mid){if(!CH[chat])return;openChat(chat);await wait(350);const c=CH[chat];while(!nodeOf(mid)&&drawEarlier(c));const n=nodeOf(mid);if(n){n.scrollIntoView({block:'center'});an(n,[{scale:1},{scale:1.06},{scale:1}],{duration:600})}}
const gb=n=>n>1e9?(n/1e9).toFixed(1)+' GB':Math.round(n/1e6)+' MB';
async function brainSheet(){brain=await nat({c:'brain',do:'state'});if(!brain.ok)return toast(why(brain.error));const ram=window.specs?.ram||4000,s=sheet('AI without internet',`<p class="mut" style="margin-bottom:12px">Download it once, on Wi-Fi. Then Buzz AI answers with no internet, and what you ask stays on this phone. It is slower, knows less than the online one, and has no news.</p><div id="brl"></div><button class="tg" role="switch" id="bro" hidden><span>Always answer on this phone</span><span class="sw"></span></button><p class="sm mut">Without it, Search still looks through your own chats when you are offline.</p>`),l=s.querySelector('#brl'),only=s.querySelector('#bro');
 const draw=()=>{if(!l.isConnected)return;if(brain.able===false){l.innerHTML='<p class="mut">This phone is too old for it.</p>';return}l.innerHTML=brain.list.map(m=>{const[n,line,need]=BRAINS[m.kind],on=brain.ready===m.kind,busy=brain.getting===m.kind,some=m.got>0&&!on;return`<div class="brn${on?' on':''}"><div class="m"><b>${n}</b> <span class="sm mut">${gb(m.size)}</span><div class="sm mut">${line}</div>${ram<need&&!on?'<div class="sm warn">Your phone may not have enough memory for this one</div>':''}</div>${on?'<button class="pill q" data-b="drop">Delete</button>':busy?'<button class="pill q" data-b="pause">Pause</button>':`<button class="pill" data-b="get" data-k="${m.kind}"${brain.getting?' disabled':''}>${some?'Continue':'Download'}</button>`}${busy||some?`<div class="bar"><i data-bar="${m.kind}" style="width:${m.got/m.size*100}%"></i></div><span class="sm mut" data-got="${m.kind}">${gb(m.got)} of ${gb(m.size)}</span>`:''}</div>`}).join('');only.hidden=!brain.ready;only.setAttribute('aria-checked',kept('brainonly',false))};draw();
 EV.brain=e=>{brain=e;draw();if(e.error)toast(why(e.error==='offline'?'The download stopped. Tap Continue when you are connected.':e.error));else if(e.ready)toast('Buzz AI works without internet now')};EV.brain_got=e=>{const m=brain.list.find(x=>x.kind===e.kind);if(m)m.got=e.got;const b=l.querySelector(`[data-bar="${e.kind}"]`);if(b){b.style.width=e.got/e.size*100+'%';l.querySelector(`[data-got="${e.kind}"]`).textContent=`${gb(e.got)} of ${gb(e.size)}`}};
 only.onclick=()=>{keep('brainonly',!kept('brainonly',false));draw()};l.onclick=async e=>{const b=e.target.closest('[data-b]');if(!b)return;const r=await nat({c:'brain',do:b.dataset.b,kind:b.dataset.k});if(!r.ok)return toast(why(r.error));brain=r;if(b.dataset.b==='pause')brain.getting=undefined;draw()}}
EV.brain=e=>{brain=e};EV.brain_got=()=>{};
/* the first try may come before the phone has connected */
async function tryAi(q){if(!hasOnline)return{ok:false,error:'login_first'};for(let i=0;;i++){const r=await nat(q);if(r.ok||r.error!=='offline'||i>2)return r;await wait(1200)}}

aiS.querySelector('form').onsubmit=e=>{e.preventDefault();const t=aiIn.value;if(ai.busy)return toast(WHY.ai_busy);aiIn.value='';aiGrow();aiAsk(t)};
aiIn.oninput=aiGrow;
/* while typing, the menu below makes room */
aiIn.onfocus=()=>$('#app').classList.add('typing');aiIn.onblur=()=>setTimeout(()=>{if(document.activeElement!==aiIn)$('#app').classList.remove('typing')},120);
aiS.addEventListener('click',async e=>{const t=e.target.closest('button');if(!t)return;
 if(t.dataset.m)return aiMode(t.dataset.m);if(t.dataset.s!==undefined)return aiMode('image',t.dataset.s);
 if(t.dataset.start!==undefined){const[s,m]=AI_START[+t.dataset.start];aiMode(m);return aiAsk(s)}
 if(t.dataset.url)return nat({c:'link_open',url:t.dataset.url});
 if(t.id==='ai-off'||t.dataset.brain!==undefined)return brainSheet();
 if(t.dataset.chat)return openFound(t.dataset.chat,t.dataset.mid);
 if(t.dataset.open)return openPicture(t.dataset.open);
 if(!t.dataset.a)return;const m=ai.log[+t.closest('.aim').dataset.k];
 if(t.dataset.a==='copy')try{await navigator.clipboard.writeText(m.text);toast('Copied')}catch(x){toast('Could not copy')}
 if(t.dataset.a==='fwd')whoSheet('Send to',c=>{const x=M('text',{me:1,txt:m.text,st:0});add(c.id,x);post(c.id,x);toast(`Sent to ${c.name}`)});
 if(t.dataset.a==='save'){const r=await nat({c:'ai_save',id:m.image});toast(r.ok?'Saved to Downloads/Buzz':why(r.error))}
 if(t.dataset.a==='send')sendPicture(m.image);
 if(t.dataset.a==='story')storyEditor({photo:aiPic(m.image)})});
$('#ai-new').onclick=()=>{if(!ai.log.length)return;const s=sheet('Clear this chat?','<p class="mut" style="margin-bottom:14px">What you and Buzz AI said is removed from this phone, with its pictures. Pictures you saved or sent stay.</p><button class="big a" id="cy">Clear</button><button class="big q" id="cn" style="margin-top:8px">Keep it</button>');s.querySelector('#cn').onclick=()=>closeSheet();s.querySelector('#cy').onclick=()=>{nat({c:'ai_drop',ids:ai.log.map(m=>m.image).filter(Boolean)});ai.log=[];aiKeep();aiDraw();closeSheet()}};
$('#ai-add').onclick=()=>{wantFace=async f=>{try{ai.pic=await smallCopy(`/media/${f.token}?type=${encodeURIComponent(f.mime)}`);aiMode('chat');aiShow();aiIn.focus()}catch(x){toast('That picture could not be used')}};nat({c:'pick',kind:'avatar'})};
const sendPicture=i=>whoSheet('Send to',async c=>{const p=await nat({c:'ai_use',id:i});if(!p.ok)return toast(why(p.error));const r=await nat({c:'media',chat:c.id,id:id()+id(),token:p.token});toast(r.ok?`Sent to ${c.name}`:why(r.error))});
function openPicture(i){const d=mk('div','',`<img src="${aiPic(i)}" alt="Picture made by Buzz AI">`);d.id='bigface';d.className='whole';d.onclick=()=>d.remove();$('#app').append(d);an(d,[{opacity:0},{opacity:1}],{duration:160})}
const aiGo=go;go=s=>{aiGo(s);if(s==='ai'&&!ai.ready){ai.ready=true;nat({c:'ai_log'}).then(r=>{ai.log=(r.log||[]).concat(ai.log);aiDraw()})}};
aiMode('chat','');

/* ---- a message in a chat can be handed to Buzz AI. Only that one message is sent, and only after this tap ---- */
const rxAi=mk('button','',ic('spark')+'Ask AI');rxAi.id='rx-ai';$('#rx .act2').append(rxAi);
const aiMenu=menuFor;menuFor=m=>{aiMenu(m);rxAi.hidden=m.k!=='text'||!!CH[openId].guide};
rxAi.onclick=()=>{if(!rx)return;const m=rx.m,chat=openId;closeRx();const s=sheet('Ask AI about this message',`<div class="found" style="max-height:18vh;overflow:auto"><span class="m" dir="auto">${esc(m.txt)}</span></div><p class="sm mut" style="margin-bottom:10px">Only this message is sent to Buzz AI's server.</p><div class="chips"><button data-q="t">Translate</button><button data-q="e">Explain</button><button data-q="r">Suggest a reply</button></div><div id="aia" role="status" dir="auto" style="min-height:56px;margin:12px 2px;white-space:pre-wrap"></div><button class="big a" id="aiu" hidden>Put it in my message</button>`);
 const Q={t:'Translate this message. If it is Arabic or Franco-Arabic, translate to English; otherwise translate to natural Egyptian Arabic. Write only the translation:\n',e:'Explain this message simply and shortly, in the language it is written in:\n',r:'Write one short, natural reply I could send to this message, in its own language, dialect and script. Write only the reply:\n'};
 s.querySelectorAll('[data-q]').forEach(b=>b.onclick=async()=>{const box=s.querySelector('#aia'),use=s.querySelector('#aiu');if(box.dataset.busy)return;box.dataset.busy=1;use.hidden=true;box.innerHTML='<span class="thinking"><i></i><i></i><i></i></span>';const r=await tryAi({c:'ai',id:id()+id(),turns:[{who:'me',text:Q[b.dataset.q]+m.txt.slice(0,3000)}],mode:'chat'});delete box.dataset.busy;if(r.ok)box.innerHTML=rich(r.text);else box.textContent=why(r.error);use.hidden=!r.ok||b.dataset.q==='e';use.onclick=()=>closeSheet().then(()=>{if(openId!==chat||here!=='chat')return;inp.value=r.text.replace(/\*\*/g,'');micIcon();inp.focus()})})};
