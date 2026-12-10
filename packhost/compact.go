package main

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/draw"
	"io"
	"os"
	"path/filepath"
	"time"

	"golang.org/x/image/webp"
)

// A built-in tier references immutable assets by content hash. Its manifest
// (including frame order and timing) is also the key used by prepareTier.
type compactTier struct {
	Version int
	Frames  []string
	FrameMs []int
	Sound   string
	Music   string
}

func readCompactMedia(library, key, suffix string) ([]byte, string, error) {
	digest, err := hex.DecodeString(key)
	if err != nil || len(digest) != sha256.Size {
		return nil, "", errors.New("invalid media hash")
	}
	path := filepath.Join(library, key+suffix)
	f, err := os.Open(path)
	if err != nil {
		return nil, "", err
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, (4<<20)+1))
	if err != nil {
		return nil, "", err
	}
	actual := sha256.Sum256(data)
	if len(data) > 4<<20 || !bytes.Equal(actual[:], digest) {
		return nil, "", fmt.Errorf("invalid shared media %s", path)
	}
	return data, path, nil
}

func loadBuiltinTier(path, library string, kills int) (tier, error) {
	return loadBuiltinTierForPrepare(path, library, kills, "")
}

func loadBuiltinTierForPrepare(path, library string, kills int, prepareRoot string) (tier, error) {
	t := tier{kills: kills, path: path}
	f, err := os.Open(path)
	if err != nil {
		return t, err
	}
	defer f.Close()
	var spec compactTier
	if err = json.NewDecoder(io.LimitReader(f, 16<<10)).Decode(&spec); err != nil {
		return t, err
	}
	if spec.Version != 1 || len(spec.Frames) < 1 || len(spec.Frames) > 90 || len(spec.Frames) != len(spec.FrameMs) {
		return t, errors.New("invalid built-in animation manifest")
	}
	wav, wavePath, err := readCompactMedia(library, spec.Sound, ".wav")
	if err != nil {
		return t, err
	}
	t.soundMs = waveDurationMs(wav)
	if t.soundMs == 0 {
		return t, errors.New("invalid built-in PCM16 WAV")
	}
	t.wave = wavePath
	if spec.Music != "" {
		t.music, _, err = readCompactMedia(library, spec.Music, ".wav")
		if err != nil {
			return t, err
		}
		t.musicMs = waveDurationMs(t.music)
		if t.musicMs == 0 {
			return t, errors.New("invalid built-in music WAV")
		}
	}
	if prepareRoot != "" {
		folder, err := tierFolder(path)
		if err != nil {
			return t, err
		}
		t.folder = folder
		if tierReady(filepath.Join(prepareRoot, filepath.FromSlash(folder)), len(spec.Frames), int64(len(wav)), int64(len(t.music))) {
			t.reload = func() (tier, error) { return loadBuiltinTierForPrepare(path, library, kills, "") }
		}
	}
	var elapsed time.Duration
	var side int
	for i, key := range spec.Frames {
		ms := spec.FrameMs[i]
		if ms < 10 || ms > 10000 {
			return t, errors.New("invalid built-in frame duration")
		}
		data, _, err := readCompactMedia(library, key, ".webp")
		if err != nil {
			return t, err
		}
		if t.reload == nil {
			cfg, err := webp.DecodeConfig(bytes.NewReader(data))
			if err != nil {
				return t, err
			}
			if cfg.Width != cfg.Height || (cfg.Width != 256 && cfg.Width != 512) || (i > 0 && cfg.Width != side) {
				return t, errors.New("invalid built-in frame dimensions")
			}
			side = cfg.Width
			frame, err := webp.Decode(bytes.NewReader(data))
			if err != nil {
				return t, err
			}
			rgba := image.NewRGBA(frame.Bounds())
			draw.Draw(rgba, rgba.Bounds(), frame, image.Point{}, draw.Src)
			t.frames = append(t.frames, rgba)
		}
		elapsed += time.Duration(ms) * time.Millisecond
		t.ends = append(t.ends, elapsed)
	}
	return t, nil
}
