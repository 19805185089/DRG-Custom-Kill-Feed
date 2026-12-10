//go:build windows

package main

import (
	"encoding/json"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

type audioTrack struct {
	command, file, last string
	allowed             map[string]bool
	voice               waveVoice
}

func (t *audioTrack) check(root, dir string, started int64) error {
	file, err := os.Open(filepath.Join(dir, t.command))
	if err != nil {
		return nil
	}
	defer file.Close()
	var cmd struct {
		ID, Folder string
		Volume     int
		At         int64
	}
	if err := json.NewDecoder(io.LimitReader(file, 1024)).Decode(&cmd); err != nil ||
		cmd.ID == "" || cmd.ID == t.last || cmd.At < started || time.Now().UnixMilli()-cmd.At >= 2000 {
		return nil
	}
	t.last = cmd.ID
	if cmd.Folder == "" {
		return t.voice.stop()
	}
	if t.allowed[cmd.Folder] && cmd.Volume >= 1 && cmd.Volume <= 100 {
		return t.voice.play(filepath.Join(root, filepath.FromSlash(cmd.Folder), t.file), cmd.Volume)
	}
	return nil
}

func serveAudio(saved string, started int64) error {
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
	catalog, err := readPreparedCatalog(filepath.Join(root, catalogFileName))
	if err != nil {
		return err
	}
	cue := &audioTrack{command: "sound.json", file: "sound.wav", allowed: map[string]bool{}}
	music := &audioTrack{command: "command.json", file: "music.wav", allowed: map[string]bool{}}
	catalog.eachTier(func(t preparedTier) {
		if t.SoundMs > 0 {
			cue.allowed[t.Folder] = true
		}
		if t.MusicMs > 0 {
			music.allowed[t.Folder] = true
		}
	})
	if len(cue.allowed) == 0 && len(music.allowed) == 0 {
		return nil
	}
	defer cue.voice.stop()
	defer music.voice.stop()
	dir := filepath.Join(root, audioControlDir)
	watcher, _, err := kernel.NewProc("FindFirstChangeNotificationW").Call(uintptr(unsafe.Pointer(wide(dir))), 0, 0x19)
	if watcher == ^uintptr(0) {
		return err
	}
	defer kernel.NewProc("FindCloseChangeNotification").Call(watcher)
	// Reloads can start a successor while the previous audio service is still running.
	ownerFile := filepath.Join(dir, "owner")
	owner := fmt.Sprintf("%d/%d", os.Getpid(), started)
	if err := os.WriteFile(ownerFile, []byte(owner), 0644); err != nil {
		return err
	}
	handles := [2]uintptr{uintptr(parent), watcher}
	wait := kernel.NewProc("WaitForMultipleObjects")
	next := kernel.NewProc("FindNextChangeNotification")
	for {
		token, err := os.ReadFile(ownerFile)
		if err != nil || string(token) != owner {
			return nil
		}
		for _, track := range []*audioTrack{cue, music} {
			if err := track.check(root, dir, started); err != nil {
				log.Printf("Audio %s: %v", track.file, err)
			}
		}
		result, _, err := wait.Call(2, uintptr(unsafe.Pointer(&handles[0])), 0, 0xffffffff)
		if result == 0 {
			return nil
		}
		if result != 1 {
			return err
		}
		// Arm before reading so changes that race the read also signal the next wait.
		if ok, _, err := next.Call(watcher); ok == 0 {
			return err
		}
	}
}
