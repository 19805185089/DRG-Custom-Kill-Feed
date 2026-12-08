#nullable enable

using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using UAssetAPI;
using UAssetAPI.UnrealTypes;

static class MenuAssetCompatibility
{
    static readonly string[] Dependencies = [
        "SerializationBeforeSerializationDependencies", "CreateBeforeSerializationDependencies",
        "SerializationBeforeCreateDependencies", "CreateBeforeCreateDependencies", "Children"
    ];
    static readonly HashSet<string> PackageReferences = [
        "OuterIndex", "ClassIndex", "SuperIndex", "TemplateIndex", "SuperStruct", "ClassWithin",
        "ClassDefaultObject", "ClassGeneratedBy", "Class", "InterfaceClass", "Struct", "ResolvedOwner"
    ];

    public static void Build(string source, string output)
    {
        Directory.CreateDirectory(output);
        foreach (var name in new[] { "InitSpacerig", "InitCave", "CSPage" })
            Write(source, output, name, name);
        Write(source, output, "CSPage", "CSOverlay");
    }

    static void Write(string source, string output, string original, string name)
    {
        var asset = new UAsset(Path.Combine(source, original + ".uasset"), EngineVersion.VER_UE4_27);
        if (!asset.VerifyBinaryEquality()) throw new InvalidDataException(original);
        var overlay = name != original;
        var json = asset.SerializeJson(false);
        var tree = JsonNode.Parse(overlay ? json.Replace(original, name, StringComparison.Ordinal) : json)!.AsObject();
        if (overlay)
        {
            var hash = SHA256.HashData(Encoding.UTF8.GetBytes("CrystalStreak/" + name));
            tree["PackageGuid"] = new Guid(hash.AsSpan(0, 16)).ToString("B").ToUpperInvariant();
        }

        // The shared 4.27 interfaces omit Mod Hub's later context/data-source hooks.
        // CKF's implementations of those hooks are empty.
        var exports = tree["Exports"]!.AsArray();
        var oldExports = exports.Select(node => node!.AsObject()).ToArray();
        var oldImports = tree["Imports"]!.AsArray().Select(node => node!.AsObject()).ToArray();
        var retiredPackages = overlay
            ? new[] { "/Game/_ModHub/IHubContext", "/Game/_ModHub/IHubPageWidget" }
            : new[] { "/Game/_ModHub/IHubContext", "/Game/_ModHub/IHubDataSource" };
        bool KeepImport(JsonObject node)
        {
            var outer = node["OuterIndex"]!.GetValue<int>();
            return !retiredPackages.Contains(node["ObjectName"]!.GetValue<string>()) &&
                !retiredPackages.Contains(node["ClassPackage"]!.GetValue<string>()) &&
                (outer == 0 || KeepImport(oldImports[-outer - 1]));
        }
        bool KeepExport(JsonObject node) => overlay
            ? !node["$type"]!.GetValue<string>().StartsWith("UAssetAPI.ExportTypes.FunctionExport,", StringComparison.Ordinal)
            : node["ObjectName"]!.GetValue<string>() is not ("BeginHubPage" or "OnHubContext" or "GetDataSource");

        var keptExports = oldExports.Select(KeepExport).ToArray();
        var keptImports = oldImports.Select(KeepImport).ToArray();
        var exportIndices = PackageIndices(keptExports, 1);
        var importIndices = PackageIndices(keptImports, -1);
        int Map(int index) => index switch
        {
            > 0 => exportIndices[index - 1],
            < 0 => importIndices[-index - 1],
            _ => 0
        };
        JsonArray MapList(JsonArray list) => new(list.Select(node => Map(node!.GetValue<int>()))
            .Where(index => index != 0).Select(index => (JsonNode?)JsonValue.Create(index)).ToArray());

        void Remap(JsonNode node)
        {
            if (node is JsonArray list)
            {
                foreach (var child in list) if (child != null) Remap(child);
                return;
            }
            if (node is not JsonObject item) return;
            foreach (var (key, value) in item.ToArray())
            {
                if (value == null) continue;
                if (Dependencies.Contains(key))
                    item[key] = MapList(value.AsArray());
                else if (key == "FuncMap")
                    item[key] = new JsonArray(value.AsArray().Select(entry => entry!.AsArray())
                        .Where(entry => Map(entry[1]!.GetValue<int>()) != 0)
                        .Select(entry => (JsonNode?)new JsonArray(entry[0]!.DeepClone(), Map(entry[1]!.GetValue<int>()))).ToArray());
                else if (PackageReferences.Contains(key) && value is JsonValue number && number.TryGetValue<int>(out var index))
                {
                    var replacement = Map(index);
                    if (index != 0 && replacement == 0) throw new InvalidDataException($"{name} still uses removed reference {key} {index}");
                    item[key] = replacement;
                }
                else Remap(value);
            }
        }

        for (var i = exports.Count - 1; i >= 0; i--)
            if (!keptExports[i]) exports.RemoveAt(i);
        foreach (var node in exports.OfType<JsonObject>())
        {
            if (overlay && node.ContainsKey("Interfaces")) node["Interfaces"] = new JsonArray();
            Remap(node);
        }
        var imports = tree["Imports"]!.AsArray();
        for (var i = imports.Count - 1; i >= 0; i--)
            if (!keptImports[i]) imports.RemoveAt(i);
        foreach (var node in imports.OfType<JsonObject>()) Remap(node);
        if (tree["DependsMap"] is JsonArray rows)
            tree["DependsMap"] = new JsonArray(rows.Where((_, i) => keptExports[i])
                .Select(row => (JsonNode?)MapList(row!.AsArray())).ToArray());
        foreach (var generation in tree["Generations"]!.AsArray().OfType<JsonObject>())
            generation["ExportCount"] = exports.Count;

        var file = Path.Combine(output, name + ".uasset");
        UAsset.DeserializeJson(tree.ToJsonString()).Write(file);
        var check = new UAsset(file, EngineVersion.VER_UE4_27);
        if (!check.VerifyBinaryEquality() || !check.Exports.Any(entry => entry.ObjectName.ToString() == name + "_C"))
            throw new InvalidDataException("Cooked asset failed round trip: " + file);
        Console.WriteLine(file);
    }

    static int[] PackageIndices(bool[] kept, int sign)
    {
        var next = 0;
        return kept.Select(value => value ? sign * ++next : 0).ToArray();
    }
}
