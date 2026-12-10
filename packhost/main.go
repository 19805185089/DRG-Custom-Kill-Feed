package main

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

type display struct {
	tier         *tier
	start, until time.Time
	count        int
}
type player struct {
	styles []style
	index  int
	chain  streak
	shown  display
}

func (p *player) apply(line string, now time.Time) (cue string, changedStyle bool) {
	s := &p.styles[p.index]
	switch line {
	case "next":
		p.index = (p.index + 1) % len(p.styles)
		s = &p.styles[p.index]
		p.chain = streak{}
		p.shown = display{&s.tiers[0], now, now.Add(1200 * time.Millisecond), 0}
		return s.tiers[0].wave, true
	case "reset":
		p.chain = streak{}
		p.shown = display{}
	default:
		arg, ok := strings.CutPrefix(line, "kills ")
		if !ok {
			return "", false
		}
		n, e := strconv.Atoi(arg)
		if e != nil || n <= 0 || n > 1<<31-1 {
			return "", false
		}
		t := p.chain.hit(s, n, now)
		hold := max(900*time.Millisecond, t.ends[len(t.ends)-1])
		p.shown = display{t, now, now.Add(hold), p.chain.count}
		return t.wave, false
	}
	return "", false
}
func readCommands(r io.Reader) <-chan string {
	c := make(chan string, 32)
	go func() {
		defer close(c)
		s := bufio.NewScanner(r)
		for s.Scan() {
			c <- s.Text()
		}
	}()
	return c
}

func execute() error {
	exe, e := os.Executable()
	if e != nil {
		return e
	}
	root := filepath.Dir(exe)
	if len(os.Args) < 2 {
		return errors.New("usage: PackHost run | check [mod-directory]")
	}
	if os.Args[1] == "prepare" && len(os.Args) == 3 {
		started := time.Now().UnixMilli()
		if err := prepare(root, os.Args[2]); err != nil {
			return err
		}
		return serveAudio(os.Args[2], started)
	}
	check := os.Args[1] == "check"
	if !check && os.Args[1] != "run" {
		return errors.New("unknown command")
	}
	if check && len(os.Args) == 3 {
		root = os.Args[2]
	}
	if !check {
		f, e := os.OpenFile(filepath.Join(root, "CrystalStreak.log"), os.O_CREATE|os.O_WRONLY|os.O_APPEND, 0644)
		if e != nil {
			return e
		}
		log.SetOutput(f)
	}
	var pipe *os.File
	if !check {
		if len(os.Args) != 3 {
			return errors.New("expected a local game session token")
		}
		pipe, e = gamePipe(os.Args[2])
		if e != nil {
			return e
		}
		defer pipe.Close()
	}
	styles, errs := catalog(root)
	for _, e := range errs {
		log.Print(e)
	}
	if len(styles) == 0 {
		return errors.New("no valid styles in Styles")
	}
	if check {
		for _, s := range styles {
			fmt.Printf("%s  %s  %d tiers\n", s.id, s.name, len(s.tiers))
		}
		if len(errs) > 0 {
			return errors.Join(errs...)
		}
		return nil
	}
	p := player{styles: styles}
	pref := filepath.Join(root, "selected.txt")
	id, _ := os.ReadFile(pref)
	for i, s := range styles {
		if s.id == strings.TrimSpace(string(id)) {
			p.index = i
			break
		}
	}
	log.Printf("Loaded %d styles. Active: %s", len(styles), styles[p.index].name)
	return present(&p, pref, readCommands(pipe))
}
func main() {
	if e := execute(); e != nil {
		log.Print(e)
		os.Exit(1)
	}
}
