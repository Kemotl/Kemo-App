/* ---------------- the real app: everything above, connected to the Android engine ---------------- */
let nid=0;const asked=new Map();
const nat=m=>new Promise(done=>{const n=++nid;asked.set(n,done);buzz.postMessage(JSON.stringify({...m,n}))});
const WHY={offline:'You are offline.',connecting:'Still connecting. Try again in a moment.',username_taken:'That username is taken.',too_many_accounts:'Too many accounts were made on this network today. Try again tomorrow.',too_many_requests:'You have many unanswered requests. Wait for some replies first.',already_friends:'You are already friends.',not_found:'No one uses that username.',google_required:'Sign-up needs a Google account.',server_error:'The server had a problem. Try again.'};
const why=e=>WHY[e]||e||'Something went wrong. Try again.';
let cloudOn=false,hasOnline=true,offlineSignup=false,devs=[];
function setInsets(t,b){document.documentElement.style.setProperty('--ti',t+'px');document.documentElement.style.setProperty('--nb',b+'px')}

/* messages from the engine -> the shape the chat screen draws */
const when=at=>{const d=new Date(at),n=new Date();return d.toDateString()===n.toDateString()?d.toLocaleTimeString('en-US',{hour:'numeric',minute:'2-digit'}).replace(/ [AP]M/,''):n-d<6*864e5?d.toLocaleDateString('en-US',{weekday:'short'}):d.toLocaleDateString('en-US',{month:'short',day:'numeric'})};
function msgOf(m){const o={id:m.id,k:m.k,me:m.me?1:0,at:m.at,t:when(m.at),st:Math.max(0,m.st),bad:m.st<0,r:m.r,rn:m.r?1:0,q:m.q};if(m.k==='text'||m.k==='note')o.txt=m.text;else{const done=m.got>=m.size;Object.assign(o,{name:m.name,size:m.size,dur:m.dur,lv:m.lv,vid:/^video\//.test(m.mime),p:done?null:m.got/m.size});const u=`/media/${m.id}?type=${encodeURIComponent(m.mime.split(';')[0])}`;if(m.k==='voice'||m.k==='photo')o.url=done||m.me?u:m.thumb?`/media/${m.id}?thumb=1&type=image/jpeg`:null;if(o.vid&&!done&&!m.me)o.url=null}return o}
const contactOf=c=>({id:c.id,user:c.user,name:c.name,color:c.color,on:c.on,near:c.near,unread:c.unread||0,safety:c.safety});
function putContact(c){const old=CH[c.id];CH[c.id]={msgs:[],...old,...contactOf(c)};if(c.msgs)CH[c.id].msgs=c.msgs.map(msgOf)}
function upsert(i,m){const c=CH[i];if(!c)return;const o=msgOf(m),k=c.msgs.findIndex(x=>x.id===m.id);if(k<0)return add(i,o,o.me&&!$('#tray').hidden?at($('#tray')):null);c.msgs[k]=o;const n=here==='chat'&&openId===i&&nodeOf(m.id);if(n)n.replaceWith(bubble(o));renderChats()}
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
 typing(e){typing(e.chat,e.on)},
 unread(e){if(CH[e.chat]){CH[e.chat].unread=e.n;renderChats()}},
 presence(e){const c=CH[e.chat];if(!c||(c.on===e.on&&c.near===e.near))return;c.on=e.on;c.near=e.near;if(openId===e.chat)sub();renderChats()},
 friend(e){const c=e.contact;putContact(c);delete sent[c.user];const k=inbox.findIndex(r=>r.user===c.user);if(k>=0)inbox.splice(k,1);renderChats();renderDevs();if(e.new)toast(`You and ${c.name} are friends`)},
 unfriend(e){delete CH[e.chat];if(openId===e.chat&&here==='chat')go('chats');renderChats();renderDevs()},
 request(e){if(!inbox.some(r=>r.pub===e.user.pub))inbox.push(e.user);renderChats();if(!e.quiet)toast(`${e.user.name} wants to be friends`)},
 peers(e){devs=e.list;renderDevs()},
 picked(e){if(nearSend)return sendNearPicked(e.list);picked=e.list.map(p=>({f:p,token:p.token,url:null,vid:/^video\//.test(p.mime)}));tray();micIcon();$$('#tray .th').forEach((x,i)=>an(x,[{translate:'0 -190px',rotate:(i%2?26:-22)+'deg',opacity:0},{opacity:1,offset:.3},{translate:'0 0',rotate:'0deg',opacity:1}],{duration:820,delay:i*80,fill:'backwards'}))},
 signal(e){rtc.signal(e.chat,e.s)},
 update_progress(e){const b=$('#ub');if(b)b.style.width=e.p+'%'},
 async intent(){const r=await nat({c:'intent'});if(r.go)EV.goto(r.go)},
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
AC[2].onclick=()=>{const m=rx.m,i=openId;closeRx();dropMsg(i,m.id);if(!CH[i].guide)nat({c:'remove',id:m.id})};
const copyText=AC[1].onclick;
function menuFor(m){const f=(m.k==='photo'||m.k==='file')&&m.url!==undefined||m.k==='file';AC[1].innerHTML=ic(f?'down':'copy')+(f?'Save':'Copy');AC[1].onclick=f?async()=>{closeRx();const r=await nat({c:'file_save',id:m.id});toast(r.ok?'Saved to Downloads/Buzz':why(r.error))}:copyText}
msgs.addEventListener('click',async e=>{if(sup||rx)return;const n=e.target.closest('img.pic,.fl');if(!n)return;const r=await nat({c:'file_open',id:n.closest('.bub').dataset.id});if(!r.ok)toast(why(r.error))});
let older=false;msgs.addEventListener('scroll',async()=>{const c=CH[openId];if(older||msgs.scrollTop>60||!c||c.guide||c.end||!c.msgs.length)return;older=true;const r=await nat({c:'older',chat:openId,before:c.msgs[0].at}),l=(r.msgs||[]).map(msgOf);if(!l.length)c.end=true;else{const h=msgs.scrollHeight;c.msgs.unshift(...l);msgs.prepend(...l.map(bubble));msgs.scrollTop+=msgs.scrollHeight-h}older=false});
let typed=0;inp.oninput=()=>{micIcon();if(CH[openId]?.guide)return;if(Date.now()-typed>1500){typed=Date.now();nat({c:'typing',chat:openId,on:true})}};
$('#chat .chead .m').onclick=()=>{const c=CH[openId];if(!c||c.guide)return;const s=sheet(c.name,`<p class="mut">@${esc(c.user)}</p><div class="lab" style="margin-top:14px">Safety number</div><p class="sm mut">Compare this with ${esc(c.name)}'s phone. If both match, nobody can read your chat.</p><div class="safe">${esc(c.safety||'')}</div><button class="big q" id="uf">Remove friend</button><button class="big risk" id="bl" style="margin-top:8px">Block</button>`);
 const act=(b,k,t)=>{let sure=false;b.onclick=()=>{if(!sure){sure=true;b.textContent=t;return}nat({c:k,chat:c.id});closeSheet()}};act(s.querySelector('#uf'),'unfriend','Tap again to remove');act(s.querySelector('#bl'),'block','Tap again to block')};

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
const attB=[...$('#att').querySelectorAll('button')];attB.forEach((b,i)=>b.onclick=()=>{pop(b,6);attach(false);if(i===3)return go('nearby');nearSend=null;nat({c:'pick',kind:['photo','camera','file'][i]})});$('#camb').onclick=()=>{nearSend=null;nat({c:'pick',kind:'camera'})};
async function sendPicked(){const i=openId,l=picked;for(const p of l){const r=await nat({c:'media',chat:i,id:id()+id(),token:p.token});if(!r.ok)toast(why(r.error))}picked=[];tray();micIcon();if(inp.value.trim())send()}

/* ---- nearby ---- */
const dev=()=>devs.find(d=>d.pub===target);
renderDevs=()=>{if(!dev())target=devs[0]?.pub||null;$$('button.dev').forEach(e=>e.remove());$('.radar .none').hidden=!!devs.length;const spot=[[76,27],[19,36],[72,80],[24,82],[50,10],[88,55]];devs.slice(0,6).forEach((d,i)=>{const b=mk('button','dev'+(d.pub===target?' sel':''),`<span class="av" style="--c:${esc(d.color)}">${esc((d.name||'?')[0].toUpperCase())}</span>${esc(d.name)}`);b.style.cssText=`left:${spot[i][0]}%;top:${spot[i][1]}%`;b.onclick=()=>{target=d.pub;renderDevs()};$('.radar').append(b)});$('#you').innerHTML=`<span class="av" style="--c:${esc(ME.color)}">${esc((ME.name||'?')[0].toUpperCase())}</span>You`;nearLine();netLine()};
function nearLine(){const d=dev();$('#nb').parentElement.style.visibility='hidden';$('#np').textContent='';$('#nt').textContent=d?(d.chat?`Send to ${d.name}`:d.name):'Nobody is nearby yet';$('#ns').textContent=d?(d.chat?'Pick photos or files of any size.':sent[d.user]?'Friend request sent. Waiting for an answer.':'Add them as a friend to chat without internet.'):'Join the same Wi-Fi or hotspot and open Buzz on both phones.';const b=$('[data-n=chat]');b.lastChild.textContent=d&&!d.chat?'Add':'Chat'}
$$('[data-n]').forEach(b=>b.onclick=async()=>{const d=dev(),k=b.dataset.n;if(!d)return toast('Nobody is nearby yet');if(!d.chat){if(k!=='chat')return toast(`Add ${d.name} as a friend first`);const r=await nat({c:'request',pub:d.pub});if(r.ok)sent[d.user]=1;toast(r.ok?`Request sent to ${d.name}`:why(r.error));return nearLine()}if(k==='chat')return openChat(d.chat);if(k==='call')return startCall(CH[d.chat],false,$('button.dev.sel .av'));nearSend=d.chat;nat({c:'pick',kind:k})});
async function sendNearPicked(l){const i=nearSend;nearSend=null;openChat(i);await wait(500);for(const p of l){const r=await nat({c:'media',chat:i,id:id()+id(),token:p.token});if(!r.ok)toast(why(r.error))}}

/* ---- friends and sign-up ---- */
Object.assign(api,{
 async find(u){const r=await nat({c:'find',username:u});if(!r.ok)return'offline';return r.user?{...r.user,user:r.user.username}:null},
 async free(u){if(offlineSignup)return true;const r=await nat({c:'check',username:u});return r.ok?r.free:'offline'},
 async accept(r){return(await nat({c:'accept',pub:r.pub})).ok},
 decline(r){nat({c:'decline',pub:r.pub})},
 async request(f,b){const r=await nat({c:'request',username:f.user});if(!r.ok){delete sent[f.user];b.disabled=false;b.textContent='Send request';b.classList.remove('q');toast(why(r.error))}}
});
$('#sg').onclick=()=>{offlineSignup=false;go('user');syncUser()};$('#skip').onclick=()=>{offlineSignup=true;go('user');syncUser()};
$('#uc').onclick=async()=>{if(!uok)return;const b=$('#uc');b.disabled=true;b.textContent='Creating...';const r=await nat({c:'signup',username:$('#un').value,name:$('#dn').value.trim(),color:col,online:!offlineSignup});b.textContent='Create account';if(!r.ok){b.disabled=false;const h=$('#uh');h.className='hint2 bad';h.textContent=why(r.error);return}ME={...r.me,ready:true};hasOnline=!offlineSignup;joined();netLine()};
const plainEnd=endTour;endTour=()=>{plainEnd();if(!localStorage.getItem('asked')){localStorage.setItem('asked','1');askNotify()}};
function askNotify(){const s=sheet('Never miss a message',`<p class="mut" style="margin-bottom:14px">Allow notifications, and let Buzz run in the background so messages arrive when it is closed. It uses a little battery.</p><button class="big a" id="an">Allow</button><button class="big q" id="al" style="margin-top:8px">Not now</button>`);s.querySelector('#an').onclick=async()=>{await nat({c:'notify'});await nat({c:'battery'});closeSheet()};s.querySelector('#al').onclick=closeSheet}

/* ---- calls: sound and picture go directly between the phones ---- */
const rtc={pc:null,st:null,cid:null,peer:null,early:[],auto:null,
 send(chat,s){nat({c:'signal',chat,s})},
 async media(v){try{this.st=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true},video:v?{facingMode:'user',width:{ideal:1280}}:false})}catch(e){toast(v?'Allow the camera and microphone to call':'Allow the microphone to call');return false}this.preview();return true},
 preview(){const v=this.st?.getVideoTracks()[0],m=$('#mine');m.hidden=!v;m.previousElementSibling.hidden=!!v;m.srcObject=v?this.st:null;$('.self').hidden=!v},
 async call(c,vid){this.peer=c.id;this.cid=id();const mine=this.cid;if(!await this.media(vid))return finish('Call cancelled');if(call.c!==c)return this.end();nat({c:'call_audio',on:true,speaker:vid});$('#call [data-c=spk]').setAttribute('aria-pressed',vid);const beat=()=>{if(this.cid===mine&&!this.pc){this.send(c.id,{k:'ring',id:mine,video:vid});setTimeout(beat,2500)}};beat();clearTimeout(call.w);call.w=setTimeout(()=>{if(this.cid===mine&&!call.t0){this.send(c.id,{k:'hang',why:'Missed call'});finish('No answer')}},45000)},
 make(){const pc=this.pc=new RTCPeerConnection({iceServers:[{urls:'stun:stun.cloudflare.com:3478'},{urls:'stun:stun.l.google.com:19302'}]}),to=this.peer,cid=this.cid;this.st.getTracks().forEach(t=>pc.addTrack(t,this.st));if(!this.st.getVideoTracks().length)pc.addTransceiver('video',{direction:'recvonly'});
  pc.onicecandidate=e=>{if(e.candidate)this.send(to,{k:'ice',id:cid,c:e.candidate.toJSON()})};pc.ontrack=e=>{const v=$('#their');v.srcObject=e.streams[0]||new MediaStream([e.track]);if(e.track.kind==='video'){e.track.onunmute=()=>v.hidden=false;e.track.onmute=()=>v.hidden=true}};
  pc.onconnectionstatechange=()=>{if(pc!==this.pc)return;if(pc.connectionState==='connected')connected();if(pc.connectionState==='failed'){this.send(to,{k:'hang',why:'Connection lost'});finish('Could not connect the call')}};return pc},
 async offer(){const pc=this.pc;await pc.setLocalDescription(await pc.createOffer());this.send(this.peer,{k:'offer',id:this.cid,sdp:pc.localDescription.sdp})},
 async accept(){nat({c:'quiet'});$('#call-s').textContent='Connecting...';if(!await this.media(call.vid)){this.send(this.peer,{k:'hang',why:'Call declined'});return finish('Call cancelled')}cs.dataset.st='calling';$$('.ans button span').forEach(b=>b.getAnimations().forEach(z=>z.cancel()));nat({c:'call_audio',on:true,speaker:call.vid});$('#call [data-c=spk]').setAttribute('aria-pressed',!!call.vid);$('#call [data-c=vid]').setAttribute('aria-pressed',!!call.vid);this.make();this.send(this.peer,{k:'accept',id:this.cid})},
 async signal(chat,s){const c=CH[chat];if(!c)return;if(s.k==='ring'){if(this.cid===s.id)return;if(call.c)return this.send(chat,{k:'busy',id:s.id});this.cid=s.id;this.peer=chat;ring(c);call.vid=!!s.video;$('#call-s').textContent=s.video?'Incoming video call':'Incoming call';if(this.auto===chat){this.auto=null;this.accept()}return}
  if(this.peer!==chat||!call.c)return;if(s.k==='hang')return finish(s.why||'Call ended');if(s.k==='busy')return finish('Busy on another call');if(s.id!==this.cid)return;
  try{if(s.k==='accept'&&!this.pc){$('#call-s').textContent='Connecting...';this.make();await this.offer()}
   if(s.k==='offer'){await this.pc.setRemoteDescription({type:'offer',sdp:s.sdp});await this.pc.setLocalDescription(await this.pc.createAnswer());this.send(chat,{k:'answer',id:this.cid,sdp:this.pc.localDescription.sdp});this.drain()}
   if(s.k==='answer'){await this.pc.setRemoteDescription({type:'answer',sdp:s.sdp});this.drain()}
   if(s.k==='ice'){if(this.pc?.remoteDescription)await this.pc.addIceCandidate(s.c);else this.early.push(s.c)}}catch(e){console.error('call setup failed: '+e);this.send(chat,{k:'hang',why:'Connection lost'});finish('Could not connect the call')}},
 async drain(){for(const c of this.early.splice(0))await this.pc.addIceCandidate(c)},
 end(){nat({c:'quiet'});nat({c:'call_audio',on:false});this.pc?.close();this.st?.getTracks().forEach(t=>t.stop());this.pc=this.st=this.cid=this.peer=null;this.early=[];$('#their').hidden=true;$('#their').srcObject=$('#mine').srcObject=null;$('.self').hidden=true},
 async video(on){const s=this.pc?.getSenders().find(x=>x.track?.kind==='video')||this.pc?.getTransceivers().find(t=>t.receiver.track.kind==='video')?.sender;if(on){try{const v=(await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:1280}}})).getVideoTracks()[0];this.st.addTrack(v);if(s){const t=this.pc.getTransceivers().find(x=>x.sender===s);t.direction='sendrecv';await s.replaceTrack(v);if(this.pc.signalingState==='stable')await this.offer()}}catch(e){toast('Allow the camera to turn video on');return false}}else{for(const t of this.st.getVideoTracks()){t.stop();this.st.removeTrack(t)}if(s)await s.replaceTrack(null)}this.preview();return true}};
$('#acc').onclick=()=>rtc.accept();
$$('#call .ctl [data-c]').forEach(b=>b.onclick=async()=>{const o=b.getAttribute('aria-pressed')!=='true',k=b.dataset.c;if(k==='vid'&&rtc.st&&!await rtc.video(o))return;b.setAttribute('aria-pressed',o);an(b,[{scale:.7,rotate:'-14deg'},{scale:1,rotate:'0deg'}],{duration:480});if(k==='mute')rtc.st?.getAudioTracks().forEach(t=>t.enabled=!o);if(k==='spk')nat({c:'call_audio',on:true,speaker:o})});
const saveCalls=()=>nat({c:'calls',list:calls=calls.slice(0,50)});

/* ---- settings and updates ---- */
async function settings(){const r=await nat({c:'settings'});$('#s-notify').textContent=r.notify?'On':'Off. Tap to allow.';$('#s-battery').textContent=r.battery?'Allowed. Messages arrive when Buzz is closed.':'Tap to allow, or messages may arrive late.';$('#s-update').textContent='Version '+r.version}
$('#r-notify').onclick=async()=>{const r=await nat({c:'notify'});nat({c:'notify_settings'});if(r.ok)settings()};$('#r-battery').onclick=()=>nat({c:'battery'});
document.addEventListener('visibilitychange',()=>{if(!document.hidden)settings()});
async function updateCheck(loud){const r=await nat({c:'update_check'});if(!r.ok){if(loud)toast('Could not check. Are you online?');return}if(!r.found){if(loud)toast('You have the newest version');return}const s=sheet('New update',`<p class="mut" style="white-space:pre-line;margin-bottom:12px">${esc(r.notes||'Improvements and fixes.')}</p><p class="sm mut">${size(r.size)}. Your chats stay.</p><div class="bar" style="margin:10px 0 14px"><i id="ub" style="width:0"></i></div><button class="big a" id="ug">Update</button><button class="big q" id="ul" style="margin-top:8px">Later</button>`);s.querySelector('#ul').onclick=closeSheet;s.querySelector('#ug').onclick=async e=>{const b=e.currentTarget;b.disabled=true;b.textContent='Downloading...';const d=await nat({c:'update_get'});b.disabled=false;b.textContent='Update';if(!d.ok)toast('The download stopped. Try again.')}}
$('#r-update').onclick=()=>updateCheck(true);
$('#out').querySelector('b').textContent='Delete account';$('#out').onclick=()=>{const s=sheet('Delete your account',`<p class="mut" style="margin-bottom:12px">This removes your account, friends and all chats on this phone. It cannot be undone. Type <b>${esc(ME.user)}</b> to confirm.</p><div class="field"><input id="dl" autocapitalize="none" autocomplete="off" aria-label="Your username"></div><div class="hint2 bad" id="dh" role="status"></div><button class="big risk" id="dd">Delete everything</button>`);s.querySelector('#dd').onclick=async()=>{const r=await nat({c:'delete_account',username:s.querySelector('#dl').value.trim()});if(!r.ok){s.querySelector('#dh').textContent=why(r.error);return}localStorage.removeItem('asked');location.reload()}};
function goBack(){if(!$('#modal').hidden)closeSheet();else if(rx)closeRx();else if(!$('#att').hidden)attach(false);else if(rec.on)recStop(false);else if(!$('#tour').hidden)endTour();else if(here==='chat')go('chats');else if(here==='user')go('sign');else if(['nearby','calls','style','me'].includes(here))go('chats');else return false;return true}

async function startApp(){document.documentElement.classList.add('native');
 $('#sg').innerHTML='Create my account';$('#sign .or').remove();$('#sign .f').remove();$('#eh').remove();$('#skip').textContent='Use it nearby only, without internet';
 const b=await nat({c:'boot'});cloudOn=b.cloud;hasOnline=b.hasOnline;devs=b.peers||[];
 if(b.me){ME={...b.me,ready:true};b.contacts.forEach(putContact);inbox.push(...b.requests);b.sent.forEach(u=>sent[u]=1);calls=b.calls;showMe();renderChats();renderCalls();renderDevs();plainGo('chats');EV.intent();setTimeout(()=>updateCheck(false),4000)}else{renderDevs();plainGo('sign')}
 netLine();settings();easeOff()}

/* a phone that cannot draw smoothly gets the light animations by itself, once */
async function easeOff(){if(localStorage.getItem('eased')||S.motion==='low')return;await wait(3500);if(document.hidden)return;const t=[];await new Promise(d=>{const f=n=>{t.push(n);t.length<50?requestAnimationFrame(f):d()};requestAnimationFrame(f)});const g=t.slice(1).map((x,i)=>x-t[i]).sort((a,b)=>a-b)[24];localStorage.setItem('eased','1');if(g>30){set({motion:'low',move:false},null,true);toast('Lighter animations chosen for this phone. Change it in Me.')}}
