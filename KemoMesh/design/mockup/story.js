
/* ---------------- stories with music and moving backgrounds ----------------
   Three kinds of sound: a song (a 30 second piece, Spotify's own player, or a link that opens in Anghami), a piece of a file from this phone, or a voice. */
const LOOKS=[['aurora','Aurora'],['lava','Lava'],['ocean','Ocean'],['candy','Candy'],['night','Night'],['gold','Gold'],['mint','Mint'],['plain','Plain']];
const STORY_FONTS=FONTS.map(f=>f[0]);
const clipSecs=20;
/* cuts and shrinks any sound the phone can read to a short piece that fits inside a story */
async function shortClip(buf,from=0){const cx=new AudioContext(),b=await cx.decodeAudioData(buf),out=cx.createMediaStreamDestination(),src=cx.createBufferSource(),len=Math.min(clipSecs,b.duration-from);src.buffer=b;src.connect(out);
 const r=new MediaRecorder(out.stream,{mimeType:'audio/webm;codecs=opus',audioBitsPerSecond:32000}),parts=[];r.ondataavailable=e=>parts.push(e.data);const done=new Promise(d=>r.onstop=d);r.start();src.start(0,from,len);await new Promise(d=>src.onended=d);r.stop();await done;cx.close();return new Blob(parts,{type:'audio/webm'})}
/* the start of an mp3 is enough, and a whole song would not fit in a weak phone's memory */
async function soundPart(f){const b=await(await fetch(`/media/${f.token}?type=audio/mpeg`)).blob();return(/mpeg|mp3/.test(f.mime)&&b.size>1.6e6?b.slice(0,1.6e6):b).arrayBuffer()}
const asData=b=>new Promise(d=>{const r=new FileReader();r.onload=()=>d(r.result);r.readAsDataURL(b)});

function storyEditor(o={}){$('#sed')?.remove();const st={photo:o.photo||null,text:o.text||'',look:'aurora',font:0,color:'#ffffff',y:.5,snd:null,song:o.song||null,title:o.title||''};
 const d=mk('div','',`<div class="stage look-aurora"><img hidden alt=""><textarea maxlength="300" dir="auto" rows="1" placeholder="Write something" aria-label="Words on your story"></textarea></div>
 <div class="top"><button class="rbc" data-k="x" aria-label="Close">${ic('x')}</button><span class="chipm" hidden></span><button class="rbc" data-k="gal" aria-label="Choose a photo">${ic('image')}</button><button class="rbc" data-k="cam" aria-label="Take a photo">${ic('camera')}</button><button class="rbc" data-k="mus" aria-label="Add music">${ic('music')}</button></div>
 <div class="bot"><div class="chips" data-r="look">${LOOKS.map(l=>`<button data-l="${l[0]}" class="look-${l[0]}">${l[1]}</button>`).join('')}</div><div class="chips" data-r="font">${FONTS.map((f,i)=>`<button data-f="${i}" style="font-family:${f[0]}">${f[1]}</button>`).join('')}</div>
 <button class="big a" data-k="go">Share with friends</button></div>`);d.id='sed';$('#app').append(d);an(d,[{translate:'0 40px',opacity:0},{translate:'0 0',opacity:1}],{duration:420});
 const stage=d.querySelector('.stage'),img=stage.querySelector('img'),tx=stage.querySelector('textarea');tx.value=st.text;
 const fit=()=>{tx.style.height='auto';tx.style.height=tx.scrollHeight+'px';tx.style.fontSize=tx.value.length>120?'22px':tx.value.length>50?'28px':'36px'};
 const paint=()=>{stage.className='stage look-'+(st.photo?'plain':st.look);img.hidden=!st.photo;if(st.photo&&img.src!==st.photo)img.src=st.photo;tx.style.fontFamily=STORY_FONTS[st.font];tx.classList.toggle('over',!!st.photo);tx.placeholder=st.photo?'Add words, or leave it empty':'Write something';d.querySelector('[data-r=look]').hidden=!!st.photo;d.querySelectorAll('[data-l]').forEach(b=>b.setAttribute('aria-pressed',b.dataset.l===st.look));d.querySelectorAll('[data-f]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.f===st.font));const c=d.querySelector('.chipm');c.hidden=!st.snd&&!st.song;c.innerHTML=ic('music')+`<span class="ell">${esc(st.title)}</span>`;fit()};
 paint();requestAnimationFrame(fit);document.fonts.ready.then(fit);tx.oninput=()=>{st.text=tx.value;fit()};
 let trial=null;const quiet=()=>{trial?.pause();trial=null},close=()=>{quiet();songWait=null;nat({c:'song_player',on:false});d.remove()};d.close=close;
 d.addEventListener('click',async e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.l){st.look=b.dataset.l;return paint()}if(b.dataset.f){st.font=+b.dataset.f;return paint()}
  const k=b.dataset.k;if(k==='x')return close();
  if(k==='gal'){wantFace=f=>{st.photo=`/media/${f.token}?type=${encodeURIComponent(f.mime)}`;paint()};return nat({c:'pick',kind:'avatar'})}
  if(k==='cam')return camera({story:u=>{st.photo=u;paint()}});
  if(k==='mus')return musicSheet(st,()=>{quiet();paint();if(st.snd||isPiece(st.song)){trial=new Audio(st.snd||st.song);trial.play().catch(()=>{})}});
  if(k==='go'){if(!st.photo&&!st.text.trim())return toast('Write something or choose a photo');b.disabled=true;b.textContent='Sharing...';quiet();
   try{const pic=st.photo?await flatten(img,st,tx):null,r=await nat({c:'story_add',text:st.photo?'':st.text,color:STORY_COLORS[0],bg:st.look,img:pic?.split(',')[1],snd:st.snd?.split(',')[1],song:st.song||undefined,title:st.title||undefined});if(!r.ok)throw 0;close();toast('Your story is up for 24 hours')}catch(x){b.disabled=false;b.textContent='Share with friends';toast('That story could not be shared. Try another photo.')}}});
 return d}
/* the photo and its words become one picture, so every phone shows it the same */
async function flatten(img,st,tx){await img.decode();const W=1080,H=1920,c=document.createElement('canvas');c.width=W;c.height=H;const x=c.getContext('2d'),big=Math.max(W/img.naturalWidth,H/img.naturalHeight),fitK=Math.min(W/img.naturalWidth,H/img.naturalHeight);x.filter='blur(40px) brightness(.6)';x.drawImage(img,(W-img.naturalWidth*big)/2,(H-img.naturalHeight*big)/2,img.naturalWidth*big,img.naturalHeight*big);x.filter='none';x.drawImage(img,(W-img.naturalWidth*fitK)/2,(H-img.naturalHeight*fitK)/2,img.naturalWidth*fitK,img.naturalHeight*fitK);
 const words=st.text.trim();if(words){const size=words.length>120?54:words.length>50?70:92;x.font=`700 ${size}px ${STORY_FONTS[st.font]},Cairo,sans-serif`;x.textAlign='center';x.textBaseline='middle';const lines=[];for(const p of words.split('\n')){let l='';for(const w of p.split(' ')){if(l&&x.measureText(l+' '+w).width>W-140){lines.push(l);l=w}else l=l?l+' '+w:w}lines.push(l)}
  const h=size*1.3,y0=H*.78-(lines.length-1)*h/2;x.lineWidth=size*.16;x.lineJoin='round';x.strokeStyle='rgba(0,0,0,.65)';x.fillStyle='#fff';lines.forEach((l,i)=>{x.strokeText(l,W/2,y0+i*h);x.fillText(l,W/2,y0+i*h)})}
 const most=st.snd?135000:195000;for(const[w,q]of[[1080,.82],[1080,.7],[1080,.58],[810,.66],[810,.52],[640,.5],[540,.4]]){const o=document.createElement('canvas');o.width=w;o.height=Math.round(w*H/W);o.getContext('2d').drawImage(c,0,0,o.width,o.height);const d=o.toDataURL('image/jpeg',q);if(d.length*.75<most)return d}throw new Error('the photo stays too large')}

/* picking a song: a list with covers to hear and choose from, or the user's own Spotify or Anghami, where Share brings the song back here */
const isPiece=u=>/^https:\/\/audio-ssl\.itunes\.apple\.com\//.test(u||'');let songWait=null;
function musicSheet(st,done){const s=sheet('Add a song',`<div class="lab">Pick in your own app</div><div class="apps2"><button class="big q" data-app="spotify">Spotify</button><button class="big q" data-app="anghami">Anghami</button></div>
 <div class="lab" style="margin-top:14px">Or pick here</div><div class="field"><input id="mus" type="search" enterkeyhint="search" autocomplete="off" placeholder="Song or singer" aria-label="Look for a song"></div><div class="songs" id="mul" role="list"></div>
 <details class="more2"><summary>More ways</summary><div class="field"><input id="mu1" inputmode="url" placeholder="Paste a Spotify or Anghami link" aria-label="Song link"></div><div class="hint2 bad" id="muh" role="status"></div><button class="big q" id="mu2">Add from link</button><button class="big q" id="mu3">${ic('music')} A sound from this phone</button><button class="big q" id="mu4">${ic('mic')} Record my voice</button><p class="sm mut">The first ${clipSecs} seconds are used. Share only sounds you may share.</p></details>${st.snd||st.song?'<button class="big risk" id="mu5" style="margin-top:8px">Remove the music</button>':''}`),q=k=>s.querySelector(k),list=q('#mul');
 let ear=null,src=null,turn=0,timer=0,songs=[];const hushEar=()=>{ear?.pause();ear=null;list.querySelectorAll('.on').forEach(b=>{b.classList.remove('on');b.innerHTML=ic('play');b.setAttribute('aria-label','Listen')})},put=o=>{hushEar();clearTimeout(timer);songWait=null;Object.assign(st,{snd:null,song:null,title:''},o);closeSheet();done()};
 const gone=new MutationObserver(()=>{if(!list.isConnected||$('#modal').hidden){hushEar();clearTimeout(timer);gone.disconnect()}});gone.observe($('#modal'),{attributes:true,childList:true,subtree:true});
 const look=async()=>{const n=++turn,text=q('#mus').value.trim();hushEar();list.innerHTML='<p class="sm mut">Looking for songs...</p>';await nat({c:'song_player',on:true});const r=await nat({c:'song_search',text});if(n!==turn||!list.isConnected)return;
  if(!r.ok){list.innerHTML=`<p class="sm mut">${r.error==='offline'?'The song list needs the internet.':esc(why(r.error))}</p><button class="big q" data-retry>Try again</button>`;return}
  songs=r.list||[];list.innerHTML=songs.length?(text?'':'<p class="sm mut">Most played now</p>')+songs.map((x,i)=>`<div class="srow" role="listitem"><button class="pick2" data-i="${i}" aria-label="Use ${esc(x.name)}, ${esc(x.by)}"><span class="art">${x.art?`<img src="${esc(x.art)}" alt="" loading="lazy">`:ic('music')}</span><span class="m"><b class="ell" dir="auto">${esc(x.name)}</b><span class="sm mut ell" dir="auto">${esc(x.by)}</span></span></button><button class="hear" data-h="${i}" aria-label="Listen">${ic('play')}</button></div>`).join('')+'<p class="sm mut">30 second pieces from Apple Music</p>':'<p class="sm mut">No song with that name. Try the singer, or other letters.</p>';list.scrollTop=0};
 list.onclick=e=>{const h=e.target.closest('[data-h]'),p=e.target.closest('[data-i]');if(e.target.closest('[data-retry]'))return look();if(p){const x=songs[p.dataset.i];return put({song:x.song,title:`${x.name} - ${x.by}`.slice(0,80)})}
  if(h){const was=h.classList.contains('on');hushEar();if(was)return;const a=ear=new Audio(songs[h.dataset.h].song);h.classList.add('on');h.innerHTML=ic('pause');h.setAttribute('aria-label','Stop');a.onended=()=>a===ear&&hushEar();a.play().catch(()=>{if(a===ear){hushEar();toast('That song could not play')}})}};
 q('#mus').oninput=()=>{clearTimeout(timer);timer=setTimeout(look,500)};q('#mus').onkeydown=e=>{if(e.key==='Enter'){clearTimeout(timer);look();e.target.blur()}};look();
 s.querySelectorAll('[data-app]').forEach(b=>b.onclick=()=>{const app=b.dataset.app;keep('songapp',app);hushEar();closeSheet();songWait={put:o=>{songWait=null;Object.assign(st,{snd:null,song:null,title:''},o);done()},old:null,left:false};const w=songWait;nat({c:'song_clip'}).then(r=>{w.old=r.text||'';nat({c:'song_app',app})});toast('Choose a song, tap Share, then Buzz. Copy link works too.')});
 q('#mu2').onclick=async()=>{const b=q('#mu2');b.disabled=true;b.textContent='Looking...';const r=await nat({c:'song_find',text:q('#mu1').value});if(!r.ok){b.disabled=false;b.textContent='Add from link';q('#muh').textContent=why(r.error);return}put({song:r.song,title:r.title})};
 q('#mu3').onclick=()=>{hushEar();closeSheet();wantFace=async f=>{toast('Cutting the sound...');try{put({snd:await asData(await shortClip(await soundPart(f))),title:f.name.replace(/\.\w+$/,'').slice(0,60)})}catch(e){toast('That sound could not be read')}};nat({c:'pick',kind:'audio'})};
 q('#mu4').onclick=async()=>{hushEar();const b=q('#mu4');if(src){const x=src;src=null;const blob=await x.stop();return put({snd:await asData(blob),title:'My voice'})}src=await openMic();if(!src)return;b.innerHTML=ic('mic')+' Recording... tap to stop';setTimeout(()=>src&&b.click(),clipSecs*1000)};
 if(q('#mu5'))q('#mu5').onclick=()=>put({})}
/* back from Spotify or Anghami: a shared song arrives by itself, a copied link is looked at once */
async function songBack(text){const w=songWait;if(!w||!$('#sed'))return false;songWait=null;toast('Adding the song...');const r=await nat({c:'song_find',text});if(r.ok&&$('#sed'))w.put({song:r.song,title:r.title});else if(!r.ok)toast(why(r.error));return true}
document.addEventListener('visibilitychange',()=>{const w=songWait;if(!w)return;if(document.hidden){w.left=true;return}if(w.left)setTimeout(async()=>{if(songWait!==w)return;const r=await nat({c:'song_clip'});if(songWait===w&&r.text&&r.text!==w.old)songBack(r.text)},900)});
storySheet=()=>storyEditor();

/* ---- watching: the sound plays with the story, and a song shows its own small player ---- */
let storySound=null;const hush=()=>{storySound?.pause();storySound=null;nat({c:'song_player',on:false})};
const plainView=viewStory;viewStory=(l,k)=>{hush();plainView(l,k);const s=l[k],d=$('#story');if(!s||!d)return;
 if(!s.img){d.classList.add('look-'+(LOOKS.some(x=>x[0]===s.look)?s.look:'plain'));if(s.look&&s.look!=='plain')d.style.background=''}
 if(!s.snd&&!s.song)return;const piece=isPiece(s.song);
 const c=mk('button','song',`<span class="eq"><i></i><i></i><i></i></span><span class="ell">${esc(s.title||'Music')}</span>`);c.setAttribute('aria-label',s.snd||piece?'Turn the sound off or on':'Open this song');d.append(c);
 if(piece){const f=mk('button','song full','Full song');f.setAttribute('aria-label','Open the full song in Spotify or Anghami');d.append(f);f.onclick=e=>{e.stopPropagation();nat({c:'song_app',app:kept('songapp','spotify'),text:s.title||''})}}
 if(s.snd||piece){const a=storySound=new Audio(piece?s.song:`/media/${s.id}?thumb=1&type=audio/webm`),go=()=>{if(a===storySound)a.play().catch(()=>c.classList.add('off'))};a.loop=true;piece?nat({c:'song_player',on:true}).then(go):go();c.onclick=e=>{e.stopPropagation();if(a.paused){a.play();c.classList.remove('off')}else{a.pause();c.classList.add('off')}}}
 else{c.onclick=e=>{e.stopPropagation();nat({c:'song_open',url:s.song})};const t=/spotify\.com\/track\/(\w+)/.exec(s.song);
  if(t)nat({c:'song_player',on:true}).then(()=>{if(!d.isConnected)return;const f=mk('iframe','player');f.title='Song player';f.allow='autoplay; encrypted-media';f.src=`https://open.spotify.com/embed/track/${t[1]}?theme=0`;d.append(f)})}};
const plainCloseStory=closeStory;closeStory=()=>{hush();plainCloseStory()};
document.addEventListener('visibilitychange',()=>{if(document.hidden)storySound?.pause()});
const sedBack=goBack;goBack=()=>{const e=$('#sed');if(e&&!$('#cam')&&$('#modal').hidden){e.close();return true}return sedBack()};

/* ---- things shared into Buzz from other apps, and taps on the home screen widgets ---- */
EV.shared=async e=>{if(!ME.ready)return;const song=e.text&&/spotify|anghami|angha\.me/.test(e.text);if(song&&await songBack(e.text))return;const give=()=>whoSheet('Send to',async c=>{if(e.text){const m=M('text',{me:1,txt:e.text,st:0});add(c.id,m);post(c.id,m)}else for(const p of e.list){const r=await nat({c:'media',chat:c.id,id:id()+id(),token:p.token});if(!r.ok)return toast(why(r.error))}toast(`Sent to ${c.name}`);openChat(c.id)}),pic=e.list?.length===1&&/^image\//.test(e.list[0].mime);
 if(!song&&!pic)return give();
 const s=sheet(song?'Share this song':'Share this photo','<button class="big a" id="s1">Put it in my story</button><button class="big q" id="s2" style="margin-top:8px">Send to a friend</button>');s.querySelector('#s2').onclick=()=>closeSheet().then(give);
 s.querySelector('#s1').onclick=async()=>{closeSheet();if(pic)return storyEditor({photo:`/media/${e.list[0].token}?type=${encodeURIComponent(e.list[0].mime)}`});const r=await nat({c:'song_find',text:e.text});if(!r.ok)return toast(why(r.error));storyEditor({song:r.song,title:r.title,text:''})}};
EV.tab=e=>{if(ME.ready&&!call.c&&TABS[e.tab])go(e.tab)};
