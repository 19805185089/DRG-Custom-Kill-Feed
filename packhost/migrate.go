package main

import (
	"io"
	"io/fs"
	"os"
	"path/filepath"
)

const saveFolder = "Custom Kill Feed"
const migrationMarker = ".crystalstreak-imported"

// Only user-owned inputs move forward. All runtime media and indexes are regenerated.
func migrateLegacy(mods, root string) error {
	marker := filepath.Join(root, migrationMarker)
	if _, err := os.Lstat(marker); err == nil {
		return nil
	} else if !os.IsNotExist(err) {
		return err
	}
	old := filepath.Join(mods, "CrystalStreak")
	info, err := os.Lstat(old)
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	if err == nil && info.IsDir() {
		for _, name := range []string{"selected.json", "volume.json", "display.json", "size.json"} {
			source := filepath.Join(old, name)
			info, err := os.Lstat(source)
			if os.IsNotExist(err) {
				continue
			}
			if err != nil {
				return err
			}
			if info.Mode().IsRegular() {
				if err := copyMissing(source, filepath.Join(root, name)); err != nil {
					return err
				}
			}
		}
		styles := filepath.Join(old, "Styles")
		if st, e := os.Lstat(styles); e == nil && st.IsDir() {
			err = filepath.WalkDir(styles, func(path string, entry fs.DirEntry, walkErr error) error {
				if walkErr != nil {
					return walkErr
				}
				rel, e := filepath.Rel(styles, path)
				if e != nil {
					return e
				}
				dest := filepath.Join(root, "Styles", rel)
				if entry.IsDir() {
					e = os.Mkdir(dest, 0755)
					if !os.IsExist(e) {
						return e
					}
					info, e := os.Lstat(dest)
					if e != nil {
						return e
					}
					if !info.IsDir() {
						return filepath.SkipDir
					}
					return nil
				}
				if !entry.Type().IsRegular() {
					return nil
				}
				return copyMissing(path, dest)
			})
			if err != nil {
				return err
			}
		} else if e != nil && !os.IsNotExist(e) {
			return e
		}
	}
	f, err := os.OpenFile(marker, os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0644)
	if os.IsExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	return f.Close()
}

// Publish the completed file without replacing one created concurrently by the game.
func copyMissing(src, dst string) error {
	if _, err := os.Lstat(dst); err == nil {
		return nil
	} else if !os.IsNotExist(err) {
		return err
	}
	input, err := os.Open(src)
	if err != nil {
		return err
	}
	defer input.Close()
	tmp, err := os.CreateTemp(filepath.Dir(dst), ".migrate-*")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name())
	_, err = io.Copy(tmp, input)
	closed := tmp.Close()
	if err != nil {
		return err
	}
	if closed != nil {
		return closed
	}
	err = publishNewFile(tmp.Name(), dst)
	if os.IsExist(err) {
		return nil
	}
	return err
}
