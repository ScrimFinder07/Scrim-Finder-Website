/* ScrimFinder sound and effects: generated theme music (no audio files), interface sounds, level-up confetti.
   Everything is off until the visitor turns it on from the speaker button. Music follows the active skin. */
(function(){
  "use strict";
  var doc=document,root=doc.documentElement;
  function LS(k,v){try{if(v===undefined)return localStorage.getItem(k);localStorage.setItem(k,v)}catch(e){return null}}
  var st={music:LS("sf-music")==="1",snd:LS("sf-snd")==="1",vol:Math.min(100,Math.max(0,+(LS("sf-vol")||60)))};
  var AC=window.AudioContext||window.webkitAudioContext;
  var ctx=null,master=null,fade=null,delay=null,analyser=null,timer=0,nextT=0,step=0,bar=0,playing=false,noiseBuf=null;

  /* ---- one profile per skin: root note (MIDI), scale, tempo, chord roots (scale degrees), sound colour ---- */
  var P={
    blue:{n:"Calm Blue",root:57,sc:[0,2,3,5,7,8,10],bpm:64,ch:[0,5,2,6],pad:"sine",arp:"triangle",cut:1500,dens:.55,bass:1,drum:0,pat:[0,1,2,1,2,1,0,2]},
    light:{n:"Daylight",root:60,sc:[0,2,4,5,7,9,11],bpm:72,ch:[0,4,5,3],pad:"triangle",arp:"sine",cut:2200,dens:.6,bass:1,drum:0,pat:[0,2,1,2,0,2,1,2]},
    standoff2:{n:"Frontline",root:50,sc:[0,2,3,5,7,8,10],bpm:92,ch:[0,5,6,0],pad:"sawtooth",arp:"sawtooth",cut:900,dens:.7,bass:1,drum:1,pat:[0,0,1,0,2,0,1,2]},
    cs2:{n:"Strike",root:52,sc:[0,1,3,5,7,8,10],bpm:98,ch:[0,1,0,6],pad:"sawtooth",arp:"square",cut:800,dens:.65,bass:1,drum:1,pat:[0,2,0,1,0,2,1,2]},
    gta6:{n:"Neon Drive",root:57,sc:[0,2,3,5,7,8,10],bpm:100,ch:[0,5,2,6],pad:"sawtooth",arp:"sawtooth",cut:1800,dens:.9,bass:1,drum:1,pat:[0,1,2,1,0,1,2,1]},
    gold:{n:"Golden Hour",root:50,sc:[0,2,4,5,7,9,11],bpm:60,ch:[0,3,4,0],pad:"triangle",arp:"sine",cut:2000,dens:.5,bass:1,drum:0,pat:[2,1,0,1,2,1,0,1]},
    sakura:{n:"Cherry Blossom",root:62,sc:[0,2,3,7,8],bpm:66,ch:[0,2,1,3],pad:"sine",arp:"triangle",cut:2600,dens:.45,bass:0,drum:0,pat:[0,2,1,2,0,1,2,1]},
    desert:{n:"Dune",root:50,sc:[0,1,4,5,7,8,10],bpm:78,ch:[0,1,0,3],pad:"triangle",arp:"triangle",cut:1300,dens:.6,bass:1,drum:2,pat:[0,1,2,1,0,2,1,2]},
    minecraft:{n:"Blocks",root:60,sc:[0,2,4,7,9],bpm:56,ch:[0,3,4,2],pad:"sine",arp:"sine",cut:2400,dens:.3,bass:0,drum:0,pat:[0,2,1,2,0,1,2,1]},
    newyear:{n:"Midnight Bells",root:60,sc:[0,2,4,5,7,9,11],bpm:72,ch:[0,3,4,0],pad:"sine",arp:"triangle",cut:3000,dens:.5,bass:0,drum:0,pat:[2,1,2,0,2,1,2,1]}
  };
  function skinKey(){
    var s=root.getAttribute("data-skin");if(s&&P[s])return s;
    return root.getAttribute("data-theme")==="light"?"light":"blue";
  }
  var prof=P[skinKey()];

  function ensure(){
    if(!AC)return false;
    if(!ctx){
      ctx=new AC();master=ctx.createGain();fade=ctx.createGain();fade.gain.value=0;master.gain.value=st.vol/100*.5;
      var comp=ctx.createDynamicsCompressor();analyser=ctx.createAnalyser();analyser.fftSize=256;
      delay=ctx.createDelay(1.5);delay.delayTime.value=.42;var fb=ctx.createGain();fb.gain.value=.34,lp=ctx.createBiquadFilter();lp.type="lowpass";lp.frequency.value=1800;
      delay.connect(lp);lp.connect(fb);fb.connect(delay);
      fade.connect(master);delay.connect(master);master.connect(comp);comp.connect(analyser);comp.connect(ctx.destination);
      var len=ctx.sampleRate*.5,b=ctx.createBuffer(1,len,ctx.sampleRate),d=b.getChannelData(0);for(var i=0;i<len;i++)d[i]=Math.random()*2-1;noiseBuf=b;
    }
    if(ctx.state==="suspended")ctx.resume();
    return true;
  }
  var lp;
  function hz(deg){var sc=prof.sc,n=sc.length,o=Math.floor(deg/n),i=((deg%n)+n)%n;return 440*Math.pow(2,(prof.root+sc[i]+12*o-69)/12)}
  function tone(f,t,dur,type,gain,opt){
    opt=opt||{};var o=ctx.createOscillator(),g=ctx.createGain(),fl=ctx.createBiquadFilter();
    o.type=type;o.frequency.setValueAtTime(f,t);if(opt.det)o.detune.value=opt.det;
    fl.type="lowpass";fl.frequency.value=opt.cut||prof.cut;
    var a=opt.a==null?.01:opt.a,r=opt.r==null?Math.min(.6,dur):opt.r;
    g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(gain,t+a);g.gain.setValueAtTime(gain,Math.max(t+a,t+dur-r));g.gain.linearRampToValueAtTime(0,t+dur);
    o.connect(fl);fl.connect(g);g.connect(opt.dry?fade:fade);if(opt.send)g.connect(delay);
    o.start(t);o.stop(t+dur+.05);
  }
  function kick(t,gain){var o=ctx.createOscillator(),g=ctx.createGain();o.frequency.setValueAtTime(120,t);o.frequency.exponentialRampToValueAtTime(40,t+.16);g.gain.setValueAtTime(gain,t);g.gain.exponentialRampToValueAtTime(.001,t+.22);o.connect(g);g.connect(fade);o.start(t);o.stop(t+.25)}
  function hat(t,gain){var s=ctx.createBufferSource(),g=ctx.createGain(),f=ctx.createBiquadFilter();s.buffer=noiseBuf;f.type="highpass";f.frequency.value=7000;g.gain.setValueAtTime(gain,t);g.gain.exponentialRampToValueAtTime(.001,t+.05);s.connect(f);f.connect(g);g.connect(fade);s.start(t);s.stop(t+.08)}
  function frame(t,gain){var o=ctx.createOscillator(),g=ctx.createGain();o.type="triangle";o.frequency.setValueAtTime(150,t);o.frequency.exponentialRampToValueAtTime(70,t+.12);g.gain.setValueAtTime(gain,t);g.gain.exponentialRampToValueAtTime(.001,t+.3);o.connect(g);g.connect(fade);o.start(t);o.stop(t+.32)}

  function schedule(t,s,eighth){
    var n=prof.sc.length,cd=prof.ch[bar%prof.ch.length],tri=[cd,cd+2,cd+4];
    if(s===0){
      var dur=eighth*8;
      tri.forEach(function(d,i){tone(hz(d),t,dur+.6,prof.pad,.05,{a:1.1,r:1.4,det:i*4-4,cut:prof.cut*.7,send:1})});
      if(prof.bass)tone(hz(cd-n),t,eighth*4,"sine",.13,{a:.03,r:.5,cut:500});
    }
    if(prof.bass&&s===4)tone(hz(cd-n),t,eighth*4,"sine",.1,{a:.03,r:.5,cut:500});
    var skip=((bar*7+s*13)%10)/10>=prof.dens;
    if(!skip){var idx=prof.pat[s%prof.pat.length],d=tri[idx%3]+(s%4===3?n:0)+(prof.arp==="sine"||prof.arp==="triangle"?n:0);tone(hz(d),t,eighth*1.8,prof.arp,.045,{a:.01,r:eighth*1.5,send:1,cut:prof.cut*1.6})}
    if(prof.drum===1){if(s===0||s===4)kick(t,.4);if(s%2===1)hat(t,.03);if(s===2||s===6)hat(t,.05)}
    if(prof.drum===2&&(s===0||s===3||s===6))frame(t,s===0?.28:.16);
  }
  function pump(){
    if(!ctx||!playing)return;
    var eighth=60/prof.bpm/2;
    while(nextT<ctx.currentTime+.6){schedule(nextT,step,eighth);nextT+=eighth;step++;if(step===8){step=0;bar++}}
  }
  function startMusic(){
    if(!ensure())return;
    if(!playing){playing=true;step=0;bar=0;nextT=ctx.currentTime+.15;timer=setInterval(pump,120)}
    fade.gain.cancelScheduledValues(ctx.currentTime);fade.gain.setValueAtTime(fade.gain.value,ctx.currentTime);fade.gain.linearRampToValueAtTime(1,ctx.currentTime+1.8);
  }
  function stopMusic(){
    if(!ctx||!playing)return;
    fade.gain.cancelScheduledValues(ctx.currentTime);fade.gain.setValueAtTime(fade.gain.value,ctx.currentTime);fade.gain.linearRampToValueAtTime(0,ctx.currentTime+.9);
    playing=false;clearInterval(timer);
  }
  function setVol(v){st.vol=v;LS("sf-vol",String(v));if(master)master.gain.value=v/100*.5}

  /* ---- interface sounds ---- */
  var lastBlip=0;
  function blip(f,dur,type,gain,when){if(!st.snd||!ensure())return;var t=ctx.currentTime+(when||0),o=ctx.createOscillator(),g=ctx.createGain();o.type=type;o.frequency.setValueAtTime(f,t);g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(gain,t+.008);g.gain.exponentialRampToValueAtTime(.0008,t+dur);o.connect(g);g.connect(master);o.start(t);o.stop(t+dur+.02)}
  function sClick(){var n=performance.now();if(n-lastBlip<70)return;lastBlip=n;blip(980,.05,"sine",.07)}
  function sOk(){blip(660,.14,"sine",.1);blip(990,.2,"sine",.1,.09)}
  function sBad(){blip(190,.18,"sawtooth",.05);blip(140,.22,"sawtooth",.05,.1)}
  function sLevel(){[523,659,784,1047,1319].forEach(function(f,i){blip(f,.3,"triangle",.1,i*.09)})}

  /* ---- confetti ---- */
  function confetti(){
    try{if(window.matchMedia&&matchMedia("(prefers-reduced-motion: reduce)").matches)return}catch(e){}
    var c=doc.createElement("canvas"),W=c.width=innerWidth,H=c.height=innerHeight;c.setAttribute("aria-hidden","true");c.style.cssText="position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:200";doc.body.appendChild(c);
    var x=c.getContext("2d"),cols=["#ffd54a","#3ddc84","#5aa8ff","#ff6b6b","#c58bff","#ffffff"],ps=[];
    for(var i=0;i<130;i++)ps.push({x:W/2+(Math.random()-.5)*W*.3,y:H*.55,vx:(Math.random()-.5)*13,vy:-Math.random()*15-5,s:5+Math.random()*6,c:cols[i%cols.length],r:Math.random()*6,vr:(Math.random()-.5)*.4});
    var t0=performance.now();
    (function f(now){var e=now-t0;x.clearRect(0,0,W,H);ps.forEach(function(p){p.vy+=.38;p.x+=p.vx;p.y+=p.vy;p.vx*=.992;p.r+=p.vr;x.save();x.translate(p.x,p.y);x.rotate(p.r);x.globalAlpha=Math.max(0,1-e/2600);x.fillStyle=p.c;x.fillRect(-p.s/2,-p.s/3,p.s,p.s*.6);x.restore()});if(e<2700)requestAnimationFrame(f);else c.remove()})(t0);
  }
  window.addEventListener("sf-levelup",function(){sLevel();confetti()});
  window.addEventListener("sf-confetti",function(){confetti()});

  /* ---- UI: floating speaker button and small panel ---- */
  function tr(s){try{return window.SFi18n&&SFi18n.tx?SFi18n.tx(s):s}catch(e){return s}}
  var css=doc.createElement("style");
  css.textContent=".fxfab{position:fixed;left:14px;bottom:calc(20px + env(safe-area-inset-bottom,0px));z-index:36;width:42px;height:42px;border-radius:50%;border:1px solid var(--line,#27406e);background:var(--surface,#10203f);color:var(--accent,#5aa8ff);display:grid;place-items:center;cursor:pointer;box-shadow:0 6px 18px -8px rgba(0,0,0,.6)}.fxfab svg{width:20px;height:20px;fill:none;stroke:currentColor;stroke-width:2.2;stroke-linecap:round;stroke-linejoin:round}.fxfab.on{box-shadow:0 0 0 2px var(--accent,#5aa8ff),0 6px 18px -8px rgba(0,0,0,.6)}"+
    ".fxpop{position:fixed;left:14px;bottom:calc(72px + env(safe-area-inset-bottom,0px));z-index:37;width:min(280px,calc(100vw - 28px));padding:14px 16px;border-radius:16px;border:1px solid var(--line,#27406e);background:var(--surface,#10203f);color:var(--text,#e8eefc);box-shadow:0 14px 40px -12px rgba(0,0,0,.7)}.fxpop[hidden]{display:none}.fxpop h4{margin:0 0 10px;font-size:15px}.fxpop label{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:10px 0;font-size:14px}.fxpop input[type=range]{width:120px}.fxpop .np{font-size:12px;opacity:.75;margin-top:6px}"+
    "@media(max-width:820px){.fxfab{bottom:calc(92px + env(safe-area-inset-bottom,0px))}.fxpop{bottom:calc(144px + env(safe-area-inset-bottom,0px))}}";
  doc.head.appendChild(css);
  var fab,pop;
  var ICON_ON='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M16.5 8.5a5 5 0 010 7M19 6a8.5 8.5 0 010 12"/></svg>',
      ICON_OFF='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9v6h4l5 4V5L8 9z"/><path d="M17 9l5 6M22 9l-5 6"/></svg>';
  function paintFab(){if(!fab)return;var on=st.music||st.snd;fab.classList.toggle("on",on);fab.innerHTML=on?ICON_ON:ICON_OFF}
  function buildPop(){
    pop.innerHTML='<h4>'+tr("Sound")+'</h4>'+
      '<label><span>'+tr("Theme music")+'</span><input type="checkbox" id="fxMus"'+(st.music?' checked':'')+'></label>'+
      '<label><span>'+tr("Interface sounds")+'</span><input type="checkbox" id="fxSnd"'+(st.snd?' checked':'')+'></label>'+
      '<label><span>'+tr("Volume")+'</span><input type="range" id="fxVol" min="0" max="100" value="'+st.vol+'" aria-label="'+tr("Volume")+'"></label>'+
      '<div class="np" id="fxNp">'+(st.music?tr("Now playing")+': '+prof.n:'')+'</div>';
    pop.querySelector("#fxMus").onchange=function(){st.music=this.checked;LS("sf-music",st.music?"1":"0");if(st.music)startMusic();else stopMusic();paintFab();buildPop()};
    pop.querySelector("#fxSnd").onchange=function(){st.snd=this.checked;LS("sf-snd",st.snd?"1":"0");paintFab();if(st.snd){ensure();sOk()}};
    pop.querySelector("#fxVol").oninput=function(){setVol(+this.value)};
  }
  function init(){
    if(!AC)return;
    fab=doc.createElement("button");fab.type="button";fab.className="fxfab";fab.id="fxFab";fab.setAttribute("aria-label",tr("Sound"));fab.setAttribute("aria-expanded","false");fab.title=tr("Sound");
    pop=doc.createElement("div");pop.className="fxpop";pop.id="fxPop";pop.hidden=true;pop.setAttribute("role","dialog");pop.setAttribute("aria-label",tr("Sound"));
    doc.body.appendChild(fab);doc.body.appendChild(pop);paintFab();
    fab.addEventListener("click",function(e){e.stopPropagation();var open=pop.hidden;if(open)buildPop();pop.hidden=!open;fab.setAttribute("aria-expanded",open?"true":"false")});
    doc.addEventListener("click",function(e){if(!pop.hidden&&!e.target.closest("#fxPop")&&!e.target.closest("#fxFab")){pop.hidden=true;fab.setAttribute("aria-expanded","false")}});
    doc.addEventListener("keydown",function(e){if(e.key==="Escape"&&!pop.hidden){pop.hidden=true;fab.setAttribute("aria-expanded","false");fab.focus()}});
    /* interface sounds */
    doc.addEventListener("click",function(e){if(st.snd&&e.target.closest&&e.target.closest("button,.btn,.tab,a.tab,summary")&&!e.target.closest("#fxPop"))sClick()},true);
    var tb=doc.getElementById("toastBox");
    if(tb)new MutationObserver(function(ms){ms.forEach(function(m){[].forEach.call(m.addedNodes,function(n){if(n.classList&&n.classList.contains("toast")){if(n.classList.contains("bad"))sBad();else sOk()}})})}).observe(tb,{childList:true});
    /* music follows the skin */
    new MutationObserver(function(){var k=skinKey();if(P[k]!==prof){prof=P[k];step=0;bar=0;var np=doc.getElementById("fxNp");if(np&&st.music)np.textContent=tr("Now playing")+": "+prof.n}}).observe(root,{attributes:true,attributeFilter:["data-skin","data-theme"]});
    /* browsers only allow audio after a tap: a saved "music on" starts with the first tap or key press */
    if(st.music){var go=function(){removeEventListener("pointerdown",go,true);removeEventListener("keydown",go,true);if(st.music)startMusic()};addEventListener("pointerdown",go,true);addEventListener("keydown",go,true)}
    doc.addEventListener("visibilitychange",function(){if(!ctx)return;if(doc.hidden)ctx.suspend();else if(st.music||st.snd)ctx.resume()});
  }
  window.SFfx={state:st,ping:function(){if(st.snd){ensure();sOk()}},start:startMusic,stop:stopMusic,level:function(){sLevel();confetti()},level2:function(){return analyser},analyserRms:function(){if(!analyser)return 0;var a=new Float32Array(analyser.fftSize);analyser.getFloatTimeDomainData(a);var s=0;for(var i=0;i<a.length;i++)s+=a[i]*a[i];return Math.sqrt(s/a.length)}};
  if(doc.readyState==="loading")doc.addEventListener("DOMContentLoaded",init);else init();
})();
