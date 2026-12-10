package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"image"
	"image/draw"
	"image/png"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"slices"
	"sort"
	"strings"
	"time"
)

var safeTier = regexp.MustCompile("^[a-zA-Z0-9_-]+[.]webpack$")

type tierRef struct {
	Kills int
	File  string
}
type manifest struct {
	AudioDefaults  json.RawMessage `json:"audioDefaults"`
	RowSpacing     json.RawMessage `json:"rowSpacing"`
	RowLifetimeMs  json.RawMessage `json:"rowLifetimeMs"`
	Version        int
	Name           string
	Weakpoint      string
	WeakpointTiers json.RawMessage `json:"weakpointTiers"`
	WeakpointTint  json.RawMessage `json:"weakpointTint"`
	WindowMs       int
	Tiers          []tierRef
}
type tier struct {
	kills   int
	path    string
	folder  string
	reload  func() (tier, error)
	frames  []*image.RGBA
	ends    []time.Duration
	wave    string
	soundMs int
	music   []byte
	musicMs int
}
type style struct {
	audioDefaults  json.RawMessage
	id, name       string
	window         time.Duration
	rowSpacing     int
	rowLifetimeMs  int
	weakpointPath  string
	weakpointTint  string
	weakpointTiers []tierRef
	weakpointError error
	tiers          []tier
}

func parseWeakpointTiers(raw json.RawMessage) ([]tierRef, error) {
	if len(raw) == 0 {
		return nil, nil
	}
	var refs []tierRef
	if err := json.Unmarshal(raw, &refs); err != nil {
		return nil, err
	}
	previous := 0
	for _, ref := range refs {
		if ref.Kills <= previous || !safeTier.MatchString(ref.File) {
			return nil, errors.New("expected increasing positive kill thresholds and safe .webpack filenames")
		}
		previous = ref.Kills
	}
	return refs, nil
}

func readMember(files map[string]*zip.File, name string) ([]byte, error) {
	f := files[name]
	if f == nil {
		return nil, fmt.Errorf("missing %s", name)
	}
	r, err := f.Open()
	if err != nil {
		return nil, err
	}
	defer r.Close()
	return io.ReadAll(io.LimitReader(r, 32<<20))
}

func waveDurationMs(b []byte) int {
	if len(b) < 12 || string(b[:4]) != "RIFF" || string(b[8:12]) != "WAVE" {
		return 0
	}
	end := int64(binary.LittleEndian.Uint32(b[4:8])) + 8
	if end != int64(len(b)) {
		return 0
	}
	channels, rate, data := 0, 0, 0
	for pos := 12; pos+8 <= len(b); {
		n := int(binary.LittleEndian.Uint32(b[pos+4 : pos+8]))
		key := string(b[pos : pos+4])
		pos += 8
		if n > len(b)-pos {
			return 0
		}
		if key == "fmt " {
			if n < 16 || binary.LittleEndian.Uint16(b[pos:]) != 1 || binary.LittleEndian.Uint16(b[pos+14:]) != 16 {
				return 0
			}
			channels = int(binary.LittleEndian.Uint16(b[pos+2:]))
			rate = int(binary.LittleEndian.Uint32(b[pos+4:]))
		}
		if key == "data" {
			data = n
		}
		pos += n + (n % 2)
	}
	if !(channels >= 1 && channels <= 2 && rate >= 8000 && rate <= 48000 && data > 0 && data%(channels*2) == 0 && data <= rate*channels*2*20) {
		return 0
	}
	return (data*1000 + rate*channels*2 - 1) / (rate * channels * 2)
}

func loadTier(path, cache string, kills int, optional bool) (tier, error) {
	return loadTierForPrepare(path, cache, kills, optional, "")
}

func loadTierForPrepare(path, cache string, kills int, optional bool, prepareRoot string) (tier, error) {
	t := tier{kills: kills, path: path}
	info, err := os.Stat(path)
	if err != nil {
		return t, err
	}
	if info.Size() > 34<<20 {
		return t, errors.New("pack exceeds limit")
	}
	z, err := zip.OpenReader(path)
	if err != nil {
		return t, err
	}
	defer z.Close()
	files := map[string]*zip.File{}
	var total uint64
	for _, f := range z.File {
		if f.UncompressedSize64 > 32<<20 || files[f.Name] != nil {
			return t, errors.New("oversized or duplicate entry")
		}
		total += f.UncompressedSize64
		if total > 32<<20 {
			return t, errors.New("pack exceeds 32 MiB")
		}
		files[f.Name] = f
	}
	data, err := readMember(files, "tier.json")
	if err != nil {
		return t, err
	}
	var spec struct {
		Version int
		Icon    string
		FrameMs []int
	}
	if err = json.Unmarshal(data, &spec); err != nil {
		return t, err
	}
	hasIcon := spec.Icon != "" || len(spec.FrameMs) != 0
	expectedEntries := len(spec.FrameMs) + 1
	if hasIcon {
		expectedEntries++
	}
	if files["sound.wav"] != nil {
		expectedEntries++
	}
	if files["music.wav"] != nil {
		expectedEntries++
	}
	if spec.Version != 1 || (hasIcon && ((spec.Icon != "icon.webp" && spec.Icon != "icon.png") || len(spec.FrameMs) < 1)) || (!hasIcon && (!optional || (files["sound.wav"] == nil && files["music.wav"] == nil))) || len(spec.FrameMs) > 90 || len(files) != expectedEntries {
		return t, errors.New("invalid tier manifest or unexpected entries")
	}
	var elapsed time.Duration
	for i, ms := range spec.FrameMs {
		if ms < 10 || ms > 10000 {
			return t, errors.New("frame duration outside 10..10000 ms")
		}
		if files[fmt.Sprintf("frames/%03d.png", i)] == nil {
			return t, fmt.Errorf("missing frames/%03d.png", i)
		}
		elapsed += time.Duration(ms) * time.Millisecond
		t.ends = append(t.ends, elapsed)
	}
	if files["music.wav"] != nil {
		t.music, err = readMember(files, "music.wav")
		if err != nil {
			return t, err
		}
		t.musicMs = waveDurationMs(t.music)
		if t.musicMs == 0 {
			return t, errors.New("invalid music WAV")
		}
	}
	var waveSize int64
	if !optional || files["sound.wav"] != nil {
		wav, err := readMember(files, "sound.wav")
		if err != nil {
			return t, err
		}
		t.soundMs = waveDurationMs(wav)
		if t.soundMs == 0 {
			return t, errors.New("invalid PCM16 WAV")
		}
		waveSize = int64(len(wav))
		if err = os.MkdirAll(cache, 0755); err != nil {
			return t, err
		}
		t.wave = filepath.Join(cache, fmt.Sprintf("%x.wav", sha256.Sum256(wav)))
		existing, e := os.ReadFile(t.wave)
		if e != nil || !bytes.Equal(existing, wav) {
			f, e := os.CreateTemp(cache, "cue-")
			if e != nil {
				return t, e
			}
			defer os.Remove(f.Name())
			_, e = f.Write(wav)
			closeErr := f.Close()
			if e != nil {
				return t, e
			}
			if closeErr != nil {
				return t, closeErr
			}
			if e = os.Rename(f.Name(), t.wave); e != nil {
				return t, e
			}
		}
	}
	if prepareRoot != "" {
		folder, err := tierFolder(path)
		if err != nil {
			return t, err
		}
		t.folder = folder
		if tierReady(filepath.Join(prepareRoot, filepath.FromSlash(folder)), len(spec.FrameMs), waveSize, int64(len(t.music))) {
			t.reload = func() (tier, error) { return loadTierForPrepare(path, cache, kills, optional, "") }
			return t, nil
		}
	}
	if hasIcon {
		if _, err = readMember(files, spec.Icon); err != nil {
			return t, err
		}
	}
	frameSize := 0
	for i := range spec.FrameMs {
		data, e := readMember(files, fmt.Sprintf("frames/%03d.png", i))
		if e != nil {
			return t, e
		}
		cfg, e := png.DecodeConfig(bytes.NewReader(data))
		if e != nil || cfg.Width != cfg.Height || (cfg.Width != 256 && cfg.Width != 512) {
			return t, errors.New("expected 256 × 256 or 512 × 512 PNG frame")
		}
		if i > 0 && cfg.Width != frameSize {
			return t, errors.New("all frames in a tier must use the same dimensions")
		}
		frameSize = cfg.Width
		frame, e := png.Decode(bytes.NewReader(data))
		if e != nil {
			return t, e
		}
		rgba := image.NewRGBA(frame.Bounds())
		draw.Draw(rgba, rgba.Bounds(), frame, image.Point{}, draw.Src)
		t.frames = append(t.frames, rgba)
	}
	return t, nil
}

func loadStyle(dir, cache string) (style, error) { return loadOverlay(dir, "", cache) }
func loadOverlay(dir, override, cache string) (style, error) {
	return loadOverlayForPrepare(dir, override, cache, "")
}
func loadOverlayForPrepare(dir, override, cache, prepareRoot string) (style, error) {
	locate := func(name string) string {
		if override != "" {
			p := filepath.Join(override, name)
			if _, e := os.Stat(p); e == nil {
				return p
			}
		}
		return filepath.Join(dir, name)
	}
	s := style{id: filepath.Base(dir)}
	var m manifest
	data, err := os.ReadFile(locate("style.json"))
	if err != nil {
		return s, err
	}
	if err = json.Unmarshal(data, &m); err != nil {
		return s, err
	}
	if m.Version != 1 || strings.TrimSpace(m.Name) == "" || m.WindowMs < 100 || m.WindowMs > 600000 || len(m.Tiers) == 0 || m.Tiers[0].Kills != 1 {
		return s, errors.New("invalid style: require name, window 100..600000 ms and first tier at 1")
	}
	if safeTier.MatchString(m.Weakpoint) {
		s.weakpointPath = locate(m.Weakpoint)
	}
	s.weakpointTiers, s.weakpointError = parseWeakpointTiers(m.WeakpointTiers)
	_ = json.Unmarshal(m.WeakpointTint, &s.weakpointTint)
	_ = json.Unmarshal(m.RowSpacing, &s.rowSpacing)
	_ = json.Unmarshal(m.RowLifetimeMs, &s.rowLifetimeMs)
	for i := range s.weakpointTiers {
		s.weakpointTiers[i].File = locate(s.weakpointTiers[i].File)
	}
	s.name = m.Name
	s.audioDefaults = m.AudioDefaults
	s.window = time.Duration(m.WindowMs) * time.Millisecond
	prev := 0
	for _, r := range m.Tiers {
		if r.Kills <= prev || !safeTier.MatchString(r.File) {
			return s, errors.New("invalid tier sequence or filename")
		}
		path := locate(r.File)
		var t tier
		var e error
		compact := filepath.Join(dir, strings.TrimSuffix(r.File, ".webpack")+".ckf")
		// User-installed v1 overrides win. Prefer the current built-in descriptor
		// over a stale unpacked v1 file left from an older MintCat integration.
		if _, err := os.Stat(compact); path == filepath.Join(dir, r.File) && err == nil {
			library := filepath.Join(filepath.Dir(filepath.Dir(dir)), "Media")
			t, e = loadBuiltinTierForPrepare(compact, library, r.Kills, prepareRoot)
		} else {
			t, e = loadTierForPrepare(path, cache, r.Kills, false, prepareRoot)
		}
		if e != nil {
			return s, fmt.Errorf("%s: %w", r.File, e)
		}
		s.tiers = append(s.tiers, t)
		prev = r.Kills
	}
	return s, nil
}

// Older installers have no roster. They discover all bundled directories.
func bundledStyleIDs(root string) ([]string, error) {
	data, err := os.ReadFile(filepath.Join(root, "bundled-styles.json"))
	if os.IsNotExist(err) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var ids []string
	if err := json.Unmarshal(data, &ids); err != nil {
		return nil, fmt.Errorf("bundled style list: %w", err)
	}
	return ids, nil
}

func catalog(root string) ([]style, []error) {
	return catalogWithCache(root, filepath.Join(root, "Cache"))
}
func catalogWithCache(root, cache string) ([]style, []error) {
	bundled, err := bundledStyleIDs(root)
	if err != nil {
		return nil, []error{err}
	}
	dirs, err := os.ReadDir(filepath.Join(root, "Styles"))
	if err != nil {
		return nil, []error{err}
	}
	roots := map[string]string{}
	for _, d := range dirs {
		if d.IsDir() && (bundled == nil || slices.Contains(bundled, d.Name())) {
			roots[d.Name()] = filepath.Join(root, "Styles", d.Name())
		}
	}
	errs := addMintCatExtensions(root, roots)
	var ids []string
	for id := range roots {
		ids = append(ids, id)
	}
	sort.Strings(ids)
	var out []style
	for _, id := range ids {
		s, e := loadStyle(roots[id], cache)
		if e != nil {
			errs = append(errs, fmt.Errorf("%s: %w", id, e))
			continue
		}
		out = append(out, s)
	}
	return out, errs
}

type streak struct {
	count int
	last  time.Time
}

func (s *streak) hit(style *style, n int, now time.Time) *tier {
	if s.last.IsZero() || now.Sub(s.last) >= style.window {
		s.count = 0
	}
	s.count += n
	s.last = now
	i := sort.Search(len(style.tiers), func(i int) bool { return style.tiers[i].kills > s.count })
	return &style.tiers[i-1]
}
func (t *tier) frame(elapsed time.Duration) *image.RGBA {
	i := sort.Search(len(t.ends), func(i int) bool { return t.ends[i] > elapsed })
	if i >= len(t.frames) {
		i = len(t.frames) - 1
	}
	return t.frames[i]
}
