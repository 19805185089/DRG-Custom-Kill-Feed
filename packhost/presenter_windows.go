//go:build windows

package main

import (
	"fmt"
	"image"
	"log"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"syscall"
	"time"
	"unsafe"
)

var user = syscall.NewLazyDLL("user32.dll")
var gdi = syscall.NewLazyDLL("gdi32.dll")
var kernel = syscall.NewLazyDLL("kernel32.dll")
var sound = syscall.NewLazyDLL("winmm.dll").NewProc("PlaySoundW")
var register = user.NewProc("RegisterClassExW")
var create = user.NewProc("CreateWindowExW")
var defProc = user.NewProc("DefWindowProcW")
var foreground = user.NewProc("GetForegroundWindow")
var rectOf = user.NewProc("GetClientRect")
var toScreen = user.NewProc("ClientToScreen")
var layered = user.NewProc("UpdateLayeredWindow")
var show = user.NewProc("ShowWindow")
var top = user.NewProc("SetWindowPos")
var peek = user.NewProc("PeekMessageW")
var dispatch = user.NewProc("DispatchMessageW")
var getPID = user.NewProc("GetWindowThreadProcessId")
var openProcess = kernel.NewProc("OpenProcess")
var queryName = kernel.NewProc("QueryFullProcessImageNameW")

type point struct{ X, Y int32 }
type rect struct{ Left, Top, Right, Bottom int32 }
type message struct {
	Wnd     uintptr
	Msg     uint32
	W, L    uintptr
	Time    uint32
	Point   point
	Private uint32
}
type windowClass struct {
	Size, Style                        uint32
	Proc                               uintptr
	ClsExtra, WndExtra                 int32
	Instance, Icon, Cursor, Background uintptr
	Menu, Class                        *uint16
	Small                              uintptr
}
type bitmapHeader struct {
	Size                   uint32
	Width, Height          int32
	Planes, BitCount       uint16
	Compression, SizeImage uint32
	XPels, YPels           int32
	ClrUsed, ClrImportant  uint32
}
type blend struct{ Operation, Flags, Alpha, Format uint8 }

func wide(s string) *uint16 { p, _ := syscall.UTF16PtrFromString(s); return p }

type overlay struct {
	wnd, dc, bitmap, old uintptr
	bits                 unsafe.Pointer
	w, h                 int
	visible              bool
	lastWnd              uintptr
	game                 bool
	lastFrame            *image.RGBA
	lastCount            int
	pos                  point
}

func newOverlay() (*overlay, error) {
	dpi := user.NewProc("SetProcessDpiAwarenessContext")
	if dpi.Find() == nil {
		dpi.Call(^uintptr(3))
	} else {
		user.NewProc("SetProcessDPIAware").Call()
	}
	inst, _, _ := kernel.NewProc("GetModuleHandleW").Call(0)
	name := wide("CrystalStreakFeedback")
	cb := syscall.NewCallback(func(w uintptr, m uint32, a, b uintptr) uintptr {
		v, _, _ := defProc.Call(w, uintptr(m), a, b)
		return v
	})
	cls := windowClass{Proc: cb, Instance: inst, Class: name}
	cls.Size = uint32(unsafe.Sizeof(cls))
	if r, _, e := register.Call(uintptr(unsafe.Pointer(&cls))); r == 0 {
		return nil, fmt.Errorf("RegisterClassEx: %w", e)
	}
	// Layered + transparent + tool window + no activation + topmost.
	w, _, e := create.Call(0x080800A8, uintptr(unsafe.Pointer(name)), uintptr(unsafe.Pointer(name)), 0x80000000, 0, 0, 1, 1, 0, 0, inst, 0)
	if w == 0 {
		return nil, fmt.Errorf("CreateWindowEx: %w", e)
	}
	dc, _, e := gdi.NewProc("CreateCompatibleDC").Call(0)
	if dc == 0 {
		return nil, e
	}
	return &overlay{wnd: w, dc: dc}, nil
}
func (o *overlay) releaseBitmap() {
	if o.bitmap != 0 {
		gdi.NewProc("SelectObject").Call(o.dc, o.old)
		gdi.NewProc("DeleteObject").Call(o.bitmap)
		o.bitmap = 0
	}
}
func (o *overlay) resize(w, h int) error {
	if o.w == w && o.h == h {
		return nil
	}
	o.releaseBitmap()
	info := bitmapHeader{Size: 40, Width: int32(w), Height: int32(-h), Planes: 1, BitCount: 32}
	bitmap, _, e := gdi.NewProc("CreateDIBSection").Call(o.dc, uintptr(unsafe.Pointer(&info)), 0, uintptr(unsafe.Pointer(&o.bits)), 0, 0)
	if bitmap == 0 {
		return fmt.Errorf("CreateDIBSection: %w", e)
	}
	o.bitmap = bitmap
	o.old, _, _ = gdi.NewProc("SelectObject").Call(o.dc, bitmap)
	o.w = w
	o.h = h
	return nil
}
func isGameWindow(w uintptr) bool {
	if w == 0 {
		return false
	}
	var pid uint32
	getPID.Call(w, uintptr(unsafe.Pointer(&pid)))
	h, _, _ := openProcess.Call(0x1000, 0, uintptr(pid))
	if h == 0 {
		return false
	}
	defer kernel.NewProc("CloseHandle").Call(h)
	buf := make([]uint16, 32768)
	n := uint32(len(buf))
	r, _, _ := queryName.Call(h, 0, uintptr(unsafe.Pointer(&buf[0])), uintptr(unsafe.Pointer(&n)))
	if r == 0 {
		return false
	}
	exe := strings.ToLower(filepath.Base(syscall.UTF16ToString(buf[:n])))
	return exe == "fsd-win64-shipping.exe" || exe == "fsd-wingdk-shipping.exe" || exe == "fsd.exe"
}
func (o *overlay) target() (rect, point, bool) {
	w, _, _ := foreground.Call()
	if w != o.lastWnd {
		o.lastWnd = w
		o.game = isGameWindow(w)
	}
	var r rect
	var where point
	if !o.game {
		return r, where, false
	}
	a, _, _ := rectOf.Call(w, uintptr(unsafe.Pointer(&r)))
	b, _, _ := toScreen.Call(w, uintptr(unsafe.Pointer(&where)))
	return r, where, a != 0 && b != 0 && r.Right > 100 && r.Bottom > 100
}

var alphabet = map[rune]string{
	'0': "111101101101111", '1': "010110010010111", '2': "111001111100111", '3': "111001111001111", '4': "101101111001001", '5': "111100111001111", '6': "111100111101111", '7': "111001010010010", '8': "111101111101111", '9': "111101111001111", 'x': "000101010101000",
}

func paintCount(pix []byte, w, h, top, size, n int) {
	text := "x" + strconv.Itoa(n)
	left := (w - (4*len(text)-1)*size) / 2
	for i, c := range text {
		for j, p := range alphabet[c] {
			if p != '1' {
				continue
			}
			x := left + (i*4+j%3)*size
			y := top + (j/3)*size
			for dy := -1; dy <= size; dy++ {
				for dx := -1; dx <= size; dx++ {
					xx, yy := x+dx, y+dy
					if xx < 0 || yy < 0 || xx >= w || yy >= h {
						continue
					}
					k := (yy*w + xx) * 4
					if dx >= 0 && dy >= 0 && dx < size && dy < size {
						pix[k], pix[k+1], pix[k+2], pix[k+3] = 230, 250, 255, 255
					} else if pix[k+3] == 0 {
						pix[k], pix[k+1], pix[k+2], pix[k+3] = 21, 14, 25, 245
					}
				}
			}
		}
	}
}
func (o *overlay) hide() {
	if o.visible {
		show.Call(o.wnd, 0)
		o.visible = false
		o.lastFrame = nil
	}
}
func (o *overlay) render(d display, now time.Time) error {
	if d.tier == nil || !now.Before(d.until) {
		o.hide()
		return nil
	}
	r, where, ok := o.target()
	if !ok {
		o.hide()
		return nil
	}
	size := max(72, min(256, int(r.Bottom)*15/100))
	glyph := max(2, size/55)
	height := size + glyph*6 + 4
	pos := point{where.X + (r.Right-int32(size))/2, where.Y + r.Bottom*66/100 - int32(size)/2}
	frame := d.tier.frame(now.Sub(d.start))
	if o.visible && frame == o.lastFrame && d.count == o.lastCount && o.w == size && pos == o.pos {
		return nil
	}
	if e := o.resize(size, height); e != nil {
		return e
	}
	pixels := unsafe.Slice((*byte)(o.bits), size*height*4)
	clear(pixels)
	for y := 0; y < size; y++ {
		sy := y * frame.Bounds().Dy() / size
		for x := 0; x < size; x++ {
			a := sy*frame.Stride + (x*frame.Bounds().Dx()/size)*4
			b := (y*size + x) * 4
			pixels[b], pixels[b+1], pixels[b+2], pixels[b+3] = frame.Pix[a+2], frame.Pix[a+1], frame.Pix[a], frame.Pix[a+3]
		}
	}
	if d.count > 0 {
		paintCount(pixels, size, height, size+1, glyph, d.count)
	}
	zero := point{}
	extent := point{int32(size), int32(height)}
	alpha := blend{Alpha: 255, Format: 1}
	if v, _, e := layered.Call(o.wnd, 0, uintptr(unsafe.Pointer(&pos)), uintptr(unsafe.Pointer(&extent)), o.dc, uintptr(unsafe.Pointer(&zero)), 0, uintptr(unsafe.Pointer(&alpha)), 2); v == 0 {
		return fmt.Errorf("UpdateLayeredWindow: %w", e)
	}
	if !o.visible {
		top.Call(o.wnd, ^uintptr(0), 0, 0, 0, 0, 0x53)
		o.visible = true
	}
	o.lastFrame = frame
	o.lastCount = d.count
	o.pos = pos
	return nil
}
func play(path string) {
	if path != "" {
		p := wide(path)
		sound.Call(uintptr(unsafe.Pointer(p)), 0, 0x20003)
		runtime.KeepAlive(p)
	}
}
func present(p *player, pref string, commands <-chan string) error {
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	o, e := newOverlay()
	if e != nil {
		return e
	}
	defer user.NewProc("DestroyWindow").Call(o.wnd)
	defer gdi.NewProc("DeleteDC").Call(o.dc)
	defer o.releaseBitmap()
	tick := time.NewTicker(time.Second / 60)
	defer tick.Stop()
	for {
		select {
		case line, ok := <-commands:
			if !ok {
				return nil
			}
			cue, changed := p.apply(line, time.Now())
			if changed {
				if err := os.WriteFile(pref, []byte(p.styles[p.index].id), 0644); err != nil {
					log.Print(err)
				}
			}
			if cue != "" {
				if _, _, ok := o.target(); ok {
					play(cue)
				}
			}
		case <-tick.C:
			var m message
			for {
				r, _, _ := peek.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0, 1)
				if r == 0 {
					break
				}
				dispatch.Call(uintptr(unsafe.Pointer(&m)))
			}
			if err := o.render(p.shown, time.Now()); err != nil {
				return err
			}
		}
	}
}
