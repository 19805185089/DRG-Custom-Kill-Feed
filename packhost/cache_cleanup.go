package main

import (
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"regexp"
)

var (
	mediaFolderName  = regexp.MustCompile(`^v[0-9]+-[a-f0-9]{64}$`)
	numberFolderName = regexp.MustCompile(`^[a-f0-9]{64}$`)
	audioCacheName   = regexp.MustCompile(`^[a-f0-9]{64}[.]wav$`)
	volumeCopyName   = regexp.MustCompile(`^(sound|music)-[1-9]0[.]wav$`)
)

func cleanPreparedCache(root string, current, previous preparedCatalog) error {
	keep := map[string]bool{}
	remember := func(catalog preparedCatalog) {
		for _, style := range catalog.Styles {
			keep[style.Counter] = true
		}
		catalog.eachTier(func(t preparedTier) {
			keep[t.Folder] = true
			if t.SoundKey != "" {
				keep["audio-cache/"+t.SoundKey] = true
			}
		})
	}
	remember(current)
	// JS can already be using the previous compatible catalog during preparation.
	// Those folders become eligible on the next start, after the new catalog is in use.
	if previous.AudioProtocol == current.AudioProtocol {
		remember(previous)
	}
	var issues []error
	for _, cache := range []struct {
		name      string
		match     *regexp.Regexp
		directory bool
	}{
		{"media", mediaFolderName, true},
		{"numbers", numberFolderName, true},
		{"audio-cache", audioCacheName, false},
	} {
		dir := filepath.Join(root, cache.name)
		info, err := os.Lstat(dir)
		if errors.Is(err, os.ErrNotExist) {
			continue
		}
		if err != nil {
			issues = append(issues, err)
			continue
		}
		if !info.IsDir() {
			continue
		}
		entries, err := os.ReadDir(dir)
		if err != nil {
			issues = append(issues, err)
			continue
		}
		for _, entry := range entries {
			name := entry.Name()
			if !cache.match.MatchString(name) || (cache.directory && !entry.IsDir()) ||
				(!cache.directory && !entry.Type().IsRegular()) {
				continue
			}
			path := filepath.Join(dir, name)
			if !keep[cache.name+"/"+name] {
				issues = append(issues, os.RemoveAll(path))
				continue
			}
			if cache.name == "media" {
				issues = append(issues, removeVolumeCopies(path))
			}
		}
	}
	return errors.Join(issues...)
}

func removeVolumeCopies(dir string) error {
	entries, err := os.ReadDir(dir)
	if err != nil {
		return err
	}
	var issues []error
	for _, entry := range entries {
		name := entry.Name()
		if entry.Type().IsRegular() && volumeCopyName.MatchString(name) {
			if err := os.Remove(filepath.Join(dir, name)); err != nil && !errors.Is(err, os.ErrNotExist) {
				issues = append(issues, fmt.Errorf("%s: %w", dir, err))
			}
		}
	}
	return errors.Join(issues...)
}
