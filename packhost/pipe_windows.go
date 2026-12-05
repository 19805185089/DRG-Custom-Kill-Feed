//go:build windows

package main

import (
	"errors"
	"fmt"
	"os"
	"regexp"
	"syscall"
	"time"
	"unsafe"
)

// One local byte pipe per game session. EOF terminates the presenter
// when UE4SS closes the writer on game exit or mod unload.
func gamePipe(token string) (*os.File, error) {
	if !regexp.MustCompile("^[0-9a-f]+-[0-9a-f]+$").MatchString(token) {
		return nil, errors.New("invalid session token")
	}
	name := wide(`\\.\pipe\CrystalStreak-` + token)
	// PIPE_ACCESS_DUPLEX | FILE_FLAG_FIRST_PIPE_INSTANCE. Reject remote clients;
	// start nonblocking so an abandoned launch has a bounded connection timeout.
	h, _, e := kernel.NewProc("CreateNamedPipeW").Call(uintptr(unsafe.Pointer(name)), 0x80003, 0x9, 1, 4096, 65536, 0, 0)
	if h == ^uintptr(0) {
		return nil, fmt.Errorf("CreateNamedPipe: %w", e)
	}
	file := os.NewFile(h, "CrystalStreak pipe")
	deadline := time.Now().Add(8 * time.Second)
	connect := kernel.NewProc("ConnectNamedPipe")
	for {
		r, _, err := connect.Call(h, 0)
		if r != 0 || err == syscall.Errno(535) {
			break
		} // ERROR_PIPE_CONNECTED
		if err != syscall.Errno(536) || time.Now().After(deadline) {
			file.Close()
			return nil, fmt.Errorf("waiting for game: %w", err)
		}
		time.Sleep(30 * time.Millisecond)
	}
	var blocking uint32
	if r, _, e := kernel.NewProc("SetNamedPipeHandleState").Call(h, uintptr(unsafe.Pointer(&blocking)), 0, 0); r == 0 {
		file.Close()
		return nil, fmt.Errorf("pipe read mode: %w", e)
	}
	return file, nil
}
