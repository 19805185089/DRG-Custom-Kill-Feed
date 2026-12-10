package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"fmt"
	"image"
	"image/draw"
	"image/png"
	"os"
	"path/filepath"
)

// A style's optional counter.png is eleven equal cells in 0123456789× order.
func prepareCounter(root, source string, styleRoots ...string) (string, error) {
	return prepareCounterCached(nil, root, source, styleRoots...)
}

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
		if cache != nil {
			cache[path] = rel
		}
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
	if cache != nil {
		cache[path] = rel
	}
	return rel, nil
}

// PlaySoundW has no per-call gain. Scale the actual PCM payload, leaving RIFF metadata intact.
func volumeFiles(dir, prefix string, original []byte) error {
	if waveDurationMs(original) == 0 {
		return fmt.Errorf("invalid WAV for gain adjustment")
	}
	out := bytes.Clone(original)
	for step := 10; step < 100; step += 10 {
		for i := 12; i+8 <= len(out); {
			size := int(binary.LittleEndian.Uint32(out[i+4:]))
			start := i + 8
			if string(out[i:i+4]) == "data" {
				for j := start; j+1 < start+size; j += 2 {
					sample := int(int16(binary.LittleEndian.Uint16(original[j:])))
					binary.LittleEndian.PutUint16(out[j:], uint16(int16(sample*step/100)))
				}
			}
			i = start + size + size%2
		}
		if err := os.WriteFile(filepath.Join(dir, fmt.Sprintf("%s-%d.wav", prefix, step)), out, 0644); err != nil {
			return err
		}
	}
	return nil
}
