//go:build windows

package main

import "syscall"

// Unlike os.Rename, MoveFileW refuses an existing destination. This also works
// on removable drives without NTFS hard-link support.
func publishNewFile(src, dst string) error {
	from, err := syscall.UTF16PtrFromString(src)
	if err != nil {
		return err
	}
	to, err := syscall.UTF16PtrFromString(dst)
	if err != nil {
		return err
	}
	return syscall.MoveFile(from, to)
}
