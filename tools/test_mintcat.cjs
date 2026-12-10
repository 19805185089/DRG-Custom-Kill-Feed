// node --experimental-vm-modules tools/test_mintcat.cjs <deployed-js> <prepared-dir> [--timer-check|--hub-check|--menu-compat-check]
// Run the release modules; only the UE4SSL/engine boundary is simulated.
const vm=require("vm"),fs=require("fs"),path=require("path"),assert=require("assert").strict;
const [dir,saved,scenario]=process.argv.slice(2);
if(!dir||!saved)throw Error("Pass the installed js folder and prepared catalog directory");
const menuMode=scenario==="--menu-compat-check"?(process.env.CKF_MENU||"none"):"original";
const originalAvailable=menuMode==="original"||menuMode==="combined";
const unifiedAvailable=menuMode==="unified"||menuMode==="combined";

const saveDir="/game/FSD/Saved/SaveGames/Mods/Custom Kill Feed/";
const catalogText=fs.readFileSync(path.join(saved,"catalog.json"),"utf8");
const catalog=JSON.parse(catalogText).styles;
const battlefieldCueKey="c34a39340803fe8a491d635dfafae10bb31a0abf15a56337296fa84154dd6314.wav";
const style=id=>{const value=catalog.find(x=>x.id===id);assert(value,id);return value;};
const panels=[],sounds=[],levels=[],bindings=new Map(),store=new Map(),nativeTimers=[],mapEvents=[];
let now=5000,uid=1,onPre,onPost,registered=0,catalogReady=false,inCave=false;
let runningTimer=null,nestedTimers=0,stops=0;
let currentCatalog=catalogText;
let viewportWidth=1920,worldGeneration=0,controllerReady=false,pageTextureReads=0;
let levelActorReady=true,levelActorQueries=0;
const removedWidgets=[];
const brushWrites=[];
let failNextPortrait=null,failedPortraits=0,missGlyph=false;
function interruptPortrait(method,file){
    if(failNextPortrait!==method || !file.startsWith("media/"))return false;
    failNextPortrait=null;failedPortraits++;return true;
}
function obj(name,props={}){
    const id=uid++;
    return {name,props,children:[],IsValid:()=>true,GetAddress:()=>id,GetName:()=>name,AddToRoot(){},RemoveFromRoot(){}};
}
function player(name,kills){
    const stats=obj(name+"Stats",{TotalKills:kills});
    return {stats,controller:obj(name+"Controller",{PlayerState:obj(name+"State",{PlayerStatsComponent:stats})})};
}
const rig=player("Rig",16),cave=player("Cave",41);
const local=()=>inCave?cave:rig;
const viewport=obj("viewport"),engine=obj("GameEngine",{GameViewport:viewport});
const hubClass=obj("Mod_ModHub_C");
function createHubUI(){
    const widget=obj("ModHub_C",{MenuItemList:obj("List",{MenuItems:[]})});
    widget.content=obj("Mod Hub page content");attach(widget,widget.content);
    return widget;
}
function createHost(){
    const actor=obj("Mod_ModHub_C",{Widget_ModHub:createHubUI(),RegisteredMods:[]});
    actor.GetClass=()=>hubClass;
    return actor;
}
const rigHost=createHost(),caveHost=createHost();
const unifiedClass=obj("MOD_UnifiedUI_C");
const createUnifiedHost=()=>({...obj("MOD_UnifiedUI_C",{Menu:obj("Unified UI menu"),TrackedMods:[],refreshes:0}),GetClass:()=>unifiedClass});
const rigUnified=createUnifiedHost(),caveUnified=createUnifiedHost();
let host=rigHost,ui=host.props.Widget_ModHub,hubContent=ui.content;
function selectHost(){
    host=inCave?caveHost:rigHost;ui=host.props.Widget_ModHub;hubContent=ui.content;
}
const rigActor=obj("InitSpacerig"),caveActor=obj("InitCave"),pawn=obj("miner");
function detach(child){
    if(child.parent){
        child.parent.children=child.parent.children.filter(w=>w!==child);
        child.parent=null;
    }
}
function attach(parent,child){
    detach(child);parent.children.push(child);child.parent=parent;
    child.slot=obj("slot");return child.slot;
}
function openHub(){
    const actor=inCave?caveActor:rigActor;
    const page=actor.props.StylePages?.[0];
    assert(host.props.RegisteredMods.includes(actor),"mod was not registered in the current world's Mod Hub");
    assert(ui.props.MenuItemList.props.MenuItems.some(item=>item.props.UserMod===actor),
        "the current Mod Hub widget has no row for this mod");
    assert(page && page.props.world===host,"Mod Hub has no page belonging to the current world");
    attach(hubContent,page);ui.onScreen=true;ui.visibility=0;
    flush();
    return page;
}
function closeHub(){
    ui.onScreen=false;ui.visibility=1;
    for(const page of [...hubContent.children])detach(page);
}

function assetPath(virtual){
    assert(virtual.startsWith(saveDir),"wrong asset directory "+virtual);
    const rel=virtual.slice(saveDir.length);
    assert(fs.existsSync(path.join(saved,rel)),"missing "+rel);
    return rel;
}
const methods={
    SetPadding:(slot,padding)=>{slot.padding=padding;},
    SetValue:(slider,value)=>{slider.value=value;},
    SetStepSize:(slider,value)=>{slider.step=value;},
    SetAlignment:(slot,alignment)=>{slot.alignment=alignment;},
    SetAnchors:(slot,anchors)=>{slot.anchorY=anchors.Minimum.Y;},
    AddOption:(o,label)=>(o.options??=[]).push(label),
    SetSelectedOption:(o,label)=>{assert(o.options.includes(label));o.selected=label;},
    GetViewportSize:()=>({X:viewportWidth,Y:1080}),GetViewportScale:()=>1,
    GetActorOfClass:(_o,world,cls)=>{
        const caveWorld=world===caveHost || world===cave.controller || (world===viewport && inCave);
        if(cls.GetName()==="Mod_ModHub_C")return caveWorld?caveHost:rigHost;
        if(cls.GetName()==="MOD_UnifiedUI_C")return caveWorld?caveUnified:rigUnified;
        assert.notEqual(menuMode,"none","CKF tried to access a menu actor without a menu");
        levelActorQueries++;
        if(!levelActorReady)return null;
        return cls.GetName()===(caveWorld?"InitCave_C":"InitSpacerig_C")?(caveWorld?caveActor:rigActor):null;
    },
    GetLocalPlayerCharacter:()=>pawn,GetPlayerState:()=>local().controller.props.PlayerState,
    GetPlayerController:()=>local().controller,IsLocalPlayerController:o=>controllerReady && o===local().controller,
    RegisterMod:(o,mod)=>{
        if(o.GetName()==="MOD_UnifiedUI_C"){
            assert(mod.props.StylePages?.[0],"UUI received its first registration before pages were assigned");
            if(!o.props.TrackedMods.includes(mod))o.props.TrackedMods.push(mod);
        }else{o.props.RegisteredMods.push(mod);registered++;}
    },
    RefreshPages:o=>{if(o.GetName()==="MOD_UnifiedUI_C")o.props.refreshes++;},
    AddModToUI:(o,mod)=>o.props.MenuItemList.props.MenuItems.push(obj("row",{UserMod:mod})),
    AddToViewport:o=>{
        if(failNextPortrait==="attach"){
            failNextPortrait=null;failedPortraits++;return;
        }
        o.onScreen=true;o.attachedAt=now;panels.push(o);
    },
    IsInViewport:o=>!!o.onScreen,RemoveFromParent:o=>{removedWidgets.push(o);o.onScreen=false;detach(o);},
    GetOwningPlayer:o=>o.props.owner,IsVisible:o=>[0,3,4].includes(o.visibility),
    GetParent:o=>o.parent||null,
    SetRenderScale:(o,value)=>{o.scale=value.X;},SetWidthOverride:(o,width)=>{o.width=width;},
    SetHeightOverride:(o,height)=>{o.height=height;},SetStretch:(o,stretch)=>{o.stretch=stretch;},
    SetStretchDirection:(o,value)=>{o.stretchDirection=value;},
    SetText:(o,text)=>{o.text=text;},SetVisibility:(o,value)=>{o.visibility=value;},
    SetRenderOpacity:(o,value)=>{o.opacity=value;},
    SetColorAndOpacity:(image,value)=>{image.tint=value;},
    AddChild:attach,AddChildToCanvas:attach,ClearChildren:o=>{for(const w of [...o.children])detach(w);},
    ImportFileAsTexture2D:(_o,pc,file)=>{
        if(pc===local().controller){
            assert(controllerReady,"native texture import used a player before one became available");
        }else{
            assert(pc.name==="page" && pc.props.world===host && pc.props.generation===worldGeneration,
                "texture context does not belong to the current Mod Hub page");
            pageTextureReads++;
        }
        const rel=assetPath(file);
        if(interruptPortrait("import",rel))return null;
        if(missGlyph && rel.startsWith("numbers/")){missGlyph=false;return null;}
        const data=fs.readFileSync(path.join(saved,rel));
        assert.deepEqual([...data.subarray(0,8)],[137,80,78,71,13,10,26,10]);
        assert(data.readUInt32BE(16)>0 && data.readUInt32BE(20)>0,"empty PNG texture");
        return obj("texture",{file:rel});
    },
    SetBrushFromTexture:(o,tex)=>{
        if(interruptPortrait("brush",tex.props.file))throw Error("transient brush failure");
        o.props.Brush={ResourceObject:tex};brushWrites.push(o);
    }
};
const lookupAPI=process.env.CS_LOOKUP||"FindAllOf";
function lookup(name){
    if(name==="Mod_ModHub_C" && !originalAvailable || name==="MOD_UnifiedUI_C" && !unifiedAvailable)
        throw Error("Unknown class: "+name);
    const results=name==="GameEngine"?[engine]:
        name==="Mod_ModHub_C" && originalAvailable?(inCave?[rigHost,caveHost]:[rigHost]):
        name==="MOD_UnifiedUI_C" && unifiedAvailable?(inCave?[rigUnified,caveUnified]:[rigUnified]):[];
    return lookupAPI==="FindFirstOf"?results[0]||null:results;
}
const context=vm.createContext({
    Date:{now:()=>now},print:()=>{},getGameDirectory:()=>"/game/FSD",
    readFile:p=>p===saveDir+"catalog.json"?(catalogReady?currentCatalog:null):store.get(p)||null,
    writeFile:(p,v)=>{
        assert(p.startsWith(saveDir));
        if(p===saveDir+"music-control/sound.json"){
            const {folder,volume}=JSON.parse(v);
            if(folder){sounds.push(assetPath(saveDir+folder+"/sound.wav"));levels.push(volume);}
            else stops++;
        }
        store.set(p,v);return true;
    },
    setInterval:(fn,ms)=>registerTimer(fn,Math.max(10,ms),true),
    setTimeout:(fn,ms)=>registerTimer(fn,Math.max(0,ms),false),
    RegisterLoadMapPreHook:fn=>{onPre=fn;return 1;},RegisterLoadMapPostHook:fn=>{onPost=fn;return 2;},
    [lookupAPI]:lookup,
    GetProperty:(o,k)=>o.props[k],SetProperty:(o,k,v)=>{o.props[k]=v;return true;},
    StaticFindObject:p=>menuMode==="none" && (p.startsWith("/Game/_ModHub/") || p.includes("/CSPage."))?null:obj(p.split(".").pop()),
    __umgCreateUserWidget:(type,world,pc)=>obj("page",{type:type.GetName(),world,owner:pc,generation:worldGeneration}),
    __umgConstructWidget:(_o,n)=>obj(n),
    __umgSetUserWidgetRoot:(o,root)=>{o.children=[root];},
    __umgDispatchSync:(o,m,...args)=>(methods[m]||(()=>true))(o,...args),
    BindDelegateCallback:(w,k,fn)=>{bindings.set(w.GetAddress(),fn);return w.GetAddress();},
    UnbindDelegateCallback:id=>bindings.delete(id)
});
async function start(){
    nativeTimers.length=0;mapEvents.length=0;runningTimer=null;
    const mods=new Map();
    function load(fname){
        if(!mods.has(fname))mods.set(fname,new vm.SourceTextModule(fs.readFileSync(path.join(dir,fname),"utf8"),{context,identifier:fname}));
        return mods.get(fname);
    }
    const main=load("main.js");await main.link(n=>load(n.replace(/^\.\//,"")));await main.evaluate();
}
const rigMap="/Game/Maps/SpaceRig/LVL_SpaceRig",caveMap="/Game/Maps/LVL_Procedural";
function queueMap(phase,map){
    mapEvents.push({phase,map,host:"",portal:"",redirectUrl:"",error:"",hasPendingNetGame:false});
}
function leaveWorld(){
    closeHub();queueMap("pre",inCave?rigMap:caveMap);worldGeneration++;
    // Simulate UE removing the outgoing world's layers; the UObject wrappers remain valid.
    for(const w of panels)if(w.props.owner===local().controller)w.onScreen=false;
}
function arrived(){selectHost();queueMap("post",inCave?caveMap:rigMap);}
function registerTimer(fn,ms,repeats){
    // Model an affected host ceasing to fire a repeating callback after nested registration.
    // Keep this a safe JS scheduling fault, with no native memory operations.
    if(runningTimer){
        nestedTimers++;
        if(runningTimer.repeats && scenario!=="--hub-check")runningTimer.inactive=true;
    }
    const id=uid++;
    nativeTimers.push({id,fn,ms,repeats,next:now+ms,inactive:false});
    return id;
}
function advance(ms){
    now+=ms;
    // UE4SSL JSMod drains its FIFO of immutable map snapshots before processing due timers.
    for(const event of mapEvents.splice(0))(event.phase==="pre"?onPre:onPost)(event);
    const due=nativeTimers.filter(t=>!t.inactive && t.next<=now);
    for(const timer of due){
        if(timer.repeats)timer.next=now+timer.ms;
        else nativeTimers.splice(nativeTimers.indexOf(timer),1);
        runningTimer=timer;
        try{timer.fn();}finally{runningTimer=null;}
    }
}
function flush(){advance(25);}
function click(caption,runTimers=true){
    const page=(inCave?caveActor:rigActor).props.StylePages?.[0];
    if(!ui.onScreen || !hubContent.children.includes(page))openHub();
    const btn=visible(page).find(w=>w.name==="Button" && w.children[0]?.text?.includes(caption) && bindings.has(w.GetAddress()));
    assert(btn,"no active Mod Hub control for "+caption);bindings.get(btn.GetAddress())();if(runTimers)flush();
}
function select(title,label,runTimers=true){
    const page=(inCave?caveActor:rigActor).props.StylePages[0];
    if(!ui.onScreen || !hubContent.children.includes(page))openHub();
    selectFromPage(page,title,label,runTimers);
}
function selectFromPage(page,title,label,runTimers=true){
    const group=visible(page).find(w=>w.name==="VerticalBox" && w.children[0]?.text===title);
    assert(group,"missing setting "+title);
    const controls=visible(group.children[1]);
    const combo=controls.find(w=>w.name==="ComboBoxString");
    if(combo){
        assert(combo.options.includes(label),"missing dropdown option "+title+" / "+label);
        combo.selected=label;
        bindings.get(combo.GetAddress())(combo,[label,2]);
    }else{
        const slider=controls.find(w=>w.name==="Slider");
        assert(slider,"missing native slider for "+title);
        const amount=parseInt(label.match(/-?\d+/)?.[0] ?? "0",10);
        const fraction=title==="图标大小"?(amount-50)/200
            :title==="图标垂直位置"?((label==="默认位置"?10:label.startsWith("上移")?-amount:amount)+30)/50
            :amount/100;
        bindings.get(slider.GetAddress())(slider,[fraction]);
    }
    if(runTimers)advance(title.endsWith("音量")?225:25);
}
function visible(w,opacity=1,result=[]){
    if(w.visibility===1 || w.visibility===2)return result;
    opacity*=w.opacity===undefined?1:w.opacity;
    if(opacity===0)return result;
    result.push(w);
    for(const child of w.children)visible(child,opacity,result);
    return result;
}
function contains(root,target){
    return root===target || root.children.some(child=>contains(child,target));
}
function rendered(){
    const panel=panels.at(-1);
    assert(panel?.onScreen,"no on-screen panel");assert.equal(panel.props.owner,local().controller);
    return visible(panel);
}
function portraitFiles(nodes){
    return nodes.map(w=>w.props.Brush?.ResourceObject).filter(t=>t?.IsValid()).map(t=>t.props.file);
}
function visiblePortraitsInWorld(){
    return panels.filter(w=>w.onScreen && w.props.owner===local().controller)
        .flatMap(w=>portraitFiles(visible(w))).filter(f=>f.startsWith("media/"));
}
function verifyKill(kills,theme,number,volume,layout,transientFailure,textCounter=false){
    const before=sounds.length,failedBefore=failedPortraits;
    if(transientFailure){
        assert.deepEqual(visiblePortraitsInWorld(),[],"new map already had a visible portrait before the kill");
        failNextPortrait=transientFailure;
    }
    local().stats.props.TotalKills+=kills;advance(150);
    const tier=theme.tiers.filter(t=>t.kills<=number).at(-1);
    if(volume){
        assert.equal(sounds.length,before+1,"only the real kill should sound");
        assert.equal(sounds.at(-1),tier.folder+"/sound.wav");
        assert.equal(levels.at(-1),volume);
    }else assert.equal(sounds.length,before,"muted real kill played audio");
    if(transientFailure){
        assert.equal(failedPortraits,failedBefore+1,"test did not reach the transient "+transientFailure+" failure");
        // Advance the engine timer without another kill. A retry must draw without replaying audio.
    }
    for(let i=0;i<7;i++)advance(25);
    assert.equal(sounds.length,before+(volume?1:0),"a HUD retry replayed the WAV");
    verifyVisible(theme,number,layout,textCounter);
}
function verifyVisible(theme,number,layout,textCounter=false,nodes=rendered(),capacity=100){
    const tier=theme.tiers.filter(t=>t.kills<=number).at(-1);
    const files=portraitFiles(nodes);
    const portraits=files.filter(f=>f.startsWith("media/"));
    assert(portraits.length>0,"no visible portrait "+theme.name);
    assert(portraits.at(-1).startsWith(tier.folder+"/"),"wrong visible portrait "+portraits.at(-1)+" expected "+tier.folder);
    const glyphs=files.filter(f=>f.startsWith("numbers/"));
    if(layout==="counter"){
        assert.equal(portraits.length,1,"counter is not a single portrait");
        if(setting("show-count")===false){
            assert.equal(glyphs.length,0);
            assert(!nodes.some(w=>w.name==="TextBlock" && w.text?.startsWith("×")),"fallback numbers still visible");
        }else if(textCounter){
            assert.equal(glyphs.length,0);
            assert(nodes.some(w=>w.name==="TextBlock" && w.text==="×"+number),"missing fallback kill count");
        }else assert.deepEqual(glyphs,Array.from("×"+number,c=>theme.counter+"/"+(c==="×"?"10":c.padStart(2,"0"))+".png"));
    }else{
        assert.equal(glyphs.length,0,"counter leaked into row display");
        assert(portraits.length<=Math.min(number,capacity),"row drew more icons than the live streak can contain");
    }
}
function previewNodes(page){
    assert(ui.onScreen && hubContent.children.includes(page),"preview must belong to the open Mod Hub page");
    const scroll=page.children[0];assert.equal(scroll.name,"ScrollBox");
    const column=scroll.children[0];assert.equal(column.name,"VerticalBox");
    const preview=column.children.find(w=>w.name==="SizeBox" && visible(w).some(c=>c.name==="page"));
    assert(preview,"no embedded preview under the page's SizeBox");
    const control=column.children.findIndex(w=>visible(w).some(c=>c.name==="Button"));
    assert(column.children.indexOf(preview)<control,"the preview should appear above the settings controls");
    return visible(preview);
}
function hudAnchor(nodes){
    const group=nodes.find(w=>w.slot?.anchorY!==undefined);
    assert(group,"no visible anchored HUD group");return group.slot.anchorY;
}
function checkEmbeddedPreview(gray){
    const page=openHub();
    advance(150);
    const groups=visible(page).filter(w=>w.name==="VerticalBox" && w.children[0]?.name==="TextBlock" && w.children[1]?.name==="SizeBox");
    assert.deepEqual(groups.map(g=>g.children[0].text),["风格",...((catalog[0].weakpoint || catalog[0].weakpointTiers?.length)?["弱点击杀效果"]:[]),"击杀条展示","累加计数","图标大小","图标垂直位置",...(catalog[0].tiers.some(t=>t.soundKey===battlefieldCueKey)?["战地系短音"]:[]),"短提示音音量","短提示音最长播放时间","短提示音连续击杀策略"]);
    for(const group of groups){
        const slider=["图标大小","图标垂直位置","短提示音音量","背景音乐音量"].includes(group.children[0].text);
        assert(visible(group.children[1]).some(w=>w.name===(slider?"Slider":"ComboBoxString")));
        assert(group.children[0].slot.padding.Bottom>=8,"label must have a separate row and gap before its control");
        assert(group.slot.padding.Bottom>group.children[0].slot.padding.Bottom,"leave more space between settings");
    }
    const numbersGroup=groups.find(g=>g.children[0].text==="累加计数");
    let children=previewNodes(page);
    verifyVisible(catalog[0],1,"counter",false,children);
    assert(hudAnchor(children)>0.5);
    assert(pageTextureReads>0,"first page failed to render before the local player controller was ready");
    controllerReady=true;
    assert.equal(sounds.length,0,"opening the page played a kill sound");
    assert.equal(panels.length,0,"preview added a top-level viewport panel");
    select("风格",gray.name);
    verifyVisible(gray,1,"counter",false,previewNodes(page));
    select("图标大小","151%");assert.equal(setting("size"),151);
    children=previewNodes(page);
    assert(children.some(w=>Math.abs(w.scale-1.51)<1e-10),"embedded preview did not resize by 1%");
    select("图标垂直位置","上移 3%");assert.equal(setting("offset-y"),-3);
    assert(hudAnchor(previewNodes(page))<0.5,"embedded preview did not move to its new offset");
    select("图标垂直位置","默认位置");
    select("图标大小","150%");assert.equal(setting("size"),150);
    // Reproduce the screenshot settings and ensure hiding the HUD number leaves its selector accessible.
    select("图标大小","125%");select("累加计数","隐藏");
    assert(visible(page).includes(numbersGroup));
    assert.equal(numbersGroup.children[1].children[0].selected,"隐藏");
    select("累加计数","显示");select("图标大小","150%");
    const realTotal=local().stats.props.TotalKills;
    for(let count=1;count<=5;count++){
        const before=sounds.length;
        click("模拟击杀");advance(175);
        verifyVisible(gray,count,"counter",false,previewNodes(page));
        const tier=gray.tiers.filter(t=>t.kills<=count).at(-1);
        assert.equal(sounds.length,before+1,"each simulated kill should play exactly once");
        assert.equal(sounds.at(-1),tier.folder+"/sound.wav");
        assert.equal(levels.at(-1),50);
    }
    assert.equal(local().stats.props.TotalKills,realTotal,"simulated kills changed real stats");
    select("击杀条展示","平铺");
    assert(!visible(page).includes(numbersGroup),"row mode must collapse the entire count setting");
    children=previewNodes(page);
    const row=portraitFiles(children).filter(f=>f.startsWith("media/"));
    assert(row.length>=2 && row.length<=5,"page row should show recent kills within the preview width");
    assert(row.at(-1).startsWith(gray.tiers[1].folder+"/"),"row lost the fifth-kill icon");
    assert(!portraitFiles(children).some(f=>f.startsWith("numbers/")));
    select("击杀条展示","累加");verifyVisible(gray,5,"counter",false,previewNodes(page));
    advance(gray.windowMs);click("模拟击杀");advance(175);
    verifyVisible(gray,1,"counter",false,previewNodes(page));
    for(let i=0;i<4;i++)click("模拟击杀",false);
    flush();advance(175);verifyVisible(gray,5,"counter",false,previewNodes(page));
    // Replace the catalog while the previous page still has an unprocessed click.
    click("模拟击杀",false);
    const previous=previewNodes(page),sounded=sounds.length,painted=brushWrites.length;
    currentCatalog+=" ";advance(2600);flush();
    assert.equal(sounds.length,sounded,"a retired page played its deferred preview");
    assert(!brushWrites.slice(painted).some(w=>previous.includes(w)),"retired preview drew after catalog reload");
    verifyVisible(gray,1,"counter",false,previewNodes(page));
    assert.equal(setting("runtime").stages.lastKill,undefined,"simulator wrote a real mission hit");
    closeHub();advance(250);
    assert.equal(panels.length,0,"closing the Hub left a preview in the game viewport");
    assert.deepEqual(visiblePortraitsInWorld(),[]);
}
function setting(name){
    const fields={"display":"layout","size":"scale","offset-y":"offsetY","show-count":"showNumbers","volume":"volume"};
    if(fields[name]){
        const id=JSON.parse(store.get(saveDir+"selected.json")||"null") || catalog[0].id;
        return JSON.parse(store.get(saveDir+"style-"+id+".json")||"{}")[fields[name]];
    }
    return JSON.parse(store.get(saveDir+name+".json"));
}
async function run(){
    for(const style of catalog)store.set(saveDir+"style-"+style.id+".json",JSON.stringify({playMode:"interrupt"}));
    store.set(saveDir+"volume.json","50");await start();advance(150);
    catalogReady=true;advance(2600);assert.equal(registered,1);
    const gray=style("fate-gray"),dog=style("big-dog"),elf=style("frieren");

    checkEmbeddedPreview(gray);
    openHub();
    // Select in the rig and then traverse the actual map hooks, not a direct HUD call.
    select("风格",gray.name);assert.equal(setting("selected"),gray.id);
    leaveWorld();const rigSounds=sounds.length;inCave=true;advance(300);arrived();advance(150);
    assert.equal(sounds.length,rigSounds,"travel or first sample emitted a kill");
    verifyKill(1,gray,1,50,"counter","import");

    const cavePage=openHub(),realPanel=panels.at(-1),realCount=local().stats.props.TotalKills;
    click("模拟击杀");click("模拟击杀");advance(175);
    verifyVisible(gray,2,"counter",false,previewNodes(cavePage));
    verifyVisible(gray,1,"counter");
    assert.equal(panels.at(-1),realPanel,"page test replaced the real kill HUD");
    assert.equal(local().stats.props.TotalKills,realCount);
    closeHub();verifyVisible(gray,1,"counter");

    // Visit the settings controls in one cave. The active streak must carry across styles.
    let count=1;
    for(const theme of [dog,elf,style("00-ds-girl"),style("rimuru-slime"),gray,dog]){
        const audioBefore=sounds.length;
        select("风格",theme.name);assert.equal(setting("selected"),theme.id);
        verifyVisible(theme,count,"counter");
        assert.equal(sounds.length,audioBefore,"style click replayed the active kill");
        verifyKill(1,theme,++count,50,"counter");
    }

    // Changing settings and previewing must not become extra kills or reset the real streak.
    const beforeToggle=sounds.length;
    assert.equal(hudAnchor(rendered()),0.76);
    select("图标垂直位置","上移 20%");assert.equal(setting("offset-y"),-20);
    assert(Math.abs(hudAnchor(rendered())-0.46)<1e-8);
    assert(hudAnchor(previewNodes(cavePage))<0.5);
    select("累加计数","隐藏");assert.equal(setting("show-count"),false);
    verifyVisible(dog,count,"counter");
    verifyVisible(dog,1,"counter",false,previewNodes(cavePage));
    assert.equal(sounds.length,beforeToggle);
    verifyKill(1,dog,++count,50,"counter");
    select("累加计数","显示");verifyVisible(dog,count,"counter");
    const beforeVisualPreview=sounds.length;
    select("击杀条展示","平铺");assert.equal(setting("display"),"row");
    select("图标大小","175%");assert.equal(setting("size"),175);
    select("图标垂直位置","下移 15%");
    assert(Math.abs(hudAnchor(rendered())-0.81)<1e-8);
    assert(hudAnchor(previewNodes(cavePage))>0.5);
    assert.equal(sounds.length,beforeVisualPreview,"size or layout preview played sound");
    verifyVisible(dog,count,"row");
    assert(rendered().some(w=>w.scale===1.75),"on-screen row did not resize");
    select("短提示音音量","40%");assert.equal(setting("volume"),40);
    click("试听");
    verifyKill(3,dog,count+=3,40,"row");
    assert(rendered().some(w=>w.scale===1.75),"row scale not applied");
    select("击杀条展示","累加");assert.equal(setting("display"),"counter");
    select("图标大小","150%");assert.equal(setting("size"),150);
    verifyVisible(dog,count,"counter");
    assert(rendered().some(w=>w.scale===1.5),"on-screen counter did not resize");
    verifyKill(1,dog,++count,40,"counter");
    assert(rendered().some(w=>w.scale===1.5),"counter scale not applied");

    select("短提示音音量","0%");assert.equal(setting("volume"),0);
    const silent=sounds.length;click("试听");assert.equal(sounds.length,silent);
    verifyKill(1,dog,++count,0,"counter");
    select("短提示音音量","100%");verifyKill(1,dog,++count,100,"counter");
    // A still-valid detached widget must be recreated on the next real kill.
    const detached=panels.at(-1);detached.onScreen=false;
    verifyKill(1,dog,++count,100,"counter");assert.notEqual(panels.at(-1),detached);
    advance(3600);verifyKill(1,dog,1,100,"counter");

    // A click immediately before travel must persist even when the old page's preview timer is delayed.
    select("累加计数","隐藏",false);
    select("风格",elf.name,false);assert.equal(setting("selected"),elf.id);
    select("短提示音音量","90%",false);assert.equal(setting("volume"),90);
    select("击杀条展示","平铺",false);assert.equal(setting("display"),"row");
    select("图标大小","175%",false);assert.equal(setting("size"),175);
    const pending=sounds.length;leaveWorld();inCave=false;advance(250);arrived();advance(150);
    const brushBefore=brushWrites.length;flush();
    assert.equal(sounds.length,pending,"expired cave preview played on the rig");
    const nextPage=rigActor.props.StylePages[0];
    assert(brushWrites.slice(brushBefore).every(w=>contains(nextPage,w)),
        "a travel timer drew outside the new rig settings page");
    verifyKill(1,elf,1,90,"row","brush");

    // Also cover a real restart with persisted values after proving all real-time changes.
    await start();advance(3000);
    verifyKill(1,elf,1,90,"row");
    assert.equal(hudAnchor(rendered()),0.76,"another style inherited the dog offset");
    select("图标垂直位置","默认位置");assert.equal(hudAnchor(rendered()),0.76);
    assert(rendered().some(w=>w.scale===1.75));
    assert.equal(setting("show-count"),true);
    // A silent AddToViewport rejection must recover, even while a missing counter glyph requires text.
    select("击杀条展示","累加");
    verifyVisible(elf,1,"counter");select("累加计数","显示");
    leaveWorld();inCave=true;advance(250);arrived();advance(150);
    flush(); // complete the new page's initial render before injecting a mission glyph failure
    missGlyph=true;verifyKill(1,elf,1,90,"counter","attach",true);
    assert.equal(missGlyph,false,"fallback didn't encounter the missing glyph");
    assert.match(setting("runtime").stages.numbers,/Using text counter/);

    // Refreshing a live feedback cannot restart its original display timer, even when changing layout.
    const endsAt=panels.at(-1).attachedAt+Math.max(900,elf.tiers[0].ms.reduce((a,b)=>a+b,0));
    openHub();advance(endsAt-100-now);verifyVisible(elf,1,"counter",true);
    select("风格",dog.name);select("图标大小","175%");select("击杀条展示","平铺");
    verifyVisible(dog,1,"row");
    advance(101);assert.deepEqual(visiblePortraitsInWorld(),[],"settings extended the real kill's display window");

    // H can replace its settings widget and menu list while its host actor stays alive.
    closeHub();const priorWidget=ui;
    host.props.Widget_ModHub=createHubUI();selectHost();
    assert.notEqual(ui,priorWidget);
    const nextList=ui.props.MenuItemList;ui.props.MenuItemList=null;
    advance(2600);ui.props.MenuItemList=nextList;assert.equal(nextList.props.MenuItems.length,0);
    advance(2600);const replacement=openHub();click("模拟击杀");
    verifyVisible(dog,1,"row",false,previewNodes(replacement));
    assert.equal(ui.props.MenuItemList.props.MenuItems.filter(item=>item.props.UserMod===caveActor).length,1,
        "the replacement widget must have exactly one current mod row");

    closeHub();caveActor.props.StylePages=[];nextList.props.MenuItems=[];
    advance(2600);assert.equal(openHub(),replacement,"failed to restore page and row on the same menu");
    assert.equal(nextList.props.MenuItems.length,1);
    assert.equal(nestedTimers,0,"Mod Hub registered a native timer while handling a native timer");

    select("击杀条展示","累加");
    for(const [id,top] of [["crossfire-classic",8],["valorant-classic",5]]){
        const theme=catalog.find(s=>s.id===id);
        if(!theme)continue; // These styles are optional user-installed extensions.
        assert.deepEqual(theme.tiers.map(t=>t.kills),Array.from({length:top},(_,i)=>i+1));
        select("风格",theme.name);
        advance(theme.windowMs);
        for(let n=1;n<=top+1;n++){
            click("模拟击杀");advance(175);
            verifyVisible(theme,n,"counter",false,previewNodes(replacement));
            const tier=theme.tiers[Math.min(n,top)-1];
            assert.equal(sounds.at(-1),tier.folder+"/sound.wav");
            assert.equal(levels.at(-1),50);
        }
    }
    console.log("Hub passed: style selection, tier playback, audio, hot settings, map travel and independent HUDs.");
}
async function timerCheck(){
    store.set(saveDir+"style-"+catalog[0].id+".json",JSON.stringify({playMode:"interrupt"}));
    catalogReady=controllerReady=true;
    await start();advance(150);advance(150);
    assert.equal(registered,1,"rig settings page not registered");
    assert.equal(panels.length,0,"game viewport changed before opening H or killing");
    // Both hooks can be delivered on the same event-loop tick. No Mod Hub UI is opened.
    leaveWorld();inCave=true;arrived();advance(150);
    assert.equal(sounds.length,0,"map transition emitted feedback before the first real kill");
    const oldTotal=cave.stats.props.TotalKills;
    for(let i=1;i<=5;i++){
        cave.stats.props.TotalKills++;advance(150);
    }
    advance(175); // finish the normal threshold transition
    assert.equal(sounds.length,5,
        "No-H cave test: real stats "+oldTotal+"→"+cave.stats.props.TotalKills+", WAVs "+sounds.length+
        ", visible portraits "+visiblePortraitsInWorld().length+", nested native timers "+nestedTimers);
    verifyVisible(catalog[0],5,"counter");
    assert.equal(nestedTimers,0,"registered a new native timer inside a timer callback");
    assert.equal(nativeTimers.filter(t=>t.repeats).length,1,"unexpected recurring timers");
    console.log("No-H map travel: five real kills emitted five WAVs and tier-five portrait, one native interval, zero nested timers.");
}
async function hubCheck(){
    // Keep native timers healthy here: this is an independent check of map-specific H registration.
    catalogReady=controllerReady=true;
    await start();advance(150);advance(150);openHub();
    leaveWorld();inCave=true;arrived();advance(150);advance(150);
    verifyKill(1,catalog[0],1,100,"counter");
    const total=cave.stats.props.TotalKills;
    const page=openHub();click("模拟击杀");advance(175);
    verifyVisible(catalog[0],1,"counter",false,previewNodes(page));
    assert.equal(cave.stats.props.TotalKills,total);
    assert.equal(host,caveHost);assert(rigHost.IsValid());
    console.log("Independent H check: mission kill reached the viewport and the new cave menu registered a working preview while the old rig host remained available.");
}
async function debriefCheck(){
    catalogReady=controllerReady=true;
    inCave=true;selectHost();
    await start();advance(150);
    const oldPage=openHub();
    const oldControls=visible(oldPage).filter(w=>bindings.has(w.GetAddress()));
    assert(oldControls.length);
    assert(previewNodes(oldPage).some(w=>w.name==="Image"));

    // The outgoing UObjects remain valid when the host changes before a map hook.
    closeHub();inCave=false;selectHost();worldGeneration++;
    levelActorReady=false;
    const removes=removedWidgets.length;
    advance(2600);
    assert.equal(removedWidgets.length,removes,"called RemoveFromParent on the outgoing preview");
    assert(oldControls.every(w=>!bindings.has(w.GetAddress())),"outgoing callbacks remained bound");
    assert.equal(setting("runtime").stages.hub,"Waiting for MintCat level actor");
    advance(2500);
    const probes=levelActorQueries;
    advance(2500);
    assert.equal(levelActorQueries,probes,"repeated missing actors should defer the next native lookup");
    verifyKill(1,catalog[0],1,100,"counter");

    levelActorReady=true;advance(2500);
    assert.notEqual(openHub(),oldPage,"the outgoing page was reused in the replacement world");
    leaveWorld();inCave=true;arrived();advance(150);
    assert.notEqual(openHub(),oldPage);
    assert.equal(nativeTimers.filter(t=>t.repeats).length,1);
    console.log("Debrief: outgoing preview left to Unreal, missing actor lookup slowed, kill feedback and return registration passed.");
}
async function menuCompatCheck(){
    const theme=catalog[0];
    store.set(saveDir+"style-"+theme.id+".json",JSON.stringify({volume:60}));
    catalogReady=controllerReady=true;
    await start();advance(150);
    if(menuMode==="none"){
        assert.match(setting("runtime").stages.hub,/No compatible settings menu/);
        assert.equal(rigActor.props.StylePages,undefined);
    }else{
        const rigPage=rigActor.props.StylePages?.[0];
        assert.equal(rigPage?.props.type,"CSPage_C");
        if(unifiedAvailable){
            assert.deepEqual(rigUnified.props.TrackedMods,[rigActor]);
            assert.equal(rigUnified.props.refreshes,1);
        }
        if(originalAvailable)assert.equal(openHub(),rigPage);
    }

    leaveWorld();inCave=true;arrived();advance(150);
    verifyKill(1,theme,1,60,"counter");
    assert.equal(panels.at(-1).props.type,"CSOverlay_C");
    expectMenu();
    advance(2700);
    expectMenu();
    if(menuMode!=="none"){
        const page=caveActor.props.StylePages[0];
        if(!originalAvailable)attach(unifiedAvailable?caveUnified.props.Menu:obj("compatibility menu"),page);
        selectFromPage(page,"短提示音音量","70%");
        assert.equal(setting("style-"+theme.id).volume,70);
        local().stats.props.TotalKills++;
        advance(150);
        assert.equal(levels.at(-1),70);
    }
    assert.equal(nestedTimers,0);
    console.log("Menu compatibility:",menuMode,"mission visuals/audio and existing settings passed.");

    function expectMenu(){
        if(menuMode==="none"){
            assert.equal(caveActor.props.StylePages,undefined);
            assert.equal(registered,0);
            return;
        }
        const page=caveActor.props.StylePages?.[0];
        assert.equal(page?.props.type,"CSPage_C");
        assert.notEqual(page,rigActor.props.StylePages?.[0]);
        assert.equal(page.props.world,originalAvailable?caveHost:viewport);
        if(unifiedAvailable){
            assert.deepEqual(caveUnified.props.TrackedMods,[caveActor]);
            assert.equal(caveUnified.props.refreshes,1);
        }
        if(originalAvailable)assert.equal(openHub(),page);
    }
}
async function audioCheck(){
    const data=JSON.parse(currentCatalog),first=data.styles[0],other=data.styles[1];
    other.id="user-added-audio-style";
    for(const tier of other.tiers)tier.soundMs=8000;
    store.set(saveDir+"style-"+first.id+".json",JSON.stringify({playMode:"finish"}));
    for(const tier of first.tiers)tier.soundMs=8000;
    currentCatalog=JSON.stringify(data);catalogReady=controllerReady=true;
    await start();advance(150);openHub();
    function hit(delta=1){local().stats.props.TotalKills+=delta;advance(150);}
    hit();hit(4);
    assert.equal(sounds.length,1,"busy audio replayed on a threshold");
    advance(175);verifyVisible(first,5,"counter");
    advance(3050);
    assert.equal(stops,1,"default three-second limit did not stop the clip");
    assert.equal(sounds.length,1,"ignored kills were queued");
    hit();assert.equal(sounds.length,2);
    select("短提示音最长播放时间","7 秒");select("短提示音连续击杀策略","打断并播放新声音");
    hit();hit();assert.equal(sounds.length,4);
    select("风格",other.name);
    const selection=title=>visible(openHub()).find(w=>w.name==="VerticalBox" && w.children[0]?.text===title).children[1].children[0].selected;
    assert.equal(selection("短提示音最长播放时间"),"3 秒");
    assert.equal(selection("短提示音连续击杀策略"),"打断并播放新声音");
    const priorSounds=sounds.length;hit();hit();
    assert.equal(sounds.length,priorSounds+2,"a new style must restart its busy short cue");
    select("风格",first.name);
    assert.equal(selection("短提示音最长播放时间"),"7 秒");
    assert.equal(selection("短提示音连续击杀策略"),"打断并播放新声音");
    const toggle=visible(openHub()).find(w=>w.name==="CheckBox");
    bindings.get(toggle.GetAddress())(toggle,[false]);flush();
    const before=sounds.length;
    hit(10);assert.equal(sounds.length,before);
    assert.deepEqual(visiblePortraitsInWorld(),[]);
    await start();advance(2700);openHub();
    hit();assert.equal(sounds.length,before);
    const restored=visible(openHub()).find(w=>w.name==="CheckBox");
    bindings.get(restored.GetAddress())(restored,[true]);flush();
    hit();assert.equal(sounds.length,before+1);assert.equal(setting("runtime").stages.lastKill.count,1);
    console.log("Audio profiles: default interruption, saved finish policy, cap, no queue, style switch and persisted style toggle passed.");
}
async function layerCheck(){
    const data=JSON.parse(currentCatalog),layered=data.styles[0],legacy=data.styles[1];
    for(const t of layered.tiers){t.soundMs=7000;t.musicMs=9000;}
    currentCatalog=JSON.stringify(data);catalogReady=controllerReady=true;
    await start();advance(150);openHub();flush();
    const command=()=>JSON.parse(store.get(saveDir+"music-control/command.json"));
    const hit=()=>{local().stats.props.TotalKills++;advance(150);};
    const musicVisible=()=>visible(openHub()).some(w=>w.text==="背景音乐连续击杀策略");
    assert(musicVisible());
    select("背景音乐音量","77%",false);advance(75);
    assert.equal(store.get(saveDir+"music-control/command.json"),undefined,"dragging previewed before settling");
    select("背景音乐音量","83%",false);advance(199);
    assert.equal(store.get(saveDir+"music-control/command.json"),undefined,"a superseded volume was previewed");
    assert.equal(JSON.parse(store.get(saveDir+"style-"+layered.id+".json")).musicVolume,83);
    assert(visible(openHub()).some(w=>w.text==="83%"),"slider did not update its percentage");
    assert.equal(command().volume,83,"volume slider did not preview its final level");
    advance(9100);
    hit();const first=command().id;
    hit();assert.equal(sounds.length,2,"built-in short cue should restart on the next kill");assert.equal(command().id,first);
    select("背景音乐连续击杀策略","打断并播放新声音");
    select("短提示音连续击杀策略","播完当前 · 忽略新声音");
    hit();assert.equal(sounds.length,2);assert.notEqual(command().id,first);
    select("背景音乐最长播放时间","1 秒");advance(1050);
    assert.equal(command().folder,"");hit();assert(command().folder);assert.equal(sounds.length,2);
    select("风格",legacy.name);assert(!musicVisible());
    select("风格",layered.name);assert(musicVisible());
    assert.equal(JSON.parse(store.get(saveDir+"style-"+layered.id+".json")).musicSeconds,1);
    assert(visible(openHub()).some(w=>w.text==="83%"),"style switch did not restore the saved volume");
    console.log("Audio layers: independent admission, cutoff, style persistence and legacy-only UI passed.");
}
async function queueCheck(deduplicate=false){
    const data=JSON.parse(currentCatalog),style=data.styles[0];
    style.audioDefaults={playMode:"queue",musicMode:"queue",soundSeconds:1,musicSeconds:1,musicDeduplicate:deduplicate,soundDeduplicate:deduplicate};
    const source=[...new Map(catalog.flatMap(s=>s.tiers).map(t=>[t.folder,t])).values()].slice(0,8);
    const folder=k=>source[k-1].folder;
    style.tiers=source.map((tier,i)=>({
        ...tier,kills:i+1,soundMs:800,musicMs:5000,musicKey:String(Math.floor(i/3)),soundKey:String(Math.floor(i/3))
    }));
    const tracks=[];
    const write=store.set.bind(store);
    store.set=(key,value)=>{
        if(key.endsWith("music-control/command.json")){
            const {folder}=JSON.parse(value);
            if(folder)tracks.push(folder);
        }
        return write(key,value);
    };
    currentCatalog=JSON.stringify(data);catalogReady=controllerReady=true;
    await start();advance(150);openHub();flush();
    for(let i=1;i<=8;i++){local().stats.props.TotalKills++;advance(100);}
    assert.equal(sounds.length,1);
    assert.deepEqual(tracks,[folder(1)]);
    for(let i=0;i<26;i++)advance(250);
    const accepted=[1,2,3,4,5,6].map(folder);
    const expected=deduplicate?[1,4,7].map(folder):accepted;
    assert.deepEqual(sounds,expected.map(path=>path+"/sound.wav"));
    assert.deepEqual(tracks,expected);
    if(deduplicate){
        select("合并相同短提示音","关闭");
        select("合并相同背景音乐","关闭");
        const profile=JSON.parse(store.get(saveDir+"style-"+style.id+".json"));
        assert.equal(profile.soundDeduplicate,false);
        assert.equal(profile.musicDeduplicate,false);
    }
    for(let i=0;i<3;i++){local().stats.props.TotalKills++;advance(100);}
    const before=[sounds.length,tracks.length];
    leaveWorld();inCave=true;arrived();
    for(let i=0;i<22;i++)advance(250);
    assert.deepEqual([sounds.length,tracks.length],before);
    console.log("Audio queues: FIFO, both track limits, overflow and map cleanup passed.");
}
async function weakpointCheck(){
    const data=JSON.parse(currentCatalog),style=data.styles[0],ordinary=style.tiers[0];
    // An icon-only replacement uses the ordinary cue and music for this rank.
    const icon=style.weakpoint || style.tiers.at(-1);
    style.weakpoint={folder:icon.folder,ms:icon.ms,soundMs:0};
    ordinary.musicMs=9000;
    currentCatalog=JSON.stringify(data);catalogReady=controllerReady=true;
    await start();advance(150);openHub();flush();
    assert(!bindings.has(pawn.GetAddress()));
    select("弱点击杀效果","开启");advance(1100);
    const damage=(remaining,weak)=>bindings.get(pawn.GetAddress())(pawn,[null,50,1,remaining,weak,false]);
    const hit=(n)=>{local().stats.props.TotalKills+=n;advance(150);};
    const tail=()=>portraitFiles(rendered()).filter(f=>f.startsWith("media/")).at(-1);
    damage(0,true);hit(1);
    assert(tail().startsWith(icon.folder+"/"));assert.equal(sounds.at(-1),ordinary.folder+"/sound.wav");
    assert.equal(JSON.parse(store.get(saveDir+"music-control/command.json")).folder,ordinary.folder);
    select("击杀条展示","平铺");damage(10,true);hit(1);
    assert(tail().startsWith(ordinary.folder+"/"));
    assert(portraitFiles(rendered()).some(f=>f.startsWith(icon.folder+"/")),"first row slot lost its replacement");
    damage(0,true);hit(2);assert(tail().startsWith(ordinary.folder+"/"));
    assert.equal(JSON.parse(store.get(saveDir+"style-"+style.id+".json")).weakEnabled,true);
    select("弱点击杀效果","关闭");assert(!bindings.has(pawn.GetAddress()));
    console.log("Weakpoint: opt-in, icon-only inheritance, row history, mixed kills and unbind passed.");
}
async function weakpointTierCheck(){
    const data=JSON.parse(currentCatalog),style=data.styles[0],normal=style.tiers[0];
    const low=data.styles[1].tiers[0],high=data.styles[2].tiers[0];
    const cue=data.styles[3].tiers[0];
    assert.equal(new Set([normal,low,high,cue].map(t=>t.folder)).size,4,"need four distinct media folders");
    style.tiers=[normal];
    style.weakpoint={folder:low.folder,ms:low.ms,soundMs:0};
    style.weakpointTiers=[
        {kills:2,folder:cue.folder,soundMs:cue.soundMs},
        {kills:4,folder:high.folder,ms:high.ms,soundMs:0,musicMs:500}
    ];
    data.styles[1].weakpointTiers=style.weakpointTiers;
    delete data.styles[1].weakpoint;
    currentCatalog=JSON.stringify(data);catalogReady=controllerReady=true;
    await start();advance(150);openHub();flush();
    select("弱点击杀效果","开启");
    select("击杀条展示","平铺");
    advance(1100);
    const weak=()=>{
        bindings.get(pawn.GetAddress())(pawn,[null,50,1,0,true,false]);
        local().stats.props.TotalKills++;advance(150);
    };
    const icons=()=>portraitFiles(rendered()).filter(file=>file.startsWith("media/"));
    weak();assert(icons().at(-1).startsWith(low.folder+"/"));assert.equal(sounds.at(-1),normal.folder+"/sound.wav");
    weak();assert(icons().at(-1).startsWith(low.folder+"/"));assert.equal(sounds.at(-1),cue.folder+"/sound.wav");
    weak();assert(icons().at(-1).startsWith(low.folder+"/"));assert.equal(sounds.at(-1),cue.folder+"/sound.wav");
    weak();assert(icons().at(-1).startsWith(high.folder+"/"));assert.equal(sounds.at(-1),normal.folder+"/sound.wav");
    assert.equal(JSON.parse(store.get(saveDir+"music-control/command.json")).folder,high.folder);
    assert(icons().some(file=>file.startsWith(low.folder+"/")),"new tier altered earlier tiled icons");
    select("风格",data.styles[1].name);select("弱点击杀效果","开启");
    assert.equal(JSON.parse(store.get(saveDir+"style-"+data.styles[1].id+".json")).weakEnabled,true,
        "new-schema-only style did not persist the enabled switch");
    select("风格",style.name);
    assert.equal(JSON.parse(store.get(saveDir+"style-"+style.id+".json")).weakEnabled,true);
    console.log("Weakpoint tiers: threshold selection, legacy fallback, row history, partial assets and tier-only opt-in passed.");
}
async function battlefieldCueCheck(){
    const data=JSON.parse(currentCatalog),style=data.styles[0],other=data.styles.find(item=>item.id==="big-dog") || data.styles[1];
    const cue=style.tiers[0],weak=style.tiers.at(-1);
    assert.notEqual(cue.folder,weak.folder,"need a distinct dedicated weakpoint cue");
    for(const tier of style.tiers)tier.soundKey=battlefieldCueKey;
    cue.soundMs=1000;cue.musicMs=1000;
    style.weakpoint={folder:weak.folder,ms:weak.ms,soundMs:500,soundKey:"dedicated-weakpoint.wav"};
    currentCatalog=JSON.stringify(data);catalogReady=controllerReady=true;
    await start();advance(150);openHub();
    const hit=()=>{local().stats.props.TotalKills++;advance(150);};
    const row=()=>visible(openHub()).find(w=>w.name==="VerticalBox" && w.children[0]?.text==="战地系短音");
    assert(row(),"missing shared cue switch");
    assert.equal(row().children[1].children[0].selected,"战地 1");
    hit();
    assert.equal(sounds.at(-1),cue.folder+"/sound.wav");
    const beforeMusic=JSON.parse(store.get(saveDir+"music-control/command.json"));
    select("战地系短音","关闭");
    assert.equal(stops,1,"disabling did not stop the active shared cue");
    const before=sounds.length;
    hit();assert.equal(sounds.length,before);
    assert.equal(JSON.parse(store.get(saveDir+"music-control/command.json")).id,beforeMusic.id,
        "disabling the short cue stopped background music");
    assert(portraitFiles(rendered()).some(file=>style.tiers.some(tier=>file.startsWith(tier.folder+"/"))));

    select("弱点击杀效果","开启");advance(1100);
    bindings.get(pawn.GetAddress())(pawn,[null,50,1,0,true,false]);
    hit();assert.equal(sounds.at(-1),weak.folder+"/sound.wav");

    select("风格",other.name);
    if(!other.tiers.some(t=>t.soundKey===battlefieldCueKey))assert(!row(),"unrelated style received the shared cue switch");
    select("风格",style.name);
    assert.equal(row().children[1].children[0].selected,"关闭");
    assert.equal(JSON.parse(store.get(saveDir+"style-"+style.id+".json")).battlefieldCue,"off");
    if(data.battlefieldVCue){
        const alternate=data.battlefieldVCue;
        assert(row().children[1].children[0].options.includes("战地 5"));
        const beforeMusicChange=store.get(saveDir+"music-control/command.json");
        select("战地系短音","战地 5");
        assert.equal(store.get(saveDir+"music-control/command.json"),beforeMusicChange);
        hit();
        assert.equal(sounds.at(-1),alternate.folder+"/sound.wav");
        assert(portraitFiles(rendered()).some(file=>style.tiers.some(tier=>file.startsWith(tier.folder+"/"))));
        select("短提示音音量","37%");
        assert.equal(sounds.at(-1),alternate.folder+"/sound.wav");
        assert.equal(levels.at(-1),37);
        select("风格",other.name);select("风格",style.name);
        assert.equal(row().children[1].children[0].selected,"战地 5");
        assert.equal(setting("style-"+style.id).battlefieldCue,"bfv");
        select("战地系短音","战地 1");hit();
        assert(sounds.at(-1).startsWith("media/") && !sounds.at(-1).startsWith(alternate.folder+"/"));
    }else assert(!row().children[1].children[0].options.includes("战地 5"));
    console.log("Battlefield cue: default, opt-out, stop, weakpoint/music isolation, and per-style persistence passed.");
}
async function battlefieldStyleCheck(){
    const style=catalog.find(s=>s.id==="battlefield");
    assert(style?.weakpointTint,"run this test with the prepared Battlefield style");
    const {battlefieldVCue}=JSON.parse(currentCatalog);
    assert(battlefieldVCue,"fixture needs both Battlefield cues");
    store.set(saveDir+"selected.json",JSON.stringify(style.id));
    catalogReady=controllerReady=true;
    await start();advance(150);openHub();
    select("弱点击杀效果","开启");advance(1100);
    const hit=(weak=false)=>{
        if(weak)bindings.get(pawn.GetAddress())(pawn,[null,50,1,0,true,false]);
        local().stats.props.TotalKills++;advance(150);
    };
    const icon=()=>rendered().find(w=>w.name==="Image" && w.props.Brush?.ResourceObject?.props.file.includes("media/"));
    const white=undefined;
    hit();assert.equal(icon().tint,white);
    hit(true);assert(icon().tint.R>0.7 && icon().tint.G<0.06);
    assert.equal(sounds.at(-1),style.tiers[0].folder+"/sound.wav");
    hit();assert.equal(icon().tint.G,1,"the next ordinary kill must reset to white");

    select("击杀条展示","平铺");select("图标大小","50%");
    select("战地系短音","战地 5");
    advance(style.windowMs);
    hit();hit(true);
    const icons=rendered().filter(w=>w.name==="Image" && w.props.Brush?.ResourceObject?.props.file.includes("media/"));
    assert.equal(icons.length,2);
    assert.equal(icons[0].tint?.G ?? 1,1);
    assert(icons[1].tint.R>0.7 && icons[1].tint.G<0.06);
    assert.equal(sounds.at(-1),battlefieldVCue.folder+"/sound.wav");
    assert.equal(icons[0].parent.width,144,"compact spacing must preserve the icon size");
    assert(Math.abs(icons[0].parent.slot.padding.Left+25.2)<0.001);
    assert(Math.abs(icons[1].parent.slot.padding.Right+25.2)<0.001);

    const duration=()=>visible(openHub()).find(w=>w.name==="VerticalBox" && w.children[0]?.text==="图标显示时间");
    assert.deepEqual(duration().children[1].children[0].options,["0.5 秒","1 秒","1.5 秒","2 秒","2.5 秒","3 秒"]);
    assert.equal(duration().children[1].children[0].selected,"2.5 秒");
    select("图标显示时间","0.5 秒");
    assert.equal(setting("style-battlefield").rowLifetimeMs,500);
    advance(500);
    assert(!icon(),"a 0.5-second icon stayed visible");
    select("图标显示时间","3 秒");
    hit();advance(2200);
    assert(icon(),"a 3-second icon expired at the old 2-second limit");
    select("图标显示时间","0.5 秒");
    assert(!icon(),"shortening the duration should hide the old icon immediately");

    const gta=catalog.find(s=>s.id==="gta-crime-closeup");
    select("风格",gta.name);select("击杀条展示","平铺");
    assert.equal(duration().children[1].children[0].selected,"2 秒");
    hit();
    assert.equal(icon().parent.slot.padding?.Left ?? 0,0,"the other style must keep its own spacing");
    select("风格",style.name);
    assert.equal(duration().children[1].children[0].selected,"0.5 秒");
    select("击杀条展示","累加");
    assert(!duration(),"tiled duration must be hidden in counter mode");
    console.log("Battlefield style: tint, tile pitch, cue switching, and per-style duration passed.");
}
async function rowCheck(){
    const data=JSON.parse(currentCatalog);
    const theme=data.styles.find(s=>s.windowMs>1000 && s.tiers[0].ms.length>2 && s.tiers[1]?.kills>2);
    assert(theme,"need a multi-frame first tier covering two kills");
    const tier=theme.tiers[0];
    tier.ms=tier.ms.map(()=>250);
    currentCatalog=JSON.stringify(data);
    store.set(saveDir+"selected.json",JSON.stringify(theme.id));
    store.set(saveDir+"style-"+theme.id+".json",JSON.stringify({layout:"row"}));
    catalogReady=controllerReady=true;
    await start();advance(150);

    const frames=nodes=>portraitFiles(nodes).filter(file=>file.startsWith("media/"));
    const hit=()=>{local().stats.props.TotalKills++;advance(150);};
    hit();advance(275);
    const earlier=frames(rendered())[0];
    assert.equal(earlier,tier.folder+"/001.png");
    hit();
    assert.deepEqual(frames(rendered()),[earlier,tier.folder+"/000.png"],
        "adding a kill jumped the earlier icon to its last frame");
    advance(1600);
    assert.equal(frames(rendered()).length,1,"the first icon stayed past its own window");
    advance(425);
    assert.deepEqual(frames(rendered()),[],"the last icon stayed past its own window");

    const page=openHub(),tally=local().stats.props.TotalKills;
    click("模拟击杀");advance(300);click("模拟击杀");
    assert.equal(frames(previewNodes(page)).length,2);
    advance(1700);
    assert.equal(frames(previewNodes(page)).length,1,"the embedded preview reset the first icon's timer");
    advance(350);
    assert.deepEqual(frames(visible(page)),[]);
    assert.equal(local().stats.props.TotalKills,tally);

    advance(theme.windowMs);
    select("图标大小","50%");
    local().stats.props.TotalKills+=11;advance(150);
    assert.equal(frames(rendered()).length,11,"the old ten-icon cap still applies");
    const group=rendered().find(w=>w.name==="HorizontalBox" && w.slot?.anchorY!==undefined);
    assert.equal(group.slot.alignment.X,0.5,"flat row must be centered");
    assert.equal(group.slot.alignment.Y,0.5);
    select("图标大小","150%");
    assert.equal(frames(rendered()).length,8,"flat row should respect available width");
    advance(2000);
    assert.equal(frames(rendered()).length,0);
    hit();
    const expected=theme.tiers.filter(item=>item.kills<=12).at(-1);
    assert.notEqual(expected.folder,tier.folder,"need a distinct tier reachable by 12 kills");
    assert(frames(rendered())[0].startsWith(expected.folder+"/"),"visual expiry reset the streak");

    advance(theme.windowMs);
    viewportWidth=7680;
    select("图标大小","50%");
    local().stats.props.TotalKills+=120;advance(150);
    assert.equal(frames(rendered()).length,100,"a viewport that can fit 106 icons must still honor the 100-icon cap");
    advance(2000);
    assert.equal(frames(rendered()).length,0,"batched icons must also expire after two seconds");
    console.log("Centered row: 100-icon cap, width fit, independent animation, two-second expiry and separate streak timer passed.");
}
const checks=new Map([
    ["--queue-check",queueCheck],
    ["--queue-dedup-check",()=>queueCheck(true)],
    ["--weakpoint-check",weakpointCheck],
    ["--weakpoint-tier-check",weakpointTierCheck],
    ["--layer-check",layerCheck],
    ["--audio-check",audioCheck],
    ["--timer-check",timerCheck],
    ["--hub-check",hubCheck],
    ["--debrief-check",debriefCheck],
    ["--menu-compat-check",menuCompatCheck],
    ["--row-check",rowCheck],
    ["--battlefield-cue-check",battlefieldCueCheck],
    ["--battlefield-style-check",battlefieldStyleCheck]
]);
const test=scenario===undefined ? run : checks.get(scenario);
if(!test)throw Error("Unknown check: "+scenario);
test().catch(e=>{console.error(e);process.exitCode=1;});
