package usagestore

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"slices"

	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/usage"
)

const (
	documentName = "rate-limits.json"
	sessionsName = "sessions"
	maxSessions  = 128
)

func Save(dir string, record usage.Record) error {
	key := sha256.Sum256([]byte(record.Session))
	sessionPath := filepath.Join(dir, sessionsName, hex.EncodeToString(key[:]))
	previous, err := os.ReadFile(sessionPath)
	if err != nil && !os.IsNotExist(err) {
		return err
	}
	// Why: an idle session must not replace the newer document of another one.
	documentPath := filepath.Join(dir, documentName)
	if !hasNews(previous, record.Figures) && exists(documentPath) {
		return nil
	}
	if err := replaceFile(documentPath, record.Document, always); err != nil {
		return err
	}
	if err := replaceFile(sessionPath, record.Figures, always); err != nil {
		return err
	}
	if previous == nil {
		return pruneSessions(sessionPath)
	}
	return nil
}

func ForgetAccount(dir string) error {
	path := filepath.Join(dir, documentName)
	stored, err := os.ReadFile(path)
	if os.IsNotExist(err) {
		return nil
	}
	if err != nil {
		return err
	}
	var document map[string]json.RawMessage
	if json.Unmarshal(stored, &document) != nil {
		return os.Remove(path)
	}
	if document["account"] == nil {
		return nil
	}
	delete(document, "account")
	edited, err := json.Marshal(document)
	if err != nil {
		return err
	}
	return replaceFile(path, append(edited, '\n'), func() bool {
		current, err := os.ReadFile(path)
		return err == nil && bytes.Equal(current, stored)
	})
}

func always() bool { return true }

func exists(path string) bool {
	_, err := os.Stat(path)
	return err == nil
}

func hasNews(previous, current []byte) bool {
	var before, now map[string]json.RawMessage
	if json.Unmarshal(previous, &before) != nil || json.Unmarshal(current, &now) != nil {
		return true
	}
	// Why: Claude Code drops a window when it resets, and what is left can be old.
	for window, figures := range now {
		if !bytes.Equal(before[window], figures) {
			return true
		}
	}
	return false
}

func pruneSessions(keep string) error {
	dir, name := filepath.Split(keep)
	entries, err := os.ReadDir(dir)
	if err != nil || len(entries) <= maxSessions {
		return err
	}
	var older []os.FileInfo
	for _, entry := range entries {
		if entry.Name() == name || len(entry.Name()) != len(name) {
			continue
		}
		if _, err := hex.DecodeString(entry.Name()); err != nil {
			continue
		}
		if info, err := entry.Info(); err == nil && info.Mode().IsRegular() {
			older = append(older, info)
		}
	}
	slices.SortFunc(older, func(a, b os.FileInfo) int {
		return a.ModTime().Compare(b.ModTime())
	})
	excess := len(older) + 1 - maxSessions
	for i := range excess {
		if err := os.Remove(filepath.Join(dir, older[i].Name())); err != nil && !os.IsNotExist(err) {
			return err
		}
	}
	return nil
}

func replaceFile(path string, data []byte, stillWanted func() bool) error {
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}

	tmp, err := os.CreateTemp(dir, ".rate-limits-*.tmp")
	if err != nil {
		return err
	}
	tmpPath := tmp.Name()
	err = writeTempFile(tmp, data)
	if err == nil && stillWanted() {
		err = os.Rename(tmpPath, path)
	}
	_ = os.Remove(tmpPath)
	return err
}

func writeTempFile(tmp *os.File, data []byte) error {
	if runtime.GOOS != "windows" {
		_ = tmp.Chmod(0o600)
	}
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		return err
	}
	return tmp.Close()
}
