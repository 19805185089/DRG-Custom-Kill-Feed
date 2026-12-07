package main

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
	"strings"
)

var extensionID = regexp.MustCompile("^[a-z0-9][a-z0-9_-]{0,79}$")

// MintCat installs every ZIP under its own mods/<display name>/js directory.
// Only packs that explicitly declare a style participate in the main catalog.
func addMintCatExtensions(source string, roots map[string]string) []error {
	mods := filepath.Dir(filepath.Dir(source))
	if !strings.EqualFold(filepath.Base(source), "js") || !strings.EqualFold(filepath.Base(mods), "mods") {
		return nil
	}
	dirs, err := os.ReadDir(mods)
	if err != nil {
		return []error{err}
	}
	var issues []error
	addons := map[string]string{}
	for _, dir := range dirs {
		if !dir.IsDir() || strings.EqualFold(dir.Name(), filepath.Base(filepath.Dir(source))) {
			continue
		}
		js := filepath.Join(mods, dir.Name(), "js")
		data, err := os.ReadFile(filepath.Join(js, "ckf-extension.json"))
		if os.IsNotExist(err) {
			continue
		}
		var marker struct {
			Version int    `json:"version"`
			ID      string `json:"styleId"`
		}
		if err != nil || json.Unmarshal(data, &marker) != nil || marker.Version != 1 || !extensionID.MatchString(marker.ID) {
			issues = append(issues, fmt.Errorf("%s: invalid ckf-extension.json", dir.Name()))
			continue
		}
		folder := filepath.Join(js, "Styles", marker.ID)
		if info, err := os.Stat(filepath.Join(folder, "style.json")); err != nil || !info.Mode().IsRegular() {
			issues = append(issues, fmt.Errorf("%s: missing style.json for %s", dir.Name(), marker.ID))
			continue
		}
		if _, duplicate := addons[marker.ID]; duplicate {
			issues = append(issues, fmt.Errorf("duplicate MintCat extension ID %s; install one copy", marker.ID))
			addons[marker.ID] = ""
			continue
		}
		addons[marker.ID] = folder
	}
	for id, path := range addons {
		if path != "" {
			roots[id] = path
		}
	}
	return issues
}
