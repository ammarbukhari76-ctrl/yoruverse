/* Native video presentation only. Does not request or resolve any media source. */
(()=>{
 "use strict";
 const svg=(p)=>'<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+p+'</svg>';
 const icons={
  play:svg('<path fill="currentColor" stroke="none" d="M7 4l14 8-14 8z"/>'),
  pause:svg('<path d="M8 5v14M16 5v14" stroke-width="3"/>'),
  prev:svg('<path d="M5 5v14M19 5l-11 7 11 7z"/>'),
  next:svg('<path d="M19 5v14M5 5l11 7-11 7z"/>'),
  volume:svg('<path d="M3 9h4l5-4v14l-5-4H3zM16 8q5 4 0 8M19 5q8 7 0 14"/>'),
  mute:svg('<path d="M3 9h4l5-4v14l-5-4H3zM16 9l5 6m0-6-5 6"/>'),
  pip:svg('<rect x="3" y="4" width="18" height="16" rx="2"/><rect x="12" y="11" width="7" height="7" rx="1" fill="currentColor"/>'),
  theatre:svg('<rect x="3" y="6" width="18" height="12" rx="2"/>'),
  fullscreen:svg('<path d="M8 4H4v4m12-4h4v4M4 16v4h4m12-4v4h-4"/>'),
  settings:svg('<circle cx="12" cy="12" r="3"/><path d="M12 2v4m0 12v4M2 12h4m12 0h4M5 5l3 3m8 8 3 3M5 19l3-3m8-8 3-3"/>')
 };
 function install(frame,video){
  const ctrl=new AbortController(), opts={signal:ctrl.signal},q=s=>frame.querySelector(s),row=q('.yv-control-row');
  if(!row)return null;
  const stage=frame.closest('#playerStage'),layout=stage?.closest('.watch-layout');
  const IDLE_MS=2800;
  let timer,state='loading',disposed=false,keyboardMode=false,movingFocus=false,touchWake=false;
  const heldPointers=new Set();
  const overlay=document.createElement('div');overlay.className='player-load-overlay';overlay.setAttribute('role','status');overlay.setAttribute('aria-live','polite');overlay.innerHTML='<span class="tune-mark" aria-hidden="true"><i></i><img src="assets/icon.svg" alt=""></span><h3></h3><p></p><button class="btn btn-primary" type="button" hidden>Play episode</button>';frame.append(overlay);
  const overlayButton=overlay.querySelector('button');
  const controls=q('.yv-controls');
  const measure=()=>frame.style.setProperty('--control-height',controls.offsetHeight+'px');
  const resize=typeof ResizeObserver==='function'?new ResizeObserver(measure):null;resize?.observe(controls);measure();
  const menu=document.createElement('div');menu.className='yv-options';menu.id='yvPlayerOptions';menu.hidden=true;menu.setAttribute('aria-label','Playback settings');
  row.querySelectorAll('.yv-control-label').forEach(el=>menu.append(el));controls.append(menu);
  const settings=document.createElement('button');settings.type='button';settings.id='yvPlayerSettings';settings.title='Playback settings';settings.setAttribute('aria-label','Playback settings');settings.setAttribute('aria-expanded','false');settings.setAttribute('aria-controls',menu.id);settings.innerHTML=icons.settings;row.insertBefore(settings,q('#yvPip'));
  const labels={yvPlay:['play','Play'],yvPrev:['prev','Previous episode'],yvNext:['next','Next episode'],yvMute:['volume','Mute'],yvPip:['pip','Picture in picture'],yvTheatre:['theatre','Theatre mode'],yvFullscreen:['fullscreen','Fullscreen']};
  for(const [id,[name,label]] of Object.entries(labels)){let b=q('#'+id);if(b){b.innerHTML=icons[name];b.title=label;b.setAttribute('aria-label',label)}}
  frame.tabIndex=0;frame.setAttribute('role','region');frame.setAttribute('aria-label','Video player. Space plays or pauses; arrow keys seek and adjust volume.');
  q('#yvBack')?.setAttribute('aria-label','Back 10 seconds');q('#yvForward')?.setAttribute('aria-label','Forward 10 seconds');
  function show(next,title,message='',action=false){
   if(disposed)return;state=next;overlay.dataset.state=next;overlay.hidden=next==='playing';
   overlay.querySelector('h3').textContent=title||'';overlay.querySelector('p').textContent=message;overlayButton.hidden=!action;
   frame.classList.toggle('is-playing',next==='playing');reveal();
  }
  // Do not pin the chrome open just because a pointer-clicked button has focus.
  // Only explicit keyboard navigation in the controls, an open settings menu,
  // or an active pointer gesture keeps them visible while playing.
  function mayHide(){
   return !disposed&&state==='playing'&&!video.paused&&!video.ended&&menu.hidden&&!heldPointers.size&&!(keyboardMode&&controls.contains(document.activeElement));
  }
  function hideChrome(){
   if(!mayHide())return;
   if(controls.contains(document.activeElement)){
    movingFocus=true;
    try{frame.focus({preventScroll:true})}finally{movingFocus=false}
   }
   frame.classList.add('controls-idle');
  }
  function reveal(){
   if(disposed||movingFocus)return;
   clearTimeout(timer);frame.classList.remove('controls-idle');
   if(mayHide())timer=setTimeout(hideChrome,IDLE_MS);
  }
  function closeMenu(){menu.hidden=true;settings.setAttribute('aria-expanded','false');reveal()}
  settings.addEventListener('click',()=>{menu.hidden=!menu.hidden;settings.setAttribute('aria-expanded',String(!menu.hidden));reveal()},opts);
  frame.addEventListener('pointerdown',e=>{
   keyboardMode=false;
   heldPointers.add(e.pointerId);
   touchWake=e.target===video&&e.pointerType!=='mouse'&&frame.classList.contains('controls-idle');
   if(!menu.hidden&&!menu.contains(e.target)&&e.target!==settings&&!settings.contains(e.target))closeMenu();
   reveal();
  },opts);
  function finishPointer(e){
   if(!heldPointers.delete(e.pointerId))return;
   if(e.type==='pointercancel')touchWake=false;
   reveal();
  }
  // Capture releases outside the player too, so a dragged seek/volume control cannot leave the timer locked.
  window.addEventListener('pointerup',finishPointer,{...opts,capture:true});
  window.addEventListener('pointercancel',finishPointer,{...opts,capture:true});
  window.addEventListener('blur',()=>{heldPointers.clear();touchWake=false;reveal()},opts);
  frame.addEventListener('pointermove',e=>{keyboardMode=false;reveal()},{...opts,passive:true});
  // Pointer entry also handles a mouse returning after it left the player.
  frame.addEventListener('pointerenter',e=>{if(e.pointerType==='mouse'){keyboardMode=false;reveal()}},opts);
  frame.addEventListener('focusin',reveal,opts);
  frame.addEventListener('focusout',()=>{if(!movingFocus)queueMicrotask(reveal)},opts);
  document.addEventListener('keydown',e=>{
   if(e.key==='Tab')keyboardMode=true;
   if(frame.contains(e.target)){keyboardMode=true;reveal()}
  },{...opts,capture:true});
  document.addEventListener('fullscreenchange',()=>{
   heldPointers.clear();touchWake=false;reveal();
  },opts);
  function stateButtons(){
   const b=q('#yvPlay'),m=q('#yvMute'),v=q('#yvVolume');
   if(b){b.innerHTML=video.paused?icons.play:icons.pause;b.setAttribute('aria-label',video.paused?'Play':'Pause');b.title=video.paused?'Play':'Pause'}
   if(m){m.innerHTML=video.muted||video.volume===0?icons.mute:icons.volume;m.setAttribute('aria-label',video.muted?'Unmute':'Mute')}
   if(v)v.value=String(video.muted?0:video.volume);
   const nav=window.__yvEpisodeNav;if(q('#yvPrev'))q('#yvPrev').disabled=!nav||nav.index<=0;if(q('#yvNext'))q('#yvNext').disabled=!nav||nav.index>=nav.available.length-1;
  }
  const play=()=>video.play().catch(e=>{if(!disposed&&state!=='error')show('paused','Ready to play',e.name==='NotAllowedError'?'Press Play to begin.':'Playback has not started. Press Play to retry.',true)});
  overlayButton.addEventListener('click',play,opts);
  function seek(delta){if(Number.isFinite(video.duration))video.currentTime=Math.max(0,Math.min(video.duration,video.currentTime+delta))}
  video.addEventListener('click',()=>{if(touchWake){touchWake=false;reveal();return}if(video.paused)play();else video.pause();reveal()},opts);
  video.addEventListener('playing',()=>{show('playing','');stateButtons()},opts);
  video.addEventListener('waiting',()=>{if(!video.paused)show('buffering','Buffering…','Just a moment…')},opts);
  video.addEventListener('stalled',()=>{if(!video.paused||state==='loading')show('buffering','Buffering…','Just a moment…')},opts);
  video.addEventListener('pause',()=>{if(state==='playing'||state==='buffering')show('paused','Paused','',true);stateButtons()},opts);
  video.addEventListener('play',stateButtons,opts);video.addEventListener('volumechange',stateButtons,opts);
  video.addEventListener('ended',()=>show('paused','Episode ended','Replay or choose the next episode',true),opts);
  frame.addEventListener('keydown',e=>{
   const k=e.key.toLowerCase();
   if(k==='escape'&&!menu.hidden){closeMenu();settings.focus({preventScroll:true});return}
   if(e.target.closest('button,input,select,a')||e.altKey||e.ctrlKey||e.metaKey)return;
   if(![' ','k','arrowleft','arrowright','arrowup','arrowdown','m','f'].includes(k))return;
   e.preventDefault();if(k===' '||k==='k'){video.paused?play():video.pause()}else if(k==='arrowleft')seek(-10);else if(k==='arrowright')seek(10);else if(k==='arrowup')video.volume=Math.min(1,video.volume+.1);else if(k==='arrowdown')video.volume=Math.max(0,video.volume-.1);else if(k==='m')video.muted=!video.muted;else q('#yvFullscreen')?.click();
  },opts);

  if(q('#yvPip'))q('#yvPip').disabled=!document.pictureInPictureEnabled;
  try{const pref=JSON.parse(localStorage.getItem('yv_player_preferences')||'{}');if(Number.isFinite(pref.volume))video.volume=Math.max(0,Math.min(1,pref.volume));if(typeof pref.muted==='boolean')video.muted=pref.muted;if([.5,.75,1,1.25,1.5,1.75,2].includes(pref.speed)){video.playbackRate=pref.speed;const speed=q('#yvSpeed');if(speed)speed.value=String(pref.speed)}}catch{}
  function persist(){try{localStorage.setItem('yv_player_preferences',JSON.stringify({volume:video.volume,muted:video.muted,speed:video.playbackRate}))}catch{}}
  video.addEventListener('volumechange',persist,opts);video.addEventListener('ratechange',persist,opts);
  show('loading','Preparing video…','Getting your episode ready');stateButtons();
  return {show,update:stateButtons,ready(){if(video.paused)show('paused','Ready to play','Press Play to start the episode.',true)},destroy(){disposed=true;ctrl.abort();resize?.disconnect();clearTimeout(timer);heldPointers.clear();layout?.classList.remove('theatre-active');stage?.classList.remove('yv-theatre');overlay.remove()}};
 }
 window.YoruPlayerUI=Object.freeze({install});
})();
