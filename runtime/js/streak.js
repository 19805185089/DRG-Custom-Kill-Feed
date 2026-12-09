export function tierForCount(tiers,count){
    let tier=tiers[0];
    for(const next of tiers){if(next.kills>count)break;tier=next;}
    return tier;
}
export function counter(){
    let actor=null,total=0,count=0,last=-Infinity;
    return {
        clear(){actor=null;total=count=0;last=-Infinity;},
        sample(key,value,now,style){
            if(!Number.isSafeInteger(value)||value<0) return null;
            if(actor!==key||value<total){actor=key;total=value;count=0;last=-Infinity;return null;}
            const change=value-total;total=value;
            if(!change) return null;
            count=(now-last>=style.windowMs?0:count)+change;
            last=now;
            return {tier:tierForCount(style.tiers,count),count};
        }
    };
}

export function hasWeakpoint(style){
    return !!(style?.weakpoint || style?.weakpointTiers?.length);
}

export function weakpointSources(style,ordinary,count){
    const tiers=style.weakpointTiers;
    const legacy=style.weakpoint;
    const selected=tiers?.[0]?.kills<=count?tierForCount(tiers,count):legacy;
    if(!selected)return null;
    const choices=[selected,legacy,ordinary];
    const visual=choices.find(t=>t?.ms?.length) ?? ordinary;
    const tint=visual!==ordinary && typeof style.weakpointTint==="string" &&
        /^#[a-f0-9]{6}$/i.test(style.weakpointTint) ? style.weakpointTint : undefined;
    return {selected,visual,tint,
        sound:choices.find(t=>t?.soundMs || t?.sound) ?? ordinary,
        music:choices.find(t=>t?.musicMs || t?.music) ?? ordinary};
}
