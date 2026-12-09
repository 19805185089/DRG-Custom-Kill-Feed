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
        ? Math.max(50,Math.min(250,Math.round(value))) : 150;
}
export const defaultVerticalOffset=10, minVerticalOffset=-30, maxVerticalOffset=20, verticalOffsetStep=1;
export function verticalOffset(value) {
    if(!Number.isFinite(value))return defaultVerticalOffset;
    return Math.max(minVerticalOffset,Math.min(maxVerticalOffset,Math.round(value)));
}
export function waveName(value) {
    const n=volumeStep(value);
    return n===0 ? null : n===100 ? "sound.wav" : "sound-"+n+".wav";
}
// The catalog uses filenames and the browser uses bare digests for the same PCM cue.
const battlefieldCueKey="c34a39340803fe8a491d635dfafae10bb31a0abf15a56337296fa84154dd6314";
export function isBattlefieldCue(key,alternate) {
    return key===battlefieldCueKey || key===battlefieldCueKey+".wav" || !!(key && key===alternate?.soundKey);
}
export function hasBattlefieldCue(style) {
    return !!style?.tiers.some(tier=>isBattlefieldCue(tier.soundKey));
}

export function battlefieldCueMode(value,alternate) {
    if(value===false || value==="off")return "off";
    return value==="bfv" && alternate ? "bfv" : "original";
}
export function battlefieldSound(tier,mode,alternate) {
    if(!isBattlefieldCue(tier.soundKey))return tier;
    if(mode==="off")return null;
    return mode==="bfv" && alternate ? alternate : tier;
}

export function transitionWeight(elapsed) {
    const t=Math.min(1,Math.max(0,elapsed/150));
    return t*t*(3-2*t);
}

export function displayMode(value) {
    return value === "row" ? "row" : "counter";
}

export const rowLimit=100, defaultRowLifetimeMs=2000;
export const rowLifetimeOptions=[500,1000,1500,2000,2500,3000];

export function rowLifetime(value, fallback) {
    if(rowLifetimeOptions.includes(value))return value;
    return rowLifetimeOptions.includes(fallback) ? fallback : defaultRowLifetimeMs;
}

export function iconLayout(percent, width, rowSpacing=100) {
    const spacing=Number.isInteger(rowSpacing) && rowSpacing>=50 && rowSpacing<=100 ? rowSpacing/100 : 1;
    const requested=144*scalePercent(percent)/100;
    const side=Number.isFinite(width) && width>0 ? Math.min(requested,width) : requested;
    const pitch=side*spacing;
    const capacity=Number.isFinite(width) && width>0 ? Math.max(1,Math.min(rowLimit,Math.floor(width/pitch))) : 1;
    return {side,pitch,capacity};
}
