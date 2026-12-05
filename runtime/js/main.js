import {usable,field,identity,localMissionPlayer,localStats,budget,lookupAPI} from "./unreal.js";
import {counter,tierForCount} from "./streak.js";
import {createHUD} from "./hud.js";
import {createHub} from "./hub.js";

import {volumeStep,displayMode,scalePercent,verticalOffset,defaultVerticalOffset} from "./feedback.js";
const dir=getGameDirectory()+"/Saved/SaveGames/Mods/Custom Kill Feed";
let volume=100,layout="counter",scale=150,offsetY=defaultVerticalOffset,showNumbers=true,feedbackRevision=0;
let playerRef=null,styles=[],active=null,pc=null,travel=false,lastLookup=0,lastPoll=0,lastHub=0,lastCatalog=0;
let fingerprint="",lastMessage="",lastReport=0;
const pendingSettings=new Map(),editedSettings=new Set();
const stages={lookup:lookupAPI()};
const makeHUD=()=>createHUD(dir,()=>volume,()=>layout,()=>scale,()=>showNumbers,()=>offsetY);
const hud=makeHUD(),pageHUD=makeHUD(),chain=counter();
function readSetting(file, fallback, normalize){
    if(editedSettings.has(file))return fallback;
    try{
        const raw=readFile(dir+"/"+file);
        return raw ? normalize(JSON.parse(raw)) : fallback;
    }catch(_){return fallback;}
}
function loadSettings(){
    offsetY=readSetting("offset-y.json",offsetY,verticalOffset);
    volume=readSetting("volume.json",volume,volumeStep);
    layout=readSetting("display.json",layout,displayMode);
    showNumbers=readSetting("show-count.json",showNumbers,value=>value!==false);
    scale=readSetting("size.json",scale,scalePercent);
}
function flushSettings(){
    for(const [file,value] of pendingSettings){
        try{
            if(writeFile(dir+"/"+file,JSON.stringify(value))===false)throw Error("writeFile returned false");
            pendingSettings.delete(file);
        }catch(e){stage("settings","Save pending for "+file+": "+String(e));}
    }
    if(!pendingSettings.size && stages.settings)stage("settings","Saved");
}
function saveSetting(file,value){
    editedSettings.add(file);
    pendingSettings.set(file,value);
    flushSettings();
}
function changeOffsetY(value){offsetY=verticalOffset(value);saveSetting("offset-y.json",offsetY);}
function changeNumbers(value){showNumbers=value;saveSetting("show-count.json",value);}
function changeScale(value){scale=scalePercent(value);saveSetting("size.json",scale);}
function changeLayout(value){layout=displayMode(value);saveSetting("display.json",layout);}
function changeVolume(value){
    volume=volumeStep(value);saveSetting("volume.json",volume);
    if(!volume && typeof stopSound==="function")stopSound();
}
loadSettings();
function stage(key,value){if(stages[key]!==value){stages[key]=value;report(key+": "+value);}}
function report(message){
    const now=Date.now();
    if(message===lastMessage && now-lastReport<30000)return;
    lastMessage=message;lastReport=now;
    print("[Custom Kill Feed] "+message);
    try{writeFile(dir+"/runtime.json",JSON.stringify({version:"1.0.1",message,time:now,active:active&&active.id,volume,layout,scale,offsetY,showNumbers,stages}));}catch(_){}
}
function choose(id){
    const picked=styles.find(s=>s.id===id);if(!picked)return;
    active=picked;saveSetting("selected.json",id);
    report("Selected "+id);
}
function playTier(tier,diagnostic){
    try{stages[diagnostic]=hud.preview(tier);}
    catch(e){stage(diagnostic,"Sound failed: "+String(e));}
}
// Coalesce only matching preview types; a volume click must not cancel a pending resize.
let visualRequest=0,soundRequest=0,lastHit=null,demoCount=0,lastDemoAt=-Infinity;
function clearPagePreview(leavingWorld){
    visualRequest++;soundRequest++;demoCount=0;lastDemoAt=-Infinity;
    pageHUD.reset(leavingWorld);
}
function preparePreview(kind,mount){
    const revision=feedbackRevision;
    const visual=kind==="sound"?0:++visualRequest;
    const sound=["style","sound","hit"].includes(kind)?++soundRequest:0;
    if(kind==="hit" && active){
        const now=Date.now();
        demoCount=now-lastDemoAt>=active.windowMs?1:demoCount+1;
        lastDemoAt=now;
    }
    return ()=>{
        if(travel || !active)return;
        const now=Date.now(),count=demoCount||1,tier=tierForCount(active.tiers,count);
        const live=lastHit && ((lastHit.timing && now<lastHit.timing.until) || (lastHit.retryAt && now<lastHit.retryUntil));
        if(sound && sound===soundRequest && revision===feedbackRevision && (kind!=="style" || !live))
            playTier(tier,"previewSound");
        if((kind==="style" || kind==="visual") && revision===feedbackRevision && live && lastHit.timing && !lastHit.retryAt)
            drawMission(now);
        if(!visual || visual!==visualRequest || !usable(mount.page) || !usable(mount.box))return;
        try{pageHUD.show(pc,tier,count,active.counter,active,{mount,pinned:true,demo:true,still:kind==="initial"});}
        catch(e){stage("preview","Mod Hub preview failed: "+String(e));}
    };
}
const hub=createHub({
    getStyles:()=>styles,getActive:()=>active,choose,
    getVolume:()=>volume,changeVolume,getLayout:()=>layout,changeLayout,
    getScale:()=>scale,changeScale,getNumbers:()=>showNumbers,changeNumbers,
    getOffsetY:()=>offsetY,changeOffsetY,preparePreview,clearPagePreview
});
function loadCatalog(){
    const raw=readFile(dir+"/catalog.json");
    if(!raw){stage("assets","Waiting for asset preparation");return;}
    if(raw===fingerprint)return;
    const data=JSON.parse(raw);
    if(!Array.isArray(data.styles)||!data.styles.length){report("No valid styles: "+JSON.stringify(data.warnings));return;}
    const refreshing=!!fingerprint;
    if(!refreshing)loadSettings(); // Asset preparation can migrate settings after JS starts.
    const id=active ? active.id : readSetting("selected.json",null,value=>value);
    styles=data.styles;
    active=styles.find(s=>s.id===id)||styles[0];
    if(refreshing){
        feedbackRevision++;hud.reset(false);
        if(lastHit && lastHit.timing && Date.now()<lastHit.timing.until)drawMission(Date.now());
    }
    hub.rebuild();fingerprint=raw;
    if(data.warnings&&data.warnings.length)print("[Custom Kill Feed] "+data.warnings.join(" / "));
    stage("assets","Ready: "+styles.map(s=>s.name).join(", "));
}
let trackedOwner=null,previousRaw=null,diagnosticAt=-Infinity;
function resetMission(){
    pc=playerRef=null;trackedOwner=previousRaw=null;lastHit=null;chain.clear();diagnosticAt=-Infinity;
}
function sample(now){
    if(now-lastLookup>=1000 || !lastLookup){
        lastLookup=now;playerRef=localMissionPlayer();pc=playerRef&&playerRef.pc;
    }
    if(!usable(pc)){stage("stats","Waiting for local player");return;}
    const stats=localStats(playerRef);
    if(!usable(stats)){stage("stats","Waiting for PlayerStatsComponent");return;}
    const key=identity(stats),raw=field(stats,"TotalKills");
    if(!Number.isSafeInteger(raw)||raw<0){stage("stats","TotalKills unavailable");return;}
    if(trackedOwner!==key || raw<previousRaw){
        trackedOwner=key;previousRaw=raw;diagnosticAt=-Infinity;lastHit=null;
        stages.source={world:playerRef.source,component:key,property:"TotalKills",baseline:raw};
    }
    const delta=raw-previousRaw;previousRaw=raw;
    stage("stats","Ready: "+key);
    const hit=chain.sample(key,raw,now,active);
    if(!hit)return;
    feedbackRevision++;
    stages.lastKill={style:active.id,time:now,total:raw,delta,count:hit.count,tier:hit.tier.kills};
    playTier(hit.tier,"audio");
    lastHit={owner:identity(pc),count:hit.count,timing:null,retryAt:0,retryUntil:0,attempts:0};
    drawMission(now);
}
function visualFailure(hit,error){
    const now=Date.now();
    // Slow first-use widget construction must not consume the recovery window.
    if(!hit.retryUntil)hit.retryUntil=now+900;
    const deadline=hit.timing?hit.timing.until:hit.retryUntil;
    hit.retryAt=hit.attempts<3 && now+100<deadline ? now+100 : 0;
    stage("hud","Mission feedback failed: "+String(error)+(hit.retryAt?" (retrying)":""));
}
function drawMission(now){
    const hit=lastHit;
    if(!hit || !usable(pc) || identity(pc)!==hit.owner)return;
    hit.attempts++;hit.retryAt=0;
    const tier=tierForCount(active.tiers,hit.count);
    const firstDisplay=stages.hud!=="Mission feedback submitted";
    try{
        hit.timing=hud.show(pc,tier,hit.count,active.counter,active,{timing:hit.timing});
        hit.attempts=0;
        if(hit.timing.numbersError)stage("numbers","Using text counter: "+hit.timing.numbersError);
        else if(stages.numbers)stages.numbers="Ready";
        stages.hud="Mission feedback submitted";
    }catch(e){visualFailure(hit,e);return;}
    if(firstDisplay || now-diagnosticAt>=3000){diagnosticAt=now;report("Mission kill ×"+hit.count);}
}
RegisterLoadMapPreHook(()=>{
    travel=true;feedbackRevision++;resetMission();
    delete stages.lastKill;delete stages.source;delete stages.stats;delete stages.audio;
    stages.hud="Waiting for mission kill";
    try{hub.reset(true);}catch(e){stage("hub","Map reset failed: "+String(e));}
    try{hud.reset(true);}catch(e){stage("hud","Map reset failed: "+String(e));}
});
RegisterLoadMapPostHook(()=>{travel=false;resetMission();lastLookup=lastPoll=lastHub=0;});
setInterval(()=>budget(2200,()=>{
    if(travel)return;
    const now=Date.now();
    if(now-lastCatalog>=2500){
        lastCatalog=now;flushSettings();
        try{loadCatalog();}catch(e){report("Catalog: "+e);}
    }
    if(active && now-lastPoll>=100){lastPoll=now;try{sample(now);}catch(e){stage("stats","Kill source error: "+String(e));}}
    if(lastHit && lastHit.retryAt && now>=lastHit.retryAt){
        if(now<(lastHit.timing?lastHit.timing.until:lastHit.retryUntil))drawMission(now);
        else lastHit.retryAt=0;
    }
    try{hud.tick(Date.now());}
    catch(e){if(lastHit && lastHit.timing && Date.now()<lastHit.timing.until && !lastHit.retryAt)visualFailure(lastHit,e);else stage("preview","HUD frame failed: "+String(e));}
    try{hub.flush();}catch(e){stage("preview","Mod Hub update failed: "+String(e));}
    if(now-lastHub>=2500){lastHub=now;try{stage("hub",hub.ensure(pc));}catch(e){stage("hub",String(e));}}
    try{pageHUD.tick(Date.now());}catch(e){stage("preview","Mod Hub animation failed: "+String(e));}
}),25);
report("JS loaded");
