//go:build windows

package main

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

// PlaySoundW has one asynchronous voice per process. The game owns the short
// cue. The asset preparer keeps a second voice only for installations with music.
func serveMusic(saved string, started int64) error {
	parent, err := syscall.OpenProcess(0x100000|0x1000, false, uint32(os.Getppid()))
	if err != nil {
		return nil
	}
	defer syscall.CloseHandle(parent)
	name := make([]uint16, 32768)
	n := uint32(len(name))
	ok, _, _ := queryName.Call(uintptr(parent), 0, uintptr(unsafe.Pointer(&name[0])), uintptr(unsafe.Pointer(&n)))
	if ok == 0 {
		return nil
	}
	switch strings.ToLower(filepath.Base(syscall.UTF16ToString(name[:n]))) {
	case "fsd.exe", "fsd-win64-shipping.exe", "fsd-wingdk-shipping.exe":
	default:
		return nil
	}
	root := filepath.Join(saved, "Saved", "SaveGames", "Mods", saveFolder)
	var catalog struct{ Styles []preparedStyle }
	data, e := os.ReadFile(filepath.Join(root, "catalog.json"))
	if e != nil {
		return e
	}
	if e = json.Unmarshal(data, &catalog); e != nil {
		return e
	}
	allowed := map[string]bool{}
	for _, s := range catalog.Styles {
		if s.Weakpoint != nil && s.Weakpoint.MusicMs > 0 {
			allowed[s.Weakpoint.Folder] = true
		}
		for _, t := range s.Tiers {
			if t.MusicMs > 0 {
				allowed[t.Folder] = true
			}
		}
	}
	if len(allowed) == 0 {
		return nil
	}
	dir := filepath.Join(root, "music-control")
	if e = os.MkdirAll(dir, 0755); e != nil {
		return e
	}
	watcher, _, e := kernel.NewProc("FindFirstChangeNotificationW").Call(uintptr(unsafe.Pointer(wide(dir))), 0, 0x19)
	if watcher == ^uintptr(0) {
		return e
	}
	defer kernel.NewProc("FindCloseChangeNotification").Call(watcher)
	// A mod reload can start a new preparer before the game process exits.
	// Retire the previous voice when its successor claims this directory.
	ownerFile := filepath.Join(dir, "owner")
	owner := fmt.Sprintf("%d/%d", os.Getpid(), started)
	if err = os.WriteFile(ownerFile, []byte(owner), 0644); err != nil {
		return err
	}
	handles := [2]uintptr{uintptr(parent), watcher}
	wait := kernel.NewProc("WaitForMultipleObjects")
	next := kernel.NewProc("FindNextChangeNotification")
	var last string
	file := filepath.Join(dir, "command.json")
	for {
		// Arm before reading so a write racing the read also signals the next wait.
		token, e := os.ReadFile(ownerFile)
		if e != nil || string(token) != owner {
			return nil
		}
		f, e := os.Open(file)
		if e == nil {
			b, err := io.ReadAll(io.LimitReader(f, 1024))
			f.Close()
			var c struct {
				ID, Folder string
				Volume     int
				At         int64
			}
			if err == nil && json.Unmarshal(b, &c) == nil && c.ID != "" && c.ID != last && c.At >= started && time.Now().UnixMilli()-c.At < 2000 {
				last = c.ID
				if c.Folder == "" {
					sound.Call(0, 0, 0)
				} else if allowed[c.Folder] && c.Volume >= 10 && c.Volume <= 100 && c.Volume%10 == 0 {
					base := "music.wav"
					if c.Volume < 100 {
						base = fmt.Sprintf("music-%d.wav", c.Volume)
					}
					play(filepath.Join(root, filepath.FromSlash(c.Folder), base))
				}
			}
		}
		result, _, err := wait.Call(2, uintptr(unsafe.Pointer(&handles[0])), 0, 0xffffffff)
		if result == 0 {
			return nil
		}
		if result != 1 {
			return err
		}
		if ok, _, err := next.Call(watcher); ok == 0 {
			return err
		}
	}
}
