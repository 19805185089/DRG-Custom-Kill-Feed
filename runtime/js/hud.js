import {userWidget,usable,game,adapter,widget,add,identity} from "./unreal.js";
import {waveName,transitionWeight,iconLayout} from "./feedback.js";
import {tierForCount} from "./streak.js";
import {applyWeakpoint} from "./weakpoint.js";
export function createHUD(dir,getVolume,getMode,getScale,getNumbers,getOffsetY,getRowLifetime){
    let panel=null,img,label,shown=null,frame=-1,lastCounterTexture=null;
    const textures=new Map(), frameLimit=128;
    const appliedTints=new WeakMap();
    let ownerKey=null,embedded=null;
    let under, fading=false, digits, digitFolder=null, glyphs=[],cells=[];
    let labelVisible=null, labelText=null, digitsVisible=null;
    let row=null,normal=null,rowImages=[],appliedScale=0;
    let counterSlot,rowSlot,appliedAnchorY=null;
    let viewportWidth=0,viewportHeight=0,viewportChecked=-Infinity,rowCapacity=1;
    function resize(pc,horizontal,rowSpacing){
        const now=Date.now();
        if(now-viewportChecked>=1000){
            viewportChecked=now;
            try{
                const library=StaticFindObject("/Script/UMG.Default__WidgetLayoutLibrary");
                if(usable(library)){
                    const size=game(library,"GetViewportSize",pc);
                    const dpi=game(library,"GetViewportScale",pc);
                    if(size && Number.isFinite(size.X) && size.X>0 && Number.isFinite(dpi) && dpi>0){
                        viewportWidth=size.X/dpi;viewportHeight=size.Y/dpi;
                    }
                }
            }catch(_){/* A world changing maps can temporarily have no game viewport. */}
        }
        // UE4SSL only marshals reflected FGeometry fields. Give both modes the same
        // design width so the native ScaleBox fits each to the actual column identically.
        const designWidth=embedded?Math.min(480,viewportWidth||480):0;
        const layout=iconLayout(getScale(),embedded?Math.max(1,designWidth-8):viewportWidth,rowSpacing);
        rowCapacity=layout.capacity;
        const offset=getOffsetY();
        const contentHeight=horizontal?layout.side:layout.side*168/144;
        let anchorY=0.66+offset/100;
        if(embedded){
            // Reserve one preview unit per percentage point of vertical adjustment.
            const height=Math.ceil(contentHeight)+68;
            anchorY=0.5+offset/height;
            game(embedded.surface,"SetWidthOverride",designWidth);
            game(embedded.surface,"SetHeightOverride",height);
            game(embedded.box,"SetHeightOverride",height);
        }else if(offset && viewportHeight>0){
            const margin=Math.min(0.5,contentHeight/(2*viewportHeight));
            anchorY=Math.max(margin,Math.min(1-margin,anchorY));
        }
        if(appliedAnchorY!==anchorY){
            const pivot={X:0.5,Y:anchorY};
            for(const slot of [counterSlot,rowSlot])game(slot,"SetAnchors",{Minimum:pivot,Maximum:pivot});
            appliedAnchorY=anchorY;
        }
        if(layout.side!==appliedScale){
            const scale={X:layout.side/144,Y:layout.side/144};
            game(normal,"SetRenderScale",scale);
            game(row,"SetRenderScale",scale);
            appliedScale=layout.side;
        }
        // Overlap only the transparent edges so the portrait keeps its square size.
        return 72*(layout.pitch/layout.side-1);
    }
    function frameKey(tier,index){
        return tier.folder+"/"+String(index).padStart(3,"0")+".png";
    }
    function frameTexture(pc,key){
        let tex=textures.get(key);
        textures.delete(key);
        if(!usable(tex)){
            tex=texture(pc,dir+"/"+key);
            tex.AddToRoot();
        }
        textures.set(key,tex);
        if(textures.size>frameLimit){
            const oldest=textures.keys().next().value;
            unroot(textures.get(oldest));
            textures.delete(oldest);
        }
        return tex;
    }
    function tintPortrait(image,hex){
        if(appliedTints.get(image)===hex)return;
        const toLinear=offset=>{
            if(!hex)return 1;
            const channel=parseInt(hex.slice(offset,offset+2),16)/255;
            return channel<=0.04045 ? channel/12.92 : ((channel+0.055)/1.055)**2.4;
        };
        game(image,"SetColorAndOpacity",{R:toLinear(1),G:toLinear(3),B:toLinear(5),A:1});
        appliedTints.set(image,hex);
    }
    function drawRow(state,now,firstDraw=false){
        const items=state.hits.filter(hit=>now-hit.at<state.rowLifetimeMs).slice(-rowCapacity);
        for(let i=0;i<items.length;i++){
            if(!rowImages[i]){
                const cell=widget(panel,"SizeBox"),pic=widget(panel,"Image");
                game(cell,"SetWidthOverride",144);game(cell,"SetHeightOverride",144);
                add(cell,pic);rowImages.push({cell,img:pic,slot:add(row,cell),padding:0});
            }
            const slot=rowImages[i],hit=items[i],tier=hit.tier;
            if(slot.padding!==state.rowPadding){
                const padding=state.rowPadding;
                game(slot.slot,"SetPadding",{Left:padding,Right:padding,Top:0,Bottom:0});
                slot.padding=padding;
            }
            tintPortrait(slot.img,tier.tint);
            const index=state.still?tier.ms.length-1:frameIndex(tier.ms,now-hit.at);
            const key=frameKey(tier,index);
            if((firstDraw || slot.failedKey!==key) && (slot.key!==key || !usable(slot.tex))){
                try{
                    const tex=frameTexture(state.pc,key);
                    setBrush(slot.img,tex,key);
                    slot.key=key;slot.tex=tex;slot.failedKey=null;
                }catch(e){
                    if(firstDraw)throw e;
                    slot.failedKey=key;
                    print("[Custom Kill Feed] HUD row frame failed: "+String(e));
                }
            }
            if(!slot.visible){game(slot.cell,"SetVisibility",3);slot.visible=true;}
        }
        for(let i=items.length;i<rowImages.length;i++){
            const slot=rowImages[i];
            if(slot.visible){game(slot.cell,"SetVisibility",1);slot.visible=false;}
        }
    }
    function texture(pc,path){
        try{
            const lib=StaticFindObject("/Script/Engine.Default__KismetRenderingLibrary");
            const tex=game(lib,"ImportFileAsTexture2D",pc,path);
            if(!usable(tex))throw Error("no texture returned");
            return tex;
        }catch(e){throw Error("ImportFileAsTexture2D "+path+": "+String(e));}
    }
    function setBrush(image,tex,path){
        try{
            if(game(image,"SetBrushFromTexture",tex,false)===false)throw Error("brush rejected");
        }catch(e){throw Error("SetBrushFromTexture "+path+": "+String(e));}
    }
    function unroot(tex){
        try{if(usable(tex))tex.RemoveFromRoot();}catch(_){/* A previous world may already have released the object. */}
    }
    function clearDigits(){
        for(const tex of glyphs)unroot(tex);
        for(const cell of cells)cell.tex=null;
        glyphs=[];digitFolder=null;
    }
    function setLabel(visible,text){
        if(visible && labelText!==text){game(label,"SetText",text);labelText=text;}
        if(labelVisible!==visible){game(label,"SetVisibility",visible?3:1);labelVisible=visible;}
    }
    function setDigitsVisible(visible){
        if(digitsVisible!==visible){game(digits,"SetVisibility",visible?3:1);digitsVisible=visible;}
    }
    function counter(pc,path,n){
        if(digitFolder!==path){clearDigits();digitFolder=path;}
        const text=n?"×"+n:"";
        setLabel(!path && !!n,text);
        setDigitsVisible(!!(path && n));
        if(!path || !n)return;
        for(let i=0;i<text.length;i++){
            const index=text[i]==="×"?10:Number(text[i]);
            if(!cells[i]){
                const cell=widget(panel,"SizeBox"),image=widget(panel,"Image");
                game(cell,"SetWidthOverride",16);game(cell,"SetHeightOverride",24);
                add(cell,image);add(digits,cell);cells.push({cell,image,tex:null,visible:null});
            }
            if(!usable(glyphs[index])){
                const tex=texture(pc,dir+"/"+path+"/"+String(index).padStart(2,"0")+".png");
                tex.AddToRoot();glyphs[index]=tex;
            }
            const cell=cells[i],tex=glyphs[index];
            if(cell.tex!==tex || !usable(cell.tex)){
                setBrush(cell.image,tex,path+"/"+String(index).padStart(2,"0")+".png");
                cell.tex=tex;
            }
            if(cell.visible!==true){
                game(cell.cell,"SetVisibility",3);
                cell.visible=true;
            }
        }
        for(let i=text.length;i<cells.length;i++){
            if(cells[i].visible!==false){
                game(cells[i].cell,"SetVisibility",1);
                cells[i].visible=false;
            }
        }
    }
    function preview(tier){
        const file=waveName(getVolume());
        if(!file)return "Muted";
        const path=(tier.soundFolder||tier.folder)+"/"+file;
        if(!playSoundFile(dir+"/"+path,{async:true}))throw Error("WAV playback rejected: "+path);
        return "Submitted: "+path;
    }
    function build(pc,mount){
        const view=userWidget(adapter("CSOverlay"),mount?mount.page:pc,usable(pc)?pc:null);
        const canvas=widget(view,"CanvasPanel");
        __umgSetUserWidgetRoot(view,canvas);
        const box=widget(view,"VerticalBox");
        counterSlot=game(canvas,"AddChildToCanvas",box);
        game(counterSlot,"SetAlignment",{X:0.5,Y:0.5});
        game(counterSlot,"SetPosition",{X:0,Y:0});game(counterSlot,"SetSize",{X:144,Y:168});
        normal=box;row=widget(view,"HorizontalBox");
        rowSlot=game(canvas,"AddChildToCanvas",row);
        game(rowSlot,"SetAlignment",{X:.5,Y:.5});
        game(rowSlot,"SetPosition",{X:0,Y:0});game(rowSlot,"SetAutoSize",true);
        img=widget(view,"Image");const size=widget(view,"SizeBox");
        game(size,"SetHeightOverride",144);game(size,"SetWidthOverride",144);
        const stack=widget(view,"Overlay");under=widget(view,"Image");
        // UOverlaySlot defaults to left/top and these brushes keep their intrinsic size.
        for(const image of [under,img]){
            const layer=add(stack,image);
            game(layer,"SetHorizontalAlignment",0);game(layer,"SetVerticalAlignment",0);
        }
        game(under,"SetVisibility",1);add(size,stack);add(box,size);
        digits=widget(view,"HorizontalBox");
        game(add(box,digits),"SetHorizontalAlignment",2);
        label=widget(view,"TextBlock");game(label,"SetJustification",1);add(box,label);
        game(view,"SetVisibility",1);
        if(mount){
            const fit=widget(mount.page,"ScaleBox"),surface=widget(mount.page,"SizeBox");
            // EStretch::ScaleToFit, EStretchDirection::DownOnly.
            game(fit,"SetStretch",2);game(fit,"SetStretchDirection",1);
            add(surface,view);add(fit,surface);add(mount.box,fit);
            embedded={box:mount.box,fit,surface};
        }else game(view,"AddToViewport",200);
        panel=view;ownerKey=identity(mount?mount.box:pc);appliedScale=0;
    }
    function draw(state,idx){
        const t=state.tier;
        const key=frameKey(t,idx);
        const tex=frameTexture(state.pc,key);
        setBrush(img,tex,key);tintPortrait(img,t.tint);lastCounterTexture=tex;frame=idx;
    }
    function frameIndex(ms,elapsed){
        let index=0;
        while(index<ms.length-1 && elapsed>=ms[index])elapsed-=ms[index++];
        return index;
    }
    function attachedTo(view,pc){
        if(!usable(view) || game(view,"IsInViewport")!==true)return false;
        const owner=game(view,"GetOwningPlayer");
        return usable(owner) && identity(owner)===identity(pc);
    }
    function hide(){shown=null;frame=-1;fading=false;if(usable(panel))game(panel,"SetVisibility",1);}
    function reset(travel){
        shown=null;frame=-1;fading=false;
        clearDigits();
        for(const tex of textures.values())unroot(tex);
        textures.clear();lastCounterTexture=null;
        cells=[];rowImages=[];
        labelVisible=labelText=digitsVisible=null;
        const oldPanel=embedded?embedded.fit:panel;
        embedded=panel=img=label=digits=under=row=normal=ownerKey=null;
        appliedAnchorY=counterSlot=rowSlot=null;appliedScale=0;viewportWidth=viewportHeight=0;viewportChecked=-Infinity;
        try{if(!travel && usable(oldPanel))game(oldPanel,"RemoveFromParent");}catch(_){/* Already detached. */}
    }
    return {
        preview,reset,
        hide,
        show(pc,tier,n,numbers,style,options={}){
            const demo=!!options.demo,mount=options.mount;
            if(mount && (!usable(mount.page) || !usable(mount.box)))throw Error("Mod Hub preview container is unavailable");
            const world=usable(pc)?pc:mount&&mount.page;
            // A detached rig preview can still be a valid UObject after world travel.
            if(panel){
                let attached=false;
                try{
                    attached=mount ? !!embedded && usable(panel) && ownerKey===identity(mount.box)
                        : !embedded && ownerKey===identity(pc) && attachedTo(panel,pc);
                }catch(_){}
                if(!attached)reset(false);
            }
            if(!panel){
                build(pc,mount);
                if(!mount && !attachedTo(panel,pc)){reset(false);throw Error("AddToViewport did not attach HUD to local player");}
            }
            const previous=shown;shown=null;
            const horizontal=getMode()==="row";
            const rowPadding=resize(world,horizontal,horizontal?style.rowSpacing:undefined);
            game(normal,"SetVisibility",horizontal?1:3);game(row,"SetVisibility",horizontal?3:1);
            fading=!!(!demo && !horizontal && previous && !previous.demo && previous.styleId===style.id && !previous.horizontal && n>previous.n && tier.kills>previous.tier.kills && usable(lastCounterTexture) && Date.now()<previous.until);
            if(fading){
                game(under,"SetBrushFromTexture",lastCounterTexture,false);
                tintPortrait(under,previous.tier.tint);game(under,"SetRenderOpacity",1);
            }
            game(under,"SetVisibility",fading?3:1);game(img,"SetRenderOpacity",fading?0:1);
            const duration=tier.ms.reduce((a,b)=>a+b,0);
            const now=Date.now(),timing=options.timing,hits=options.hits ?? [];
            const latest=hits[hits.length-1],rowLifetimeMs=getRowLifetime();
            const rowIdle=horizontal && options.pinned && (!latest || now-latest.at>=rowLifetimeMs);
            const firstFrame=options.still?tier.ms.length-1:timing?frameIndex(tier.ms,now-timing.start):0;
            const state={pc:world,tier,n,demo,pinned:!!options.pinned&&!horizontal,styleId:style.id,horizontal,rowPadding,rowLifetimeMs};
            frame=-1;
            if(horizontal){
                state.still=!!options.still || rowIdle;
                state.hits=rowIdle?[{at:now,tier}]:hits.map(hit=>{
                    const ordinary=tierForCount(style.tiers,hit.rank);
                    return {at:hit.at,tier:options.weakRanks?.has(hit.rank)
                        ?applyWeakpoint(style,ordinary,hit.rank):ordinary};
                });
                drawRow(state,now,true);
            }else draw(state,firstFrame);
            game(panel,"SetVisibility",3);
            if(!mount && game(panel,"IsVisible")!==true)throw Error("HUD stayed hidden after SetVisibility");
            let numbersError=null;
            if(!horizontal && !getNumbers()){
                setDigitsVisible(false);setLabel(false,"");
            }else if(!horizontal){
                try{counter(world,numbers,n);}
                catch(e){
                    numbersError=String(e);
                    setDigitsVisible(false);setLabel(true,"×"+n);
                }
            }
            state.start=timing?timing.start:Date.now();
            state.until=horizontal
                ?(latest?.at ?? now)+rowLifetimeMs
                :timing?.until ?? state.start+Math.max(900,duration);
            state.checkAt=Date.now()+200;
            shown=rowIdle || (options.still && options.pinned)?null:state;
            return {start:state.start,until:state.until,numbersError};
        },
        tick(now){
            if(!shown)return;
            const elapsed=now-shown.start;
            if(!shown.pinned && now>=shown.until){hide();return;}
            if(!embedded && now>=shown.checkAt){
                shown.checkAt=now+300;
                if(!attachedTo(panel,shown.pc) || game(panel,"IsVisible")!==true){
                    const demo=shown.demo;
                    reset(false);
                    throw Error(demo?"Preview detached from viewport":"Mission HUD detached from viewport");
                }
            }
            if(shown.horizontal){drawRow(shown,now);return;}
            if(fading){
                const w=transitionWeight(elapsed);game(under,"SetRenderOpacity",1-w);game(img,"SetRenderOpacity",w);
                if(w>=1){fading=false;game(under,"SetVisibility",1);}
            }
            const next=frameIndex(shown.tier.ms,elapsed);
            if(frame!==next){
                try{draw(shown,next);}
                catch(e){
                    // A missing animation frame should leave the previous portrait on screen.
                    frame=next;print("[Custom Kill Feed] HUD frame "+next+" failed: "+String(e));
                }
            }
            // Keep the final brush attached to the page without polling any live UObjects.
            if(shown.pinned && next===shown.tier.ms.length-1)shown=null;
        }
    };
}
