package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestPrepareMigratesUserDataOnce(t *testing.T) {
	game := t.TempDir()
	mods := filepath.Join(game, "Saved", "SaveGames", "Mods")
	old := filepath.Join(mods, "CrystalStreak")
	current := filepath.Join(mods, "Custom Kill Feed")
	for file, contents := range map[string]string{
		filepath.Join(old, "selected.json"): `"custom"`, filepath.Join(old, "volume.json"): "40",
		filepath.Join(old, "size.json"): "100", filepath.Join(old, "display.json"): `"row"`,
		filepath.Join(current, "volume.json"): "80", filepath.Join(old, "runtime.json"): "old",
		filepath.Join(old, "media", "old.png"): "ignore", filepath.Join(old, "audio-cache", "old.wav"): "ignore",
		filepath.Join(old, "Styles", "custom", "credit.txt"):     "old",
		filepath.Join(current, "Styles", "custom", "credit.txt"): "new",
	} {
		if err := os.MkdirAll(filepath.Dir(file), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(file, []byte(contents), 0644); err != nil {
			t.Fatal(err)
		}
	}
	makeTestStyle(t, filepath.Join(old, "Styles", "custom"))
	source := t.TempDir()
	makeTestStyle(t, filepath.Join(source, "Styles", "builtin"))
	atlas, err := os.ReadFile("../runtime/js/default-counter.png")
	if err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(source, "default-counter.png"), atlas, 0644); err != nil {
		t.Fatal(err)
	}
	outcomes := make(chan error, 2)
	for i := 0; i < 2; i++ {
		go func() { outcomes <- prepare(source, game) }()
	}
	for i := 0; i < 2; i++ {
		if err := <-outcomes; err != nil {
			t.Fatal(err)
		}
	}
	for file, expected := range map[string]string{"selected.json": `"custom"`, "size.json": "100", "display.json": `"row"`, "volume.json": "80", filepath.Join("Styles", "custom", "credit.txt"): "new"} {
		data, err := os.ReadFile(filepath.Join(current, file))
		if err != nil || string(data) != expected {
			t.Fatalf("%s: %q %v", file, data, err)
		}
	}
	for _, file := range []string{"runtime.json", "media/old.png", "audio-cache/old.wav"} {
		if _, err := os.Stat(filepath.Join(current, file)); !os.IsNotExist(err) {
			t.Fatalf("unexpected old data %s (%v)", file, err)
		}
	}
	raw, err := os.ReadFile(filepath.Join(current, "catalog.json"))
	if err != nil {
		t.Fatal(err)
	}
	var index struct {
		Styles   []preparedStyle
		Warnings []string
	}
	if err := json.Unmarshal(raw, &index); err != nil {
		t.Fatal(err)
	}
	if len(index.Styles) != 2 || len(index.Warnings) != 0 {
		t.Fatalf("styles %d, warnings %v", len(index.Styles), index.Warnings)
	}
	for _, s := range index.Styles {
		f := filepath.Join(current, s.Tiers[0].Folder, "sound.wav")
		if _, err := os.Stat(f); err != nil {
			t.Fatal(err)
		}
	}
	if err := os.Remove(filepath.Join(current, "selected.json")); err != nil {
		t.Fatal(err)
	}
	if err := prepare(source, game); err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(filepath.Join(current, "selected.json")); !os.IsNotExist(err) {
		t.Fatal("restored a deliberately deleted setting")
	}
	if _, err := os.Stat(filepath.Join(old, "selected.json")); err != nil {
		t.Fatal("legacy setting removed")
	}
}
