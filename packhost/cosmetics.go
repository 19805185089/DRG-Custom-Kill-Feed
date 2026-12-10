package main

import (
	"bytes"
	"crypto/sha256"
	"fmt"
	"image"
	"image/draw"
	"image/png"
	"os"
	"path/filepath"
)

// A style's optional counter.png is eleven equal cells in 0123456789× order.
func prepareCounterCached(cache map[string]string, root, source string, styleRoots ...string) (string, error) {
	path := filepath.Join(source, "default-counter.png")
	for _, dir := range styleRoots {
		candidate := filepath.Join(dir, "counter.png")
		if _, err := os.Stat(candidate); err == nil {
			path = candidate
			break
		} else if !os.IsNotExist(err) {
			return "", err
		}
	}
	if rel, ok := cache[path]; ok {
		return rel, nil
	}
	info, err := os.Stat(path)
	if err != nil {
		return "", err
	}
	if info.Size() > 1<<20 {
		return "", fmt.Errorf("counter.png exceeds 1 MiB")
	}
	data, err := os.ReadFile(path)
	if err != nil {
		return "", err
	}
	cfg, err := png.DecodeConfig(bytes.NewReader(data))
	if err != nil || cfg.Width != 352 || cfg.Height != 48 {
		return "", fmt.Errorf("counter.png requires 352 × 48 PNG")
	}
	rel := fmt.Sprintf("numbers/%x", sha256.Sum256(data))
	dir := filepath.Join(root, rel)
	ready := true
	for i := 0; i < 11; i++ {
		if !cachedFile(filepath.Join(dir, fmt.Sprintf("%02d.png", i)), -1) {
			ready = false
			break
		}
	}
	if ready {
		cache[path] = rel
		return rel, nil
	}
	atlas, err := png.Decode(bytes.NewReader(data))
	if err != nil {
		return "", err
	}
	if err = os.MkdirAll(filepath.Dir(dir), 0755); err != nil {
		return "", err
	}
	temp, err := os.MkdirTemp(filepath.Dir(dir), "digits-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(temp)
	for n := 0; n < 11; n++ {
		glyph := image.NewNRGBA(image.Rect(0, 0, 32, 48))
		draw.Draw(glyph, glyph.Bounds(), atlas, image.Pt(32*n, 0), draw.Src)
		f, e := os.Create(filepath.Join(temp, fmt.Sprintf("%02d.png", n)))
		if e != nil {
			return "", e
		}
		e = png.Encode(f, glyph)
		closed := f.Close()
		if e != nil {
			return "", e
		}
		if closed != nil {
			return "", closed
		}
	}
	if err = publishCache(temp, dir); err != nil {
		return rel, err
	}
	cache[path] = rel
	return rel, nil
}
