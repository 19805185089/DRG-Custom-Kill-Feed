//go:build !windows

package main

import (
	"errors"
	"os"
)

func present(*player, string, <-chan string) error {
	return errors.New("the game presenter requires Windows")
}

func gamePipe(string) (*os.File, error) { return nil, errors.New("Windows named pipe required") }

func serveMusic(string, int64) error { return nil }
