package main

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestPrepareCleansManagedCacheAfterUpgrade(t *testing.T) {
	source, saved := t.TempDir(), t.TempDir()
	makeTestStyle(t, filepath.Join(source, "Styles", "alpha"))
	var atlas bytes.Buffer
	if err := png.Encode(&atlas, image.NewNRGBA(image.Rect(0, 0, 352, 48))); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(source, "default-counter.png"), atlas.Bytes(), 0644); err != nil {
		t.Fatal(err)
	}
	if err := prepare(source, saved); err != nil {
		t.Fatal(err)
	}
	root := filepath.Join(saved, "Saved", "SaveGames", "Mods", saveFolder)
	catalogPath := filepath.Join(root, "catalog.json")
	raw, err := os.ReadFile(catalogPath)
	if err != nil {
		t.Fatal(err)
	}
	var catalog preparedCatalog
	if err := json.Unmarshal(raw, &catalog); err != nil {
		t.Fatal(err)
	}
	active := catalog.Styles[0]
	activeTier := active.Tiers[0]
	oldTier := "media/v12-" + strings.Repeat("b", 64)
	oldDigits := "numbers/" + strings.Repeat("c", 64)
	oldWAV := "audio-cache/" + strings.Repeat("d", 64) + ".wav"

	write := func(relative string, data []byte) {
		t.Helper()
		path := filepath.Join(root, filepath.FromSlash(relative))
		if err := os.MkdirAll(filepath.Dir(path), 0755); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(path, data, 0644); err != nil {
			t.Fatal(err)
		}
	}
	assertExists := func(relative string, want bool) {
		t.Helper()
		_, err := os.Stat(filepath.Join(root, filepath.FromSlash(relative)))
		if want && err != nil || !want && !os.IsNotExist(err) {
			t.Fatalf("%s: want exists=%t, stat=%v", relative, want, err)
		}
	}
	write("style-alpha.json", []byte(`{"volume":30}`))
	write("Styles/member-notes.txt", []byte("custom"))
	write("media/handmade/notes.txt", []byte("custom"))
	write(activeTier.Folder+"/sound-10.wav", []byte("gain copy"))
	write(activeTier.Folder+"/music-90.wav", []byte("gain copy"))
	write(oldTier+"/000.png", []byte("old frame"))
	write(oldDigits+"/00.png", []byte("old digit"))
	write(oldWAV, []byte("old WAV"))
	catalog.AudioProtocol = 0
	catalog.Styles[0].Tiers[0].Folder = oldTier
	legacy, err := json.Marshal(catalog)
	if err != nil {
		t.Fatal(err)
	}
	write("catalog.json", legacy)
	if err := prepare(source, saved); err != nil {
		t.Fatal(err)
	}
	for _, relative := range []string{oldTier, oldDigits, oldWAV, activeTier.Folder + "/sound-10.wav", activeTier.Folder + "/music-90.wav"} {
		assertExists(relative, false)
	}
	for _, relative := range []string{
		activeTier.Folder + "/sound.wav", activeTier.Folder + "/001.png", active.Counter + "/00.png",
		"audio-cache/" + activeTier.SoundKey, "style-alpha.json", "Styles/member-notes.txt", "media/handmade/notes.txt",
	} {
		assertExists(relative, true)
	}
	catalog.AudioProtocol = audioProtocol
	prior, err := json.Marshal(catalog)
	if err != nil {
		t.Fatal(err)
	}
	write("catalog.json", prior)
	write(oldTier+"/000.png", []byte("possibly playing"))
	if err := prepare(source, saved); err != nil {
		t.Fatal(err)
	}
	assertExists(oldTier, true)
	if err := prepare(source, saved); err != nil {
		t.Fatal(err)
	}
	assertExists(oldTier, false)
}
