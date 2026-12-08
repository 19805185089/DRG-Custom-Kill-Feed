#nullable enable

using UAssetAPI;
using UAssetAPI.UnrealTypes;
using System.Text.Json.Nodes;
using System.Security.Cryptography;
using System.Text;

// Input files are serialized Mod Hub interface skeletons. Keep interface function layouts,
// generate new package identities, text resources, class names and page storage for this mod.
// Usage: dotnet run --project runtime/bridge -- SOURCE STAGE [en|zh-CN]
// Apply the same compatibility change to cooked CKF assets from an existing PAK:
// dotnet run --project runtime/bridge -- --compat COOKED_ASSETS STAGE
if (args.Length == 3 && args[0] == "--compat") {
    MenuAssetCompatibility.Build(args[1], Path.Combine(args[2], "FSD", "Content", "CrystalStreak"));
    return;
}
var language = args.Length > 2 ? args[2] : "zh-CN";
var pageTitle = language switch {
    "en" => "Style and Audio",
    "zh-CN" => "风格与音量",
    _ => throw new ArgumentException("Unsupported locale: " + language)
};
var replacements = new Dictionary<string,string> {
    ["/Game/_ModHub/ChatTranslatorHub"]="/Game/CrystalStreak/CSMod",
    ["/Game/ModHub/Pages/ChatTranslatorPage"]="/Game/CrystalStreak/CSPage",
    ["ChatTranslatorHub"]="CSMod", ["ChatTranslatorPage"]="CSPage", ["TranslatorPages"]="StylePages",
    ["Chat Translator · 聊天翻译"]="Custom Kill Feed", ["Local Chat Translator"]="Custom Kill Feed",
    ["0.2.3"]="1.0.8", ["Settings"]=pageTitle
};
var dir=Path.Combine(args[1],"FSD","Content","CrystalStreak");
Directory.CreateDirectory(dir);
foreach(var (source,name) in new[]{("ChatTranslatorHub","InitSpacerig"),("ChatTranslatorHub","InitCave"),("ChatTranslatorPage","CSPage")}) {
    string json=File.ReadAllText(Path.Combine(args[0],source+"-verified.json"));
    foreach(var (from,to) in replacements) json=json.Replace(from,to,StringComparison.Ordinal);
    if(source=="ChatTranslatorHub") json=json.Replace("CSMod",name,StringComparison.Ordinal);
    var tree=JsonNode.Parse(json)!.AsObject();
    string key(string val) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes("CrystalStreak/"+val)))[..32];
    tree["PackageGuid"]="{"+Guid.Parse(key(name)).ToString().ToUpperInvariant()+"}";
    void freshKeys(JsonNode? node){
        if(node is JsonObject obj){
            if(obj["LocalizedKey"] is JsonObject lk) lk["Value"]=key(lk["Value"]!.ToString());
            foreach(var child in obj) freshKeys(child.Value);
        } else if(node is JsonArray a) foreach(var child in a) freshKeys(child);
    }
    freshKeys(tree);
    var file=Path.Combine(dir,name+".uasset");
    var asset=UAsset.DeserializeJson(tree.ToJsonString());asset.Write(file);
    var check=new UAsset(file,EngineVersion.VER_UE4_27);
    if(!check.VerifyBinaryEquality() || !check.Exports.Any(e=>e.ObjectName.ToString()==name+"_C"))
        throw new Exception("Cooked asset failed round trip: "+file);
    Console.WriteLine(file);
}

MenuAssetCompatibility.Build(dir, dir);
