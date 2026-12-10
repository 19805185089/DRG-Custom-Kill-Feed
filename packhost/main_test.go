package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"
)

func TestSelectionAndTiming(t *testing.T) {
	ms := time.Millisecond
	start := time.Now()
	levels := []tier{{kills: 1, wave: "A", ends: []time.Duration{ms}}, {kills: 4, wave: "B", ends: []time.Duration{ms}}, {kills: 8, wave: "C", ends: []time.Duration{ms}}}
	p := player{styles: []style{{tiers: levels, window: 3500 * ms}, {tiers: []tier{{kills: 1, wave: "D", ends: []time.Duration{ms}}}, window: 4500 * ms}}}
	cases := []struct {
		at           int
		command, cue string
		n            int
		changed      bool
	}{
		{0, "kills 1", "A", 1, false}, {300, "kills 3", "B", 4, false}, {600, "kills 5", "C", 9, false}, {4100, "kills 1", "A", 1, false},
		{4200, "next", "D", 0, true}, {4300, "kills 7", "D", 7, false}, {4400, "reset", "", 0, false}, {4500, "kills 1", "D", 1, false},
		{4600, "next", "A", 0, true}, {4700, "kills -1", "", 0, false}, {4800, "kills 8", "C", 8, false},
	}
	for _, v := range cases {
		q, changed := p.apply(v.command, start.Add(time.Duration(v.at)*ms))
		if q != v.cue || changed != v.changed || p.shown.count != v.n {
			t.Fatalf("%+v: %s %d %v", v, q, p.shown.count, changed)
		}
	}
	frames := []*image.RGBA{image.NewRGBA(image.Rect(0, 0, 1, 1)), image.NewRGBA(image.Rect(0, 0, 1, 1))}
	tr := tier{frames: frames, ends: []time.Duration{35 * ms, 90 * ms}}
	if tr.frame(34*ms) != frames[0] || tr.frame(35*ms) != frames[1] || tr.frame(time.Hour) != frames[1] {
		t.Fatal("frame timing")
	}
}

// Generate a real tier archive in the test directory. The legacy fox and moth
// directories no longer ship in the source tree.
func makeTestStyle(t *testing.T, dir string) {
	t.Helper()
	makeTestStyleSizes(t, dir, 256, 256)
}

func makeTestStyleSizes(t *testing.T, dir string, first, second int) {
	t.Helper()
	if err := os.MkdirAll(dir, 0755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "style.json"), []byte(`{"version":1,"name":"Test","windowMs":3500,"tiers":[{"kills":1,"file":"01.webpack"}]}`), 0644); err != nil {
		t.Fatal(err)
	}
	var archive bytes.Buffer
	encode := func(side int) []byte {
		var out bytes.Buffer
		if err := png.Encode(&out, image.NewRGBA(image.Rect(0, 0, side, side))); err != nil {
			t.Fatal(err)
		}
		return out.Bytes()
	}
	frame := encode(first)
	wav, err := os.ReadFile("../styles/big-dog/01.wav")
	if err != nil {
		t.Fatal(err)
	}
	z := zip.NewWriter(&archive)
	entries := []struct {
		name string
		data []byte
	}{
		{"tier.json", []byte(`{"version":1,"icon":"icon.png","frameMs":[35,140]}`)},
		{"icon.png", frame},
		{"frames/000.png", frame},
		{"frames/001.png", encode(second)},
		{"sound.wav", wav},
	}
	for _, entry := range entries {
		w, err := z.Create(entry.name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = w.Write(entry.data); err != nil {
			t.Fatal(err)
		}
	}
	if err := z.Close(); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "01.webpack"), archive.Bytes(), 0644); err != nil {
		t.Fatal(err)
	}
}

func TestReadPackMedia(t *testing.T) {
	dir := t.TempDir()
	makeTestStyle(t, dir)
	style, err := loadStyle(dir, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	v := style.tiers[0]
	if len(v.frames) != 2 || v.ends[1] != 175*time.Millisecond || v.frames[0].RGBAAt(0, 0).A != 0 {
		t.Fatal("unexpected timing or alpha")
	}
	if w, e := os.ReadFile(v.wave); e != nil || waveDurationMs(w) == 0 {
		t.Fatal("unusable extracted cue")
	}
}

func TestPrepareWeakpointTiers(t *testing.T) {
	source, saved := t.TempDir(), t.TempDir()
	style := filepath.Join(source, "Styles", "weak-tiers")
	makeTestStyle(t, style)
	wav, err := os.ReadFile("../styles/big-dog/01.wav")
	if err != nil {
		t.Fatal(err)
	}
	var buf bytes.Buffer
	pack := zip.NewWriter(&buf)
	for name, content := range map[string][]byte{"tier.json": []byte(`{"version":1}`), "sound.wav": wav} {
		file, err := pack.Create(name)
		if err != nil {
			t.Fatal(err)
		}
		if _, err = file.Write(content); err != nil {
			t.Fatal(err)
		}
	}
	if err := pack.Close(); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(style, "head-cue.webpack"), buf.Bytes(), 0644); err != nil {
		t.Fatal(err)
	}
	config := `{"version":1,"name":"Test","windowMs":3500,"tiers":[{"kills":1,"file":"01.webpack"}],
	     "weakpoint":"01.webpack","weakpointTiers":[{"kills":3,"file":"head-cue.webpack"},{"kills":5,"file":"missing.webpack"}]}`
	if err := os.WriteFile(filepath.Join(style, "style.json"), []byte(config), 0644); err != nil {
		t.Fatal(err)
	}
	read := func() ([]preparedStyle, []string) {
		t.Helper()
		if err := prepare(source, saved); err != nil {
			t.Fatal(err)
		}
		raw, err := os.ReadFile(filepath.Join(saved, "Saved", "SaveGames", "Mods", saveFolder, "catalog.json"))
		if err != nil {
			t.Fatal(err)
		}
		var result struct {
			Styles   []preparedStyle
			Warnings []string
		}
		if err = json.Unmarshal(raw, &result); err != nil || len(result.Styles) != 1 {
			t.Fatalf("expected a usable style even when optional entries fail: %s (%v)", raw, err)
		}
		return result.Styles, result.Warnings
	}
	styles, warnings := read()
	got := styles[0]
	if got.Weakpoint == nil || len(got.Weakpoint.Ms) == 0 || len(got.WeakpointTiers) != 1 {
		t.Fatalf("legacy fallback and available tiers must coexist: %#v", got)
	}
	if weak := got.WeakpointTiers[0]; weak.Kills != 3 || weak.SoundMs == 0 || len(weak.Ms) != 0 {
		t.Fatalf("expected a three-kill audio-only weakpoint tier: %#v", weak)
	}
	if !strings.Contains(strings.Join(warnings, "\n"), "missing.webpack") {
		t.Fatalf("missing optional tier should produce a warning: %v", warnings)
	}
	if err := os.WriteFile(filepath.Join(style, "style.json"), []byte(strings.Replace(config, `"kills":5`, `"kills":3`, 1)), 0644); err != nil {
		t.Fatal(err)
	}
	styles, warnings = read()
	if styles[0].Weakpoint == nil || len(styles[0].WeakpointTiers) != 0 || !strings.Contains(strings.Join(warnings, "\n"), "increasing positive kill thresholds") {
		t.Fatalf("invalid weakpoint ordering should preserve the ordinary style and legacy fallback: %#v %v", styles, warnings)
	}
}
func TestRejectBrokenStyleAndKeepOthers(t *testing.T) {
	root := t.TempDir()
	invalid := filepath.Join(root, "Styles", "invalid")
	os.MkdirAll(invalid, 0755)
	os.WriteFile(filepath.Join(invalid, "style.json"), []byte(`{"version":1,"name":"bad","windowMs":500,"tiers":[{"kills":1,"file":"../x.webpack"}]}`), 0644)
	dir := filepath.Join(root, "Styles", "good")
	makeTestStyle(t, dir)
	s, errs := catalog(root)
	if len(s) != 1 || s[0].id != "good" || len(errs) != 1 {
		t.Fatal(s, errs)
	}
	f, _ := os.Create(filepath.Join(dir, "01.webpack"))
	w := zip.NewWriter(f)
	w.Create("../escape")
	w.Close()
	f.Close()
	if _, e := loadStyle(dir, t.TempDir()); e == nil {
		t.Fatal("accepted invalid archive")
	}
}

// A full-to-base overlay may leave the old extension on disk.
func TestCatalogAfterEditionChange(t *testing.T) {
	root := t.TempDir()
	for _, id := range []string{"core", "extension"} {
		makeTestStyle(t, filepath.Join(root, "Styles", id))
	}
	if err := os.WriteFile(filepath.Join(root, "bundled-styles.json"), []byte(`["core"]`), 0644); err != nil {
		t.Fatal(err)
	}
	styles, errs := catalog(root)
	if len(errs) != 0 || len(styles) != 1 || styles[0].id != "core" {
		t.Fatalf("expected only the current edition's core style, got %d styles and %v", len(styles), errs)
	}
}

func TestHighResolutionFrames(t *testing.T) {
	dir := t.TempDir()
	makeTestStyleSizes(t, dir, 512, 512)
	s, err := loadStyle(dir, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	root := t.TempDir()
	prepared, err := prepareTier(root, s.tiers[0])
	if err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(filepath.Join(root, prepared.Folder, "001.png"))
	if err != nil {
		t.Fatal(err)
	}
	cfg, err := png.DecodeConfig(bytes.NewReader(raw))
	if err != nil || cfg.Width != 512 || cfg.Height != 512 {
		t.Fatalf("prepared frame dimensions: %v, %v", cfg, err)
	}
	for _, dims := range [][2]int{{256, 512}, {512, 256}, {384, 384}} {
		makeTestStyleSizes(t, dir, dims[0], dims[1])
		if _, err := loadStyle(dir, t.TempDir()); err == nil {
			t.Fatalf("accepted unsupported dimensions %v", dims)
		}
	}
}

func TestWarmCacheRepairsMissingSwitchTargets(t *testing.T) {
	source := t.TempDir()
	makeTestStyle(t, source)
	root := t.TempDir()
	s, err := loadStyle(source, t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	initial, err := prepareTier(root, s.tiers[0])
	if err != nil {
		t.Fatal(err)
	}
	dir := filepath.Join(root, initial.Folder)
	half, err := os.ReadFile(filepath.Join(dir, "sound-50.wav"))
	if err != nil {
		t.Fatal(err)
	}
	if err = os.Remove(filepath.Join(dir, "sound-50.wav")); err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(filepath.Join(dir, "sound-80.wav"), []byte("truncated"), 0644); err != nil {
		t.Fatal(err)
	}
	if err = os.Remove(filepath.Join(dir, "001.png")); err != nil {
		t.Fatal(err)
	}
	repaired, err := prepareTier(root, s.tiers[0])
	if err != nil || repaired.Folder != initial.Folder {
		t.Fatal(repaired, err)
	}
	actual, err := os.ReadFile(filepath.Join(dir, "sound-50.wav"))
	if err != nil || !bytes.Equal(half, actual) {
		t.Fatal("missing or incorrect 50% cue", err)
	}
	other, err := os.ReadFile(filepath.Join(dir, "sound-80.wav"))
	if err != nil || waveDurationMs(other) == 0 {
		t.Fatal("invalid 80% cue", err)
	}
	if _, err = os.Stat(filepath.Join(dir, "001.png")); err != nil {
		t.Fatal(err)
	}
	// A truncated nonempty first frame with intact sound reproduces audio without an icon.
	first := filepath.Join(dir, "000.png")
	original, err := os.ReadFile(first)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.WriteFile(first, original[:len(original)-12], 0644); err != nil {
		t.Fatal(err)
	}
	if _, err = prepareTier(root, s.tiers[0]); err != nil {
		t.Fatal(err)
	}
	fixed, err := os.ReadFile(first)
	if err != nil || !bytes.Equal(fixed, original) {
		t.Fatal("first frame still truncated despite an intact WAV", err)
	}
}

func TestWarmCacheSkipsDecodeAndPreservesValidation(t *testing.T) {
	source, saved := t.TempDir(), t.TempDir()
	makeTestStyle(t, filepath.Join(source, "Styles", "alpha"))
	makeTestStyle(t, filepath.Join(source, "Styles", "beta"))
	if err := prepare(source, saved); err != nil {
		t.Fatal(err)
	}
	root := filepath.Join(saved, "Saved", "SaveGames", "Mods", saveFolder)
	coldCatalog, err := os.ReadFile(filepath.Join(root, "catalog.json"))
	if err != nil {
		t.Fatal(err)
	}
	// Warm load must skip frame decoding while keeping metadata intact.
	warmTier, err := loadTierForPrepare(
		filepath.Join(source, "Styles", "alpha", "01.webpack"),
		filepath.Join(root, "audio-cache"), 1, false, root,
	)
	if err != nil {
		t.Fatal(err)
	}
	if warmTier.reload == nil || len(warmTier.frames) != 0 || len(warmTier.ends) != 2 {
		t.Fatalf("expected warm tier to skip frame decode, got reload=%v frames=%d ends=%d", warmTier.reload != nil, len(warmTier.frames), len(warmTier.ends))
	}
	// If a cached frame disappears between warm load and prepareTier, prepareTier must reload and repair it.
	toctouFrame := filepath.Join(root, filepath.FromSlash(warmTier.folder), "001.png")
	wantToctou, err := os.ReadFile(toctouFrame)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.Remove(toctouFrame); err != nil {
		t.Fatal(err)
	}
	if _, err = prepareTier(root, warmTier); err != nil {
		t.Fatal(err)
	}
	fixedToctou, err := os.ReadFile(toctouFrame)
	if err != nil || !bytes.Equal(fixedToctou, wantToctou) {
		t.Fatalf("frame removed after warm load was not repaired by prepareTier: %v", err)
	}
	// If the source archive is replaced before a missing-frame reload, prepareTier must publish under the new hash, not the old one.
	if err = os.Remove(toctouFrame); err != nil {
		t.Fatal(err)
	}
	makeTestStyleSizes(t, filepath.Join(source, "Styles", "alpha"), 512, 512)
	swapped, err := prepareTier(root, warmTier)
	if err != nil {
		t.Fatal(err)
	}
	if swapped.Folder == warmTier.folder {
		t.Fatalf("reloaded replacement archive reused old cache folder %s", swapped.Folder)
	}
	if _, err = os.Stat(toctouFrame); !os.IsNotExist(err) {
		t.Fatalf("old cache folder %s was poisoned by replacement archive", warmTier.folder)
	}
	rawSwapped, err := os.ReadFile(filepath.Join(root, filepath.FromSlash(swapped.Folder), "001.png"))
	if err != nil {
		t.Fatal(err)
	}
	if cfg, err := png.DecodeConfig(bytes.NewReader(rawSwapped)); err != nil || cfg.Width != 512 || cfg.Height != 512 {
		t.Fatalf("expected 512x512 frame under new hash folder, got %v (%v)", cfg, err)
	}
	makeTestStyle(t, filepath.Join(source, "Styles", "alpha"))
	// Concurrent warm prepares must succeed and match cold catalog byte-for-byte.
	var wg sync.WaitGroup
	errs := make(chan error, 2)
	for range 2 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			errs <- prepare(source, saved)
		}()
	}
	wg.Wait()
	close(errs)
	for err := range errs {
		if err != nil {
			t.Fatal(err)
		}
	}
	warmCatalog, err := os.ReadFile(filepath.Join(root, "catalog.json"))
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(coldCatalog, warmCatalog) {
		t.Fatalf("warm catalog differed from cold catalog:\ncold: %s\nwarm: %s", coldCatalog, warmCatalog)
	}
	// Missing cached frame must trigger full decode and repair.
	cachedFrame := filepath.Join(root, filepath.FromSlash(warmTier.folder), "001.png")
	wantFrame, err := os.ReadFile(cachedFrame)
	if err != nil {
		t.Fatal(err)
	}
	if err = os.Remove(cachedFrame); err != nil {
		t.Fatal(err)
	}
	if err = prepare(source, saved); err != nil {
		t.Fatal(err)
	}
	repairedFrame, err := os.ReadFile(cachedFrame)
	if err != nil || !bytes.Equal(repairedFrame, wantFrame) {
		t.Fatalf("missing cached frame was not repaired: %v", err)
	}
	// Corrupted source .webpack must still be rejected.
	if err = os.WriteFile(filepath.Join(source, "Styles", "alpha", "01.webpack"), []byte("corrupted"), 0644); err != nil {
		t.Fatal(err)
	}
	if err = prepare(source, saved); err != nil {
		t.Fatal(err)
	}
	afterCorrupt, err := os.ReadFile(filepath.Join(root, "catalog.json"))
	if err != nil {
		t.Fatal(err)
	}
	var parsed struct {
		Styles   []preparedStyle
		Warnings []string
	}
	if err = json.Unmarshal(afterCorrupt, &parsed); err != nil {
		t.Fatal(err)
	}
	if len(parsed.Styles) != 1 || parsed.Styles[0].ID != "beta" {
		t.Fatalf("corrupted source style was not rejected: %#v", parsed.Styles)
	}
}

func TestVolumeFilesBufferReuseMatchesIndependentScaling(t *testing.T) {
	wav, err := os.ReadFile("../styles/big-dog/01.wav")
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	if err = volumeFiles(dir, "sound", wav); err != nil {
		t.Fatal(err)
	}
	for step := 10; step < 100; step += 10 {
		expected := bytes.Clone(wav)
		for i := 12; i+8 <= len(expected); {
			size := int(binary.LittleEndian.Uint32(expected[i+4:]))
			start := i + 8
			if string(expected[i:i+4]) == "data" {
				for j := start; j+1 < start+size; j += 2 {
					sample := int(int16(binary.LittleEndian.Uint16(wav[j:])))
					binary.LittleEndian.PutUint16(expected[j:], uint16(int16(sample*step/100)))
				}
			}
			i = start + size + size%2
		}
		got, err := os.ReadFile(filepath.Join(dir, fmt.Sprintf("sound-%d.wav", step)))
		if err != nil {
			t.Fatal(err)
		}
		if sha256.Sum256(got) != sha256.Sum256(expected) {
			t.Fatalf("sound-%d.wav hash mismatch", step)
		}
	}
}
