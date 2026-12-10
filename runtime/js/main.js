import {usable,field,identity,localMissionPlayer,localStats,budget,lookupAPI} from "./unreal.js";
import {counter,hasWeakpoint,tierForCount} from "./streak.js";
import {createHUD} from "./hud.js";
import {createHub} from "./hub.js";

import {
    audioDefaults,playbackMode,enqueueAudio,volumeStep,displayMode,scalePercent,
    verticalOffset,defaultVerticalOffset,rowLimit,rowLifetime,defaultRowLifetimeMs,
    isBattlefieldCue,hasBattlefieldCue,battlefieldCueMode,battlefieldSound
} from "./feedback.js";
import {applyWeakpoint,weakpointMusic,weakpointTracker} from "./weakpoint.js";
const weakTracker=weakpointTracker(),weakRanks=new Set();
let weakEnabled=false;
function clearWeak(){weakTracker.reset();weakRanks.clear();}
const dir=getGameDirectory()+"/Saved/SaveGames/Mods/Custom Kill Feed";
let volume=100,layout="counter",rowLifetimeMs=defaultRowLifetimeMs,scale=150,offsetY=defaultVerticalOffset,showNumbers=true,feedbackRevision=0;
let playerRef=null,styles=[],active=null,pc=null,travel=false,lastLookup=0,lastPoll=0,lastHub=0,lastCatalog=0;
let fingerprint="",lastMessage="",lastReport=0;
let enabled=true,maxSeconds=3,playMode=audioDefaults().playMode,musicMode="finish",musicSeconds=3,musicVolume=100,audioSerial=0;
const playing={sound:null,music:null};
const waiting={sound:[],music:[]};
let soundDeduplicate=false,musicDeduplicate=false,battlefieldCue="original",battlefieldVCue=null;
const profiles=new Map();
const pendingSettings=new Map(),editedSettings=new Set();
const stages={lookup:lookupAPI()};
const hubPollMs=2500;
let hubRetryMs=hubPollMs;
const makeHUD=()=>createHUD(dir,()=>layout,()=>scale,()=>showNumbers,()=>offsetY,()=>rowLifetimeMs);
const hud=makeHUD(),pageHUD=makeHUD(),chain=counter();
function readSetting(file, fallback, normalize){
    if(editedSettings.has(file))return fallback;
    try{
        const raw=readFile(dir+"/"+file);
        return raw ? normalize(JSON.parse(raw)) : fallback;
    }catch(_){return fallback;}
}
function applyProfile(style){
    const file=profileFile(style);
    let p=profiles.get(file);
    if(!p){
        p=readSetting(file,null,value=>value);
        if(!p || typeof p!=="object")p={};
        profiles.set(file,p);
    }
    const defaults=audioDefaults(style.audioDefaults);
    enabled=p.enabled!==false;
    battlefieldCue=battlefieldCueMode(p.battlefieldCue,battlefieldVCue);
    weakEnabled=p.weakEnabled===true;
    musicVolume=volumeStep(p.musicVolume);
    musicSeconds=Number.isInteger(p.musicSeconds)?Math.min(20,Math.max(1,p.musicSeconds)):defaults.musicSeconds;
    musicMode=playbackMode(p.musicMode,defaults.musicMode);
    soundDeduplicate=typeof p.soundDeduplicate==="boolean"?p.soundDeduplicate:defaults.soundDeduplicate;
    musicDeduplicate=typeof p.musicDeduplicate==="boolean"?p.musicDeduplicate:defaults.musicDeduplicate;
    volume=volumeStep(p.volume ?? readSetting("volume.json",100,volumeStep));
    layout=displayMode(p.layout ?? readSetting("display.json","counter",displayMode));
    rowLifetimeMs=rowLifetime(p.rowLifetimeMs,style.rowLifetimeMs);
    scale=scalePercent(p.scale ?? readSetting("size.json",150,scalePercent));
    offsetY=verticalOffset(p.offsetY ?? readSetting("offset-y.json",defaultVerticalOffset,verticalOffset));
    showNumbers=(p.showNumbers ?? readSetting("show-count.json",true,value=>value!==false))!==false;
    maxSeconds=Number.isInteger(p.maxSeconds)?Math.min(20,Math.max(1,p.maxSeconds)):defaults.soundSeconds;
    playMode=playbackMode(p.playMode,defaults.playMode);
}
function profileFile(style){return "style-"+encodeURIComponent(style.id)+".json";}
function saveProfile(){
    if(!active)return;
    const file=profileFile(active),values={enabled,...(hasWeakpoint(active)?{weakEnabled}:{}),...(hasBattlefieldCue(active)?{battlefieldCue}:{}),musicVolume,musicSeconds,musicMode,musicDeduplicate,soundDeduplicate,volume,layout,rowLifetimeMs,scale,offsetY,showNumbers,maxSeconds,playMode};
    profiles.set(file,values);saveSetting(file,values);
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
function changeOffsetY(value){offsetY=verticalOffset(value);saveProfile();}
function changeNumbers(value){showNumbers=value;saveProfile();}
function changeScale(value){scale=scalePercent(value);saveProfile();}
function changeLayout(value){layout=displayMode(value);saveProfile();}
function changeRowLifetime(value){
    const next=rowLifetime(value),now=Date.now(),limit=Math.min(rowLifetimeMs,next);
    if(lastHit)lastHit.hits=lastHit.hits.filter(hit=>now-hit.at<limit);
    demoHits=demoHits.filter(hit=>now-hit.at<limit);
    rowLifetimeMs=next;
    saveProfile();
}
function audioCommand(track,folder="",level=0){
    const now=Date.now(),cmd={id:now+"-"+(++audioSerial),at:now,folder,volume:level};
    const file=track==="music"?"command.json":"sound.json";
    if(writeFile(dir+"/music-control/"+file,JSON.stringify(cmd))===false)throw Error(track+" command could not be written");
}
function stopTrack(track){
    if(!playing[track])return;
    audioCommand(track);
    playing[track]=null;
}
function clearAudioQueue(track){waiting[track].length=0;}
function stopPlayback(){
    for(const track of ["sound","music"]){clearAudioQueue(track);stopTrack(track);}
}
function checkPlayback(now){
    for(const track of ["sound","music"]){
        const cue=playing[track];
        if(cue){
            const elapsed=now-cue.start;
            if(elapsed>=cue.duration)playing[track]=null;
            else if(elapsed>=(track==="music"?musicSeconds:maxSeconds)*1000)stopTrack(track);
        }
        if(!playing[track] && waiting[track].length)startTrack(track,waiting[track].shift());
    }
}
function changeVolume(value){
    volume=volumeStep(value);saveProfile();
    if(!volume){clearAudioQueue("sound");stopTrack("sound");}
}
function changeBattlefieldCue(value){
    battlefieldCue=value;saveProfile();
    waiting.sound=waiting.sound.filter(cue=>!isBattlefieldCue(cue.key,battlefieldVCue));
    if(isBattlefieldCue(playing.sound?.key,battlefieldVCue))stopTrack("sound");
}
function changeLimit(value){maxSeconds=value;saveProfile();checkPlayback(Date.now());}
function changeMode(value){playMode=value;clearAudioQueue("sound");saveProfile();}
function changeMusicVolume(value){musicVolume=volumeStep(value);saveProfile();if(!musicVolume){clearAudioQueue("music");stopTrack("music");}}
function changeMusicLimit(value){musicSeconds=value;saveProfile();checkPlayback(Date.now());}
function changeMusicMode(value){musicMode=value;clearAudioQueue("music");saveProfile();}
function changeSoundDeduplicate(value){soundDeduplicate=value;clearAudioQueue("sound");saveProfile();}
function changeMusicDeduplicate(value){musicDeduplicate=value;clearAudioQueue("music");saveProfile();}
function changeEnabled(value){
    enabled=value;saveProfile();feedbackRevision++;
    stopPlayback();resetMission();hud.reset(false);clearPagePreview(false);
    if(enabled && active && !travel)sample(Date.now());
}
function stage(key,value){if(stages[key]!==value){stages[key]=value;report(key+": "+value);}}
function report(message){
    const now=Date.now();
    if(message===lastMessage && now-lastReport<30000)return;
    lastMessage=message;lastReport=now;
    print("[Custom Kill Feed] "+message);
    try{writeFile(dir+"/runtime.json",JSON.stringify({version:"1.1.1",message,time:now,active:active&&active.id,enabled,maxSeconds,playMode,musicSeconds,musicMode,musicVolume,volume,layout,rowLifetimeMs,scale,offsetY,showNumbers,stages}));}catch(_){}
}
function choose(id){
    const picked=styles.find(s=>s.id===id);if(!picked)return;
    const wasEnabled=enabled;
    clearWeak();stopPlayback();active=picked;applyProfile(active);
    if(wasEnabled!==enabled){
        resetMission();hud.reset(false);clearPagePreview(false);
        if(enabled && !travel)sample(Date.now());
    }
    saveSetting("selected.json",id);
    report("Selected "+id);
}
function startTrack(track,{tier,diagnostic,key}){
    const music=track==="music",level=music?musicVolume:volume;
    try{
        const folder=(music?tier.musicFolder:tier.soundFolder)||tier.folder;
        audioCommand(track,folder,level);
        stages[diagnostic]="Submitted: "+folder;
        playing[track]={start:Date.now(),duration:(music?tier.musicMs:tier.soundMs)||Infinity,key};
    }catch(e){stage(diagnostic,"Sound failed: "+String(e));}
}
function playTier(tier,diagnostic,force=false,only=null){
    if(!enabled)return;
    const now=Date.now();
    checkPlayback(now);
    for(const track of ["sound","music"]){
        if(only && only!==track)continue;
        const music=track==="music";
        if(music && !tier.musicMs)continue;
        const mode=music?musicMode:playMode,level=music?musicVolume:volume;
        const key=music?diagnostic+"Music":diagnostic;
        const cue=music?tier:battlefieldSound(tier,battlefieldCue,battlefieldVCue);
        if(!level || !cue){stages[key]="Muted";continue;}
        const task={tier:cue,diagnostic:key,key:music?cue.musicKey:cue.soundKey};
        if(force)clearAudioQueue(track);
        if(playing[track] && !force && mode!=="interrupt"){
            if(mode==="queue")stages[key]=enqueueAudio(waiting[track],task,playing[track].key,music?musicDeduplicate:soundDeduplicate)?"Queued":"Skipped";
            else stages[key]="Finishing current clip";
            continue;
        }
        startTrack(track,task);
    }
}
// Coalesce only matching preview types; a volume click must not cancel a pending resize.
let visualRequest=0,soundRequest=0,lastHit=null,demoCount=0,lastDemoAt=-Infinity,demoHits=[];
function appendRowHits(previous,count,delta,at){
    const hits=count===delta?[]:previous.filter(hit=>at-hit.at<rowLifetimeMs);
    for(let rank=Math.max(count-delta+1,count-rowLimit+1);rank<=count;rank++)hits.push({rank,at});
    return hits.slice(-rowLimit);
}
function clearPagePreview(leavingWorld){
    visualRequest++;soundRequest++;demoCount=0;lastDemoAt=-Infinity;demoHits=[];
    pageHUD.reset(leavingWorld);
}
function preparePreview(kind,mount){
    const revision=feedbackRevision;
    const audioOnly=["sound","cueVolume","musicVolume"].includes(kind);
    const visual=audioOnly?0:++visualRequest;
    const sound=(audioOnly || kind==="style" || kind==="hit")?++soundRequest:0;
    if(kind==="hit" && active){
        const now=Date.now();
        demoCount=now-lastDemoAt>=active.windowMs?1:demoCount+1;
        lastDemoAt=now;
        demoHits=appendRowHits(demoHits,demoCount,1,now);
    }
    return ()=>{
        if(travel || !active || !enabled)return;
        const now=Date.now(),count=demoCount||1,tier=tierForCount(active.tiers,count);
        const live=lastHit && ((lastHit.timing && now<lastHit.timing.until) || (lastHit.retryAt && now<lastHit.retryUntil));
        if(sound && sound===soundRequest && revision===feedbackRevision && (kind!=="style" || !live))
            playTier(kind==="musicVolume" && !tier.musicMs ? active.tiers.find(t=>t.musicMs) || weakpointMusic(active) || tier : tier,
                "previewSound",audioOnly || kind==="style",kind==="musicVolume"?"music":kind==="cueVolume"?"sound":null);
        if((kind==="style" || kind==="visual") && revision===feedbackRevision && live && lastHit.timing && !lastHit.retryAt)
            drawMission(now);
        if(!visual || visual!==visualRequest || !usable(mount.page) || !usable(mount.box))return;
        try{pageHUD.show(pc,tier,count,active.counter,active,{mount,pinned:true,demo:true,still:kind==="initial",hits:demoHits});}
        catch(e){stage("preview","Mod Hub preview failed: "+String(e));}
    };
}
const hub=createHub({
    getWeak:()=>weakEnabled,changeWeak:value=>{clearWeak();weakEnabled=value;saveProfile();},
    getStyles:()=>styles,getActive:()=>active,choose,getEnabled:()=>enabled,changeEnabled,
    getLimit:()=>maxSeconds,changeLimit,getMode:()=>playMode,changeMode,
    getMusicVolume:()=>musicVolume,changeMusicVolume,getMusicLimit:()=>musicSeconds,changeMusicLimit,getMusicMode:()=>musicMode,changeMusicMode,
    getSoundDeduplicate:()=>soundDeduplicate,changeSoundDeduplicate,getMusicDeduplicate:()=>musicDeduplicate,changeMusicDeduplicate,
    getVolume:()=>volume,changeVolume,getBattlefieldCue:()=>battlefieldCue,hasBattlefieldVCue:()=>!!battlefieldVCue,changeBattlefieldCue,getLayout:()=>layout,changeLayout,
    getRowLifetime:()=>rowLifetimeMs,changeRowLifetime,getScale:()=>scale,changeScale,getNumbers:()=>showNumbers,changeNumbers,
    getOffsetY:()=>offsetY,changeOffsetY,preparePreview,clearPagePreview
});
function loadCatalog(){
    const raw=readFile(dir+"/catalog.json");
    if(!raw){stage("assets","Waiting for asset preparation");return;}
    if(raw===fingerprint)return;
    const data=JSON.parse(raw);
    if(data.audioProtocol!==1){stage("assets","Waiting for updated asset preparation");return;}
    if(!Array.isArray(data.styles)||!data.styles.length){report("No valid styles: "+JSON.stringify(data.warnings));return;}
    const refreshing=!!fingerprint;
    const id=active ? active.id : readSetting("selected.json",null,value=>value);
    styles=data.styles;
    battlefieldVCue=data.battlefieldVCue?.folder && data.battlefieldVCue.soundMs>0 ? data.battlefieldVCue : null;
    const previous=active;active=styles.find(s=>s.id===id)||styles[0];
    if(!previous || previous.id!==active.id)stopPlayback();
    applyProfile(active);
    if(refreshing){
        clearAudioQueue("sound");clearAudioQueue("music");
        clearWeak();
        feedbackRevision++;hud.reset(false);
        if(lastHit && lastHit.timing && Date.now()<lastHit.timing.until)drawMission(Date.now());
    }
    hub.rebuild();fingerprint=raw;
    if(data.warnings&&data.warnings.length)print("[Custom Kill Feed] "+data.warnings.join(" / "));
    stage("assets","Ready: "+styles.map(s=>s.name).join(", "));
}
let trackedOwner=null,previousRaw=null,diagnosticAt=-Infinity;
function resetMission(){
    clearWeak();pc=playerRef=null;trackedOwner=previousRaw=null;lastHit=null;chain.clear();diagnosticAt=-Infinity;
}
function sample(now){
    const useWeakpoint=weakEnabled && hasWeakpoint(active);
    if(now-lastLookup>=1000 || !lastLookup){
        lastLookup=now;playerRef=localMissionPlayer();pc=playerRef&&playerRef.pc;
        if(useWeakpoint){
            try{
                if(!playerRef)clearWeak();
                stage("weakpoint",playerRef?weakTracker.bind(playerRef):"Waiting for local miner");
            }
            catch(e){weakTracker.reset();stage("weakpoint","Unavailable: "+e);}
        }
    }
    if(!usable(pc)){stage("stats","Waiting for local player");return;}
    const stats=localStats(playerRef);
    if(!usable(stats)){stage("stats","Waiting for PlayerStatsComponent");return;}
    const key=identity(stats),raw=field(stats,"TotalKills");
    if(!Number.isSafeInteger(raw)||raw<0){stage("stats","TotalKills unavailable");return;}
    if(trackedOwner!==key || raw<previousRaw){
        weakTracker.consume(-1,now);weakRanks.clear();trackedOwner=key;previousRaw=raw;diagnosticAt=-Infinity;lastHit=null;
        stages.source={world:playerRef.source,component:key,property:"TotalKills",baseline:raw};
    }
    const delta=raw-previousRaw;previousRaw=raw;
    stage("stats","Ready: "+key);
    const hit=chain.sample(key,raw,now,active);
    const weak=useWeakpoint && weakTracker.consume(delta,now);
    if(!hit)return;
    if(weakRanks.size){
        if(hit.count===delta)weakRanks.clear();
        else for(const rank of weakRanks)if(rank<=hit.count-rowLimit)weakRanks.delete(rank);
    }
    if(weak)weakRanks.add(hit.count);
    feedbackRevision++;
    stages.lastKill={style:active.id,time:now,total:raw,delta,count:hit.count,tier:hit.tier.kills};
    if(useWeakpoint)stages.lastKill.weakpoint=!!weak;
    playTier(weak ? applyWeakpoint(active,hit.tier,hit.count) : hit.tier,"audio");
    const hits=appendRowHits(lastHit?.hits ?? [],hit.count,delta,now);
    lastHit={owner:identity(pc),count:hit.count,hits,timing:null,retryAt:0,retryUntil:0,attempts:0};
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
    const ordinary=tierForCount(active.tiers,hit.count);
    const tier=weakRanks.has(hit.count)?applyWeakpoint(active,ordinary,hit.count):ordinary;
    const firstDisplay=stages.hud!=="Mission feedback submitted";
    try{
        hit.timing=hud.show(pc,tier,hit.count,active.counter,active,{timing:hit.timing,weakRanks,hits:hit.hits});
        hit.attempts=0;
        if(hit.timing.numbersError)stage("numbers","Using text counter: "+hit.timing.numbersError);
        else if(stages.numbers)stages.numbers="Ready";
        stages.hud="Mission feedback submitted";
    }catch(e){visualFailure(hit,e);return;}
    if(firstDisplay || now-diagnosticAt>=3000){diagnosticAt=now;report("Mission kill ×"+hit.count);}
}
RegisterLoadMapPreHook(()=>{
    stopPlayback();travel=true;feedbackRevision++;resetMission();
    delete stages.lastKill;delete stages.source;delete stages.stats;delete stages.audio;
    stages.hud="Waiting for mission kill";
    try{hub.reset(true);}catch(e){stage("hub","Map reset failed: "+String(e));}
    try{hud.reset(true);}catch(e){stage("hud","Map reset failed: "+String(e));}
});
RegisterLoadMapPostHook(()=>{
    travel=false;resetMission();lastLookup=lastPoll=lastHub=0;
    hubRetryMs=hubPollMs;
});
setInterval(()=>budget(2200,()=>{
    if(travel)return;
    const now=Date.now();
    if(now-lastCatalog>=2500){
        lastCatalog=now;flushSettings();
        try{loadCatalog();}catch(e){report("Catalog: "+e);}
    }
    checkPlayback(now);
    if(enabled && active && now-lastPoll>=100){lastPoll=now;try{sample(now);}catch(e){stage("stats","Kill source error: "+String(e));}}
    if(lastHit && lastHit.retryAt && now>=lastHit.retryAt){
        if(now<(lastHit.timing?lastHit.timing.until:lastHit.retryUntil))drawMission(now);
        else lastHit.retryAt=0;
    }
    try{hud.tick(Date.now());}
    catch(e){if(lastHit && lastHit.timing && Date.now()<lastHit.timing.until && !lastHit.retryAt)visualFailure(lastHit,e);else stage("preview","HUD frame failed: "+String(e));}
    try{hub.flush();}catch(e){stage("preview","Mod Hub update failed: "+String(e));}
    if(now-lastHub>=hubRetryMs){
        try{
            const status=hub.ensure(pc);
            const awaitingActor=status==="Waiting for MintCat level actor";
            hubRetryMs=awaitingActor && lastHub && stages.hub===status ? 2*hubPollMs : hubPollMs;
            stage("hub",status);
        }catch(e){stage("hub",String(e));}
        lastHub=Date.now();
    }
    try{pageHUD.tick(Date.now());}catch(e){stage("preview","Mod Hub animation failed: "+String(e));}
}),25);
report("JS loaded");
