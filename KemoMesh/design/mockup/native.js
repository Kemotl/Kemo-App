/* ---------------- the real app: everything above, connected to the Android engine ---------------- */
let nid=0;const asked=new Map();
const nat=m=>new Promise(done=>{const n=++nid;asked.set(n,done);buzz.postMessage(JSON.stringify({...m,n}))});
const WHY={offline:'You are offline.',connecting:'Still connecting. Try again in a moment.',username_taken:'That username is taken.',too_many_accounts:'Too many accounts were made on this network today. Try again tomorrow.',too_many_requests:'You have many unanswered requests. Wait for some replies first.',already_friends:'You are already friends.',not_found:'No one uses that username.',email_taken:'That email already has an account. Log in instead.',bad_email:'Enter an email like you@example.com.',bad_login:'The email or password is not right.',too_many_tries:'Too many tries. Wait an hour, then try again.',bad_photo:'That photo could not be used.',login_required:'Update Buzz to sign up.',server_error:'The server had a problem. Try again.'};
const why=e=>WHY[e]||e||'Something went wrong. Try again.';
let cloudOn=false,hasOnline=true,myEmail=null,creds=null,devs=[];
function setInsets(t,b){document.documentElement.style.setProperty('--ti',t+'px');document.documentElement.style.setProperty('--nb',b+'px')}

/* messages from the engine -> the shape the chat screen draws */
/* made once: building these for every message is what made a weak phone wait at the start */
const dayName=new Intl.DateTimeFormat('en-US',{weekday:'short'}),dayDate=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric'});let today='';setInterval(()=>today='',30000);
const when=at=>{const d=new Date(at),n=Date.now();today||=new Date().toDateString();return d.toDateString()===today?`${d.getHours()%12||12}:${String(d.getMinutes()).padStart(2,'0')}`:n-d<6*864e5?dayName.format(d):dayDate.format(d)};
function msgOf(m){const o={id:m.id,who:m.who,by:m.by,k:m.k,me:m.me?1:0,at:m.at,t:(m.ed?'edited, ':'')+when(m.at),st:Math.max(0,m.st),bad:m.st<0,r:m.r,rn:m.r?1:0,q:m.q};if(m.k==='text'||m.k==='note'){o.txt=m.text;if(m.play)o.play=m.play}else if(m.k==='call')o.call=JSON.parse(m.text);else if(m.k==='sticker'){o.txt=m.text;if(!m.text){o.url=`/media/${m.id}?type=image/webp`;o.snd=m.name==='sound';o.sndUrl=`/media/${m.id}?thumb=1&type=audio/webm`}}else{const done=m.got>=m.size;Object.assign(o,{name:m.name,size:m.size,dur:m.dur,lv:m.lv,vid:/^video\//.test(m.mime),p:done||m.me&&!m.here?null:m.got/m.size,gone:m.me&&!m.here,poster:m.thumb?`/media/${m.id}?thumb=1&type=image/jpeg`:null});const u=`/media/${m.id}?type=${encodeURIComponent(m.mime.split(';')[0])}`;if(m.k==='voice'||m.k==='photo')o.url=done||m.me&&m.here?u:m.thumb?`/media/${m.id}?thumb=1&type=image/jpeg`:null;if(o.vid)o.full=done||m.me&&m.here?u:null,o.url=null}/* a video that is still arriving has nothing to play yet */return o}
/* pinned chats and wallpapers belong to this phone */
const kept=(k,d)=>{try{return JSON.parse(localStorage.getItem(k))??d}catch(e){return d}},keep=(k,v)=>{try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}};
const WALLS=[['Theme',''],['Night','linear-gradient(160deg,#0b0818,#1c1446)'],['Violet','linear-gradient(160deg,#5b3df5,#8d76ff 60%,#3a2a9c)'],['Ocean','linear-gradient(170deg,#03263d,#0d7c8c)'],['Sunset','linear-gradient(170deg,#3b1650,#c2456b 60%,#f0a35e)'],['Forest','linear-gradient(170deg,#0b2618,#2f6b45)'],['Rose','linear-gradient(170deg,#6b2148,#d77a9c)'],['Black','#000']];
const contactOf=c=>({group:c.group,via:!!c.via,admin:c.admin,verified:!!c.verified,desc:c.desc,only:c.only,members:c.members,muted:!!c.muted,locked:!!c.locked,ttl:c.ttl||0,pin:!!kept('pins',[]).includes(c.id),id:c.id,user:c.user,name:c.name,color:c.color,on:c.on,near:c.near,unread:c.unread||0,safety:c.safety,photo:c.photo});
function putContact(c){const old=CH[c.id];CH[c.id]={msgs:[],...old,...contactOf(c)};if(c.msgs)CH[c.id].msgs=c.msgs.map(msgOf)}
function upsert(i,m){const c=CH[i];if(!c)return;const o=msgOf(m),k=c.msgs.findIndex(x=>x.id===m.id);if(k<0&&c.msgs.length&&o.at<c.msgs.at(-1).at){const j=c.msgs.findIndex(x=>x.at>o.at),n=here==='chat'&&openId===i&&nodeOf(c.msgs[j].id);c.msgs.splice(j,0,o);if(j<c.from)c.from++;if(n)n.before(bubble(o));return renderChats()}if(k<0)return add(i,o,o.me&&!$('#tray').hidden?at($('#tray')):null);c.msgs[k]=o;const n=here==='chat'&&openId===i&&nodeOf(m.id);if(n)n.replaceWith(bubble(o));renderChats()}
function progressTo(i,id,got,all){const m=CH[i]?.msgs.find(x=>x.id===id);if(!m)return;m.p=got>=all?null:got/all;const n=here==='chat'&&openId===i&&nodeOf(id);if(!n)return;const b=n.querySelector('.bar'),z=n.querySelector('.pz');if(m.p==null){b?.remove();if(z)z.textContent=(m.k==='photo'?'Full quality, ':'')+size(m.size);pop(n,7)}else{if(b)b.firstChild.style.width=m.p*100+'%';if(z)z.textContent=xfer(m)}}

const EV={
 answer(e){asked.get(e.n)?.(e);asked.delete(e.n)},
 toast(e){toast(e.text)},
 cloud(e){cloudOn=e.on;netLine()},
 proven(){if(here==='user')syncUser()},
 msg(e){upsert(e.chat,e.msg)},update(e){upsert(e.chat,e.msg)},
 status(e){for(const i in CH){const m=CH[i].msgs.find(x=>x.id===e.id);if(!m)continue;if(e.st<0){m.bad=true;nodeOf(e.id)?.replaceWith(bubble(m))}else mark(i,e.id,e.st)}},
 progress(e){progressTo(e.chat,e.id,e.got,e.size)},
 react(e){setReact(e.chat,e.id,e.r||null,false)},
 remove(e){dropMsg(e.chat,e.id)},
 typing(e){const c=CH[e.chat];if(!c)return;const what=e.rec?'recording voice...':'typing...';c.typingText=e.who?`${e.who} is ${what}`:what[0].toUpperCase()+what.slice(1);typing(e.chat,e.on)},
 unread(e){if(CH[e.chat]){CH[e.chat].unread=e.n;renderChats()}},
 presence(e){const c=CH[e.chat];if(!c||(c.on===e.on&&c.near===e.near))return;c.on=e.on;c.near=e.near;if(openId===e.chat)sub();renderChats()},
 contact(e){const c=CH[e.contact.id];if(!c)return;Object.assign(c,{name:e.contact.name,color:e.contact.color,photo:e.contact.photo,user:e.contact.user,verified:!!e.contact.verified});renderChats();if(openId===c.id&&here==='chat'){$('#ch-av').innerHTML=face(c);$('#ch-name').textContent=c.name}},
 me(e){ME={...ME,...e.me};showMe();renderDevs()},
 scanned(e){useCode(e.qr)},
 replaced(){away()},
 restore_progress(e){const b=$('#rp');if(b)b.style.width=e.p+'%'},
 signed_in(){location.reload()},
 hangup(){$('#call .ctl .end').click()},
 group(e){const c=e.contact,had=!!CH[c.id];putContact(c);renderChats();if(openId===c.id&&here==='chat'){$('#ch-name').textContent=CH[c.id].name;$('#ch-av').innerHTML=face(CH[c.id]);sub();composer();msgs.querySelectorAll('.from').forEach(b=>{const x=memberOf(c,b.dataset.by);if(x)b.innerHTML=avatar(x)})}if(!had&&!c.admin)toast(`You were added to ${c.name}`)},
 friend(e){const c=e.contact;putContact(c);delete sent[low(c.user)];const k=inbox.findIndex(r=>low(r.user)===low(c.user));if(k>=0)inbox.splice(k,1);renderChats();renderDevs();if(e.new)toast(`You and ${c.name} are friends`)},
 unfriend(e){delete CH[e.chat];if(openId===e.chat&&here==='chat')go('chats');renderChats();renderDevs()},
 request(e){if(!inbox.some(r=>r.pub===e.user.pub))inbox.push(e.user);renderChats();if(!e.quiet)toast(`${e.user.name} wants to be friends`)},
 peers(e){devs=e.list;renderDevs()},
 picked(e){if(wantFace){const f=wantFace;wantFace=null;return f(e.list[0])}if(nearSend)return sendNearPicked(e.list);picked=e.list.map(p=>({f:p,token:p.token,url:null,vid:/^video\//.test(p.mime)}));tray();micIcon();$$('#tray .th').forEach((x,i)=>an(x,[{translate:'0 -190px',rotate:(i%2?26:-22)+'deg',opacity:0},{opacity:1,offset:.3},{translate:'0 0',rotate:'0deg',opacity:1}],{duration:820,delay:i*80,fill:'backwards'}))},
 signal(e){rtc.signal(e.chat,e.s)},
 update_progress(e){const b=$('#ub');if(b)b.style.width=e.p+'%'},
 async intent(){const r=await nat({c:'intent'});if(r.go)fromEngine(r.go)},
 goto(e){if(e.accept)rtc.auto=e.chat;if(CH[e.chat]&&!call.c){$('#tour').hidden||endTour();openChat(e.chat)}},
 account_gone(){toast('Your online account no longer exists. Hotspot chat still works.')}
};
function fromEngine(e){EV[e.t]?.(e)}
function netLine(){const n=$('#net');n.hidden=cloudOn||!hasOnline||!ME.ready;n.textContent=devs.length?'No internet. Nearby chat works.':'Connecting...'}

/* ---- chat ---- */
net=o=>{if(o.t==='hang'){if(call.c)rtc.send(call.c.id,{k:'hang',why:o.why});return}const c=CH[openId];if(!c||c.guide)return;if(o.t==='react')nat({c:'react',chat:openId,id:o.id,r:o.r||undefined});if(o.t==='remove')nat({c:'remove',id:o.id});};
const demoPost=post,plainOpen=openChat,plainGo=go,plainDrop=dropMsg;
post=(i,m)=>{if(CH[i].guide)return demoPost(i,m);if(m.k==='text')nat({c:'send',chat:i,id:m.id,text:m.txt,q:m.q||undefined}).then(r=>{if(!r.ok)toast(why(r.error))})};
openChat=i=>{if(!CH[i])return;plainOpen(i);nat({c:'open',chat:CH[i].guide?null:i});};
go=s=>{const was=here;plainGo(s);if(was==='chat'&&s!=='chat')nat({c:'open',chat:null})};
const isMine=id=>CH[openId]?.msgs.find(m=>m.id===id)?.me;
AC[2].onclick=()=>{if(!rx)return;const m=rx.m,i=openId;closeRx();dropMsg(i,m.id);if(!CH[i].guide)nat({c:'remove',id:m.id})};
const copyText=AC[1].onclick,plainReply=AC[0].onclick;
AC[0].onclick=()=>{if(!rx)return;const mine=rx.m.me&&CH[openId].group;plainReply();if(mine){quote.who=ME.name;tray()}};
function menuFor(m){$('#rx-fw').hidden=!!CH[openId].guide;$('#rx-ed').hidden=!(m.me&&m.k==='text'&&!CH[openId].guide);const f=m.k==='photo'||m.k==='file';AC[1].style.display=m.k==='sticker'?'none':'';AC[1].innerHTML=ic(f?'down':'copy')+(f?'Save':'Copy');AC[1].onclick=f?async()=>{closeRx();const r=await nat({c:'file_save',id:m.id});toast(r.ok?'Saved to Downloads/Buzz':why(r.error))}:copyText}
msgs.addEventListener('click',async e=>{if(sup||rx)return;const n=e.target.closest('.pic,.fl');if(!n)return;const pm=CH[openId].msgs.find(x=>x.id===n.closest('.bub').dataset.id);if(pm?.k==='photo')return pm.url||pm.full?openView(pm):toast(xfer(pm));const r=await nat({c:'file_open',id:n.closest('.bub').dataset.id});if(!r.ok)toast(why(r.error))});
let older=false;msgs.addEventListener('scroll',async()=>{const c=CH[openId];if(older||msgs.scrollTop>60||!c||c.guide||c.end||c.from||!c.msgs.length)return;older=true;const r=await nat({c:'older',chat:openId,before:c.msgs[0].at}),l=(r.msgs||[]).map(msgOf);if(!l.length)c.end=true;else{const h=msgs.scrollHeight;c.msgs.unshift(...l);msgs.prepend(...l.map(bubble));msgs.scrollTop+=msgs.scrollHeight-h}older=false});
let typed=0;inp.oninput=()=>{micIcon();if(CH[openId]?.guide)return;if(Date.now()-typed>1500){typed=Date.now();nat({c:'typing',chat:openId,on:true})}};
/* tapping the name opens who they are, with the photo on top; the gear holds what changes the chat */
const extras=c=>`<button class="big q" id="se">Search this chat</button><button class="big q" id="sm" style="margin:8px 0">Photos, files and links</button>`;
const extrasOn=(s,c)=>{s.querySelector('#se').onclick=()=>closeSheet().then(()=>searchSheet(c.id));s.querySelector('#sm').onclick=()=>closeSheet().then(()=>sharedSheet(c.id))};
const hero=(c,line)=>`<div style="display:grid;justify-items:center;gap:6px;margin-bottom:14px"><button id="bf" aria-label="See the photo">${avatar({...c,on:false},'width:140px;height:140px;font-size:56px')}</button><p class="mut">${line}</p></div>`;
function bigFace(c){if(!c.photo)return toast('No photo yet');const d=mk('button','',`<img src="/media/p_${esc(c.photo)}?type=image/jpeg" alt="${esc(c.name)}">`);d.id='bigface';d.onclick=()=>d.remove();$('#app').append(d);an(d,[{opacity:0},{opacity:1}],{duration:160})}
function profile(){const c=CH[openId];if(!c||c.guide)return;if(c.group)return groupInfo(c.id);const s=sheet(c.name,hero(c,'@'+esc(c.user))+extras(c)+`<div class="lab" style="margin-top:14px">Safety number</div><p class="sm mut">Compare this with ${esc(c.name)}'s phone. If both match, nobody can read your chat.</p><div class="safe">${esc(c.safety||'')}</div>`);extrasOn(s,c);s.querySelector('#bf').onclick=()=>bigFace(c)}
$('#chat .chead .m').onclick=$('#ch-av').onclick=profile;
const optionRows='<button class="big q" id="pn"></button><button class="big q" id="mu" style="margin:8px 0"></button><button class="big q" id="wp" style="margin-bottom:8px">Wallpaper</button>';
P.gear='M10.3 2h3.4l.5 2.6 1.6.7 2.2-1.5 2.4 2.4-1.5 2.2.7 1.6 2.4.3v3.4l-2.4.5-.7 1.6 1.5 2.2-2.4 2.4-2.2-1.5-1.6.7-.5 2.4h-3.4l-.5-2.4-1.6-.7-2.2 1.5L3.6 18l1.5-2.2-.7-1.6L2 13.7v-3.4l2.4-.5.7-1.6L3.6 6 6 3.6l2.2 1.5 1.6-.7zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z';
$('#ch-set').innerHTML=ic('gear');
$('#ch-set').onclick=()=>{const c=CH[openId];if(!c||c.guide)return;const s=sheet('Chat settings',optionRows+(c.group?'<button class="big risk" id="gl">Leave group</button>':'<button class="big q" id="uf">Remove friend</button><button class="big risk" id="bl" style="margin-top:8px">Block</button>'));chatOptions(s,c);
 const act=(id,k,t)=>{const b=s.querySelector(id);if(!b)return;let sure=false;b.onclick=()=>{if(!sure){sure=true;b.textContent=t;return}nat({c:k,chat:c.id});closeSheet()}};act('#uf','unfriend','Tap again to remove');act('#bl','block','Tap again to block');act('#gl','group_leave','Tap again to leave')};

/* ---- edit, forward, search, shared ---- */
let editing=null;
function stopEdit(){if(!editing)return;editing=null;inp.value='';tray();micIcon()}
$('#rx-ed').onclick=()=>{if(!rx)return;const m=rx.m;closeRx();editing={chat:openId,id:m.id};quote=null;picked=[];inp.value=m.txt;micIcon();const t=$('#tray');t.hidden=false;t.innerHTML=`<span class="m" style="flex:1;min-width:0;border-left:3px solid var(--pop);padding-left:10px"><b>Editing</b><div class="sm mut ell">${esc(m.txt)}</div></span><button class="pill q" id="ex">Cancel</button>`;$('#ex').onclick=stopEdit;inp.focus()};
const plainSend=send;
send=()=>{if(!editing)return plainSend();const e=editing,text=inp.value.trim();if(!text)return;stopEdit();nat({c:'edit',id:e.id,text}).then(r=>{if(r.ok)upsert(e.chat,r.msg);else toast(why(r.error))})};
const openPlain=openChat;openChat=i=>{stopEdit();openPlain(i);if(openId!==i)return;paintWall(i);};
const walls={};
const loadWalls=async()=>{const r=await nat({c:'walls'});Object.entries(r.presets||{}).forEach(([i,w])=>keep('wall:'+i,w));if(r.walls){Object.assign(walls,r.walls);if(here==='chat')paintWall(openId)}};
function paintWall(i){$('#chat').style.background=walls[i]?`linear-gradient(rgba(0,0,0,.25),rgba(0,0,0,.35)),url("/wall/${i}?v=${walls[i]}") center/cover`:WALLS.find(w=>w[0]===kept('wall:'+i,'Theme'))?.[1]||''}
function wallSheet(i){const s=sheet('Wallpaper for this chat',`<button class="big a" id="wg" style="margin-bottom:12px">Choose from my photos</button><div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px">${WALLS.map(w=>`<button data-w="${w[0]}" style="height:84px;border-radius:18px;border:2px solid var(--pop);background:${w[1]||'transparent'};color:${w[1]?'#fff':'inherit'};font-weight:600">${w[0]}</button>`).join('')}</div>`);
 s.querySelector('#wg').onclick=()=>{closeSheet();nat({c:'pick',kind:'wallpaper',chat:i})};
 s.querySelectorAll('[data-w]').forEach(b=>b.onclick=async()=>{keep('wall:'+i,b.dataset.w);delete walls[i];paintWall(i);closeSheet();await nat({c:'wall_clear',chat:i,w:b.dataset.w})})}
function chatOptions(s,c){const p=s.querySelector('#pn'),mu=s.querySelector('#mu');
 const label=()=>{p.textContent=c.pin?'Unpin chat':'Pin chat';mu.textContent=c.muted?'Unmute notifications':'Mute notifications'};label();
 p.onclick=()=>{c.pin=!c.pin;keep('pins',[...kept('pins',[]).filter(x=>x!==c.id),...(c.pin?[c.id]:[])]);label();renderChats()};
 mu.onclick=async()=>{const r=await nat({c:'mute',chat:c.id,on:!c.muted});if(!r.ok)return toast(why(r.error));c.muted=!c.muted;label()};
 s.querySelector('#wp').onclick=()=>closeSheet().then(()=>wallSheet(c.id))}
/* ---- groups ---- */
const answered=r=>{if(!r.ok)toast(why(r.error));return r.ok};
function pickFriends(title,skip,named,go2){const l=people().filter(c=>!skip.includes(c.user));if(!l.length)return named?addSheet():toast('All your friends are already here');
 const s=sheet(title,(named?'<div class="field"><input id="gn" placeholder="Group name" aria-label="Group name" maxlength="30"></div><div style="height:10px"></div>':'')+`<div style="max-height:45vh;overflow:auto">${l.map(c=>`<button class="pick" role="checkbox" aria-checked="false" data-u="${c.id}">${avatar(c)}<span class="m"><b>${esc(c.name)}</b></span><span class="ck">${ic('ok')}</span></button>`).join('')}</div><div class="hint2 bad" id="gh" role="status"></div><button class="big a" id="gg">${named?'Create group':'Add'}</button>`);
 s.querySelectorAll('.pick').forEach(p=>p.onclick=()=>p.setAttribute('aria-checked',p.getAttribute('aria-checked')!=='true'));
 s.querySelector('#gg').onclick=()=>{const name=named?s.querySelector('#gn').value.trim():'',ids=[...s.querySelectorAll('[aria-checked=true]')].map(x=>x.dataset.u);if(named&&!name||!ids.length){s.querySelector('#gh').textContent=named&&!name?'Give the group a name.':'Pick at least one friend.';return}closeSheet().then(()=>go2(ids,name))}}
$('#newgroup').onclick=()=>pickFriends('New group',[],true,async(chats,name)=>{const r=await nat({c:'group_create',name,chats});if(answered(r))openChat(r.id)});
function groupInfo(i){const c=CH[i];const s=sheet(c.name,hero(c,plural(c.group,'member'))+(c.desc?`<p dir="auto" style="text-align:center;margin-bottom:10px">${esc(c.desc)}</p>`:'')+(c.admin?`<button class="big q" id="gp">Change group photo</button><button class="big q" id="ge" style="margin:8px 0">Name and description</button><button class="big q" id="go1" style="margin-bottom:8px">${c.only?'Let everyone send':'Only admins can send'}</button>`:'')+`<div style="max-height:30vh;overflow:auto">${c.members.map((x,n)=>`<button class="pick" data-m="${n}">${avatar(x)}<span class="m"><b>${x.me?'You':esc(x.name)}</b><div class="sm mut">@${esc(x.user)}</div></span><span class="sm mut">${x.admin?'Admin':''}</span></button>`).join('')}</div>${c.admin?'<button class="big a" id="ga" style="margin-top:8px">Add friends</button>':''}`+extras(c));
 extrasOn(s,c);s.querySelector('#bf').onclick=()=>bigFace(c);
 if(c.admin){const edit=async o=>answered(await nat({c:'group_edit',chat:i,...o}));
  s.querySelector('#gp').onclick=()=>closeSheet().then(()=>{wantFace=async f=>{try{edit({pic:(await squareFrom(`/media/${f.token}?type=${encodeURIComponent(f.mime)}`,192,'image/jpeg',.7)).split(',')[1]})}catch(e){toast('That photo could not be used')}};nat({c:'pick',kind:'avatar'})});
  s.querySelector('#go1').onclick=()=>{closeSheet();edit({only:!c.only})};
  s.querySelector('#ge').onclick=()=>closeSheet().then(()=>{const t=sheet('Name and description',`<div class="field"><input id="gn" maxlength="30" aria-label="Group name" dir="auto" value="${esc(c.name)}"></div><div class="field" style="margin:10px 0"><input id="gd" maxlength="200" placeholder="Description" aria-label="Description" dir="auto" value="${esc(c.desc||'')}"></div><button class="big a" id="gs">Save</button>`);t.querySelector('#gs').onclick=()=>{edit({name:t.querySelector('#gn').value,desc:t.querySelector('#gd').value});closeSheet()}})}
 const a=s.querySelector('#ga');if(a)a.onclick=()=>closeSheet().then(()=>pickFriends('Add friends',c.members.map(x=>x.user),false,async chats=>answered(await nat({c:'group_add',chat:i,chats}))));
 s.querySelectorAll('[data-m]').forEach(b=>b.onclick=()=>{const x=c.members[+b.dataset.m];if(c.admin&&!x.me)closeSheet().then(()=>memberSheet(i,x))})}
function memberSheet(i,x){const s=sheet(x.name,`<button class="big q" id="ad">${x.admin?'Remove as admin':'Make admin'}</button><button class="big risk" id="rm" style="margin-top:8px">Remove from group</button>`);
 s.querySelector('#ad').onclick=async()=>{closeSheet();answered(await nat({c:'group_admin',chat:i,pub:x.pub,on:!x.admin}))};
 s.querySelector('#rm').onclick=async()=>{closeSheet();answered(await nat({c:'group_remove',chat:i,pub:x.pub}))}}
/* swipe a message to the right to reply to it */
let sw=null;
msgs.addEventListener('pointerdown',e=>{const n=e.target.closest('.bub:not(.typing)');sw=n&&e.button<=0&&!e.target.closest('.play,.spd,video')?{n,x:e.clientX,y:e.clientY,d:0,on:false}:null});
addEventListener('pointermove',e=>{if(!sw||rx)return;const x=e.clientX-sw.x,y=e.clientY-sw.y;if(!sw.on){if(Math.abs(y)>10)sw=null;else if(x>14)sw.on=true;return}sw.d=Math.max(0,Math.min(90,x));sw.n.style.translate=`${sw.d}px 0`});
function swipeEnd(ok){if(!sw)return;const s=sw;sw=null;s.n.style.translate='';if(!s.on)return;sup=true;setTimeout(()=>sup=false,80);const m=CH[openId]?.msgs.find(x=>x.id===s.n.dataset.id);if(!ok||s.d<60||!m||m.k==='note'||m.k==='call'||CH[openId].guide)return;stopEdit();quote={who:m.me?(CH[openId].group?ME.name:'You'):m.who||CH[openId].name,txt:glimpse({...m,me:0,who:''}).slice(0,80)};tray();inp.focus();if(navigator.vibrate)navigator.vibrate(15)}
addEventListener('pointerup',()=>swipeEnd(true));addEventListener('pointercancel',()=>swipeEnd(false));
$('#rx-fw').onclick=()=>{if(!rx)return;const m=rx.m;closeRx();whoSheet('Forward to',async c=>{const r=await nat({c:'forward',id:m.id,chat:c.id});toast(r.ok?`Sent to ${c.name}`:why(r.error))})};
function hits(box,list,empty){box.innerHTML=list.length?list.map((m,i)=>`<button class="pick" data-h="${i}"><span class="m"><b class="ell" style="display:block" dir="auto">${esc(m.k==='text'?m.text:m.name)}</b><div class="sm mut">${m.me?'You, ':''}${esc(when(m.at))}</div></span></button>`).join(''):`<p class="mut">${empty}</p>`;
 box.querySelectorAll('[data-h]').forEach(b=>b.onclick=async()=>{const m=list[+b.dataset.h];if(m.k==='text'){try{await navigator.clipboard.writeText(m.text);toast('Copied')}catch(e){toast('Could not copy')}}else{const r=await nat({c:'file_open',id:m.id});if(!r.ok)toast(why(r.error))}})}
function searchSheet(chat){const s=sheet('Search this chat','<div class="field"><input id="sq" placeholder="Word or file name" aria-label="Search this chat"></div><div id="sr2" style="max-height:45vh;overflow:auto;margin-top:8px"></div>'),q=s.querySelector('#sq'),box=s.querySelector('#sr2');let n=0;q.oninput=async()=>{const k=++n,v=q.value.trim();if(!v){box.innerHTML='';return}const r=await nat({c:'search',chat,q:v});if(k===n)hits(box,r.msgs||[],'Nothing found')};q.focus()}
async function sharedSheet(chat){const s=sheet('Photos, files and links','<div id="sh" style="max-height:55vh;overflow:auto"></div>'),r=await nat({c:'shared',chat});hits(s.querySelector('#sh'),r.msgs||[],'Nothing shared yet')}

/* ---- voice ---- */
async function openMic(){let st;try{st=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}})}catch(e){toast('Allow the microphone to record');return null}
 const cx=new AudioContext(),an2=cx.createAnalyser(),buf=new Uint8Array(512),r=new MediaRecorder(st,{mimeType:'audio/webm;codecs=opus',audioBitsPerSecond:24000}),parts=[];an2.fftSize=512;cx.createMediaStreamSource(st).connect(an2);r.ondataavailable=e=>parts.push(e.data);r.start();
 return{level(){an2.getByteTimeDomainData(buf);let s=0;for(const b of buf)s+=(b-128)**2;return Math.max(.08,Math.min(1,Math.sqrt(s/buf.length)/34))},stop(){return new Promise(done=>{r.onstop=()=>{st.getTracks().forEach(t=>t.stop());cx.close();done(new Blob(parts,{type:'audio/webm'}))};r.stop()})}}}
async function sendVoice(i,m,blob,from){m.size=blob.size;m.url=URL.createObjectURL(blob);m.at=Date.now();add(i,m,from);const data=await new Promise(d=>{const f=new FileReader();f.onload=()=>d(f.result.split(',')[1]);f.readAsDataURL(blob)});const r=await nat({c:'voice',chat:i,id:m.id,data,mime:'audio/webm',dur:m.dur,lv:m.lv.map(v=>+v.toFixed(2))});if(!r.ok)toast(why(r.error))}
let playingNow=null;
function playVoice(d,m){const p=d.querySelector('.play'),w=d.querySelector('.wave'),s=d.querySelector('.spd'),a=new Audio(m.url);let rate=1;const draw=()=>{const k=a.currentTime/m.dur*w.children.length;[...w.children].forEach((b,i)=>b.classList.toggle('p',i<=k))},off=()=>{w.classList.remove('playing');p.innerHTML=ic('play');p.setAttribute('aria-label','Play voice message')};a.preload='none';a.ontimeupdate=draw;a.onpause=off;a.onended=()=>{a.currentTime=0;off()};
 p.onclick=e=>{e.stopPropagation();if(!a.paused)return a.pause();if(playingNow&&playingNow!==a)playingNow.pause();playingNow=a;a.playbackRate=rate;a.play().then(()=>{w.classList.add('playing');p.innerHTML=ic('pause');p.setAttribute('aria-label','Pause')}).catch(()=>toast('This voice message has not arrived yet'))};s.onclick=e=>{e.stopPropagation();rate=rate===1?1.5:rate===1.5?2:1;a.playbackRate=rate;s.textContent=rate+'x'}}

/* ---- photos and files ---- */
let nearSend=null;
const attB=[...$('#att').querySelectorAll('button')];attB.forEach((b,i)=>b.onclick=()=>{pop(b,6);attach(false);if(i===3)return go('nearby');if(i===4)return playSheet(openId);nearSend=null;nat({c:'pick',kind:['photo','camera','file'][i]})});$('#camb').onclick=()=>cameraSheet();attB[1].onclick=()=>{pop(attB[1],6);attach(false);cameraSheet()};
function cameraSheet(){nearSend=null;const s=sheet('Camera',`<button class="big a" id="c1">Take a photo</button><button class="big q" id="c2" style="margin-top:8px">Record a video</button>`);s.querySelector('#c1').onclick=()=>{closeSheet();nat({c:'pick',kind:'camera'})};s.querySelector('#c2').onclick=()=>{closeSheet();nat({c:'pick',kind:'video'})}}
async function sendPicked(){const i=openId,l=picked;for(const p of l){const r=await nat({c:'media',chat:i,id:id()+id(),token:p.token});if(!r.ok)toast(why(r.error))}picked=[];tray();micIcon();if(inp.value.trim())send()}

/* ---- nearby ---- */
const dev=()=>devs.find(d=>d.pub===target);
renderDevs=()=>{if(!dev())target=devs[0]?.pub||null;$$('button.dev').forEach(e=>e.remove());$('.radar .none').hidden=!!devs.length;const spot=[[76,27],[19,36],[72,80],[24,82],[50,10],[88,55]];devs.slice(0,6).forEach((d,i)=>{const b=mk('button','dev'+(d.pub===target?' sel':''),`<span class="av" style="--c:${esc(d.color)}">${face(d)}</span>${esc(d.name)}`);b.style.cssText=`left:${spot[i][0]}%;top:${spot[i][1]}%`;b.onclick=()=>{target=d.pub;renderDevs()};$('.radar').append(b)});$('#you').innerHTML=`<span class="av" style="--c:${esc(ME.color)}">${face(ME)}</span>You`;nearLine();netLine()};
function nearLine(){const d=dev();$('#nb').parentElement.style.visibility='hidden';$('#np').textContent='';$('#nt').textContent=d?(d.chat?`Send to ${d.name}`:d.name):'Nobody is nearby yet';$('#ns').textContent=d?(d.chat?'Pick photos or files of any size.':sent[low(d.user)]?'Friend request sent. Waiting for an answer.':'Add them as a friend to chat without internet.'):'Join the same Wi-Fi or hotspot and open Buzz on both phones.';const b=$('[data-n=chat]');b.lastChild.textContent=d&&!d.chat?'Add':'Chat'}
$$('.acts [data-n]').forEach(b=>b.onclick=async()=>{const d=dev(),k=b.dataset.n;if(!d)return toast('Nobody is nearby yet');if(!d.chat){if(k!=='chat')return toast(`Add ${d.name} as a friend first`);const r=await nat({c:'request',pub:d.pub});if(r.ok)sent[low(d.user)]=1;toast(r.ok?`Request sent to ${d.name}`:why(r.error));return nearLine()}if(k==='chat')return openChat(d.chat);if(k==='call')return startCall(CH[d.chat],false,$('button.dev.sel .av'));nearSend=d.chat;nat({c:'pick',kind:k})});
async function sendNearPicked(l){const i=nearSend;nearSend=null;openChat(i);await wait(500);for(const p of l){const r=await nat({c:'media',chat:i,id:id()+id(),token:p.token});if(!r.ok)toast(why(r.error))}}

/* ---- friends and sign-up ---- */
Object.assign(api,{
 async find(u){const r=await nat({c:'find',username:u});if(!r.ok)return'offline';return r.user?{...r.user,user:r.user.username}:null},
 async free(u){const r=await nat({c:'check',username:u});return r.ok?r.free:'offline'},
 async accept(r){return(await nat({c:'accept',pub:r.pub})).ok},
 decline(r){nat({c:'decline',pub:r.pub})},
 async request(f,b){const r=await nat({c:'request',username:f.user});if(!r.ok){delete sent[low(f.user)];b.disabled=false;b.textContent='Send request';b.classList.remove('q');toast(why(r.error))}}
});
let wantFace=null,faceData=null;
/* a square, small copy of the chosen photo; the original never leaves the phone */
async function squareFrom(url,side,type,q){const i=new Image();i.src=url;await i.decode();const k=Math.min(i.naturalWidth,i.naturalHeight),c=document.createElement('canvas');c.width=c.height=side;c.getContext('2d').drawImage(i,(i.naturalWidth-k)/2,(i.naturalHeight-k)/2,k,k,0,0,side,side);return c.toDataURL(type,q)}
function chooseFace(done){wantFace=async f=>{try{done(await squareFrom(`/media/${f.token}?type=${encodeURIComponent(f.mime)}`,320,'image/jpeg',.82))}catch(e){toast('That photo could not be used')}};nat({c:'pick',kind:'avatar'})}
$('#uah').hidden=false;$('#ua').onclick=()=>chooseFace(d=>{newFace=d;faceData=d.split(',')[1];syncUser();an($('#ua'),[{scale:.7},{scale:1}])});
$('#me-a').onclick=()=>nat({c:'pick',kind:'avatar_me'});
$('#uc').onclick=async()=>{if(!uok||!creds)return;const b=$('#uc');b.disabled=true;b.textContent='Creating...';const r=await nat({c:'signup',...creds,username:$('#un').value,name:$('#dn').value.trim(),color:col,photo:faceData||undefined});b.textContent='Create account';if(!r.ok){b.disabled=false;const h=$('#uh');h.className='hint2 bad';h.textContent=why(r.error);if(['email_taken','bad_email'].includes(r.error)){go('sign');loginNote(why(r.error))}return}ME={...r.me,ready:true};myEmail=creds.email;creds=null;hasOnline=true;joined();netLine();settings()};

/* ---- login ---- */
const loginNote=t=>{const h=$('#lh');h.textContent=t;if(t)an(h,[{translate:'-9px 0'},{translate:'8px 0'},{translate:'-5px 0'},{translate:'0 0'}],{duration:340,easing:'ease-out'})};
const pair=(e,p)=>!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)?'Enter an email like you@example.com.':p.length<8?'The password needs at least 8 characters.':'';
const fields=(new2)=>`<div class="field"><input id="${new2}e" type="email" autocomplete="username" autocapitalize="none" placeholder="Email" aria-label="Email"></div><div class="field"><input id="${new2}p" type="password" autocomplete="${new2==='l'?'current':'new'}-password" placeholder="Password" aria-label="Password"><button class="eye" type="button" data-eye="${new2}p" aria-label="Show password">${ic('look')}</button></div><div class="hint2 bad" id="${new2}h" role="status"></div>`;
P.look='M2 12s3.500-6.500 10-6.500S22 12 22 12s-3.500 6.500-10 6.500S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z';
document.addEventListener('click',e=>{const b=e.target.closest('[data-eye]');if(b){const i=$('#'+b.dataset.eye);i.type=i.type==='password'?'text':'password'}});
function signScreen(){const g=$('#sign');g.innerHTML=`<svg class="mark" viewBox="0 0 100 100" role="img" aria-label="Buzz"><use href="#mark"/></svg><h1>Your chats, your look.</h1><p class="onwall" style="margin-bottom:18px">Log in, or make a new account. No phone number.</p>${fields('l')}<button class="big a" id="lg">Log in</button><button class="big" id="nw" style="background:#fff;color:#1b1732;margin-top:9px">Create a new account</button><button class="big" id="qrs" style="margin-top:4px">${ic('qr2')} Scan a code from my other phone</button><button class="big" id="fg" style="margin-top:4px">Forgot password? Use a recovery code</button>`;
 $('#fg').onclick=recoverSheet;
 $('#lg').onclick=async()=>{const email=$('#le').value.trim(),password=$('#lp').value,w=pair(email,password);if(w)return loginNote(w);const b=$('#lg');b.disabled=true;b.textContent='Logging in...';loginNote('');const r=await tryOnline(()=>nat({c:'login',email,password}));b.disabled=false;b.textContent='Log in';if(!r.ok)loginNote(why(r.error))};
 $('#nw').onclick=()=>{const email=$('#le').value.trim(),password=$('#lp').value,w=pair(email,password);if(w)return loginNote(w+' Then tap Create again.');creds={email,password};loginNote('');go('user');syncUser()};
 $('#qrs').onclick=()=>nat({c:'scan'});
 const q=mk('button','','Use without account');q.id='noacc';g.append(q);q.onclick=localSheet}
function localSheet(){const s=sheet('Without an account','<p class="mut" style="margin-bottom:12px">Works with no internet, only with people near you on the same Wi-Fi or hotspot. Others without an account appear in your chats by themselves. You can add an email later.</p><div class="field"><input id="ln2" maxlength="30" placeholder="Your name" aria-label="Your name"></div><div style="height:10px"></div><button class="big a" id="lgo">Start</button>');
 s.querySelector('#lgo').onclick=async()=>{const name=s.querySelector('#ln2').value.trim();if(!name)return toast('Type your name first');const r=await nat({c:'local',name,color:col});if(!r.ok)return toast(why(r.error));ME={...r.me,ready:true};closeSheet();joined();netLine();settings()}}
/* the first connection takes a moment on a slow line */
async function tryOnline(f){for(let i=0;;i++){const r=await f();if(r.ok||!['connecting','offline'].includes(r.error)||i>7)return r;await wait(900)}}
async function useCode(qr){toast('Logging in...');const r=await tryOnline(()=>nat({c:'qr_use',qr}));if(!r.ok)toast(why(r.error))}
/* accounts from the first version have no email yet, and without one they would be lost with the phone */
function needLogin(first){const s=sheet(first?'Protect your account':'Email and password',`<p class="mut" style="margin-bottom:12px">${first?'Buzz accounts now have an email and password, so you can log in on any phone and get your chats back.':'Changing these also changes how you log in on a new phone.'} <b>If you forget the password, it cannot be reset</b>, because it also locks your chats.</p>${fields('z')}<button class="big a" id="zs">Save</button>`);if(first){s.querySelector('.grab').remove();$('#modal').dataset.lock='1'}if(myEmail)$('#ze').value=myEmail;
 $('#zs').onclick=async()=>{const email=$('#ze').value.trim(),password=$('#zp').value,w=pair(email,password),h=$('#zh');if(w){h.textContent=w;return}const b=$('#zs');b.disabled=true;b.textContent='Saving...';const r=await tryOnline(()=>hasOnline?nat({c:'set_login',email,password}):nat({c:'signup',email,password,username:ME.user,name:ME.name,color:ME.color}));b.disabled=false;b.textContent='Save';if(!r.ok){h.textContent=why(r.error);return}myEmail=email.toLowerCase();hasOnline=true;delete $('#modal').dataset.lock;closeSheet();toast('Saved. You can log in with this email now.');settings()}}
const plainClose=closeSheet;closeSheet=()=>$('#modal').dataset.lock?Promise.resolve():plainClose();$('#modal .dim').onclick=()=>closeSheet();
function cover(html){$('#cover')?.remove();const c=mk('div','',html);c.id='cover';$('#app').append(c);return c}
function away(){const c=cover(`<h2>Buzz is open on another phone</h2><p class="mut">Your account works on one phone at a time.</p><button class="big a" id="aw">Use it here</button><button class="big q" id="al2">Log out on this phone</button>`);c.querySelector('#aw').onclick=()=>nat({c:'use_here'});c.querySelector('#al2').onclick=()=>nat({c:'leave'})}

/* ---- account rows in Me ---- */
$('#r-qr').onclick=async()=>{const s=sheet('Log in on another phone','<p class="mut">Open Buzz on the new phone and tap <b>Scan a code</b>. Your chats move with you.</p><div id="qb" style="min-height:290px;display:grid;place-items:center"><span class="mut">Saving your chats first...</span></div><p class="sm mut">Works once, for 3 minutes. Anyone who scans it can open your account, so show it only to your own phone.</p>');if(!myEmail){closeSheet().then(()=>needLogin(false));return}const r=await nat({c:'qr_show'}),b=s.querySelector('#qb');if(!b)return;if(!r.ok){b.textContent=why(r.error);return}const q=await nat({c:'qr',text:r.qr}),n=q.rows.length;b.innerHTML=`<svg class="qr" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="Login code"><path fill="#000" d="${q.rows.flatMap((l,y)=>[...l].map((v,x)=>v==='1'?`M${x} ${y}h1v1h-1z`:'')).join('')}"/></svg>`};
$('#r-login').onclick=()=>needLogin(false);
$('#r-rec').onclick=async()=>{if(!myEmail)return needLogin(false);const s=sheet('Recovery code','<p class="mut" style="margin-bottom:12px">Write this down or keep it somewhere private. It logs you in without your password. <b>Anyone who has it can open your account.</b></p><div id="rc" class="safe" style="word-break:break-all;user-select:text">Saving your chats first...</div><button class="big a" id="rcc" hidden>Copy</button>');const r=await nat({c:'recovery_show'}),b=s.querySelector('#rc'),c=s.querySelector('#rcc');if(!r.ok){b.textContent=why(r.error);return}b.textContent=r.code;c.hidden=false;c.onclick=async()=>{try{await navigator.clipboard.writeText(r.code);toast('Copied')}catch(e){toast('Could not copy')}}};
const lockState=on=>$('#s-lock').textContent=on?'On, uses your phone lock':'Off';nat({c:'lock'}).then(r=>lockState(r.on));
$('#r-lock').onclick=async()=>{const now=(await nat({c:'lock'})).on,r=await nat({c:'lock',on:!now});if(!r.ok)return toast(why(r.error));lockState(r.on);toast(r.on?'App lock is on':'App lock is off')};
function recoverSheet(){const s=sheet('Use a recovery code','<div class="field"><input id="rk" autocapitalize="none" autocomplete="off" spellcheck="false" placeholder="Paste your code" aria-label="Recovery code"></div><div class="hint2 bad" id="rkh" role="status"></div><button class="big a" id="rkg">Get my account back</button><p class="sm mut" style="margin-top:10px">After you log in, set a new password in Me, Email and password.</p>');s.querySelector('#rkg').onclick=async()=>{const r=await tryOnline(()=>nat({c:'recovery_use',code:s.querySelector('#rk').value}));if(!r.ok)s.querySelector('#rkh').textContent=why(r.error)}}
$('#r-logout').onclick=()=>{if(!hasOnline){const l=sheet('Leave this phone?','<p class="mut" style="margin-bottom:14px">You are using Buzz without an account, so your name and chats on this phone are deleted for good.</p><button class="big risk" id="lo">Delete and leave</button><button class="big q" id="ln" style="margin-top:8px">Stay</button>');l.querySelector('#ln').onclick=closeSheet;l.querySelector('#lo').onclick=()=>nat({c:'logout'});return}const s=sheet('Log out?','<p class="mut" style="margin-bottom:14px">Your chats are saved to your account first, then removed from this phone. Log in again with your email and password to get them back.</p><button class="big a" id="lo">Log out</button><button class="big q" id="ln" style="margin-top:8px">Stay</button>');s.querySelector('#ln').onclick=closeSheet;s.querySelector('#lo').onclick=async e=>{const b=e.currentTarget;b.disabled=true;b.textContent='Saving your chats...';const r=await nat({c:'logout'});if(!r.ok){b.disabled=false;b.textContent='Log out';const t=why(r.error);closeSheet().then(()=>{if(!myEmail)needLogin(false);toast(t)})}}};
const SN={ring_ripple:'Ripple',ring_marimba:'Marimba',ring_oud:'Oud',ring_arcade:'Arcade',ring_bells:'Bells',note_drop:'Drop',note_pop:'Pop',note_chime:'Chime',note_oud:'Oud',default:"Phone's own sound",silent:'Silent'};
$('#r-sounds').onclick=async()=>{const r=await nat({c:'sounds'}),l=(k,a,v)=>a.map(x=>`<button class="choice" role="radio" aria-checked="${x===v}" data-k="${k}" data-v="${x}"><span class="dot"></span>${SN[x]}</button>`).join('');const s=sheet('Ringtone and sounds',`<div class="lab">Calls</div>${l('ring',r.rings,r.ring)}<div class="lab" style="margin-top:14px">Messages</div>${l('note',r.notes,r.note)}`);s.querySelectorAll('.choice').forEach(b=>b.onclick=()=>{s.querySelectorAll(`[data-k=${b.dataset.k}]`).forEach(x=>x.setAttribute('aria-checked',x===b));nat({c:'sounds',[b.dataset.k]:b.dataset.v}).then(settings)})};

/* ---- stickers ---- */
const mine=()=>{try{return JSON.parse(localStorage.getItem('mystk')||'[]')}catch(e){return[]}};
let stkTab='all';
function stkOpen(on){const p=$('#stk');if(on===!p.hidden)return;if(!on){an(p,[{translate:'0 0',opacity:1},{translate:'0 40px',opacity:0}],{duration:170,easing:'ease-in'}).then(()=>p.hidden=true);return}attach(false);p.hidden=false;stkDraw();an(p,[{translate:'0 80px',scale:.92,opacity:0},{translate:'0 0',scale:1,opacity:1}],{duration:560})}
function stkDraw(){const p=$('#stk'),k=Object.keys(STK).filter(x=>stkTab==='all'||(stkTab==='snd')===!!STK[x][6]);p.innerHTML=`<div class="tabs">${[['all','All'],['snd','With sound'],['mute','No sound'],['my','Mine']].map(t=>`<button data-tab2="${t[0]}" class="${t[0]===stkTab?'on':''}">${t[1]}</button>`).join('')}</div><div class="grid">${stkTab==='my'?`<button class="new" id="mkstk">${ic('plus')}Make one</button>`+mine().map((x,i)=>`<button data-my="${i}" aria-label="My sticker ${i+1}"><img src="${x.i}" alt="">${x.s?`<span class="spk">${ic('spk')}</span>`:''}</button>`).join(''):k.map(x=>`<button data-stk="${x}">${stickerArt(x)}${STK[x][6]?`<span class="spk">${ic('spk')}</span>`:''}</button>`).join('')}</div>`}
$('#stkb').onclick=()=>stkOpen($('#stk').hidden);
let stkHold=0;$('#stk').addEventListener('click',e=>{const t=e.target.closest('[data-tab2]'),k=e.target.closest('[data-stk]'),y=e.target.closest('[data-my]');if(t){stkTab=t.dataset.tab2;return stkDraw()}if(e.target.closest('#mkstk'))return makeSticker();if(k||y){if(CH[openId].guide)return toast('Stickers work in real chats');stkOpen(false)}if(k){stickerSound(k.dataset.stk);nat({c:'sticker',chat:openId,id:id()+id(),s:k.dataset.stk})}if(y){const x=mine()[+y.dataset.my];if(x.s)new Audio(x.s).play();nat({c:'sticker_own',chat:openId,id:id()+id(),img:x.i.split(',')[1],snd:x.s?.split(',')[1]})}});
$('#stk').addEventListener('contextmenu',e=>{const y=e.target.closest('[data-my]');if(!y)return;e.preventDefault();const l=mine();l.splice(+y.dataset.my,1);localStorage.setItem('mystk',JSON.stringify(l));stkDraw();toast('Sticker removed')});
msgs.addEventListener('pointerdown',()=>stkOpen(false));inp.addEventListener('focus',()=>stkOpen(false));
function makeSticker(){wantFace=async f=>{let img;try{img=await squareFrom(`/media/${f.token}?type=${encodeURIComponent(f.mime)}`,320,'image/webp',.8)}catch(e){return toast('That picture could not be used')}let snd=null,src=null;const s=sheet('New sticker',`<img src="${img}" alt="" style="width:170px;height:170px;border-radius:32px;display:block;margin:0 auto 14px;object-fit:cover"><button class="big q" id="sr">${ic('mic')} Add a sound</button><button class="big a" id="sk" style="margin-top:8px">Save sticker</button><p class="sm mut" style="margin-top:10px">Use pictures you made or may share.</p>`),b=s.querySelector('#sr');const stop=async()=>{if(!src)return;const x=src;src=null;const blob=await x.stop();snd=await new Promise(d=>{const r=new FileReader();r.onload=()=>d(r.result);r.readAsDataURL(blob)});b.innerHTML=ic('play')+' Sound added. Tap to change'};b.onclick=async()=>{if(src)return stop();src=await openMic();if(!src)return;b.innerHTML=ic('mic')+' Recording... tap to stop';setTimeout(stop,4000)};s.querySelector('#sk').onclick=async()=>{await stop();const l=mine();l.unshift({i:img,s:snd});try{localStorage.setItem('mystk',JSON.stringify(l.slice(0,24)))}catch(e){return toast('No space for more stickers. Hold one to remove it.')}closeSheet();stkTab='my';stkOpen(true);stkDraw()}};nat({c:'pick',kind:'avatar'})}

/* ---- photos and videos open inside the app ---- */
function openView(m){if(m.vid){closeView();nat({c:'video_play',id:m.id}).then(r=>{if(!r.ok)toast(why(r.error))});return}const v=$('#view'),st=v.querySelector('.stage'),src=m.full||m.url;v.hidden=false;$('#vn').textContent=m.name||'';st.innerHTML=m.vid?`<video src="${src}" controls autoplay playsinline ${m.poster?`poster="${m.poster}"`:''}></video>`:`<img src="${src}" alt="${esc(m.name||'Photo')}" draggable="false">`;an(v,[{opacity:0},{opacity:1}],{duration:160,easing:'ease-out'});an(st.firstChild,[{scale:.86},{scale:1}],{duration:480});
 $('#vx').onclick=closeView;$('#vs').onclick=async()=>{const r=await nat({c:'file_save',id:m.id});toast(r.ok?'Saved to Downloads/Buzz':why(r.error))};$('#vsh').onclick=()=>nat({c:'file_share',id:m.id});
 const el=st.firstChild,pts=new Map();let k=1,x=0,y=0,base=null,last=0;const put=(ease)=>{el.style.transition=ease?'transform .25s ease-out':'none';el.style.transform=`translate(${x}px,${y}px) scale(${k})`};
 const list=CH[openId].msgs.filter(q=>q.k==='photo'&&(q.full||q.url)),near=d=>list[list.findIndex(q=>q.id===m.id)+d];
 st.onpointerdown=e=>{if(m.vid&&e.clientY>innerHeight-130)return;pts.set(e.pointerId,[e.clientX,e.clientY]);const p=[...pts.values()];base={k,x,y,p,d:p.length>1?Math.hypot(p[0][0]-p[1][0],p[0][1]-p[1][1]):0};if(pts.size===1){const n=Date.now();if(n-last<300&&!m.vid){k=k>1?1:2.500;x=y=0;put(true)}last=n}};
 st.onpointermove=e=>{if(!pts.has(e.pointerId)||!base)return;pts.set(e.pointerId,[e.clientX,e.clientY]);const p=[...pts.values()];if(p.length>1&&!m.vid){k=Math.max(1,Math.min(6,base.k*Math.hypot(p[0][0]-p[1][0],p[0][1]-p[1][1])/base.d))}else{x=base.x+p[0][0]-base.p[0][0];y=base.y+p[0][1]-base.p[0][1]}put()};
 st.onpointerup=st.onpointercancel=e=>{if(!pts.delete(e.pointerId)||pts.size)return;if(k<=1){if(Math.abs(y)>110&&Math.abs(y)>Math.abs(x))return closeView();if(Math.abs(x)>80){const q=near(x<0?1:-1);if(q)return openView(q)}k=1;x=y=0}put(true)}}
function closeView(){const v=$('#view');if(v.hidden)return;const e=v.querySelector('video');e?.pause();an(v,[{opacity:1},{opacity:0}],{duration:150,easing:'ease-in'}).then(()=>{v.hidden=true;v.querySelector('.stage').innerHTML=''})}

const plainEnd=endTour;endTour=()=>{plainEnd();if(!localStorage.getItem('asked')){localStorage.setItem('asked','1');askNotify()}};
function askNotify(){const s=sheet('Never miss a message',`<p class="mut" style="margin-bottom:14px">Allow notifications, and let Buzz run in the background so messages arrive when it is closed. It uses a little battery.</p><button class="big a" id="an">Allow</button><button class="big q" id="al" style="margin-top:8px">Not now</button>`);s.querySelector('#an').onclick=async()=>{await nat({c:'notify'});await nat({c:'battery'});closeSheet()};s.querySelector('#al').onclick=closeSheet}

/* ---- calls: sound and picture go directly between the phones ---- */
const rtc={pc:null,st:null,cid:null,peer:null,early:[],auto:null,
 send(chat,s){nat({c:'signal',chat,s})},
 async media(v){try{this.st=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:v?{facingMode:this.facing='user',width:{ideal:1280}}:false})}catch(e){toast(v?'Allow the camera and microphone to call':'Allow the microphone to call');return false}this.preview();return true},
 facing:'user',tun:null,tries:0,
 preview(){const v=this.st?.getVideoTracks()[0],m=$('#mine');m.nextElementSibling.hidden=!!v;m.srcObject=v?this.st:null;$('#vm').hidden=!v;cs.classList.toggle('vid',!!v);cs.classList.toggle('front',this.facing==='user');settle(false)},
 audio(on,speaker){return nat({c:'call_audio',on,speaker,chat:this.peer,name:CH[this.peer]?.name,video:!!this.st?.getVideoTracks().length})},
 async flip(){const old=this.st?.getVideoTracks()[0];if(!old)return;const want=this.facing==='user'?'environment':'user';old.stop();this.st.removeTrack(old);let v;try{v=(await navigator.mediaDevices.getUserMedia({video:{facingMode:{exact:want},width:{ideal:1280}}})).getVideoTracks()[0];this.facing=want}catch(e){toast('This phone has no other camera');v=(await navigator.mediaDevices.getUserMedia({video:{facingMode:this.facing,width:{ideal:1280}}})).getVideoTracks()[0]}this.st.addTrack(v);const s=this.pc?.getSenders().find(x=>x.track?.kind==='video'||x===this.vs);await s?.replaceTrack(v);this.preview()},
 /* a second road for the call: through the chat connection, for phones that cannot reach each other directly */
 async road(){const r=await nat({c:'tunnel',chat:this.peer});if(!r.ok||!this.pc)return;this.tun=r.port;const c={candidate:`candidate:9 1 udp 1 ${r.host} ${r.port} typ host generation 0`,sdpMid:'0',sdpMLineIndex:0};if(this.pc.remoteDescription)await this.pc.addIceCandidate(c);else this.early.push(c)},
 async watch(){const pc=this.pc;while(pc&&pc===this.pc){await wait(2500);if(pc!==this.pc||pc.connectionState!=='connected')continue;const st=await pc.getStats();let pair;st.forEach(s=>{if(s.type==='candidate-pair'&&s.nominated&&s.state==='succeeded')pair=s});const far=pair&&st.get(pair.remoteCandidateId),relayed=!!far&&far.port===this.tun;this.relayed=relayed;for(const s of pc.getSenders())if(s.track?.kind==='video'){const p=s.getParameters();if(!p.encodings?.length)continue;const max=relayed?450000:1800000;if(p.encodings[0].maxBitrate!==max){p.encodings[0].maxBitrate=max;p.encodings[0].maxFramerate=relayed?20:30;s.setParameters(p).catch(()=>{})}}}},
 /* the network changed or dropped: look for a new road before giving up */
 async again(){if(!this.pc||this.fixing)return;this.fixing=true;const pc=this.pc;$('#call-s').textContent='Reconnecting...';for(let i=0;i<4&&pc===this.pc&&pc.connectionState!=='connected';i++){await this.road();if(call.out){pc.restartIce();await this.offer(true)}await wait(6000)}this.fixing=false;if(pc===this.pc&&pc.connectionState!=='connected'){this.send(this.peer,{k:'hang',why:'Connection lost'});finish('Connection lost')}},
 async call(c,vid){this.peer=c.id;this.cid=id();const mine=this.cid;if(!await this.media(vid))return finish('Call cancelled');if(call.c!==c)return this.end();this.audio(true,vid);$('#call [data-c=spk]').setAttribute('aria-pressed',vid);const beat=()=>{if(this.cid===mine&&!this.pc){this.send(c.id,{k:'ring',id:mine,video:vid});setTimeout(beat,2500)}};beat();clearTimeout(call.w);call.w=setTimeout(()=>{if(this.cid===mine&&!call.t0){this.send(c.id,{k:'hang',why:'Missed call'});finish('No answer')}},45000)},
 make(){const pc=this.pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.cloudflare.com:3478'},{urls:'stun:stun.l.google.com:19302'}],bundlePolicy:'max-bundle',iceCandidatePoolSize:2}),to=this.peer,cid=this.cid;this.st.getTracks().forEach(t=>{const s=pc.addTrack(t,this.st);if(t.kind==='video')this.vs=s});if(!this.st.getVideoTracks().length)this.vs=pc.addTransceiver('video',{direction:'recvonly'}).sender;this.road();this.watch();
  this.sent=[];this.got=this.peerN=null;this.n=0;this.nudge(pc,to,cid);pc.onicecandidate=e=>{if(e.candidate){const c=e.candidate.toJSON();this.sent.push(c);this.send(to,{k:'ice',id:cid,c})}};pc.ontrack=e=>{const v=$('#their');v.srcObject=e.streams[0]||new MediaStream([e.track]);if(e.track.kind==='video'){e.track.onunmute=()=>{$('#vt').hidden=false;if($('#vm').hidden)tiles(false);else settle(false)};e.track.onmute=()=>{$('#vt').hidden=true;tiles(false)}}};
  pc.onconnectionstatechange=()=>{if(pc!==this.pc)return;if(pc.connectionState==='connected')connected();if(pc.connectionState==='failed')this.again();if(pc.connectionState==='disconnected')setTimeout(()=>{if(pc===this.pc&&pc.connectionState!=='connected')this.again()},3500)};return pc},
 /* a message of the call can get lost on the way; say it again until the two phones are connected */
 async nudge(pc,to,cid){const out=!!call.out;for(let i=0;i<10;i++){await wait(2000);if(pc!==this.pc||pc.connectionState==='connected')return;const d=pc.localDescription;
  if(out&&d&&pc.signalingState==='have-local-offer')this.send(to,{k:'offer',id:cid,n:this.n,sdp:d.sdp});
  else if(!out&&!pc.remoteDescription){this.send(to,{k:'accept',id:cid});continue}
  else if(!out&&d?.type==='answer'&&this.peerN)this.send(to,{k:'answer',id:cid,sdp:d.sdp});else continue;
  for(const c of this.sent)this.send(to,{k:'ice',id:cid,c})}},
 async offer(re){const pc=this.pc;await pc.setLocalDescription(await pc.createOffer({iceRestart:!!re}));this.send(this.peer,{k:'offer',id:this.cid,re:!!re,n:++this.n,sdp:pc.localDescription.sdp})},
 async accept(){nat({c:'quiet'});$('#call-s').textContent='Connecting...';if(!await this.media(call.vid)){this.send(this.peer,{k:'hang',why:'Call declined'});return finish('Call cancelled')}cs.dataset.st='calling';$$('.ans button span').forEach(b=>b.getAnimations().forEach(z=>z.cancel()));this.audio(true,!!call.vid);$('#call [data-c=spk]').setAttribute('aria-pressed',!!call.vid);$('#call [data-c=vid]').setAttribute('aria-pressed',!!call.vid);this.make();this.send(this.peer,{k:'accept',id:this.cid})},
 async signal(chat,s){const c=CH[chat];if(!c)return;if(s.k==='ring'){if(this.cid===s.id)return;if(call.c)return this.send(chat,{k:'busy',id:s.id});this.cid=s.id;this.peer=chat;ring(c);call.vid=!!s.video;$('#call-s').textContent=s.video?'Incoming video call':'Incoming call';if(this.auto===chat){this.auto=null;this.accept()}return}
  if(this.peer!==chat||!call.c)return;if(s.k==='hang')return finish(s.why||'Call ended');if(s.k==='busy')return finish('Busy on another call');if(s.id!==this.cid)return;
  try{if(s.k==='accept'&&!this.pc){$('#call-s').textContent='Connecting...';this.make();await this.offer()}
   if(s.k==='offer'&&s.n&&s.n===this.got){const d=this.pc?.localDescription;if(d?.type==='answer')this.send(chat,{k:'answer',id:this.cid,sdp:d.sdp})}
   else if(s.k==='offer'){this.got=this.peerN=s.n;if(s.re)await this.road();await this.pc.setRemoteDescription({type:'offer',sdp:s.sdp});await this.pc.setLocalDescription(await this.pc.createAnswer());this.send(chat,{k:'answer',id:this.cid,sdp:this.pc.localDescription.sdp});this.drain()}
   if(s.k==='answer'&&this.pc?.signalingState==='have-local-offer'&&!this.pc.answering){const pc=this.pc;pc.answering=true;/* the same answer may arrive twice at once */try{await pc.setRemoteDescription({type:'answer',sdp:s.sdp})}finally{pc.answering=false}this.drain()}
   if(s.k==='cast')cs.classList.toggle('castin',!!s.on);
   if(s.k==='ice'){if(this.pc?.remoteDescription)await this.pc.addIceCandidate(s.c);else this.early.push(s.c)}}catch(e){console.error('call setup failed: '+e);this.send(chat,{k:'hang',why:'Connection lost'});finish('Could not connect the call')}},
 async drain(){for(const c of this.early.splice(0))await this.pc.addIceCandidate(c)},
 end(){cast.stop(true);cs.classList.remove('castin');nat({c:'quiet'});this.audio(false,false);nat({c:'tunnel_close'});this.pc?.close();this.st?.getTracks().forEach(t=>t.stop());this.pc=this.st=this.cid=this.peer=this.vs=this.tun=null;this.early=[];this.fixing=false;$('#their').srcObject=$('#mine').srcObject=null;$('#vt').hidden=$('#vm').hidden=true;cs.classList.remove('vid','front','bare')},
 async video(on){const s=this.vs;if(on){try{const v=(await navigator.mediaDevices.getUserMedia({video:{facingMode:this.facing,width:{ideal:1280}}})).getVideoTracks()[0];this.st.addTrack(v);if(s){const t=this.pc.getTransceivers().find(x=>x.sender===s);t.direction='sendrecv';await s.replaceTrack(cast.track||v);if(this.pc.signalingState==='stable')await this.offer()}}catch(e){toast('Allow the camera to turn video on');return false}}else{for(const t of this.st.getVideoTracks()){t.stop();this.st.removeTrack(t)}if(s)await s.replaceTrack(cast.track||null)}this.preview();this.audio(true,$('#call [data-c=spk]').getAttribute('aria-pressed')==='true');return true}};
$('#acc').onclick=()=>rtc.accept();
$$('#call .ctl [data-c]').forEach(b=>b.onclick=async()=>{const o=b.getAttribute('aria-pressed')!=='true',k=b.dataset.c;if(k==='vid'&&rtc.st&&!await rtc.video(o))return;b.setAttribute('aria-pressed',o);an(b,[{scale:.7,rotate:'-14deg'},{scale:1,rotate:'0deg'}],{duration:480});if(k==='mute')rtc.st?.getAudioTracks().forEach(t=>t.enabled=!o);if(k==='spk')rtc.audio(true,o)});
const saveCalls=()=>nat({c:'calls',list:calls=calls.slice(0,50)});
$('#flip').onclick=()=>{an($('#flip'),[{rotate:'0deg'},{rotate:'180deg'}],{duration:480});rtc.flip()};
/* every call also leaves a line in the chat */
let refused=false;const plainFinish=finish;finish=w=>{const c=call.c;if(!c)return;const secs=call.t0?Math.max(1,Math.round((Date.now()-call.t0)/1000)):0,out=!!call.out;nat({c:'call_log',chat:c.id,video:!!call.vid,out,secs,missed:!out&&!secs&&!refused});refused=false;plainFinish(w)};
$('#dec').onclick=()=>{refused=true;net({t:'hang',why:'Call declined'});finish('Call declined')};

/* ---- settings and updates ---- */
async function settings(){const r=await nat({c:'settings'});$('#s-notify').textContent=r.notify?'On':'Off. Tap to allow.';$('#s-battery').textContent=r.battery?'Allowed. Messages arrive when Buzz is closed.':'Tap to allow, or messages may arrive late.';$('#s-update').textContent='Version '+r.version;$('#s-email').textContent=myEmail||'Not set yet';const x=await nat({c:'sounds'});$('#s-sounds').textContent=`${SN[x.ring]}, ${SN[x.note]}`}
$('#r-notify').onclick=async()=>{const r=await nat({c:'notify'});nat({c:'notify_settings'});if(r.ok)settings()};$('#r-battery').onclick=()=>nat({c:'battery'});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)settings()});
async function updateCheck(loud){const r=await nat({c:'update_check'});if(!r.ok){if(loud)toast('Could not check. Are you online?');return}if(!r.found){if(loud)toast('You have the newest version');return}const s=sheet('New update',`<p class="mut" style="white-space:pre-line;margin-bottom:12px">${esc(r.notes||'Improvements and fixes.')}</p><p class="sm mut">${size(r.size)}. Your chats stay.</p><div class="bar" style="margin:10px 0 14px"><i id="ub" style="width:0"></i></div><button class="big a" id="ug">Update</button><button class="big q" id="ul" style="margin-top:8px">Later</button>`);s.querySelector('#ul').onclick=closeSheet;s.querySelector('#ug').onclick=async e=>{const b=e.currentTarget;b.disabled=true;b.textContent='Downloading...';const d=await nat({c:'update_get'});b.disabled=false;b.textContent='Update';if(!d.ok)toast('The download stopped. Try again.')}}
$('#r-update').onclick=()=>updateCheck(true);
$('#out').querySelector('b').textContent='Delete account';$('#out').onclick=()=>{const s=sheet('Delete your account',`<p class="mut" style="margin-bottom:12px">This removes your account, friends and all chats on this phone. It cannot be undone. Type <b>${esc(ME.user)}</b> to confirm.</p><div class="field"><input id="dl" autocapitalize="none" autocomplete="off" aria-label="Your username"></div><div class="hint2 bad" id="dh" role="status"></div><button class="big risk" id="dd">Delete everything</button>`);s.querySelector('#dd').onclick=async()=>{const r=await nat({c:'delete_account',username:s.querySelector('#dl').value.trim()});if(!r.ok){s.querySelector('#dh').textContent=why(r.error);return}localStorage.removeItem('asked')}};
function goBack(){if($('#cover'))return false;if($('#bigface')){$('#bigface').remove();return true}if(!$('#view').hidden)closeView();else if($('#gc:not(.min):not(.ring)'))gcMin();else if(here==='call'&&minCall()){}else if(!$('#stk').hidden)stkOpen(false);else if(!$('#modal').hidden)closeSheet();else if(rx)closeRx();else if(!$('#att').hidden)attach(false);else if(rec.on)recStop(false);else if(!$('#tour').hidden)endTour();else if(here==='chat')go('chats');else if(here==='user')go('sign');else if(['nearby','calls','style','me'].includes(here))go('chats');else return false;return true}

async function startApp(){document.documentElement.classList.add('native');
 signScreen();
 const b=await nat({c:'boot'});cloudOn=b.cloud;hasOnline=b.hasOnline;myEmail=b.email||null;await tune();
 if(b.restoring){plainGo('sign');$('#sign').innerHTML='';cover('<h2>Getting your chats</h2><div class="bar" style="width:240px;margin:8px auto"><i id="rp" style="width:4%"></i></div><p class="mut">Keep Buzz open for a moment.</p>');return}
 if(b.replaced&&b.me)away();devs=b.peers||[];
 if(b.me){ME={...b.me,ready:true};b.contacts.forEach(putContact);inbox.push(...b.requests);b.sent.forEach(u=>sent[low(u)]=1);calls=b.calls;showMe();renderChats();renderCalls();renderDevs();plainGo('chats');EV.intent();setTimeout(async()=>{if(!myEmail&&!b.local)needLogin(true);else updateCheck(false)},b.replaced?1e9:1800)}else{renderDevs();plainGo('sign')}
 netLine();settings()}

/* ---- the look that this phone can draw smoothly ----
   1. When the app opens, the phone's memory, processor and age pick a level.
   2. While you use it, slow frames are measured, and the level goes down if they keep coming.
   A level only changes how things are painted: glass, blur, sharpness. The movements of buttons, screens and the menu are the same on every phone, and only the person can turn them down.
   The drifting wallpaper is the exception: it makes the phone draw the whole screen all the time, which stopped a weak one for seconds. */
const GFX=['low','mid','high'];let slow=0,learned=+(localStorage.getItem('gfxmax2')??2);window.level=1;
const setGfx=n=>{document.documentElement.dataset.gfx=GFX[n];if(S.auto){S.motion='normal';S.move=n>1;render()}};
async function tune(){const p=await nat({c:'specs'});window.specs=p;let n=p.low||p.ram<3300||p.cores<=4||(p.ghz&&p.ghz<1900)?0:p.perf>=31||(p.ram>=7000&&p.cores>=8&&(!p.ghz||p.ghz>=2500))?2:1;if(p.saver)n=0;window.level=Math.min(n,learned);if(matchMedia('(prefers-reduced-motion:reduce)').matches&&S.auto){S.motion='low'}else setGfx(level)}
const plainSet=set;set=(ch,ev,keep)=>{if('motion'in ch||'move'in ch||'blur'in ch||'ref'in ch)ch={...ch,auto:false};plainSet(ch,ev,keep);if('auto'in ch){if(ch.auto){learned=2;localStorage.removeItem('gfxmax2')}tune()}};
$$('[data-tg]').forEach(b=>b.onclick=()=>set({[b.dataset.tg]:!S[b.dataset.tg]}));$$('[data-lv]').forEach(b=>b.onclick=()=>set({motion:b.dataset.lv}));
function measure(ms=650){if(!S.auto||document.hidden||measure.on)return;measure.on=true;const t=[];const t0=performance.now();(function f(n){t.push(n);if(n-t0<ms)return requestAnimationFrame(f);measure.on=false;const g=t.slice(1).map((x,i)=>x-t[i]).sort((a,b)=>a-b);if(g.length<6||g[Math.floor(g.length*.7)]>27)slow++;else slow=Math.max(0,slow-.5);if(slow>=3){slow=0;if(level>0){level--;learned=level;localStorage.setItem('gfxmax2',level);setGfx(level)}}})(t0)}
const measuredGo=go;go=s=>{measuredGo(s);measure()};dk.addEventListener('pointerdown',()=>measure(900));msgs.addEventListener('scroll',()=>measure(500));

/* the wallpaper is drawn once into a picture, so moving it costs almost nothing */
async function flatWall(){const w=$('#wall'),v=w.querySelector('svg');if(!v)return;const t=S.theme,k=Math.min(devicePixelRatio,document.documentElement.dataset.gfx==='low'?1.25:2),W=Math.round(w.offsetWidth*k)||780,H=Math.round(w.offsetHeight*k)||1688;try{const x=v.cloneNode(true);x.setAttribute('xmlns','http://www.w3.org/2000/svg');x.setAttribute('width',W);x.setAttribute('height',H);const i=new Image();i.src='data:image/svg+xml,'+encodeURIComponent(x.outerHTML);await i.decode();const c=document.createElement('canvas');c.width=W;c.height=H;c.getContext('2d').drawImage(i,0,0,W,H);const b=await new Promise(d=>c.toBlob(d,'image/webp',.92)),o=new Image();o.alt='';o.src=URL.createObjectURL(b);await o.decode();if(S.theme===t){const old=w.querySelector('img');w.replaceChildren(o);if(old)URL.revokeObjectURL(old.src)}}catch(e){console.warn('wallpaper stays a drawing: '+e)}}

/* ---- group calls: every phone connects to every other one ---- */
const gc={id:null,g:null,vid:false,st:null,peers:new Map(),ringing:false,had:false,beat:0,wait:0,auto:null,over:new Set(),early:new Map()};
const chatOfUser=u=>Object.values(CH).find(c=>!c.group&&c.user===u)?.id;
const gcMembers=()=>(CH[gc.g]?.members||[]).filter(m=>!m.me).map(m=>chatOfUser(m.user)).filter(Boolean);
const gcSend=(chat,k,o)=>rtc.send(chat,{k,id:gc.id,g:gc.g,...o});
function gcScreen(){$('#gc')?.remove();const c=CH[gc.g],d=mk('div','',`<header>${c?avatar({...c,on:false}):''}<h1>${esc(c?.name||'Group call')}</h1><p id="gcs" role="status">${gc.ringing?'Incoming group call':'Calling...'}</p></header><div class="grid"></div><div class="gcbar" id="gcr" ${gc.ringing?'':'hidden'}><button class="no" aria-label="Decline">${ic('end')}</button><button class="yes" aria-label="Answer">${ic('phone')}</button></div><div class="gcbar" id="gcc" ${gc.ringing?'hidden':''}><button data-g="mute" aria-label="Mute" aria-pressed="false">${ic('mute')}</button><button data-g="vid" aria-label="Video" aria-pressed="${gc.vid}">${ic('video')}</button><button data-g="spk" aria-label="Speaker" aria-pressed="true">${ic('spk')}</button><button class="end" aria-label="Leave call">${ic('end')}</button></div>`);d.id='gc';d.className=gc.ringing?'ring':'';d.insertAdjacentHTML('beforeend',`<button id="gcmin" class="rb" aria-label="Open chat">${ic('chat')}</button>`);$('#app').append(d);d.querySelector('#gcmin').onclick=gcMin;swipeCall(d.querySelector('.yes'),-1);swipeCall(d.querySelector('.no'),1);
 d.querySelector('.no').onclick=()=>gcLeave('Call declined');d.querySelector('.yes').onclick=gcAccept;d.querySelector('.end').onclick=()=>gcLeave('You left the call');
 d.querySelectorAll('[data-g]').forEach(b=>b.onclick=async()=>{const k=b.dataset.g,on=b.getAttribute('aria-pressed')!=='true';if(k==='vid'&&!await gcVideo(on))return;b.setAttribute('aria-pressed',on);if(k==='mute')gc.st?.getAudioTracks().forEach(t=>t.enabled=!on);if(k==='spk')gcAudio(true,on)})}
function gcMin(){if(!$('#gc')||gc.ringing)return;$('#gc').classList.add('min');if(CH[gc.g])openChat(gc.g);callPill()}
function gcTile(key,who,name){const t=mk('div','p',`${avatar({...who,on:false},'width:72px;height:72px;font-size:28px')}<video autoplay playsinline ${key==='me'?'muted':''}></video><span class="nm">${esc(name)}</span>`);t.dataset.p=key;$('#gc .grid')?.append(t);if(key==='me')t.querySelector('video').muted=true;return t}
function gcAudio(on,speaker){return nat({c:'call_audio',on,speaker,chat:gc.g,name:CH[gc.g]?.name,video:gc.vid})}
async function gcMedia(){try{gc.st=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:gc.vid?{facingMode:'user',width:{ideal:480}}:false})}catch(e){toast(gc.vid?'Allow the camera and microphone to call':'Allow the microphone to call');return false}
 const me=gcTile('me',ME,'You');me.querySelector('video').srcObject=gc.st;me.classList.toggle('v',gc.vid);gcAudio(true,true);return true}
async function gcStart(c,vid){if(call.c||gc.id)return;Object.assign(gc,{id:id()+id(),g:c.id,vid:!!vid,ringing:false,had:false});const mine=gc.id;if(!gcMembers().length){gc.id=null;return toast('No one in this group can be called yet')}gcScreen();if(!await gcMedia())return gcLeave('Call cancelled');if(gc.id!==mine)return;
 const until=Date.now()+45000,ring=()=>{if(gc.id!==mine)return;if(Date.now()>until){if(!gc.had)gcLeave('No answer');return}for(const m of gcMembers())if(!gc.peers.has(m))gcSend(m,'gring',{video:gc.vid});gc.beat=setTimeout(ring,2500)};ring()}
function gcRing(chat,s){if(call.c||(gc.id&&gc.id!==s.id)||gc.over.has(s.id)||!CH[s.g])return;clearTimeout(gc.wait);
 if(!gc.id){Object.assign(gc,{id:s.id,g:s.g,vid:!!s.video,ringing:true,had:false});gcScreen();if(navigator.vibrate)navigator.vibrate([200,120,200]);if(gc.auto===s.g){gc.auto=null;return gcAccept()}}
 if(gc.ringing)gc.wait=setTimeout(()=>{if(gc.ringing)gcLeave('Missed group call')},9000)}
async function gcAccept(){if(!gc.ringing)return;const mine=gc.id;gc.ringing=false;clearTimeout(gc.wait);nat({c:'quiet'});$('#gc').classList.remove('ring');$('#gcr').hidden=true;$('#gcc').hidden=false;$('#gcs').textContent='Joining...';if(!await gcMedia())return gcLeave('Call cancelled');if(gc.id!==mine)return;for(let i=0;i<8&&gc.id===mine;i++){for(const m of gcMembers())if(!gc.peers.has(m))gcSend(m,'gjoin');await wait(2500)}}
function gcCount(){const n=[...gc.peers.values()].filter(p=>p.pc.connectionState==='connected').length;const e=$('#gcs');if(e&&!gc.ringing)e.textContent=n?plural(n+1,'person').replace('persons','people')+' in the call':gc.had?'Connecting...':'Calling...'}
function gcDrop(chat){const p=gc.peers.get(chat);if(!p)return;gc.peers.delete(chat);p.audio.srcObject=null;p.pc.close();p.tile.remove();nat({c:'tunnel_close',chat});gcCount()}
function gcPeer(chat){gcDrop(chat);const pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.cloudflare.com:3478'},{urls:'stun:stun.l.google.com:19302'}],bundlePolicy:'max-bundle',iceCandidatePoolSize:2}),c=CH[chat],p={pc,tile:gcTile(chat,c,c.name),stream:new MediaStream(),early:gc.early.get(chat)||[],sent:[],audio:new Audio()},mine=gc.id;p.audio.autoplay=true;gc.early.delete(chat);gc.peers.set(chat,p);const v=p.tile.querySelector('video');v.muted=true;v.srcObject=p.stream;
 pc.onicecandidate=e=>{if(e.candidate&&gc.id===mine){const c=e.candidate.toJSON();p.sent.push(c);gcSend(chat,'gice',{c})}};pc.ontrack=e=>{p.stream.addTrack(e.track);v.srcObject=p.stream;v.play?.().catch(()=>{});
  /* the sound has a player of its own, so it is heard whatever the picture does */
  if(e.track.kind==='audio'){p.audio.srcObject=new MediaStream([e.track]);p.audio.play().catch(x=>console.error('group call sound: '+x))}};
 const lost=()=>{if(gc.peers.get(chat)!==p||pc.connectionState==='connected')return;gcDrop(chat);if(gc.had&&!gc.peers.size)gcLeave('Call ended')};
 pc.onconnectionstatechange=()=>{if(gc.peers.get(chat)!==p)return;if(pc.connectionState==='connected'){gc.had=true;gcSend(chat,'gvid',{on:gc.vid||!!cast.track,screen:!!cast.track});gcLimit(pc)}if(pc.connectionState==='failed')setTimeout(lost,4000);if(pc.connectionState==='disconnected')setTimeout(lost,12000);gcCount()};
 /* the second road, through the chat connection */
 nat({c:'tunnel',chat,group:true}).then(async r=>{if(!r.ok||gc.peers.get(chat)!==p)return;const x={candidate:`candidate:9 1 udp 1 ${r.host} ${r.port} typ host generation 0`,sdpMid:'0',sdpMLineIndex:0};if(pc.remoteDescription)await pc.addIceCandidate(x).catch(()=>{});else p.early.push(x)});
 gcNudge(chat,p,mine);return p}
async function gcNudge(chat,p,mine){for(let i=0;i<8;i++){await wait(2500);if(gc.id!==mine||gc.peers.get(chat)!==p||p.pc.connectionState==='connected')return;const d=p.pc.localDescription;if(!d||(d.type==='offer'&&p.pc.signalingState!=='have-local-offer'))continue;gcSend(chat,d.type==='offer'?'goffer':'ganswer',{n:p.n,sdp:d.sdp});for(const c of p.sent)gcSend(chat,'gice',{c})}}
function gcLimit(pc){for(const s of pc.getSenders())if(s.track?.kind==='video'){const q=s.getParameters();if(!q.encodings?.length)continue;q.encodings[0].maxBitrate=cast.track?700000:250000;q.encodings[0].maxFramerate=20;s.setParameters(q).catch(()=>{})}}
async function gcTracks(p){const a=gc.st.getAudioTracks()[0];if(a)p.pc.addTrack(a,gc.st);const t=p.pc.getTransceivers().find(x=>x.receiver.track.kind==='video')||p.pc.addTransceiver('video');t.direction='sendrecv';p.video=t.sender;await t.sender.replaceTrack(gcPic())}
async function gcDrain(p){for(const c of p.early.splice(0))await p.pc.addIceCandidate(c).catch(()=>{})}
async function gcVideo(on){if(!gc.st)return false;if(on){try{const v=(await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:480}}})).getVideoTracks()[0];gc.st.addTrack(v)}catch(e){toast('Allow the camera to turn video on');return false}}else for(const t of gc.st.getVideoTracks()){t.stop();gc.st.removeTrack(t)}
 gc.vid=on;const me=$('#gc [data-p=me]');me.querySelector('video').srcObject=gc.st;me.classList.toggle('v',on);for(const[chat,p]of gc.peers){await p.video?.replaceTrack(gcPic());gcLimit(p.pc);gcSend(chat,'gvid',{on:on||!!cast.track,screen:!!cast.track})}return true}
/* what the others see of me: my screen while I show it, else my camera */
const gcPic=()=>cast.track||gc.st.getVideoTracks()[0]||null;
async function gcSignal(chat,s){if(s.k==='gring')return gcRing(chat,s);if(!gc.id||s.id!==gc.id||!CH[chat])return;
 if(s.k==='gleave'){if(gc.ringing){if(!s.n)gcLeave('Call ended');return}gcDrop(chat);if(gc.had&&!gc.peers.size)gcLeave('Call ended');return}
 if(gc.ringing||!gc.st)return;const theirs=CH[chat].user;
 try{if(s.k==='gjoin'){if(!gc.peers.has(chat)&&gc.peers.size>=5)return;/* the phone whose username sorts first makes the offer */
    let old=gc.peers.get(chat);if(old&&['failed','disconnected','closed'].includes(old.pc.connectionState)){gcDrop(chat);old=null}
    if(low(ME.user)<low(theirs)){if(old)return;/* its own retries are already saying the offer again */const p=gcPeer(chat);p.n=id();await gcTracks(p);await p.pc.setLocalDescription(await p.pc.createOffer());gcSend(chat,'goffer',{n:p.n,sdp:p.pc.localDescription.sdp})}else if(!old&&!s.reply)gcSend(chat,'gjoin',{reply:true})}
  if(s.k==='goffer'){const had=gc.peers.get(chat);if(had&&had.n===s.n){const d=had.pc.localDescription;if(d?.type==='answer')gcSend(chat,'ganswer',{sdp:d.sdp});return}const p=gcPeer(chat);p.n=s.n;await p.pc.setRemoteDescription({type:'offer',sdp:s.sdp});await gcTracks(p);await p.pc.setLocalDescription(await p.pc.createAnswer());gcSend(chat,'ganswer',{sdp:p.pc.localDescription.sdp});await gcDrain(p)}
  const p=gc.peers.get(chat);
  if(s.k==='ganswer'&&p&&p.pc.signalingState==='have-local-offer'&&!p.answering){p.answering=true;try{await p.pc.setRemoteDescription({type:'answer',sdp:s.sdp})}finally{p.answering=false}await gcDrain(p)}
  if(s.k==='gice'){if(p?.pc.remoteDescription)await p.pc.addIceCandidate(s.c);else if(p)p.early.push(s.c);else gc.early.set(chat,[...(gc.early.get(chat)||[]),s.c])}
  if(s.k==='gvid'&&p){p.tile.classList.toggle('v',!!s.on);p.tile.classList.toggle('scrn',!!s.screen)}}catch(e){console.error('group call setup failed: '+e);gcDrop(chat)}}
function gcLeave(why){cast.stop(true);if(!gc.id)return;if(!gc.ringing){const n=gc.peers.size;for(const m of gcMembers())gcSend(m,'gleave',{n})}
 gc.over.add(gc.id);gc.id=null;clearTimeout(gc.beat);clearTimeout(gc.wait);for(const chat of[...gc.peers.keys()])gcDrop(chat);gc.st?.getTracks().forEach(t=>t.stop());gc.st=null;gc.ringing=false;gc.early.clear();nat({c:'quiet'});gcAudio(false,false);nat({c:'tunnel_close'});$('#gc')?.remove();toast(why)}
const soloSignal=rtc.signal.bind(rtc);rtc.signal=(chat,s)=>{if(String(s.k).startsWith('g'))return gcSignal(chat,s);if(s.k==='ring'&&gc.id)return rtc.send(chat,{k:'busy',id:s.id});return soloSignal(chat,s)};
const soloStart=startCall;startCall=(c,vid,src)=>{if(c?.group)return gcStart(c,vid);if(!gc.id)soloStart(c,vid,src)};
const soloGoto=EV.goto;EV.goto=e=>{if(e.accept&&CH[e.chat]?.group){if(gc.ringing&&gc.g===e.chat)gcAccept();else gc.auto=e.chat}soloGoto(e)};
const soloHang=EV.hangup;EV.hangup=()=>gc.id?gcLeave('You left the call'):soloHang();

EV.wallpaper=e=>{if(e.preset!==undefined)keep('wall:'+e.chat,e.preset);if(e.v)walls[e.chat]=e.v;else delete walls[e.chat];if(here==='chat'&&openId===e.chat)paintWall(e.chat);toast(e.preset===undefined?'Wallpaper set':'Wallpaper changed')};
loadWalls();

/* ---- view once, disappearing messages, locked chats, XO, stories, sending the app ---- */
const plainMsgOf=msgOf;
msgOf=m=>{const o=plainMsgOf(m);if(m.k==='game')o.txt=m.text;if(m.once){o.k='once';o.once=m.once;o.url=`/media/${m.id}?type=image/jpeg`}return o};
const lineWin=(b,l)=>l.find(x=>b[x[0]]!=='-'&&x.every(i=>b[i]===b[x[0]]));
const XO_LINES=['012','345','678','036','147','258','048','246'].map(l=>[...l].map(Number));
const FOUR_LINES=[];for(let r=0;r<6;r++)for(let c=0;c<7;c++)for(const[dr,dc]of[[0,1],[1,0],[1,1],[1,-1]])if(r+3*dr<6&&c+3*dc>=0&&c+3*dc<7)FOUR_LINES.push([0,1,2,3].map(k=>(r+k*dr)*7+c+k*dc));
const HANDS={r:'\u270A',p:'\u270B',s:'\u270C\uFE0F'};
/* what the bubble shows, and which move a tap on button n makes */
function gameView(t){if(t[0]==='R'){const mine=t[1],their=t[2],both=mine!=='-'&&their!=='-';
  const line=both?mine===their?'Draw':'rs pr sp'.includes(mine+their)?'You won':'You lost':mine==='-'?'Pick one':'Waiting for their pick';
  return{name:'Rock paper scissors',line,can:mine==='-',cls:'rps',cells:[...'rps'].map((h,i)=>({v:HANDS[h],i,on:h===mine,label:['Rock','Paper','Scissors'][i]})),extra:both?`<div class="sm">They picked ${HANDS[their]}</div>`:''}}
 const four=t[0]==='4',mark=t[four?1:0],b=t.slice(four?2:1),w=lineWin(b,four?FOUR_LINES:XO_LINES),turn=(b.split('X').length===b.split('O').length?'X':'O')===mark;
 const line=w?(b[w[0]]===mark?'You won':'You lost'):!b.includes('-')?'Draw':turn?(four?`Your turn (${mark==='X'?'yellow':'white'})`:`Your turn (${mark})`):'Waiting for their move';
 return{name:four?'Four in a row':'XO',line,can:turn&&!w,cls:four?'c4':'',cells:[...b].map((v,n)=>({v:four||v==='-'?'':v,i:four?n%7:n,piece:four&&v!=='-'?v:'',win:!!w?.includes(n),label:`${four?'Column '+(n%7+1):'Square '+(n+1)} ${v==='-'?'empty':v}`})),extra:''}}
const plainBubble=bubble;
bubble=m=>{if(m.k!=='once'&&m.k!=='game')return plainBubble(m);
 const d=mk('div','bub glass'+(m.me?' me':''));d.dataset.id=m.id;d.tabIndex=0;const meta=`<span class="meta">${esc(m.t)} ${ticks(m)}</span>`,who=whoTag(m);
 if(m.k==='once'){const label=m.me?'View once photo':m.once==='seen'?'Opened':'Tap to see once';d.innerHTML=who+`<button class="oncebtn">${ic(m.once==='seen'?'ok':'image')}<span>${label}</span></button>`+meta;d.querySelector('button').onclick=()=>{if(!m.me&&m.once!=='seen'&&!sup&&!rx)openOnce(m)}}
 else{const g=gameView(m.txt);
  d.innerHTML=`<b>${g.name}</b><div class="sm">${g.line}</div><div class="xo ${g.cls}">${g.cells.map(c=>`<button data-x="${c.i}" class="${c.piece?'p'+c.piece:''}${c.win?' win':''}${c.on?' on':''}" aria-label="${c.label}">${c.v}</button>`).join('')}</div>`+g.extra+meta;
  d.querySelector('.xo').onclick=async e=>{const c=e.target.closest('[data-x]');if(!c||sup||rx||!g.can)return;const r=await nat({c:'game_move',id:m.id,i:+c.dataset.x});if(!r.ok)toast(why(r.error))}}
 if(m.r){d.classList.add('has');d.append(chip(m))}return withFace(d,m)};
const extraMenu=menuFor;
menuFor=m=>{extraMenu(m);if(m.k==='once'||m.k==='game'){AC[1].style.display='none';$('#rx-fw').hidden=true}};
function openOnce(m){nat({c:'secure',on:true});const d=mk('div','',`<img src="${m.url}" alt="View once photo" draggable="false"><div class="head"><b>Seen once, then gone</b><button class="ic" aria-label="Close">${ic('x')}</button></div>`);d.id='once';$('#app').append(d);d.querySelector('button').onclick=closeOnce;d.dataset.id=m.id}
function closeOnce(){const d=$('#once');if(!d)return;const id=d.dataset.id;d.remove();nat({c:'once_done',id});nat({c:'secure',on:false})}

/* the "once" switch sits in the tray when photos are about to be sent */
let onceOn=false;const plainTray=tray;
tray=()=>{plainTray();if(!picked.length||!picked.every(p=>/^image\//.test(p.f.mime||''))){onceOn=false;return}const t=$('#tray');if(t.querySelector('.ov'))return;const b=mk('button','ov','Once');b.setAttribute('aria-pressed',onceOn);b.setAttribute('aria-label','Can be seen only once');b.onclick=()=>{onceOn=!onceOn;b.setAttribute('aria-pressed',onceOn);toast(onceOn?'They can see it one time only':'Normal photo')};t.querySelector('.ic').before(b)};
sendPicked=async()=>{const i=openId,l=picked,once=onceOn;onceOn=false;picked=[];tray();micIcon();for(const p of l){const m=id()+id(),r=await nat({c:'media',chat:i,id:m,token:p.token,once});if(!r.ok)toast(why(r.error))}if(inp.value.trim())send()};

/* timer, lock and XO live in the chat's settings */
const TIMES=[[0,'Off'],[3600,'1 hour'],[86400,'24 hours'],[604800,'7 days']];
const plainOptions=chatOptions;
chatOptions=(s,c)=>{plainOptions(s,c);const w=s.querySelector('#wp');
 w.insertAdjacentHTML('afterend',`<button class="big q" id="tm" style="margin-bottom:8px">Disappearing messages: ${TIMES.find(t=>t[0]===c.ttl)?.[1]||'Off'}</button><button class="big q" id="lk" style="margin-bottom:8px">${c.locked?'Remove chat lock':'Lock this chat'}</button>${c.group?'':'<button class="big q" id="xg" style="margin-bottom:8px">Play a game</button>'}`);
 s.querySelector('#tm').onclick=()=>closeSheet().then(()=>{const t=sheet('Disappearing messages',`<p class="mut" style="margin-bottom:12px">New messages are removed from both phones after this time. Someone can still take a screenshot.</p>`+TIMES.map(x=>`<button class="choice" role="radio" aria-checked="${x[0]===c.ttl}" data-t="${x[0]}"><span class="dot"></span>${x[1]}</button>`).join(''));t.querySelectorAll('[data-t]').forEach(b=>b.onclick=async()=>{closeSheet();const r=await nat({c:'set_ttl',chat:c.id,secs:+b.dataset.t});if(!r.ok)toast(why(r.error))})});
 s.querySelector('#lk').onclick=async()=>{const on=!c.locked,r=await nat({c:'chat_lock',chat:c.id,on});if(!r.ok){if(r.error)toast(why(r.error));return}c.locked=on;closeSheet();renderChats();toast(on?'Chat locked':'Lock removed')};
 const x=s.querySelector('#xg');if(x)x.onclick=()=>closeSheet().then(()=>{const t=sheet('Play a game',`<p class="mut" style="margin-bottom:12px">Works online, and with no internet on the same Wi-Fi or hotspot.</p>`+[['xo','XO'],['c4','Four in a row'],['rps','Rock paper scissors']].map(x=>`<button class="big q" data-g="${x[0]}" style="margin-bottom:8px">${x[1]}</button>`).join(''));t.querySelectorAll('[data-g]').forEach(b=>b.onclick=async()=>{closeSheet();const r=await nat({c:'game_new',chat:c.id,id:id()+id(),kind:b.dataset.g});if(!r.ok)toast(why(r.error))})})};
EV.ttl=e=>{if(CH[e.chat])CH[e.chat].ttl=e.secs};
const unlockedOpen=openChat;
openChat=async i=>{if(CH[i]?.locked&&!(await nat({c:'chat_unlock',chat:i})).ok)return;unlockedOpen(i);composer()};
let awayAt=0;document.addEventListener('visibilitychange',()=>{if(document.hidden)awayAt=Date.now();else if(here==='chat'&&CH[openId]?.locked&&Date.now()-awayAt>30000){closeSheet();go('chats')}});

/* stories */
let stories=[];
const strip=mk('div');strip.id='stories';$('.pins').before(strip);
const storyGroups=()=>{const g=new Map();for(const s of stories){const k=s.me?'me':s.chat;if(!k)continue;g.has(k)?g.get(k).push(s):g.set(k,[s])}return g};
ringFor=c=>{const l=c&&c.id&&stories.filter(s=>!s.me&&s.chat===c.id);return l&&l.length?l.every(s=>s.seen)?' st seen':' st':''};
/* one circle on top, mine. A friend's story is the ring round their picture */
function paintStories(){const mine=storyGroups().get('me'),me=avatar({...ME,on:false});
 strip.innerHTML=mine?`<div class="own"><button data-s="me"><span class="r">${me}</span><span class="ell">Your story</span></button><button class="plus" data-add-story aria-label="Add to your story">+</button></div>`:`<button data-add-story><span class="r add">${me}</span><span class="ell">Add story</span></button>`;
 renderChats();if(here==='chat'&&CH[openId])$('#ch-av').className='av'+ringFor(CH[openId])}
const myRing=()=>strip.querySelector('.r');
const popRing=()=>an(myRing(),[{scale:.6},{scale:1.18,offset:.6},{scale:1}],{duration:460,easing:'ease-out'});
function openStories(k){const l=storyGroups().get(k);if(l)viewStory(l,Math.max(0,l.findIndex(s=>!s.seen)))}
/* a tap on a ringed picture shows the story; anywhere else on the row still opens the chat */
document.addEventListener('click',e=>{const av=e.target.closest('.av.st');if(!av)return;const row=av.closest('#chats [data-chat]'),k=row?row.dataset.chat:av.closest('#ch-av,#bf')&&openId;if(!k)return;e.stopPropagation();e.preventDefault();if(!row&&av.id!=='ch-av')closeSheet();openStories(k)},true);
/* a deleted story shrinks back into my circle */
async function deleteStory(d,s){clearTimeout(storyT);d.onclick=null;const to=myRing().getBoundingClientRect(),at=d.getBoundingClientRect();await an(d,[{translate:'0 0',scale:1,opacity:1,borderRadius:'0'},{translate:`${to.x+to.width/2-at.x-at.width/2}px ${to.y+to.height/2-at.y-at.height/2}px`,scale:.08,opacity:0,borderRadius:'50%'}],{duration:420,easing:'ease-in',fill:'forwards'});await nat({c:'story_remove',id:s.id});d.remove();await loadStories();popRing()}
EV.stories=e=>{const had=stories.filter(s=>s.me).length;stories=e.list;paintStories();if(stories.filter(s=>s.me).length>had)popRing()};
const loadStories=async()=>{const r=await nat({c:'stories'});stories=r.list||[];paintStories()};
strip.onclick=e=>{if(e.target.closest('[data-add-story]'))return storySheet();if(e.target.closest('[data-s]'))openStories('me')};
const STORY_COLORS=['#5b3df5','#0f7f8c','#b0336f','#a4561c','#2f6b45','#111122'];
function storySheet(){let col=STORY_COLORS[0];const s=sheet('New story',`<p class="mut" style="margin-bottom:10px">Your friends see it for 24 hours.</p><div class="field"><input id="st" maxlength="300" placeholder="Write something" aria-label="Story text" dir="auto"></div><div style="display:flex;gap:10px;margin:12px 0">${STORY_COLORS.map((c,i)=>`<button data-c="${c}" aria-label="Colour ${i+1}" style="width:40px;height:40px;border-radius:50%;background:${c};border:2px solid ${i?'transparent':'var(--fg)'}"></button>`).join('')}</div><button class="big a" id="sp">Share text</button><button class="big q" id="si" style="margin-top:8px">Share a photo</button>`);
 s.querySelectorAll('[data-c]').forEach(b=>b.onclick=()=>{col=b.dataset.c;s.querySelectorAll('[data-c]').forEach(x=>x.style.borderColor=x===b?'var(--fg)':'transparent')});
 s.querySelector('#sp').onclick=async()=>{const text=s.querySelector('#st').value.trim();if(!text)return toast('Write something first');await nat({c:'story_add',text,color:col});closeSheet()};
 s.querySelector('#si').onclick=()=>{closeSheet();nat({c:'pick',kind:'story'})}}
let storyT=0;
function closeStory(){clearTimeout(storyT);$('#story')?.remove();loadStories()}
function viewStory(l,k){clearTimeout(storyT);$('#story')?.remove();const s=l[k];if(!s)return closeStory();
 const d=mk('div','',(s.img?`<img src="/media/${s.id}?type=image/jpeg" alt="Story">`:`<p dir="auto">${esc(s.text)}</p>`)+`<div class="time"><i></i></div><div class="head"><b>${s.me?'Your story':esc(s.name||'')} <span class="sm">${esc(when(s.at))}</span></b>${s.me?'<button class="pill q" data-del>Delete</button>':''}<button class="ic" data-x aria-label="Close">${ic('x')}</button></div>`);
 d.id='story';if(!s.img)d.style.background=s.bg||STORY_COLORS[0];$('#app').append(d);
 d.querySelector('.time i').animate([{width:'0'},{width:'100%'}],{duration:6000,fill:'forwards'});storyT=setTimeout(()=>viewStory(l,k+1),6000);
 d.onclick=e=>{if(e.target.closest('[data-x]'))return closeStory();if(e.target.closest('[data-del]'))return deleteStory(d,s);viewStory(l,e.clientX<innerWidth*.3?Math.max(0,k-1):k+1)};
 if(!s.me){s.seen=true;nat({c:'story_seen',id:s.id})}}

/* sending the app itself */
const shareApp=()=>{toast('Choose Bluetooth or Quick Share');nat({c:'share_app'})};
$('#r-apk').onclick=shareApp;
const plainSign=signScreen;signScreen=()=>{plainSign();const b=mk('button','big','Send Buzz to a friend');b.style.marginTop='4px';b.onclick=shareApp;$('#noacc').before(b)};
const plainBack=goBack;goBack=()=>{if($('#once')){closeOnce();return true}if($('#story')){closeStory();return true}return plainBack()};
const plainStart=startApp;startApp=async()=>{await plainStart();if(ME.ready)loadStories()};
const plainJoined=joined;joined=()=>{plainJoined();loadStories()};

/* a group where only admins send */
const lockNote=mk('p','mut glass','Only admins can send messages here');lockNote.style.cssText='position:absolute;left:12px;right:12px;bottom:calc(var(--nb,0px) + 14px);text-align:center;padding:14px;border-radius:24px';lockNote.hidden=true;$('.comp').before(lockNote);
function composer(){const c=CH[openId],off=!!(c&&c.group&&c.only&&!c.admin);$('.comp').style.display=off?'none':'';lockNote.hidden=!off}
/* friends see that a voice message is being recorded */
let recPing=0,recFor=null;
const plainRecStart=recStart,plainRecStop=recStop,saysRec=on=>nat({c:'typing',chat:recFor,on,rec:true});
recStart=async(...a)=>{await plainRecStart(...a);if(rec.on&&!recPing&&!CH[openId]?.guide){recFor=openId;saysRec(true);recPing=setInterval(()=>rec.on?saysRec(true):stopPing(),1500)}};
const stopPing=()=>{if(!recPing)return;clearInterval(recPing);recPing=0;saysRec(false)};
recStop=(...a)=>{stopPing();return plainRecStop(...a)};

/* the admin account: who is here, news for everyone, and giving a lost account back */
const newsSheet=text=>{const s=sheet('News',`<p dir="auto" style="margin-bottom:14px;white-space:pre-wrap">${esc(text)}</p><button class="big a" id="nok">OK</button>`);s.querySelector('#nok').onclick=closeSheet};
EV.news=e=>newsSheet(e.text);
const adminRow=mk('button','row','<span class="m"><b class="vf">Admin</b></span>');adminRow.id='r-admin';adminRow.hidden=true;$('#r-rec').after(adminRow);
const adminWhy=e=>e==='not_found'?'No account with that username':e==='not_admin'?'The server does not know you as admin yet':why(e);
adminRow.onclick=async()=>{const s=sheet('Admin',`<p class="mut" id="adm-count">Counting accounts...</p><div id="adm-list" style="max-height:22vh;overflow:auto"></div>
 <div class="lab" style="margin-top:14px">News for everyone</div><div class="field"><input id="adm-news" maxlength="500" dir="auto" placeholder="Write it here" aria-label="News"></div><button class="big a" id="adm-send" style="margin-top:8px">Send to everyone</button><button class="big q" id="adm-store" style="margin-top:14px">Storage</button>
 <div class="lab" style="margin-top:14px">Give a lost account back</div><p class="sm mut">Your friend makes a new account on their phone first. Check in person that it is really them.</p><div class="field"><input id="adm-lost" autocapitalize="none" placeholder="Lost username" aria-label="Lost username"></div><div class="field" style="margin-top:8px"><input id="adm-fresh" autocapitalize="none" placeholder="Their new username" aria-label="New username"></div><button class="big risk" id="adm-move" style="margin-top:8px">Move the account</button>`);
 const ask=(what,o)=>nat({c:'admin',do:what,...o}),q=k=>s.querySelector(k);q('#adm-store').onclick=()=>storageSheet();
 q('#adm-send').onclick=async()=>{const text=q('#adm-news').value.trim();if(!text)return;const r=await ask('news',{text});if(r.ok)q('#adm-news').value='';toast(r.ok?'Sent to everyone':adminWhy(r.error))};
 let sure=false;q('#adm-move').onclick=async()=>{const lost=tidy(q('#adm-lost').value),fresh=tidy(q('#adm-fresh').value);if(!lost||!fresh)return toast('Type both usernames');if(!sure){sure=true;q('#adm-move').textContent=`Tap again: give @${lost} to @${fresh}`;return}sure=false;q('#adm-move').textContent='Move the account';const r=await ask('move',{lost,fresh});toast(r.ok?'Done. Their phone signs in by itself.':adminWhy(r.error))};
 const r=await ask('list');if(!r.ok){q('#adm-count').textContent=adminWhy(r.error);return}q('#adm-count').textContent=plural(r.count,'account');
 q('#adm-list').innerHTML=r.users.map(u=>`<div class="pick">${avatar({name:u.name,color:'#5b3df5',on:u.on})}<span class="m"><b>${esc(u.name)}</b><div class="sm mut">@${esc(u.username)}</div></span></div>`).join('')};
const plainSettings=settings;settings=async()=>{await plainSettings();adminRow.hidden=!!!(await nat({c:'admin',do:'am'})).yes};

/* ---- moving wallpaper: off means nothing on the wall moves ---- */
const stillWall=()=>$$('#wall svg').forEach(v=>{try{$('#app').classList.contains('still')?v.pauseAnimations():v.unpauseAnimations()}catch(e){}});
new MutationObserver(stillWall).observe($('#app'),{attributes:true,attributeFilter:['class']});

/* ---- Buzz's own camera ---- */
async function camera({chat,story}){if($('#cam'))return;
 const d=mk('div','',`<video class="live" autoplay playsinline muted></video><div class="top"><button class="rbc" data-k="x" aria-label="Close">${ic('x')}</button><button class="rbc" data-k="flip" aria-label="Switch camera">\u21BB</button></div><div class="bot"><div class="modes"${story?' hidden':''}><button data-m="photo" aria-pressed="true">Photo</button><button data-m="video" aria-pressed="false">Video</button></div><button class="shut" aria-label="Take"></button></div>`);
 d.id='cam';$('#app').append(d);const v=d.querySelector('video'),shut=d.querySelector('.shut');let st=null,facing='environment',mode='photo',rec=null,opening=0;
 const stop=()=>{st?.getTracks().forEach(t=>t.stop());st=null};
 const open=async()=>{const n=++opening;stop();v.classList.toggle('front',facing==='user');const film=mode==='video';try{const s=await navigator.mediaDevices.getUserMedia({video:{facingMode:facing,width:{ideal:film?1920:4096},height:{ideal:film?1080:2160},frameRate:{ideal:30}},audio:film});if(n!==opening||!d.isConnected)return s.getTracks().forEach(t=>t.stop());st=s;v.srcObject=s}catch(e){toast('Allow the camera first');close()}};
 const close=()=>{opening++;if(rec){rec.onstop=null;rec.stop();rec=null}stop();d.remove()};d.close=close;
 const review=(blob,video)=>{stop();const url=URL.createObjectURL(blob),r=mk('div','shot',(video?`<video src="${url}" controls autoplay playsinline loop></video>`:`<img src="${url}" alt="Your photo">`)+`<div class="bot"><button class="big q" data-a="again">Again</button><button class="big a" data-a="send">${story?'Use it':'Send'}</button></div>`);d.append(r);
  r.querySelector('[data-a=again]').onclick=()=>{URL.revokeObjectURL(url);r.remove();open()};
  r.querySelector('[data-a=send]').onclick=async e=>{const b=e.currentTarget;b.disabled=true;b.textContent='Sending...';const ok=await keepShot(blob,video,chat,story);URL.revokeObjectURL(url);if(ok)close();else{b.disabled=false;b.textContent='Send'}}};
 shut.onclick=()=>{if(!st)return;
  if(mode==='photo'){const c=document.createElement('canvas');c.width=v.videoWidth;c.height=v.videoHeight;if(!c.width)return;c.getContext('2d').drawImage(v,0,0);an(v,[{opacity:.2},{opacity:1}],{duration:200});c.toBlob(b=>b&&review(b,false),'image/jpeg',.95);return}
  if(rec)return rec.stop();
  const type=['video/mp4;codecs=avc1','video/webm;codecs=vp8,opus','video/webm'].find(t=>MediaRecorder.isTypeSupported(t)),parts=[],r=rec=new MediaRecorder(st,{mimeType:type,videoBitsPerSecond:6e6});
  r.ondataavailable=e=>parts.push(e.data);r.onstop=()=>{rec=null;shut.classList.remove('rec');review(new Blob(parts,{type:type.split(';')[0]}),true)};r.start(1000);shut.classList.add('rec');setTimeout(()=>{if(rec===r)r.stop()},60000)};
 d.querySelector('[data-k=x]').onclick=close;d.querySelector('[data-k=flip]').onclick=()=>{if(rec)return;facing=facing==='user'?'environment':'user';open()};
 d.querySelectorAll('[data-m]').forEach(b=>b.onclick=()=>{if(rec||mode===b.dataset.m)return;mode=b.dataset.m;d.querySelectorAll('[data-m]').forEach(x=>x.setAttribute('aria-pressed',x===b));open()});
 open()}
async function keepShot(blob,video,chat,story){const token=id()+id(),STEP=384*1024,mime=blob.type||(video?'video/mp4':'image/jpeg');
 for(let i=0;i*STEP<blob.size;i++){const data=await new Promise(done=>{const f=new FileReader();f.onload=()=>done(f.result.split(',')[1]);f.readAsDataURL(blob.slice(i*STEP,(i+1)*STEP))});await nat({c:'shot_part',token,i,data})}
 const name=`${video?'Video':'Photo'} ${Date.now()}.${video?mime.includes('webm')?'webm':'mp4':'jpg'}`,r=await nat({c:'shot_done',token,name,mime});
 if(!r.ok){toast('That could not be used');return false}
 if(story){story(`/media/${token}?type=image/jpeg`);return true}
 const s=await nat({c:'media',chat,id:id()+id(),token});if(!s.ok){toast(why(s.error));return false}return true}
cameraSheet=()=>{nearSend=null;camera({chat:openId})};
const camBack=goBack;goBack=()=>{const c=$('#cam');if(c){c.close();return true}return camBack()};

/* ---- stories: on top and round each friend's picture, with likes and replies ---- */
paintStories=()=>{const g=storyGroups(),mine=g.get('me'),me=avatar({...ME,on:false});g.delete('me');
 const fresh=l=>l.some(s=>!s.seen),last=l=>l[l.length-1].at,others=[...g].filter(([k])=>CH[k]).sort((a,b)=>fresh(b[1])-fresh(a[1])||last(b[1])-last(a[1]));
 strip.innerHTML=(mine?`<div class="own"><button data-s="me"><span class="r">${me}</span><span class="ell">Your story</span></button><button class="plus" data-add-story aria-label="Add to your story">+</button></div>`:`<button data-add-story><span class="r add">${me}</span><span class="ell">Add story</span></button>`)+
  others.map(([k,l])=>`<button data-s="${esc(k)}"><span class="r${fresh(l)?'':' seen'}"><span class="av" style="--c:${esc(CH[k].color)}">${face(CH[k])}</span></span><span class="ell">${esc(CH[k].name)}</span></button>`).join('');
 renderChats();if(here==='chat'&&CH[openId])$('#ch-av').className='av'+ringFor(CH[openId])};
strip.onclick=e=>{if(e.target.closest('[data-add-story]'))return storySheet();const b=e.target.closest('[data-s]');if(b)openStories(b.dataset.s)};
viewStory=(l,k)=>{clearTimeout(storyT);$('#story')?.remove();const s=l[k];if(!s)return closeStory();const lasts=s.snd||s.song?(s.part?.[1]||15)*1000:6000;
 const left=Math.max(1,Math.ceil((s.at+864e5-Date.now())/36e5)),likes=s.likes||[];
 const d=mk('div','',(s.img?`<img src="/media/${s.id}?type=image/jpeg" alt="Story">`:`<p dir="auto">${esc(s.text)}</p>`)+
  `<div class="time">${l.map((x,i)=>`<span><i style="width:${i<k?100:0}%"></i></span>`).join('')}</div><div class="head"><b>${s.me?'Your story':esc(s.name||'')} <span class="sm">${esc(when(s.at))}, ${left}h left</span></b>${s.me?'<button class="pill q" data-del>Delete</button>':''}<button class="ic" data-x aria-label="Close">${ic('x')}</button></div>`+
  (s.me?`<div class="foot mine">${likes.length?`\u2764\uFE0F ${likes.length}: ${esc(likes.join(', '))}`:'No likes yet'}</div>`
   :`<div class="foot"><div class="quick">${['\u2764\uFE0F','\u{1F602}','\u{1F62E}','\u{1F622}','\u{1F525}','\u{1F44F}'].map(e=>`<button data-e="${e}">${e}</button>`).join('')}</div><form><input maxlength="500" dir="auto" placeholder="Reply..." aria-label="Reply to this story" enterkeyhint="send"><button type="button" data-like aria-label="Like" aria-pressed="${!!s.liked}">${s.liked?'\u2764\uFE0F':'\u2661'}</button><button type="submit" aria-label="Send">${ic('send')}</button></form></div>`));
 d.id='story';if(!s.img)d.style.background=s.bg||STORY_COLORS[0];$('#app').append(d);
 const run=d.querySelectorAll('.time i')[k].animate([{width:'0'},{width:'100%'}],{duration:lasts,fill:'forwards'}); /* music needs longer than a look */
 let t0=Date.now(),rest=lasts,held=0,typing=false;const next=()=>viewStory(l,k+1);storyT=setTimeout(next,rest);
 const pause=()=>{if(run.playState!=='running')return;run.pause();clearTimeout(storyT);rest-=Date.now()-t0},go=()=>{if(typing||run.playState!=='paused'||!d.isConnected)return;run.play();t0=Date.now();clearTimeout(storyT);storyT=setTimeout(next,Math.max(300,rest))};
 const reply=t=>{const m=M('text',{me:1,txt:t,st:0,q:{who:'Story',txt:(s.text||'Photo').slice(0,80)}});add(s.chat,m);post(s.chat,m);toast(`Sent to ${s.name}`)};
 d.onpointerdown=e=>{if(e.target.closest('button,input,.foot'))return;held=Date.now();pause()};d.onpointercancel=go;
 d.onpointerup=()=>{if(held)go()};
 d.onclick=e=>{const long=held&&Date.now()-held>350;held=0;if(e.target.closest('[data-x]'))return closeStory();if(e.target.closest('[data-del]'))return deleteStory(d,s);if(e.target.closest('.foot')||long)return;viewStory(l,e.clientX<innerWidth*.3?Math.max(0,k-1):k+1)};
 if(!s.me){const f=d.querySelector('form'),input=f.querySelector('input'),like=f.querySelector('[data-like]');
  input.onfocus=()=>{typing=true;pause()};input.onblur=()=>{typing=false;go()};
  f.onsubmit=e=>{e.preventDefault();const t=input.value.trim();if(!t)return;input.value='';reply(t);input.blur()};
  like.onclick=()=>{s.liked=!s.liked;like.textContent=s.liked?'\u2764\uFE0F':'\u2661';like.setAttribute('aria-pressed',s.liked);an(like,[{scale:.5},{scale:1.4},{scale:1}],{duration:380});nat({c:'story_like',id:s.id,on:s.liked})};
  d.querySelectorAll('[data-e]').forEach(b=>b.onclick=()=>{an(b,[{scale:1},{scale:1.8},{scale:1}],{duration:360});reply(b.dataset.e)});
  s.seen=true;nat({c:'story_seen',id:s.id})}};
