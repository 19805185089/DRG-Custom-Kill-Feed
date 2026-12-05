export const usable = x => !!x && typeof x.IsValid === "function" && x.IsValid();
export const budget=(ms,fn)=>typeof __withExecBudget==="function"?__withExecBudget(ms,fn):fn();
export const game = (o, method, ...args) => __umgDispatchSync(o, method, ...args);
export const field = (o, key) => GetProperty(o, key);
export const identity = o => String(o.GetAddress());
export function lookupAPI(){
    if(typeof FindAllInstancesOfClass==="function")return "FindAllInstancesOfClass";
    if(typeof FindAllOf==="function")return "FindAllOf";
    if(typeof FindFirstOf==="function")return "FindFirstOf";
    return "unavailable";
}
export function instance(cls) {
    let found;
    if(typeof FindAllInstancesOfClass==="function")found=FindAllInstancesOfClass(cls);
    else if(typeof FindAllOf==="function")found=FindAllOf(cls);
    else if(typeof FindFirstOf==="function")found=[FindFirstOf(cls)];
    else throw Error("No supported UE4SSL object lookup API");
    return (found||[]).find(x=>usable(x)&&!x.GetName().startsWith("Default__"));
}
export function userWidget(type,world,pc){
    if(typeof __umgCreateUserWidget==="function")return __umgCreateUserWidget(type,world,pc);
    return game(StaticFindObject("/Script/UMG.Default__WidgetBlueprintLibrary"),"Create",world,type,pc);
}
export function adapter(name) {
    const pkg = "/Game/CrystalStreak/" + name, path = pkg + "." + name + "_C";
    const existing = StaticFindObject(path);
    if (usable(existing)) return existing;
    const helpers = StaticFindObject("/Script/AssetRegistry.Default__AssetRegistryHelpers");
    const type = game(helpers, "GetAsset", {
        PackageName:pkg, PackagePath:"/Game/CrystalStreak", ObjectPath:path,
        AssetName:name+"_C", AssetClass:"BlueprintGeneratedClass"
    });
    if (!usable(type) || type.GetName() !== name+"_C") throw Error("Missing "+path);
    return type;
}
// During travel UE can still find actors from the previous map. Prefer the
// viewport owned by the running engine over a globally enumerated Mod Hub.
function optional(read){
    try{return read();}catch(_){return null;}
}
function localController(pc){
    return usable(pc) && optional(()=>game(pc,"IsLocalPlayerController"))===true;
}
function contextPlayer(world,source){
    if(!usable(world))return null;
    const gameplay=StaticFindObject("/Script/Engine.Default__GameplayStatics");
    const pc=usable(gameplay)?optional(()=>game(gameplay,"GetPlayerController",world,0)):null;
    if(localController(pc))return {pc,world,source};
    const fsd=StaticFindObject("/Script/FSD.Default__GameFunctionLibrary");
    const pawn=usable(fsd)?optional(()=>game(fsd,"GetLocalPlayerCharacter",world)):null;
    const other=usable(pawn)?optional(()=>game(pawn,"GetPlayerController")):null;
    return localController(other)?{pc:other,world,source:source+"/GetLocalPlayerCharacter"}:null;
}
export function localMissionPlayer(){
    const engine=optional(()=>instance("GameEngine"));
    const viewport=usable(engine)?optional(()=>field(engine,"GameViewport")):null;
    if(usable(viewport)){
        const active=contextPlayer(viewport,"GameViewport");
        if(active)return active;
        // Only consider the GameInstance owned by this viewport/engine.
        const gi=optional(()=>field(viewport,"GameInstance"))||optional(()=>field(engine,"GameInstance"));
        if(usable(gi)){
            const locals=optional(()=>field(gi,"LocalPlayers"));
            for(const player of (Array.isArray(locals)?locals:[])){
                if(!usable(player))continue;
                const vp=optional(()=>field(player,"ViewportClient"));
                if(usable(vp) && identity(vp)!==identity(viewport))continue;
                const pc=optional(()=>field(player,"PlayerController"));
                if(localController(pc))return {pc,world:viewport,source:"GameViewport/LocalPlayers"};
            }
            return contextPlayer(gi,"GameViewport/GameInstance");
        }
        return null;
    }
    for(const name of ["GameInstance","Mod_ModHub_C"]){
        const result=contextPlayer(optional(()=>instance(name)),name);
        if(result)return result;
    }
    return null;
}
export function localStats(ref){
    const state=optional(()=>field(ref.pc,"PlayerState"));
    const stats=usable(state)?optional(()=>field(state,"PlayerStatsComponent")):null;
    if(usable(stats))return stats;
    const fsd=StaticFindObject("/Script/FSD.Default__GameFunctionLibrary");
    const pawn=usable(fsd)?optional(()=>game(fsd,"GetLocalPlayerCharacter",ref.world)):null;
    if(!usable(pawn))return null;
    const controller=optional(()=>game(pawn,"GetPlayerController"));
    if(!usable(controller) || identity(controller)!==identity(ref.pc))return null;
    const pawnState=optional(()=>game(pawn,"GetPlayerState"));
    return usable(pawnState)?optional(()=>field(pawnState,"PlayerStatsComponent")):null;
}
export function widget(page,type){
    if(typeof __umgConstructWidget==="function")return __umgConstructWidget(page,type);
    const tree=field(page,"WidgetTree");
    return NewUObject(StaticFindObject("/Script/UMG."+type),usable(tree)?tree:page);
}
export const add = (parent, child) => game(parent,"AddChild",child);
