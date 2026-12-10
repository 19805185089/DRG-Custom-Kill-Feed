import {tr,verticalOffsetLabel} from "./locale.js";
import {userWidget,usable,game,field,instance,adapter,widget,add,identity,budget} from "./unreal.js";
import {defaultVerticalOffset,minVerticalOffset,maxVerticalOffset,hasBattlefieldCue,rowLifetimeOptions} from "./feedback.js";
import {hasWeakpoint} from "./streak.js";
import {weakpointMusic} from "./weakpoint.js";
export function createHub({getWeak,changeWeak,getStyles,getActive,choose,getEnabled,changeEnabled,getLimit,changeLimit,getMode,changeMode,getMusicVolume,changeMusicVolume,getMusicLimit,changeMusicLimit,getMusicMode,changeMusicMode,getSoundDeduplicate,changeSoundDeduplicate,getMusicDeduplicate,changeMusicDeduplicate,getVolume,changeVolume,getBattlefieldCue,hasBattlefieldVCue,changeBattlefieldCue,getLayout,changeLayout,getRowLifetime,changeRowLifetime,getScale,changeScale,getNumbers,changeNumbers,getOffsetY,changeOffsetY,preparePreview,clearPagePreview}){
    let hostId="",menuId="",unifiedMenuId="",mod=null,page=null,bindings=[],generation=0,column=null;
    // The game's timer dispatcher can stop the active interval if a callback adds another timer.
    // Keep menu work in JS and drain it on the existing game poll, outside the button delegate.
    const pending=new Map();
    function flush(){
        if(!pending.size)return;
        const now=Date.now();
        for(const [key,job] of Array.from(pending)){
            if(job.readyAt>now || pending.get(key)!==job)continue;
            pending.delete(key);
            job.run();
        }
    }
    function schedule(key,run,delay=0){
        pending.set(key,{run,readyAt:Date.now()+delay});
    }
    function releaseContents(leavingWorld){
        generation++;
        pending.clear();
        for(const id of bindings){try{UnbindDelegateCallback(id);}catch(_){}}
        bindings=[];
        clearPagePreview(leavingWorld);
    }
    function reset(leavingWorld=false){
        releaseContents(leavingWorld);
        hostId=menuId=unifiedMenuId="";mod=page=column=null;
    }
    function makePage(host,pc){
        page=userWidget(adapter("CSPage"),host,usable(pc)?pc:null);
        const scroll=widget(page,"ScrollBox");
        column=widget(page,"VerticalBox");add(scroll,column);__umgSetUserWidgetRoot(page,scroll);
        fill();
    }
    function fill(){
        const gen=generation;
        const syncControls=[];
        const box=widget(page,"SizeBox");
        // Each row owns its slot padding so collapsing the counter row also removes its gap.
        function slotPadding(slot,left,top,right,bottom){
            game(slot,"SetPadding",{Left:left,Top:top,Right:right,Bottom:bottom});
        }
        const toggle=widget(page,"CheckBox"),caption=widget(page,"TextBlock");
        game(caption,"SetText",tr("enabled"));add(toggle,caption);
        const toggleSlot=add(column,toggle);
        game(toggleSlot,"SetHorizontalAlignment",2);slotPadding(toggleSlot,12,5,16,4);
        game(toggle,"SetIsChecked",getEnabled());
        syncControls.push(()=>game(toggle,"SetIsChecked",getEnabled()));
        bind(toggle,"OnCheckStateChanged",tr("enabled"),params=>{
            const checked=params && params[0];
            if(typeof checked!=="boolean" || getEnabled()===checked)return false;
            changeEnabled(checked);
        },"initial");
        slotPadding(add(column,box),12,8,12,4);
        const mount={page,box};
        const initial=preparePreview("initial",mount);
        schedule(box,()=>{
            if(gen!==generation)return;
            try{budget(2000,initial);}catch(e){print("[Custom Kill Feed] preview",String(e));}
        });
        function bind(control,event,title,commit,previewKind,refresh,previewDelay=0){
            const delayedPreview=Symbol();
            const handle=BindDelegateCallback(control,event,(_owner,params)=>{
                if(gen!==generation)return;
                try{
                    // Save immediately so a map change cannot discard a selection.
                    if(commit && commit(params)===false)return;
                    const preview=preparePreview(previewKind,mount);
                    schedule(control,()=>{
                        if(gen!==generation)return;
                        if(refresh)budget(2000,refresh);
                        if(!previewDelay)budget(2000,preview);
                    });
                    if(previewDelay)schedule(delayedPreview,()=>{
                        if(gen===generation)budget(2000,preview);
                    },previewDelay);
                }catch(e){print("[Custom Kill Feed] "+title,String(e));}
            });
            if(!(handle>=0))throw Error("Could not bind "+title);
            bindings.push(handle);
        }
        function action(parent,title,kind){
            const button=widget(page,"Button"),text=widget(page,"TextBlock");
            game(text,"SetText",title);
            slotPadding(add(button,text),12,5,12,5);
            slotPadding(add(parent,button),0,0,8,0);
            bind(button,"OnClicked",title,null,kind);
        }
        function settingField(title,control){
            const group=widget(page,"VerticalBox"),label=widget(page,"TextBlock");
            const fieldBox=widget(page,"SizeBox");
            game(label,"SetText",title);
            game(fieldBox,"SetMinDesiredHeight",34);
            // Let Slate measure the localized label at the player's actual font size.
            slotPadding(add(group,label),0,0,0,8);
            add(fieldBox,control);add(group,fieldBox);
            slotPadding(add(column,group),16,0,16,16);
            return group;
        }
        function dropdown(title,options,value,change,kind,refresh){
            const combo=widget(page,"ComboBoxString");
            const group=settingField(title,combo);
            const byLabel=new Map();
            for(const [key,text] of options){
                byLabel.set(text,key);game(combo,"AddOption",text);
                if(key===value())game(combo,"SetSelectedOption",text);
            }
            syncControls.push(()=>{
                const entry=options.find(([key])=>key===value());
                if(entry)game(combo,"SetSelectedOption",entry[1]);
            });
            bind(combo,"OnSelectionChanged",title,params=>{
                const text=params && params[0];
                if(!byLabel.has(text) || byLabel.get(text)===value())return false;
                change(byLabel.get(text));
            },kind,refresh);
            return group;
        }

        function slider(title,min,max,value,change,{format=n=>n+"%",previewKind="visual"}={}){
            const line=widget(page,"HorizontalBox"),bar=widget(page,"Slider");
            const valueBox=widget(page,"SizeBox"),readout=widget(page,"TextBlock");
            game(valueBox,"SetWidthOverride",110);
            game(readout,"SetJustification",2);
            add(valueBox,readout);
            const track=add(line,bar);
            game(track,"SetSize",{SizeRule:1,Value:1});
            game(track,"SetVerticalAlignment",2);
            const caption=add(line,valueBox);
            game(caption,"SetVerticalAlignment",2);
            slotPadding(caption,12,0,0,0);
            const group=settingField(title,line);
            const steps=max-min;
            game(bar,"SetStepSize",1/steps);
            try{SetProperty(bar,"MouseUsesStep",true);}catch(_){/* The handler still rounds to the supported steps. */}
            const syncText=()=>game(readout,"SetText",format(value()));
            const sync=()=>{
                game(bar,"SetValue",(value()-min)/(max-min));
                syncText();
            };
            sync();syncControls.push(sync);
            bind(bar,"OnValueChanged",title,params=>{
                const fraction=params?.[0];
                if(!Number.isFinite(fraction))return false;
                const index=Math.max(0,Math.min(steps,Math.round(fraction*steps)));
                const next=min+index;
                if(next===value())return false;
                change(next);
            },previewKind,syncText,previewKind==="visual"?0:200);
            return group;
        }

        const actions=widget(page,"HorizontalBox");
        const actionSlot=add(column,actions);
        game(actionSlot,"SetHorizontalAlignment",2);
        slotPadding(actionSlot,12,0,12,18);
        action(actions,tr("simulate"),"hit");action(actions,tr("listen"),"sound");

        const styles=getStyles(),names=new Set(),duplicates=new Set();
        for(const style of styles){
            if(names.has(style.name))duplicates.add(style.name);
            names.add(style.name);
        }
        // Include the folder ID if two imported packs have the same display name.
        const styleOptions=styles.map(s=>[s.id,duplicates.has(s.name)?s.name+" ("+s.id+")":s.name]);
        dropdown(tr("style"),styleOptions,()=>getActive() && getActive().id,choose,"style",()=>{for(const sync of syncControls)sync();syncLayout();syncAudio();});

        if(styles.some(hasWeakpoint)){
            const weakLine=dropdown(tr("weakpoint"),[[false,tr("weakOff")],[true,tr("weakOn")]],getWeak,changeWeak,"visual");
            const syncWeak=()=>game(weakLine,"SetVisibility",hasWeakpoint(getActive())?0:1);
            syncControls.push(syncWeak);syncWeak();
        }
        const syncLayout=()=>{
            const tiled=getLayout()==="row";
            game(numbersLine,"SetVisibility",tiled?1:0);
            game(durationLine,"SetVisibility",tiled?0:1);
        };
        dropdown(tr("layout"),[["row",tr("row")],["counter",tr("counter")]],getLayout,changeLayout,"visual",syncLayout);
        const numbersLine=dropdown(tr("showCount"),[[true,tr("show")],[false,tr("hide")]],getNumbers,changeNumbers,"visual");
        const durations=rowLifetimeOptions.map(ms=>[ms,tr("secondsValue",ms/1000)]);
        const durationLine=dropdown(tr("rowDuration"),durations,getRowLifetime,changeRowLifetime,"visual");
        syncLayout();
        slider(tr("scale"),50,250,getScale,changeScale);
        slider(tr("offset"),minVerticalOffset,maxVerticalOffset,getOffsetY,changeOffsetY,
            {format:value=>verticalOffsetLabel(value,defaultVerticalOffset)});
        if(styles.some(hasBattlefieldCue)){
            const options=[["original",tr("battlefieldCueOriginal")]];
            if(hasBattlefieldVCue())options.push(["bfv",tr("battlefieldCueNew")]);
            options.push(["off",tr("weakOff")]);
            const cueLine=dropdown(tr("battlefieldCue"),options,getBattlefieldCue,changeBattlefieldCue,"cueVolume");
            const syncCue=()=>game(cueLine,"SetVisibility",hasBattlefieldCue(getActive())?0:1);
            syncControls.push(syncCue);syncCue();
        }
        slider(tr("volume"),0,100,getVolume,changeVolume,{previewKind:"cueVolume"});
        const seconds=Array.from({length:20},(_,i)=>[i+1,tr("secondsValue",i+1)]);
        const policies=[["finish",tr("finishClip")],["interrupt",tr("interruptClip")],["queue",tr("queueClip")]];
        dropdown(tr("maxSeconds"),seconds,getLimit,changeLimit,"visual");
        dropdown(tr("playMode"),policies,getMode,changeMode,"visual",syncAudio);
        const deduplicate=[[false,tr("weakOff")],[true,tr("weakOn")]];
        const soundDedup=dropdown(tr("soundDeduplicate"),deduplicate,getSoundDeduplicate,changeSoundDeduplicate,"visual");
        const musicRows=[];
        let musicDedup;
        const hasMusic=s=>s && (weakpointMusic(s) || s.tiers.some(t=>t.musicMs>0));
        if(styles.some(hasMusic)){
            musicRows.push(slider(tr("musicVolume"),0,100,getMusicVolume,changeMusicVolume,{previewKind:"musicVolume"}));
            musicRows.push(dropdown(tr("musicLimit"),seconds,getMusicLimit,changeMusicLimit,"visual"));
            musicRows.push(dropdown(tr("musicMode"),policies,getMusicMode,changeMusicMode,"visual",syncAudio));
            musicDedup=dropdown(tr("musicDeduplicate"),deduplicate,getMusicDeduplicate,changeMusicDeduplicate,"visual");
        }
        function syncAudio(){
            const visible=hasMusic(getActive());
            for(const group of musicRows)game(group,"SetVisibility",visible?0:1);
            game(soundDedup,"SetVisibility",getMode()==="queue"?0:1);
            if(musicDedup)game(musicDedup,"SetVisibility",visible && getMusicMode()==="queue"?0:1);
        }
        syncAudio();
    }
    function currentHost(name,world,lib){
        try{
            const candidate=instance(name);
            // The enumerated actor only supplies the class. Travel can leave the old actor valid.
            return usable(candidate)?game(lib,"GetActorOfClass",world,candidate.GetClass()):null;
        }catch(_){return null;}
    }
    function refreshUnifiedUI(host,pageAssigned){
        if(!usable(host))return;
        try{
            const menu=field(host,"Menu");
            if(!usable(menu))return;
            const stamp=identity(host)+"/"+identity(menu);
            if(stamp===unifiedMenuId && pageAssigned)return;
            game(host,"RegisterMod",mod);
            game(host,"RefreshPages");
            unifiedMenuId=stamp;
        }catch(e){print("[Custom Kill Feed] Unified UI refresh: "+String(e));}
    }
    return {reset,flush,rebuild(){
        if(!usable(page)||!usable(column))return;
        releaseContents(false);
        game(column,"ClearChildren");fill();
    },ensure(pc){
        const lib=StaticFindObject("/Script/Engine.Default__GameplayStatics");
        const engine=instance("GameEngine");
        const viewport=usable(engine)?field(engine,"GameViewport"):null;
        const world=usable(viewport)?viewport:pc;
        if(!usable(world))return "Waiting for current world";
        const host=currentHost("Mod_ModHub_C",world,lib);
        const unified=currentHost("MOD_UnifiedUI_C",world,lib);
        if(!usable(host) && !usable(unified) && !usable(StaticFindObject("/Game/_ModHub/IHubMod.IHubMod_C")))
            return "No compatible settings menu detected";
        const owner=usable(host)?host:world;
        const key=identity(owner);
        // The old world can leave valid-looking wrappers while destroying its widgets.
        if(hostId && hostId!==key){
            reset(true);
            print("[Custom Kill Feed] Mod Hub host changed; released the old preview");
        }
        hostId=key;
        if(!usable(mod)){
            // MintCat creates the level actor. Use full paths rather than another mod's InitCave.
            for(const name of ["InitSpacerig","InitCave"]){
                const cls=StaticFindObject("/Game/CrystalStreak/"+name+"."+name+"_C");
                if(usable(cls)){
                    const actor=game(lib,"GetActorOfClass",owner,cls);
                    if(usable(actor)){mod=actor;break;}
                }
            }
            if(!usable(mod))return "Waiting for MintCat level actor";
        }
        if(!usable(page)){
            try{makePage(owner,pc);}catch(e){resetPage();throw e;}
        }
        const pages=field(mod,"StylePages")||[];
        const pageAssigned=usable(pages[0]) && identity(pages[0])===identity(page);
        if(!pageAssigned && SetProperty(mod,"StylePages",[page])===false)throw Error("StylePages assignment failed");

        // GetModPages can now return the page even when the original Mod Hub is absent.
        // UUI can discover the actor before the JS page exists, so refresh its live menu once.
        refreshUnifiedUI(unified,pageAssigned);
        if(!usable(host))return "Settings page exposed through IHubMod";
        const ui=field(host,"Widget_ModHub");
        if(!usable(ui))return "Waiting for current Mod Hub menu";
        const list=field(ui,"MenuItemList");
        const hasMod=()=> (field(host,"RegisteredMods")||[]).some(o=>usable(o)&&identity(o)===identity(mod));
        const hasRow=()=> (field(list,"MenuItems")||[]).some(item=>{
            const target=field(item,"UserMod");return usable(target)&&identity(target)===identity(mod);
        });
        const menu=usable(list)?identity(ui)+"/"+identity(list):null,registered=hasMod();
        if(menu===menuId && pageAssigned && registered && hasRow())return "Ready";
        if(!registered)game(host,"RegisterMod",mod);
        if(!hasMod())throw Error("Mod Hub has not registered Custom Kill Feed");
        if(!menu){menuId="";return "Waiting for current Mod Hub menu list";}
        if(!hasRow())game(ui,"AddModToUI",mod);
        if(!hasRow())throw Error("Waiting for Custom Kill Feed menu item");
        try{game(host,"RefreshPages");}catch(e){print("[Custom Kill Feed] Optional page refresh: "+String(e));}
        menuId=menu;print("[Custom Kill Feed] Mod Hub entry registered");return "Ready";
    }};
    function resetPage(){
        releaseContents(false);
        page=column=null;
    }
}
