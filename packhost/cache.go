package main

import (
	"image/png"
	"os"
	"path/filepath"
)

// Prepared WAV lengths are known. Generated PNGs end in a fixed IEND chunk,
// so an interrupted write can be detected without decompressing every frame again.
func cachedFile(path string, want int64) bool {
	info, err := os.Stat(path)
	if err != nil || !info.Mode().IsRegular() || info.Size() <= 0 || (want >= 0 && info.Size() != want) {
		return false
	}
	if filepath.Ext(path) != ".png" {
		return true
	}
	const endChunk = "\x00\x00\x00\x00IEND\xaeB\x60\x82"
	if info.Size() < int64(len(endChunk)) {
		return false
	}
	f, err := os.Open(path)
	if err != nil {
		return false
	}
	defer f.Close()
	if _, err = png.DecodeConfig(f); err != nil {
		return false
	}
	var tail [len(endChunk)]byte
	_, err = f.ReadAt(tail[:], info.Size()-int64(len(tail)))
	return err == nil && string(tail[:]) == endChunk
}

func publishCache(stage, destination string) error {
	err := os.Rename(stage, destination)
	if err == nil {
		return nil
	}
	if info, e := os.Stat(destination); e != nil || !info.IsDir() {
		return err
	}
	// Another preparer can publish this hash first. A pre-existing directory
	// may also have lost individual assets. Leave healthy, possibly playing
	// files alone and only install complete missing/truncated files.
	entries, err := os.ReadDir(stage)
	if err != nil {
		return err
	}
	for _, entry := range entries {
		info, err := entry.Info()
		if err != nil {
			return err
		}
		dst := filepath.Join(destination, entry.Name())
		if cachedFile(dst, info.Size()) {
			continue
		}
		if err = os.Rename(filepath.Join(stage, entry.Name()), dst); err != nil && !cachedFile(dst, info.Size()) {
			return err
		}
	}
	return nil
}
