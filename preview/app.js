const $ = id => document.getElementById(id);
const decoder = new TextDecoder();
const player = new Audio(),musicPlayer=new Audio();
const game = counter();
let styles = [], owned = [], active, kills = 0, chain = 0, last = -Infinity, shown, frameIndex = -1, busy = false;
let playback = null, musicPlayingKey, battlefieldVCue;
const soundQueue=[], musicQueue=[];
const mib = 1024 * 1024;
$("rowDuration").replaceChildren(...rowLifetimeOptions.map(ms=>new Option(tr("secondsValue",ms/1000),String(ms))));
for(const id of ["volume","musicVolume"]){
  $(id).replaceChildren(...Array.from({length:11},(_,i)=>new Option(i*10+"%",String(i*10))));
  $(id).value="100";
}

function requireValue(value, message) { if (!value) throw new Error(message); }
function statusLine(message, error=false) {
  $("result").textContent = message;
  $("result").classList.toggle("error", error);
}
function styleMember(name) {
  return name==="js/Cues/battlefield-v.wav" || /(?:^|\/)(?:style\.json|counter\.png)$|\.(?:webpack|ckf)$|(?:^|\/)Media\/[0-9a-f]{64}\.(?:webp|wav)$/.test(name);
}
function unpack(bytes, tier=false) {
  const seen = new Set();
  let total = 0;
  const limit = tier ? 32*mib : 256*mib;
  requireValue(bytes.length <= (tier ? 34*mib : limit), tr("zipSize"));
  return fflate.unzipSync(bytes, {filter(entry) {
    const name=entry.name;
    requireValue(!seen.has(name), tr("zipDuplicate")+name);
    seen.add(name);
    requireValue(seen.size<=12000 && !name.split(/[\\/]/).includes(".."), tr("zipPath"));
    total += entry.originalSize;
    requireValue(total<=limit, tr("zipExpanded"));
    return tier || styleMember(name);
  }});
}
function get(map, name) {
  requireValue(Object.hasOwn(map,name), tr("missingFile")+name);
  return map[name];
}
function json(map,name) { return JSON.parse(decoder.decode(get(map,name))); }
function blobURL(bytes, type, urls) {
  const url=URL.createObjectURL(new Blob([bytes],{type}));
  urls.push(url);
  return url;
}
function checkWave(bytes) {
  const v = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  const tag = i => decoder.decode(bytes.subarray(i,i+4));
  requireValue(bytes.length>=12 && tag(0)==="RIFF" && tag(8)==="WAVE" && v.getUint32(4,true)+8===bytes.length,tr("wavHeader"));
  let channels=0,rate=0,length=0;
  for(let i=12;i+8<=bytes.length;) {
    const type=tag(i),n=v.getUint32(i+4,true); i+=8;
    requireValue(i+n<=bytes.length,tr("wavTruncated"));
    if(type==="fmt ") {
      requireValue(n>=16 && v.getUint16(i,true)===1 && v.getUint16(i+14,true)===16,tr("wavPCM"));
      channels=v.getUint16(i+2,true); rate=v.getUint32(i+4,true);
    }
    if(type==="data") length=n;
    i+=n+(n%2);
  }
  requireValue([1,2].includes(channels) && rate>=8000 && rate<=48000 && length>0 && length%(2*channels)===0 && length<=20*rate*channels*2,tr("wavLimits"));
}
async function imageInfo(bytes,type,isFrame=false) {
  if(type==="image/png") requireValue(bytes[0]===137 && bytes[1]===80 && bytes[2]===78 && bytes[3]===71,tr("pngSignature"));
  if(type==="image/webp") requireValue(decoder.decode(bytes.subarray(0,4))==="RIFF" && decoder.decode(bytes.subarray(8,12))==="WEBP",tr("webpSignature"));
  const im=await createImageBitmap(new Blob([bytes],{type}));
  const {width,height}=im; im.close();
  if(isFrame) requireValue(width===height && (width===256 || width===512),tr("frameDimensions"));
  return width;
}
async function audioKey(bytes) {
  if(!bytes || !globalThis.crypto?.subtle)return undefined;
  const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",bytes));
  return Array.from(digest,b=>b.toString(16).padStart(2,"0")).join("");
}
async function readTier(bytes,kills,urls,optional=false) {
  const entries=unpack(bytes,true), spec=json(entries,"tier.json"), ms=spec.frameMs ?? [];
  const wav=entries["sound.wav"], bg=entries["music.wav"], hasIcon=!!spec.icon;
  requireValue(spec.version===1 && Array.isArray(ms) && ms.length<=90 &&
    (hasIcon ? ["icon.png","icon.webp"].includes(spec.icon) && ms.length>0 : ms.length===0) &&
    (optional ? hasIcon || wav || bg : hasIcon && wav) &&
    Object.keys(entries).length===1+Number(hasIcon)+ms.length+Number(!!wav)+Number(!!bg),tr("tierManifest"));
  requireValue(ms.every(n=>Number.isInteger(n) && n>=10 && n<=10000),tr("frameDuration"));
  if(hasIcon)await imageInfo(get(entries,spec.icon),spec.icon.endsWith("png")?"image/png":"image/webp");
  const frames=[];
  let frameSize=0;
  for(let i=0;i<ms.length;i++) {
    const bytes=get(entries,"frames/"+String(i).padStart(3,"0")+".png");
    const width=await imageInfo(bytes,"image/png",true);
    requireValue(!frameSize || frameSize===width,tr("frameMismatch"));
    frameSize=width;
    frames.push(blobURL(bytes,"image/png",urls));
  }
  if(wav)checkWave(wav);
  if(bg)checkWave(bg);
  const [soundKey,musicKey]=await Promise.all([audioKey(wav),audioKey(bg)]);
  return {kills,frames,ms,soundKey,musicKey,music:bg?blobURL(bg,"audio/wav",urls):null,sound:wav?blobURL(wav,"audio/wav",urls):null,duration:ms.reduce((a,b)=>a+b,0)};
}
async function readBuiltinTier(map,library,spec,kills,urls,shared) {
  const ms=spec.frameMs;
  requireValue(spec.version===1 && Array.isArray(ms) && ms.length>=1 && ms.length<=90 &&
    ms.every(n=>Number.isInteger(n) && n>=10 && n<=10000) &&
    Array.isArray(spec.frames) && spec.frames.length===ms.length,tr("builtinManifest"));
  async function media(key,extension,type){
    requireValue(typeof key==="string" && /^[0-9a-f]{64}$/.test(key),tr("sharedKey"));
    const file=library+key+extension;
    if(!shared.has(file)){
      const bytes=get(map,file);
      let side;
      if(type==="audio/wav")checkWave(bytes);
      else side=await imageInfo(bytes,type,true);
      shared.set(file,{url:blobURL(bytes,type,urls),side});
    }
    return shared.get(file);
  }
  const frames=[];
  let side;
  for(const key of spec.frames){
    const frame=await media(key,".webp","image/webp");
    requireValue(!side || frame.side===side,tr("builtinFrameMismatch"));
    side=frame.side;frames.push(frame.url);
  }
  const sound=await media(spec.sound,".wav","audio/wav");
  const bg=spec.music?await media(spec.music,".wav","audio/wav"):null;
  return {kills,frames,ms,soundKey:spec.sound,musicKey:spec.music,music:bg?.url,sound:sound.url,duration:ms.reduce((a,b)=>a+b,0)};
}
async function readStyles(map,urls) {
  const paths=Object.keys(map).filter(k=>/(^|\/)style\.json$/.test(k) && !k.includes("__MACOSX/")).sort();
  requireValue(paths.length,tr("noManifest"));
  const result=[], shared=new Map();
  for(const path of paths) {
    const dir=path.slice(0,-10), m=json(map,path);
    requireValue(m.version===1 && typeof m.name==="string" && m.name.trim() && Number.isInteger(m.windowMs) && m.windowMs>=100 && m.windowMs<=600000 && Array.isArray(m.tiers) && m.tiers[0]?.kills===1,path+tr("invalidManifest"));
    const tiers=[];
    let previous=0;
    for(const ref of m.tiers) {
      requireValue(Number.isSafeInteger(ref.kills) && ref.kills>previous && /^[a-zA-Z0-9_-]+\.webpack$/.test(ref.file),path+tr("invalidTier"));
      previous=ref.kills;
      try {
        const file=dir+ref.file, descriptor=file.replace(/\.webpack$/,".ckf");
        const library=dir.split("/").slice(0,-3).concat("Media","").join("/");
        const tier=Object.hasOwn(map,descriptor)
          ? await readBuiltinTier(map,library,json(map,descriptor),ref.kills,urls,shared)
          : await readTier(get(map,file),ref.kills,urls);
        tiers.push(tier);
      }
      catch(e) { throw Error(dir+ref.file+" · "+e.message); }
    }
    let weakpoint=null;
    if(m.weakpoint && /^[a-zA-Z0-9_-]+[.]webpack$/.test(m.weakpoint)){
      try{weakpoint=await readTier(get(map,dir+m.weakpoint),0,urls,true);}
      catch(e){console.warn(m.name,m.weakpoint,e.message);}
    }
    const weakpointTiers=[];
    const refs=m.weakpointTiers;
    if(Array.isArray(refs) && refs.every((ref,i)=>Number.isSafeInteger(ref?.kills) &&
      ref.kills>(refs[i-1]?.kills ?? 0) && typeof ref.file==="string" && /^[a-zA-Z0-9_-]+[.]webpack$/.test(ref.file))){
      for(const ref of refs){
        try{weakpointTiers.push(await readTier(get(map,dir+ref.file),ref.kills,urls,true));}
        catch(e){console.warn(m.name,ref.file,e.message);}
      }
    }
    let digits=defaultCounter;
    if(Object.hasOwn(map,dir+"counter.png")){
      const data=map[dir+"counter.png"];
      requireValue(data.length<=mib && data[0]===137 && data[1]===80 && data[2]===78 && data[3]===71,dir+tr("counterFile"));
      const bmp=await createImageBitmap(new Blob([data],{type:"image/png"}));
      const valid=bmp.width===352 && bmp.height===48;bmp.close();
      requireValue(valid,dir+tr("counterDimensions"));
      digits=blobURL(data,"image/png",urls);
    }
    result.push({id:dir.split("/").filter(Boolean).at(-1)||m.name,name:m.name,windowMs:m.windowMs,audioDefaults:m.audioDefaults,tiers,digits,weakpoint,weakpointTiers,weakpointTint:m.weakpointTint,rowSpacing:m.rowSpacing,rowLifetimeMs:m.rowLifetimeMs});
  }
  return result;
}

function drawDigits(n){
  $("combo").replaceChildren(...[...("×"+n)].map(char=>{
    const glyph=document.createElement("span");glyph.className="glyph";
    const index=char==="×"?10:Number(char);
    glyph.style.backgroundImage="url("+JSON.stringify(active.digits||defaultCounter)+")";
    glyph.style.backgroundPosition=(10*index)+"% 0";return glyph;
  }));
  $("combo").setAttribute("aria-label",tr("streak")+n);
}
let rowHits=[];
let layout="counter",rowCapacity=1,rowLifetimeMs=defaultRowLifetimeMs,showNumbers=true;
let maxSeconds=3, playMode=audioDefaults().playMode, limitTimer;
function stored(key,fallback){
  try{return JSON.parse(localStorage.getItem("custom-kill-feed."+key)) ?? fallback;}catch(_){return fallback;}
}
function save(key,value){
  try{localStorage.setItem("custom-kill-feed."+key,JSON.stringify(value));}catch(_){}
}
function saveProfile(){
  if(active)save("style."+active.id,{battlefieldCue:$("battlefieldCue").value,layout,rowLifetimeMs,showNumbers,scale:Number($("scale").value),offsetY:Number(offsetInput.value),volume:player.volume,maxSeconds,playMode,enabled:$("enabled").checked,musicVolume:musicPlayer.volume,musicLimit:Number($("musicLimit").value),musicMode:$("musicMode").value,soundDeduplicate:$("soundDeduplicate").checked,musicDeduplicate:$("musicDeduplicate").checked});
}
function loadProfile(){
  const p=stored("style."+active.id,{}) || {};
  const defaults=audioDefaults(active.audioDefaults);
  $("enabled").checked=p.enabled!==false;
  $("hit").disabled=busy || !$("enabled").checked;
  $("weakHit").hidden=!hasWeakpoint(active);
  $("battlefieldCueField").hidden=!hasBattlefieldCue(active);
  $("battlefieldCue").value=battlefieldCueMode(p.battlefieldCue,battlefieldVCue);
  $("musicFields").hidden=!active.weakpoint?.music &&
    !active.weakpointTiers?.some(t=>t.music) && !active.tiers.some(t=>t.music);
  $("musicVolume").value=volumeStep(Number.isFinite(p.musicVolume)?p.musicVolume*100:100);
  $("musicLimit").value=Number.isInteger(p.musicLimit)?p.musicLimit:defaults.musicSeconds;
  $("musicMode").value=playbackMode(p.musicMode,defaults.musicMode);
  for(const field of ["soundDeduplicate","musicDeduplicate"])
    $(field).checked=typeof p[field]==="boolean"?p[field]:defaults[field];
  showMusicValues();
  let legacyLayout;
  try{legacyLayout=localStorage.getItem("custom-kill-feed.layout");}catch(_){}
  layout=displayMode(p.layout ?? legacyLayout);$("layout").value=layout;
  rowLifetimeMs=rowLifetime(p.rowLifetimeMs,active.rowLifetimeMs);$("rowDuration").value=String(rowLifetimeMs);
  showNumbers=(p.showNumbers ?? stored("show-count",true))!==false;$("numbers").value=showNumbers?"on":"off";
  applyScale(p.scale ?? stored("scale",150));applyOffset(p.offsetY ?? stored("offset-y",defaultVerticalOffset));
  $("volume").value=volumeStep(Number.isFinite(p.volume)?p.volume*100:100);
  player.volume=Number($("volume").value)/100;
  maxSeconds=Number.isInteger(p.maxSeconds)?Math.min(20,Math.max(1,p.maxSeconds)):defaults.soundSeconds;
  $("maxSeconds").value=maxSeconds;$("limitLabel").textContent=tr("secondsValue",maxSeconds);
  playMode=playbackMode(p.playMode,defaults.playMode);$("playMode").value=playMode;
  syncAudioOptions();
  $("numbersField").hidden=layout==="row";
}

$("enabled").onchange=()=>{
  saveProfile();
  if(active)reset();
  $("weakHit").disabled=$("hit").disabled=busy || !active || !$("enabled").checked;
};
$("numbers").onchange=()=>{showNumbers=$("numbers").value==="on";saveProfile();applyLayout();};
function applyScale(value){
  const scale=scalePercent(value);
  const fit=iconLayout(scale,$("hit").clientWidth,active?.rowSpacing);
  $("hit").style.setProperty("--zoom",String(fit.side/144));
  $("hit").style.setProperty("--tile-inset",(fit.pitch-fit.side)/2+"px");
  $("scale").value=String(scale);$("scaleLabel").textContent=scale+"%";
  rowCapacity=fit.capacity;
}
const offsetInput=$("offsetY");
offsetInput.min=minVerticalOffset;offsetInput.max=maxVerticalOffset;offsetInput.step=verticalOffsetStep;
function applyOffset(value){
  const y=verticalOffset(value);
  offsetInput.value=String(y);$("offsetLabel").textContent=verticalOffsetLabel(y,defaultVerticalOffset);
  $("hit").style.setProperty("--offset-y",y+"px");
}
offsetInput.oninput=()=>{applyOffset(Number(offsetInput.value));saveProfile();};
$("scale").oninput=()=>{applyScale(Number($("scale").value));saveProfile();};
new ResizeObserver(()=>applyScale(Number($("scale").value))).observe($("hit"));
function feedbackForHit(tier,rank,weak){
  const sources=weak && weakpointSources(active,tier,rank);
  if(!sources)return tier;
  const {selected,visual,sound,music,tint}=sources;
  return {...tier,weakThreshold:selected.kills,frames:visual.frames,ms:visual.ms,duration:visual.duration,tint,
    sound:sound.sound,soundKey:sound.soundKey,music:music.music,musicKey:music.musicKey};
}
function animationFrame(ms,elapsed){
  let index=0;
  while(index<ms.length-1 && elapsed>=ms[index])elapsed-=ms[index++];
  return index;
}
const transparentPixel="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
function paintPortrait(image,src,tint){
  if(image.dataset.frame===src && image.dataset.tint===(tint ?? ""))return;
  image.dataset.frame=src;image.dataset.tint=tint ?? "";
  image.src=tint?transparentPixel:src;
  image.style.backgroundColor=tint ?? "";
  image.style.mask=tint?"url("+JSON.stringify(src)+") center / contain no-repeat":"";
}
function drawRow(now){
  const row=$("killRow");
  const live=rowHits.filter(hit=>now-hit.at<rowLifetimeMs).slice(-rowCapacity);
  while(row.children.length>live.length)row.lastElementChild.remove();
  for(const [index,{rank,at,tier}] of live.entries()){
    const frame=tier.frames[animationFrame(tier.ms,now-at)];
    let image=row.children[index];
    if(!image){image=new Image();image.alt="";row.append(image);}
    paintPortrait(image,frame,tier.tint);
    image.dataset.rank=rank;
    if(tier.weakThreshold===undefined)delete image.dataset.weakThreshold;
    else image.dataset.weakThreshold=tier.weakThreshold;
  }
}
function applyLayout(){
  $("hit").classList.toggle("rowMode",layout==="row");
  $("hit").classList.toggle("hideNumbers",!showNumbers);
  $("numbersField").hidden=layout==="row";
  $("rowDurationField").hidden=layout!=="row";
  if(!active)return;
  if(layout!=="row" && chain && shown)drawDigits(chain);
  frameIndex=-1;render(performance.now());
}
$("rowDuration").onchange=()=>{
  const next=rowLifetime(Number($("rowDuration").value)),now=performance.now();
  const limit=Math.min(rowLifetimeMs,next);
  rowHits=rowHits.filter(hit=>now-hit.at<limit);
  rowLifetimeMs=next;
  saveProfile();
  render(now);
};
$("layout").onchange=()=>{
  layout=displayMode($("layout").value);
  saveProfile();
  applyLayout();
};
function stopPreviewAudio(){
  soundQueue.length=musicQueue.length=0;
  musicPlayer.pause();player.pause();playback=null;musicPlayingKey=undefined;
}
function reset() {
  rowHits=[];$("killRow").replaceChildren();
  $("previousIcon").hidden=true; $("icon").style.opacity=1;
  stopPreviewAudio(); game.clear(); kills=chain=0; last=-Infinity; shown=null; frameIndex=-1;
  game.sample("preview",0,0,active); delete $("hit").dataset.threshold;delete $("hit").dataset.weakThreshold;
  $("count").textContent="0"; $("combo").textContent=""; $("remaining").textContent=tr("waitingKill"); $("bar").style.transform="scaleX(0)";
  $("stageLabel").textContent=active.name+tr("ready");
  paintPortrait($("icon"),active.tiers[0].frames.at(-1)); $("icon").classList.remove("gone"); applyLayout();
}
function selectStyle(keepStreak=false) {
  active=styles[Number($("styles").value)];
  for(const hit of rowHits)hit.tier=tierForCount(active.tiers,hit.rank);
  loadProfile();
  $("detail").textContent=tr(active.single?"singleWindow":"window",active.windowMs/1000);
  const now=performance.now();
  if(!keepStreak || !chain || now-last>=active.windowMs){reset();return;}
  stopPreviewAudio();
  shown=active.tiers.filter(t=>t.kills<=chain).at(-1);
  $("previousIcon").hidden=true; $("icon").style.opacity=1;
  paintPortrait($("icon"),shown.frames.at(-1),shown.tint); $("icon").classList.remove("gone");
  $("stageLabel").textContent=active.name+tr("feedback");
  $("hit").dataset.threshold=shown.kills;delete $("hit").dataset.weakThreshold;
  applyLayout();
}
function render(now) {
  if(!active || !Number.isFinite(last)) return;
  const elapsed=now-last, left=Math.max(0,active.windowMs-elapsed);
  if(!left && chain) {
    chain=0; $("count").textContent="0"; $("stageLabel").textContent=active.name+tr("streakEnded");
  }
  $("remaining").textContent=left ? (left/1000).toFixed(1)+tr("seconds") : tr("streakExpired");
  $("bar").style.transform="scaleX("+(left/active.windowMs)+")";
  if(layout==="row")drawRow(now);
  if(!shown) return;
  let visualElapsed=elapsed;
  if(playback && playback.hit===kills){
    // A newly loaded WAV can take several frames to start advancing.
    visualElapsed=player.currentSrc===playback.src ? player.currentTime*1000 : 0;
    if(playback.endedAt!==null)visualElapsed+=Math.max(0,now-playback.endedAt);
  }
  if(!$("previousIcon").hidden){
    const w=transitionWeight(elapsed);
    $("previousIcon").style.opacity=1-w;$("icon").style.opacity=w;
    if(w>=1)$("previousIcon").hidden=true;
  }
  if(visualElapsed>=Math.max(900,shown.duration)) {
    $("icon").classList.add("gone"); $("combo").textContent=""; shown=null; return;
  }
  const i=animationFrame(shown.ms,visualElapsed);
  if(i!==frameIndex) {
    paintPortrait($("icon"),shown.frames[i],shown.tint);
    frameIndex=i;
  }
}
function advanceAudioQueue() {
  if(soundQueue.length && (player.paused || player.ended))startCue(soundQueue.shift());
  if(musicQueue.length && (musicPlayer.paused || musicPlayer.ended))startMusic(musicQueue.shift());
}
function tick(now) { advanceAudioQueue();render(now);requestAnimationFrame(tick); }
requestAnimationFrame(tick);
player.onended=()=>{
  if(playback && player.ended)playback.endedAt=performance.now();
};
$("hit").onclick=()=>hit(false);
$("weakHit").onclick=()=>hit(true);
function hit(weak){

  if(!active || busy || !$("enabled").checked) return;
  const now=performance.now(), event=game.sample("preview",++kills,now,active);
  const blend=shown && chain>0 && event.count>chain && event.tier.kills>shown.kills && now-last<Math.max(900,shown.duration);
  $("previousIcon").hidden=!blend;
  if(blend){paintPortrait($("previousIcon"),$("icon").dataset.frame,shown.tint);$("previousIcon").style.opacity=1;}
  $("icon").style.opacity=blend?0:1;
  chain=event.count;
  if(chain===1)rowHits=[];
  rowHits=rowHits.filter(hit=>now-hit.at<rowLifetimeMs);
  shown=feedbackForHit(event.tier,chain,weak);
  rowHits.push({rank:chain,at:now,tier:shown});
  rowHits=rowHits.slice(-rowLimit);
  last=now;frameIndex=-1;
  $("count").textContent=chain;drawDigits(chain);$("icon").classList.remove("gone");
  const selected=shown.weakThreshold;
  const status=selected>0?tr("weakTier",selected):selected===0?tr("weakpoint"):tr("normalKill");
  $("stageLabel").textContent=active.name+" / "+status;
  $("hit").dataset.threshold=shown.kills;
  if(selected===undefined)delete $("hit").dataset.weakThreshold;
  else $("hit").dataset.weakThreshold=selected;
  advanceAudioQueue();
  if(shown.music && musicPlayer.volume){
    const mode=$("musicMode").value;
    const cue={src:shown.music,key:shown.musicKey};
    if(mode==="interrupt" || musicPlayer.paused || musicPlayer.ended)startMusic(cue);
    else if(mode==="queue")enqueueAudio(musicQueue,cue,musicPlayingKey,$("musicDeduplicate").checked);
  }
  const short=battlefieldSound(shown,$("battlefieldCue").value,battlefieldVCue);
  if(short?.sound && player.volume){
    const cue={src:short.sound,hit:kills,key:short.soundKey};
    if(playMode==="interrupt" || player.paused || player.ended)startCue(cue);
    else if(playMode==="queue")enqueueAudio(soundQueue,cue,playback?.key,$("soundDeduplicate").checked);
  }
  render(now);
}
function startMusic({src,key}){
  musicPlayingKey=key;
  musicPlayer.src=src;
  musicPlayer.play().catch(e=>{if(e.name!=="AbortError")statusLine(tr("audioError")+e.message,true);});
}
function startCue({src,hit,key}){
  const request=playback={endedAt:null,hit,key,src};
  player.pause();player.src=src;
  player.play().catch(e=>{
    if(playback!==request)return;
    playback=null;
    if(e.name!=="AbortError")statusLine(tr("audioError")+e.message,true);
  });
};
let musicTimer;
function showMusicValues(){
  musicPlayer.volume=Number($("musicVolume").value)/100;
  if(!musicPlayer.volume)musicQueue.length=0;
  $("musicLimitLabel").textContent=tr("secondsValue",Number($("musicLimit").value));
}
function checkMusicLimit(){
  clearTimeout(musicTimer);
  if(musicPlayer.paused || musicPlayer.ended)return;
  const left=Number($("musicLimit").value)-musicPlayer.currentTime;
  if(left<=0 || !musicPlayer.volume)musicPlayer.pause();
  else musicTimer=setTimeout(checkMusicLimit,Math.max(10,left*1000));
}
musicPlayer.onplaying=checkMusicLimit;
$("musicVolume").onchange=$("musicLimit").oninput=()=>{showMusicValues();checkMusicLimit();saveProfile();};
function syncAudioOptions(){
  $("soundDedupField").hidden=playMode!=="queue";
  $("musicDedupField").hidden=$("musicMode").value!=="queue";
}
$("musicMode").onchange=()=>{musicQueue.length=0;syncAudioOptions();saveProfile();};
$("musicDeduplicate").onchange=()=>{musicQueue.length=0;saveProfile();};
$("soundDeduplicate").onchange=()=>{soundQueue.length=0;saveProfile();};
function checkLimit(){
  clearTimeout(limitTimer);
  if(player.paused || player.ended)return;
  const remaining=(maxSeconds-player.currentTime)*1000;
  if(remaining<=0){
    player.pause();if(playback)playback.endedAt=performance.now();
  }else limitTimer=setTimeout(checkLimit,Math.max(10,remaining));
}
player.onplaying=checkLimit;
$("maxSeconds").oninput=()=>{
  maxSeconds=Number($("maxSeconds").value);$("limitLabel").textContent=tr("secondsValue",maxSeconds);
  saveProfile();checkLimit();
};
$("playMode").onchange=()=>{playMode=$("playMode").value;soundQueue.length=0;syncAudioOptions();saveProfile();};
$("volume").onchange=()=>{
  player.volume=Number($("volume").value)/100;
  if(!player.volume){soundQueue.length=0;player.pause();playback=null;}
  saveProfile();
};
$("battlefieldCue").onchange=()=>{
  for(let i=soundQueue.length-1;i>=0;i--)if(isBattlefieldCue(soundQueue[i].key,battlefieldVCue))soundQueue.splice(i,1);
  if(isBattlefieldCue(playback?.key,battlefieldVCue)){player.pause();playback=null;}
  saveProfile();
};
$("reset").onclick=()=>{if(active)reset();};
$("styles").onchange=()=>selectStyle(true);

async function install(read,label) {
  if(busy) return;
  busy=true; $("weakHit").disabled=$("hit").disabled=$("styles").disabled=true;
  statusLine(tr("checking",label));
  const urls=[];
  try {
    const next=await read(urls);
    player.pause(); styles=next; const old=owned; owned=urls;
    const cueOptions=[new Option(tr("battlefieldCueOriginal"),"original")];
    if(battlefieldVCue)cueOptions.push(new Option(tr("battlefieldCueNew"),"bfv"));
    cueOptions.push(new Option(tr("weakOff"),"off"));
    $("battlefieldCue").replaceChildren(...cueOptions);
    $("styles").replaceChildren(...styles.map((s,i)=>new Option(s.name,String(i))));
    selectStyle(); $("builtin").hidden=(label===tr("builtinStyles")); old.forEach(url=>URL.revokeObjectURL(url));
    statusLine(tr("checked",label,styles.length,styles.reduce((n,s)=>n+s.tiers.length,0)));
  } catch(e) {
    urls.forEach(url=>URL.revokeObjectURL(url));
    statusLine(tr("checkFailed",label,e.message),true);
  } finally {busy=false; $("styles").disabled=!active;$("weakHit").disabled=$("hit").disabled=!active || !$("enabled").checked;}
}
function embeddedArchive(){
  const base64=$("assets").textContent.trim();
  if(typeof Uint8Array.fromBase64==="function")return Uint8Array.fromBase64(base64);
  const raw=atob(base64),bytes=new Uint8Array(raw.length);
  for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
  return bytes;
}
function builtIn() {
  return install(async urls=>{
    const map=unpack(embeddedArchive());
    const wav=map["js/Cues/battlefield-v.wav"];
    if(wav && !battlefieldVCue){
      try{
        checkWave(wav);
        const soundKey=await audioKey(wav);
        battlefieldVCue={sound:URL.createObjectURL(new Blob([wav],{type:"audio/wav"})),soundKey};
      }catch(e){console.warn(tr("battlefieldCueNew"),e.message);}
    }
    return readStyles(map,urls);
  },tr("builtinStyles"));
}
async function readFiles(files,urls) {
  if(files.length===1 && !files[0].path.includes("/")) {
    const f=files[0].file;
    requireValue(f.size<=256*mib,tr("fileLimit"));
    const bytes=new Uint8Array(await f.arrayBuffer());
    if(/\.webpack$/i.test(f.name)) return [{id:"single:"+f.name,name:f.name,windowMs:3500,single:true,tiers:[await readTier(bytes,1,urls)]}];
    if(/\.zip$/i.test(f.name)) return readStyles(unpack(bytes),urls);
  }
  const map=Object.create(null);
  let size=0;
  for(const {path,file} of files) {
    if(!styleMember(path)) continue;
    size+=file.size; requireValue(size<=256*mib,tr("dirLimit"));
    requireValue(!Object.hasOwn(map,path),tr("dirDuplicate")+path);
    map[path]=new Uint8Array(await file.arrayBuffer());
  }
  return readStyles(map,urls);
}
async function walk(entry,prefix,list) {
  if(entry.isFile) {
    const file=await new Promise((res,rej)=>entry.file(res,rej));
    list.push({file,path:prefix+entry.name}); return;
  }
  const reader=entry.createReader();
  while(true) {
    const items=await new Promise((res,rej)=>reader.readEntries(res,rej));
    if(!items.length) break;
    for(const item of items) await walk(item,prefix+entry.name+"/",list);
  }
}
for(const [button,input] of [["pick","files"],["pickDir","directory"]]) {
  $(button).onclick=()=>$(input).click();
  $(input).onchange=e=>{
    const files=Array.from(e.target.files,f=>({file:f,path:f.webkitRelativePath||f.name}));
    if(files.length) install(urls=>readFiles(files,urls),tr("imported"));
    e.target.value="";
  };
}
$("builtin").onclick=builtIn;
window.addEventListener("dragover",e=>{e.preventDefault(); $("drop").classList.add("over");});
window.addEventListener("dragleave",e=>{if(!e.relatedTarget) $("drop").classList.remove("over");});
window.addEventListener("drop",e=>{
  e.preventDefault(); $("drop").classList.remove("over");
  const entries=Array.from(e.dataTransfer.items,item=>item.webkitGetAsEntry?.()).filter(Boolean);
  const flat=Array.from(e.dataTransfer.files,f=>({file:f,path:f.name}));
  install(async urls=>{
    const files=[];
    for(const entry of entries) await walk(entry,"",files);
    return readFiles(entries.length?files:flat,urls);
  },tr("dropped"));
});
builtIn();

