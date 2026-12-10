//go:build windows

package main

import (
	"fmt"
	"io"
	"os"
	"runtime"
	"syscall"
	"unsafe"
)

var winmm = syscall.NewLazyDLL("winmm.dll")
var waveOpen = winmm.NewProc("waveOutOpen")
var wavePrepare = winmm.NewProc("waveOutPrepareHeader")
var waveWrite = winmm.NewProc("waveOutWrite")
var waveReset = winmm.NewProc("waveOutReset")
var waveUnprepare = winmm.NewProc("waveOutUnprepareHeader")
var waveClose = winmm.NewProc("waveOutClose")

type waveFormat struct {
	format, channels                 uint16
	rate, bytesPerSecond             uint32
	blockAlign, bitsPerSample, extra uint16
}

type waveHeader struct {
	data             *byte
	length, recorded uint32
	user             uintptr
	flags, loops     uint32
	next, reserved   uintptr
}

type waveVoice struct {
	handle   uintptr
	header   waveHeader
	pins     runtime.Pinner
	prepared bool
}

func (v *waveVoice) play(path string, volume int) error {
	file, err := os.Open(path)
	if err != nil {
		return err
	}
	data, err := io.ReadAll(io.LimitReader(file, 32<<20))
	file.Close()
	if err != nil {
		return err
	}
	pcm, ok := parsePCM16(data)
	if !ok {
		return fmt.Errorf("invalid PCM16 WAV: %s", path)
	}
	scalePCM16(pcm.samples, volume)
	if err := v.stop(); err != nil {
		return err
	}
	format := waveFormat{
		format: 1, channels: uint16(pcm.channels), rate: uint32(pcm.rate),
		bytesPerSecond: uint32(pcm.rate * pcm.channels * 2),
		blockAlign:     uint16(pcm.channels * 2), bitsPerSample: 16,
	}
	if code, _, _ := waveOpen.Call(uintptr(unsafe.Pointer(&v.handle)), uintptr(^uint32(0)),
		uintptr(unsafe.Pointer(&format)), 0, 0, 0); code != 0 {
		v.handle = 0
		return fmt.Errorf("waveOutOpen: %d", code)
	}
	v.header = waveHeader{data: &pcm.samples[0], length: uint32(len(pcm.samples))}
	// WinMM accesses both pointers until the header is unprepared.
	v.pins.Pin(&v.header)
	v.pins.Pin(v.header.data)
	if code := v.callHeader(wavePrepare); code != 0 {
		v.stop()
		return fmt.Errorf("waveOutPrepareHeader: %d", code)
	}
	v.prepared = true
	if code := v.callHeader(waveWrite); code != 0 {
		v.stop()
		return fmt.Errorf("waveOutWrite: %d", code)
	}
	return nil
}

func (v *waveVoice) callHeader(proc *syscall.LazyProc) uintptr {
	code, _, _ := proc.Call(v.handle, uintptr(unsafe.Pointer(&v.header)), unsafe.Sizeof(v.header))
	return code
}

func (v *waveVoice) stop() error {
	if v.handle == 0 {
		return nil
	}
	if v.prepared {
		if code, _, _ := waveReset.Call(v.handle); code != 0 {
			return fmt.Errorf("waveOutReset: %d", code)
		}
		if code := v.callHeader(waveUnprepare); code != 0 {
			return fmt.Errorf("waveOutUnprepareHeader: %d", code)
		}
		v.prepared = false
	}
	v.pins.Unpin()
	v.header = waveHeader{}
	if code, _, _ := waveClose.Call(v.handle); code != 0 {
		return fmt.Errorf("waveOutClose: %d", code)
	}
	v.handle = 0
	return nil
}
