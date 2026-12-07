export const maxAudioTasks = 6;

export function playbackMode(value, fallback) {
    return value === "interrupt" || value === "finish" || value === "queue" ? value : fallback;
}

export function enqueueAudio(queue, task, activeKey, deduplicate) {
    if(deduplicate && task.key && (task.key === activeKey || queue.some(item=>item.key === task.key)))return false;
    if(queue.length >= maxAudioTasks - 1)return false;
    queue.push(task);
    return true;
}

export function audioDefaults(config = {}) {
    const seconds = value => Number.isInteger(value) && value >= 1 && value <= 20 ? value : 3;
    return {
        soundSeconds: seconds(config?.soundSeconds),
        musicSeconds: seconds(config?.musicSeconds),
        playMode: playbackMode(config?.playMode,"interrupt"),
        musicMode: playbackMode(config?.musicMode,"finish"),
        soundDeduplicate: config?.soundDeduplicate === true,
        musicDeduplicate: config?.musicDeduplicate === true
    };
}

export function volumeStep(value) {
    return typeof value==="number" && Number.isFinite(value) ? Math.max(0,Math.min(100,10*Math.round(value/10))) : 100;
}
export function scalePercent(value) {
    return typeof value==="number" && Number.isFinite(value)
        ? Math.max(50,Math.min(250,25*Math.round(value/25))) : 150;
}
export const defaultVerticalOffset=10, minVerticalOffset=-30, maxVerticalOffset=20, verticalOffsetStep=5;
export function verticalOffset(value) {
    if(!Number.isFinite(value))return defaultVerticalOffset;
    const rounded=verticalOffsetStep*Math.round(value/verticalOffsetStep);
    return Math.max(minVerticalOffset,Math.min(maxVerticalOffset,rounded));
}
export function waveName(value) {
    const n=volumeStep(value);
    return n===0 ? null : n===100 ? "sound.wav" : "sound-"+n+".wav";
}
export function transitionWeight(elapsed) {
    const t=Math.min(1,Math.max(0,elapsed/150));
    return t*t*(3-2*t);
}

export function displayMode(value) {
    return value === "row" ? "row" : "counter";
}

// Reconstruct the last six kills from the streak itself. A single stats poll may
// report several kills, including kills on opposite sides of a tier threshold.
export function iconLayout(percent, width) {
    const requested=144*scalePercent(percent)/100;
    if(!Number.isFinite(width) || width<=0)return {side:requested,capacity:1};
    const side=Math.min(requested,width);
    return {side,capacity:Math.max(1,Math.min(6,Math.floor(width/side)))};
}
export function rowTiers(count, tiers, capacity=6) {
    const items=[];
    let rank=0;
    for(let k=Math.max(1,count-capacity+1);k<=count;k++){
        while(rank+1<tiers.length && tiers[rank+1].kills<=k)rank++;
        items.push(tiers[rank]);
    }
    return items;
}
