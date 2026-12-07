package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestMintCatStylesAndLegacySaveCoexist(t *testing.T) {
	mods := filepath.Join(t.TempDir(), "ue4ss", "mods")
	main := filepath.Join(mods, "Custom Kill Feed", "js")
	game := t.TempDir()
	saved := filepath.Join(game, "Saved", "SaveGames", "Mods", saveFolder)
	makeTestStyle(t, filepath.Join(main, "Styles", "core"))
	makeTestStyle(t, filepath.Join(main, "Styles", "old-full-only"))
	makeTestStyle(t, filepath.Join(saved, "Styles", "manual"))
	write := func(p, v string) {
		t.Helper()
		if err := os.WriteFile(p, []byte(v), 0644); err != nil {
			t.Fatal(err)
		}
	}
	write(filepath.Join(main, "bundled-styles.json"), `["core"]`)
	atlas, err := os.ReadFile("../runtime/js/default-counter.png")
	if err != nil {
		t.Fatal(err)
	}
	write(filepath.Join(main, "default-counter.png"), string(atlas))
	add := func(name, id string) string {
		js := filepath.Join(mods, name, "js")
		makeTestStyle(t, filepath.Join(js, "Styles", id))
		write(filepath.Join(js, "ckf-extension.json"), `{"version":1,"styleId":"`+id+`"}`)
		return js
	}
	first := add("独立包 A", "added-a")
	write(filepath.Join(first, "Styles", "added-a", "style.json"),
		`{"version":1,"name":"Test","windowMs":3500,"audioDefaults":{"musicSeconds":17},"tiers":[{"kills":1,"file":"01.webpack"}]}`)
	add("Second Pack", "added-b")
	makeTestStyle(t, filepath.Join(mods, "Other mod", "js", "Styles", "unrelated"))
	check := func(want []string) {
		t.Helper()
		if err := prepare(main, game); err != nil {
			t.Fatal(err)
		}
		raw, err := os.ReadFile(filepath.Join(saved, "catalog.json"))
		if err != nil {
			t.Fatal(err)
		}
		var cat struct {
			Styles   []preparedStyle
			Warnings []string
		}
		if err := json.Unmarshal(raw, &cat); err != nil {
			t.Fatal(err)
		}
		var ids []string
		for _, s := range cat.Styles {
			ids = append(ids, s.ID)
			var defaults struct{ MusicSeconds int }
			if s.ID == "added-a" {
				if err := json.Unmarshal(s.AudioDefaults, &defaults); err != nil || defaults.MusicSeconds != 17 {
					t.Fatalf("lost extension audio defaults: %s", s.AudioDefaults)
				}
			} else if len(s.AudioDefaults) != 0 {
				t.Fatalf("unexpected defaults for %s: %s", s.ID, s.AudioDefaults)
			}
		}
		if !reflect.DeepEqual(ids, want) || len(cat.Warnings) > 0 {
			t.Fatalf("%v: %v", ids, cat.Warnings)
		}
	}
	check([]string{"added-a", "added-b", "core", "manual"})
	if err := os.Remove(filepath.Join(first, "ckf-extension.json")); err != nil {
		t.Fatal(err)
	}
	check([]string{"added-b", "core", "manual"})
	dup := add("Copy", "added-b")
	roots := map[string]string{}
	if errs := addMintCatExtensions(main, roots); len(errs) != 1 || len(roots) != 0 {
		t.Fatalf("duplicate selected: %v %v", roots, errs)
	}
	write(filepath.Join(dup, "ckf-extension.json"), `{"version":1,"styleId":"../bad"}`)
	if errs := addMintCatExtensions(main, roots); len(errs) != 1 || len(roots) != 1 {
		t.Fatalf("invalid marker affected good packs: %v %v", roots, errs)
	}
}
