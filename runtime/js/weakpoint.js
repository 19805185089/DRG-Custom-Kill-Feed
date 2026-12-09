// Bind to the local miner only. Never use a damage notification to increment the streak.
import {usable,identity,game} from "./unreal.js";
import {weakpointSources} from "./streak.js";

export function weakpointTracker(){
    let owner=null,handle=-1,generation=0,fatalHits=0,weakAt=null;
    function clear(){fatalHits=0;weakAt=null;}
    function reset(){
        generation++;
        if(handle>=0){try{UnbindDelegateCallback(handle);}catch(_){}}
        owner=null;handle=-1;clear();
    }
    function bind(player){
        const library=StaticFindObject("/Script/FSD.Default__GameFunctionLibrary");
        const pawn=game(library,"GetLocalPlayerCharacter",player.world);
        const key=usable(pawn)?identity(pawn):null;
        if(key===owner && handle>=0)return "Listening";
        reset();
        if(!key)return "Waiting for local miner";
        const token=generation;
        handle=BindDelegateCallback(pawn,"OnDamagedEnemy",(_owner,args)=>{
            if(token!==generation || !args)return;
            // EnemyHealth, Damage, DamageModifier, HealthRemaining, IsWeakPoint, IsRadial
            const [,damage,,remaining,weak,radial]=args;
            if(!(damage>0) || !Number.isFinite(remaining) || remaining>0)return;
            fatalHits++;
            weakAt=weak===true && radial===false?Date.now():null;
        });
        owner=key;
        return handle>=0?"Listening":"Damage event unavailable";
    }
    function consume(delta,now){
        const matched=delta===1 && fatalHits===1 && weakAt!==null && now-weakAt<=250;
        if(delta!==0 || weakAt===null || now-weakAt>250)clear();
        return matched;
    }
    return {bind,consume,reset};
}

export function weakpointMusic(style){
    return style?.weakpoint?.musicMs>0 ? style.weakpoint : style?.weakpointTiers?.find(tier=>tier.musicMs>0);
}

export function applyWeakpoint(style,tier,count){
    const sources=weakpointSources(style,tier,count);
    if(!sources)return tier;
    const {visual,sound,music,tint}=sources;
    return {...tier,folder:visual.folder,ms:visual.ms,tint,
        soundFolder:sound.folder,soundMs:sound.soundMs,soundKey:sound.soundKey,
        musicFolder:music.folder,musicMs:music.musicMs,musicKey:music.musicKey};
}
