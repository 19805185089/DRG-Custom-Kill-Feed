// node --experimental-vm-modules tools/test_mission.cjs
// Exercise the real map hooks, saved layout, local-player lookup and kill counter.
// HUD submit is recorded separately so an admission failure isn't mistaken for a rendering failure.
const assert=require("assert").strict,fs=require("fs"),path=require("path"),vm=require("vm");
const directory=process.argv[2]||path.resolve(__dirname,"../runtime/js");
function obj(name,fields={}){
    return Object.assign({IsValid:()=>true,GetName:()=>name,GetAddress:()=>name},fields);
}
async function scenario(nextMode){
    const engine=obj("Engine"),viewport=obj("Viewport"),gi=obj("GameInstance"),local=obj("LocalPlayer");
    const rig=obj("rigController"),cave=obj("caveController"),remote=obj("remoteController");
    const rigStats=obj("rigStats",{TotalKills:40}),stats=obj("caveStats",{TotalKills:7});
    rig.PlayerState=obj("rigState",{PlayerStatsComponent:rigStats});
    cave.PlayerState=obj("caveState",{PlayerStatsComponent:stats});
    remote.PlayerState=obj("remoteState",{PlayerStatsComponent:obj("other",{TotalKills:50})});
    engine.GameViewport=viewport;viewport.GameInstance=gi;gi.LocalPlayers=[local];local.ViewportClient=viewport;
    let controller=rig,gameplayPC=rig,pawnPC=rig,timer,pre,post,hubArgs,now=10000,badRender=false,fieldError=false,readOnly=false,badAudio=false;
    local.PlayerController=rig;
    const mapEvents=[];let busyHub=false;
    const stored=new Map(),frames=[],sounds=[],scan=[],tiers=[{kills:1,soundMs:120,folder:"1"},{kills:5,soundMs:120,folder:"5"}];
    const style={id:"test",name:"Test",tiers,windowMs:3500};
    const context=vm.createContext({
        console,Date:{now:()=>now},getGameDirectory:()=>"/game/FSD",
        readFile:file=>file.endsWith("/catalog.json")?JSON.stringify({audioProtocol:1,styles:[style]}):stored.get(file)||null,
        writeFile:(file,v)=>{
            if(readOnly && file.endsWith("/style-test.json"))return false;
            if(file.endsWith("/sound.json")){
                if(badAudio)return false;
                const {folder}=JSON.parse(v);if(folder)sounds.push(Number(folder));
            }
            stored.set(file,v);return true;
        },print(){},
        RegisterLoadMapPreHook:fn=>{pre=fn;return 1;},RegisterLoadMapPostHook:fn=>{post=fn;return 2;},setInterval:fn=>{timer=fn;},
        FindAllInstancesOfClass(name){scan.push(name);return name==="GameEngine"?[engine]:[];},
        StaticFindObject:obj,GetProperty(o,key){if(fieldError && key==="TotalKills")throw Error("delayed replication");return o[key];},
        __umgDispatchSync(o,fn,world,idx){
            if(fn==="GetPlayerController" && o.GetName()==="pawn")return pawnPC;
            if(fn==="GetPlayerController"){assert.equal(world,viewport);assert.equal(idx,0);return gameplayPC;}
            if(fn==="IsLocalPlayerController")return o===controller;
            if(fn==="GetLocalPlayerCharacter"){assert.equal(world,viewport);return obj("pawn");}
            if(fn==="GetPlayerState" && o.GetName()==="pawn")return pawnPC.PlayerState;
            throw Error("Unexpected method "+fn);
        },
        makeHUD:(_dir,layout)=>({
            show(pc,t,n){if(badRender)throw Error("test HUD failure");frames.push({pc,t:t.kills,n,layout:layout()});return {start:now,until:now+900};},
            tick(){},reset(){},hide(){}
        }),
        makeHub:options=>{hubArgs=options;return {flush(){},rebuild(){},ensure(){
            if(busyHub){busyHub=false;now+=400;stats.TotalKills++;}
            return "Ready";
        },reset(){}};}
    });
    const modules=new Map();
    function load(file){
        if(!modules.has(file)){
            const contents=file==="hud.js"?"export const createHUD=makeHUD;":file==="hub.js"?"export const createHub=makeHub;":fs.readFileSync(path.join(directory,file),"utf8");
            modules.set(file,new vm.SourceTextModule(contents,{context,identifier:file}));
        }
        return modules.get(file);
    }
    const main=load("main.js");await main.link(n=>load(n.replace(/^\.\//,"")));await main.evaluate();
    function queueMap(phase){
        mapEvents.push({phase,map:"/Game/Maps/LVL_Procedural",host:"",portal:"",redirectUrl:"",error:"",hasPendingNetGame:false});
    }
    function tick(ms=150){
        now+=ms;
        for(const event of mapEvents.splice(0))(event.phase==="pre"?pre:post)(event);
        timer();
    }
    function diag(){const entry=[...stored].find(([p])=>p.endsWith("/runtime.json"));return JSON.parse(entry[1]);}
    tick();
    if(nextMode==="counter")hubArgs.changeLayout("row");
    readOnly=true;hubArgs.changeLayout(nextMode);frames.length=0;
    assert.equal(hubArgs.getLayout(),nextMode);assert.match(diag().stages.settings,/Save pending/);readOnly=false;
    queueMap("pre");rigStats.TotalKills=100;tick();assert.equal(frames.length,0);
    controller=cave;gameplayPC=remote;pawnPC=remote;local.PlayerController=cave;
    const killDuringRegistration=nextMode==="counter";
    busyHub=killDuringRegistration;queueMap("post");tick();
    assert.equal(frames.length,0);assert(!scan.includes("Mod_ModHub_C")); // no old rig actor, no remote stats
    assert.equal(diag().stages.source.component,"caveStats");
    assert.equal(diag().stages.source.world,"GameViewport/LocalPlayers");
    assert.equal(diag().stages.source.baseline,7,"a slow Hub registration swallowed the first cave kill");
    if(!killDuringRegistration)stats.TotalKills++;
    tick();assert.deepEqual(frames.at(-1),{pc:cave,t:1,n:1,layout:nextMode});
    assert.deepEqual(sounds,[1]);
    assert.equal(diag().stages.lastKill.delta,1);assert.equal(diag().stages.hud,"Mission feedback submitted");
    remote.PlayerState.PlayerStatsComponent.TotalKills++;tick();assert.equal(frames.length,1);
    fieldError=true;stats.TotalKills+=2;tick();fieldError=false;tick();
    assert.equal(frames.at(-1).n,3);
    badRender=true;stats.TotalKills++;tick();assert.match(diag().stages.hud,/Mission feedback failed:/);
    const sounded=sounds.length;badRender=false;tick();assert.equal(frames.at(-1).n,4);
    assert.equal(sounds.length,sounded,"visual retry replayed the kill sound");
    badAudio=true;stats.TotalKills++;tick();assert.equal(frames.at(-1).n,5);
    assert.match(diag().stages.audio,/Sound failed/);
    assert.equal(frames.at(-1).t,5);
    tick(2600);assert.equal(diag().stages.settings,"Saved");
    assert.equal(JSON.parse([...stored].find(([f])=>f.endsWith("/style-test.json"))[1]).layout,nextMode);
}
(async()=>{await scenario("row");await scenario("counter");console.log("Mission transition: both rig layouts, cave baseline, local-only ownership, transient read and independent HUD failure recovery passed.");})().catch(err=>{console.error(err);process.exitCode=1;});
