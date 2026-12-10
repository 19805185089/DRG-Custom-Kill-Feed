package main

import (
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"image/png"
	"io"
	"log"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"time"
)

type preparedTier struct {
	SoundKey string `json:"soundKey,omitempty"`
	MusicKey string `json:"musicKey,omitempty"`
	MusicMs  int    `json:"musicMs,omitempty"`
	SoundMs  int    `json:"soundMs"`
	Kills    int    `json:"kills"`
	Folder   string `json:"folder"`
	Ms       []int  `json:"ms"`
}
type preparedStyle struct {
	AudioDefaults  json.RawMessage `json:"audioDefaults,omitempty"`
	RowSpacing     int             `json:"rowSpacing,omitempty"`
	RowLifetimeMs  int             `json:"rowLifetimeMs,omitempty"`
	Weakpoint      *preparedTier   `json:"weakpoint,omitempty"`
	WeakpointTiers []preparedTier  `json:"weakpointTiers,omitempty"`
	WeakpointTint  string          `json:"weakpointTint,omitempty"`
	Counter        string          `json:"counter,omitempty"`
	ID             string          `json:"id"`
	Name           string          `json:"name"`
	Window         int             `json:"windowMs"`
	Tiers          []preparedTier  `json:"tiers"`
}

const (
	audioProtocol   = 1
	audioControlDir = "music-control"
	catalogFileName = "catalog.json"
)

type preparedCatalog struct {
	Styles         []preparedStyle `json:"styles"`
	Warnings       []string        `json:"warnings"`
	BattlefieldCue *preparedTier   `json:"battlefieldVCue,omitempty"`
	AudioProtocol  int             `json:"audioProtocol"`
}

func readPreparedCatalog(path string) (preparedCatalog, error) {
	raw, err := os.ReadFile(path)
	if err != nil {
		return preparedCatalog{}, err
	}
	var catalog preparedCatalog
	if err := json.Unmarshal(raw, &catalog); err != nil {
		return preparedCatalog{}, err
	}
	return catalog, nil
}

func (c preparedCatalog) eachTier(visit func(preparedTier)) {
	for _, style := range c.Styles {
		for _, tier := range style.Tiers {
			visit(tier)
		}
		if style.Weakpoint != nil {
			visit(*style.Weakpoint)
		}
		for _, tier := range style.WeakpointTiers {
			visit(tier)
		}
	}
	if c.BattlefieldCue != nil {
		visit(*c.BattlefieldCue)
	}
}

func tierReady(dir string, frameCount int, wavSize int64, musicSize int64) bool {
	if wavSize > 0 && !cachedFile(filepath.Join(dir, "sound.wav"), wavSize) {
		return false
	}
	if musicSize > 0 && !cachedFile(filepath.Join(dir, "music.wav"), musicSize) {
		return false
	}
	for i := 0; i < frameCount; i++ {
		if !cachedFile(filepath.Join(dir, fmt.Sprintf("%03d.png", i)), -1) {
			return false
		}
	}
	return true
}
func tierFolder(path string) (string, error) {
	file, err := os.Open(path)
	if err != nil {
		return "", err
	}
	defer file.Close()
	h := sha256.New()
	if _, err = io.Copy(h, file); err != nil {
		return "", err
	}
	return fmt.Sprintf("media/v13-%x", h.Sum(nil)), nil
}

func prepareTier(root string, t tier) (preparedTier, error) {
	p := preparedTier{Kills: t.kills, SoundMs: t.soundMs, MusicMs: t.musicMs}
	if t.musicMs > 0 {
		p.MusicKey = fmt.Sprintf("%x", sha256.Sum256(t.music))
	}
	folder := t.folder
	if folder == "" {
		var err error
		if folder, err = tierFolder(t.path); err != nil {
			return p, err
		}
	}
	p.Folder = folder
	prev := time.Duration(0)
	for _, end := range t.ends {
		p.Ms = append(p.Ms, int((end-prev)/time.Millisecond))
		prev = end
	}
	dir := filepath.Join(root, filepath.FromSlash(p.Folder))
	var waveSize int64
	if t.wave != "" {
		p.SoundKey = filepath.Base(t.wave)
		info, e := os.Stat(t.wave)
		if e != nil {
			return p, e
		}
		waveSize = info.Size()
	}
	if tierReady(dir, len(t.ends), waveSize, int64(len(t.music))) {
		return p, nil
	}
	if len(t.frames) != len(t.ends) && t.reload != nil {
		reloaded, err := t.reload()
		if err != nil {
			return p, err
		}
		return prepareTier(root, reloaded)
	}
	if err := os.MkdirAll(filepath.Dir(dir), 0755); err != nil {
		return p, err
	}
	tmp, err := os.MkdirTemp(filepath.Dir(dir), "build-")
	if err != nil {
		return p, err
	}
	defer os.RemoveAll(tmp)
	for i, img := range t.frames {
		f, e := os.Create(filepath.Join(tmp, fmt.Sprintf("%03d.png", i)))
		if e != nil {
			return p, e
		}
		e = png.Encode(f, img)
		closeErr := f.Close()
		if e != nil {
			return p, e
		}
		if closeErr != nil {
			return p, closeErr
		}
	}
	if t.musicMs > 0 {
		if err = os.WriteFile(filepath.Join(tmp, "music.wav"), t.music, 0644); err != nil {
			return p, err
		}
	}
	if waveSize > 0 {
		wav, err := os.ReadFile(t.wave)
		if err != nil {
			return p, err
		}
		if err = os.WriteFile(filepath.Join(tmp, "sound.wav"), wav, 0644); err != nil {
			return p, err
		}
	}
	return p, publishCache(tmp, dir)
}
func prepareBattlefieldCue(source, root string) (*preparedTier, error) {
	path := filepath.Join(source, "Cues", "battlefield-v.wav")
	wav, err := os.ReadFile(path)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	duration := waveDurationMs(wav)
	if duration == 0 {
		return nil, errors.New("invalid PCM16 WAV")
	}
	cue, err := prepareTier(root, tier{path: path, wave: path, soundMs: duration})
	if err != nil {
		return nil, err
	}
	cue.SoundKey = fmt.Sprintf("%x.wav", sha256.Sum256(wav))
	return &cue, nil
}

func prepare(source, saved string) error {
	mods := filepath.Join(saved, "Saved", "SaveGames", "Mods")
	root := filepath.Join(mods, saveFolder)
	if e := os.MkdirAll(root, 0755); e != nil {
		return e
	}
	builtin := filepath.Join(source, "Styles")
	custom := filepath.Join(root, "Styles")
	if e := os.MkdirAll(custom, 0755); e != nil {
		return e
	}
	var issues []error
	if err := migrateLegacy(mods, root); err != nil {
		issues = append(issues, fmt.Errorf("legacy import (will retry): %w", err))
	}
	// MintCat can overlay a new edition onto an existing installation. Ignore
	// old bundled folders while continuing to discover player-installed styles.
	bundled, err := bundledStyleIDs(source)
	if err != nil {
		return err
	}
	styleRoots := map[string]string{}
	for _, d := range []string{custom, builtin} {
		entries, e := os.ReadDir(d)
		if e != nil {
			issues = append(issues, e)
			continue
		}
		for _, v := range entries {
			if v.IsDir() && (d == custom || bundled == nil || slices.Contains(bundled, v.Name())) {
				styleRoots[v.Name()] = filepath.Join(d, v.Name())
			}
		}
	}
	issues = append(issues, addMintCatExtensions(source, styleRoots)...)
	var names []string
	for id := range styleRoots {
		names = append(names, id)
	}
	sort.Strings(names)
	var warnings []string
	for _, e := range issues {
		warnings = append(warnings, e.Error())
	}
	result := []preparedStyle{}
	counterCache := map[string]string{}
	// Release each style's decoded high-resolution frames before loading the next.
	for _, id := range names {
		s, e := loadOverlayForPrepare(styleRoots[id], filepath.Join(custom, id), filepath.Join(root, "audio-cache"), root)
		if e != nil {
			warnings = append(warnings, fmt.Sprintf("%s: %v", id, e))
			continue
		}
		out := preparedStyle{AudioDefaults: s.audioDefaults, RowSpacing: s.rowSpacing, RowLifetimeMs: s.rowLifetimeMs, WeakpointTint: s.weakpointTint, ID: s.id, Name: s.name, Window: int(s.window / time.Millisecond)}
		counterPath, glyphErr := prepareCounterCached(counterCache, root, source, filepath.Join(custom, s.id), styleRoots[id])
		if glyphErr != nil {
			warnings = append(warnings, fmt.Sprintf("%s: %v", s.id, glyphErr))
			counterPath, _ = prepareCounterCached(counterCache, root, source)
		}
		out.Counter = counterPath
		for _, t := range s.tiers {
			p, e := prepareTier(root, t)
			if e != nil {
				warnings = append(warnings, e.Error())
				break
			}
			out.Tiers = append(out.Tiers, p)
		}
		if len(out.Tiers) != len(s.tiers) {
			continue
		}
		prepareWeakpoint := func(path string, kills int) *preparedTier {
			t, err := loadTierForPrepare(path, filepath.Join(root, "audio-cache"), kills, true, root)
			if err == nil {
				var p preparedTier
				p, err = prepareTier(root, t)
				if err == nil {
					return &p
				}
			}
			warnings = append(warnings, fmt.Sprintf("%s weakpoint %s: %v", id, filepath.Base(path), err))
			return nil
		}
		if s.weakpointPath != "" {
			out.Weakpoint = prepareWeakpoint(s.weakpointPath, 0)
		}
		if s.weakpointError != nil {
			warnings = append(warnings, fmt.Sprintf("%s weakpointTiers: %v", id, s.weakpointError))
		}
		for _, ref := range s.weakpointTiers {
			if p := prepareWeakpoint(ref.File, ref.Kills); p != nil {
				out.WeakpointTiers = append(out.WeakpointTiers, *p)
			}
		}
		result = append(result, out)
	}
	battlefieldVCue, err := prepareBattlefieldCue(source, root)
	if err != nil {
		warnings = append(warnings, fmt.Sprintf("Battlefield V cue: %v", err))
	}
	if err := os.MkdirAll(filepath.Join(root, audioControlDir), 0755); err != nil {
		return err
	}
	catalog := preparedCatalog{
		Styles: result, Warnings: warnings, BattlefieldCue: battlefieldVCue, AudioProtocol: audioProtocol,
	}
	catalogPath := filepath.Join(root, catalogFileName)
	previous, _ := readPreparedCatalog(catalogPath)
	b, e := json.Marshal(catalog)
	if e != nil {
		return e
	}
	tmp, e := os.CreateTemp(root, "catalog-")
	if e != nil {
		return e
	}
	defer os.Remove(tmp.Name())
	_, e = tmp.Write(b)
	closed := tmp.Close()
	if e != nil {
		return e
	}
	if closed != nil {
		return closed
	}
	if err := os.Rename(tmp.Name(), catalogPath); err != nil {
		return err
	}
	if len(catalog.Styles) > 0 && len(catalog.Warnings) == 0 {
		if err := cleanPreparedCache(root, catalog, previous); err != nil {
			log.Printf("Clean old cache (will retry): %v", err)
		}
	}
	return nil
}
