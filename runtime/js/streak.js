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
