package usagestore

import (
	"fmt"
	"os"
	"path/filepath"
	"runtime"
	"testing"

	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/usage"
)

func record(session, figures, document string) usage.Record {
	return usage.Record{Session: session, Figures: []byte(figures), Document: []byte(document)}
}

func save(t *testing.T, dir string, r usage.Record) string {
	t.Helper()
	if err := Save(dir, r); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(filepath.Join(dir, documentName))
	if err != nil {
		t.Fatal(err)
	}
	return string(raw)
}

func TestSaveWritesOnlyChangedFiguresOfASession(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "instance")
	for _, step := range []struct{ session, figures, document, want string }{
		{"a", "42", "first", "first"},
		{"b", "42", "second", "second"},
		{"a", "42", "idle", "second"},
		{"a", "43", "third", "third"},
	} {
		if got := save(t, dir, record(step.session, step.figures, step.document)); got != step.want {
			t.Fatalf("after %+v: got %q", step, got)
		}
	}
	if runtime.GOOS != "windows" {
		info, err := os.Stat(filepath.Join(dir, documentName))
		if err != nil {
			t.Fatal(err)
		}
		if mode := info.Mode().Perm(); mode != 0o600 {
			t.Fatalf("file mode = %o, want 0600", mode)
		}
	}
}

func TestSaveBoundsSessionHistory(t *testing.T) {
	dir := t.TempDir()
	for i := range maxSessions + 1 {
		save(t, dir, record(fmt.Sprintf("../session-%d", i), "42", "document"))
	}
	entries, err := os.ReadDir(filepath.Join(dir, sessionsName))
	if err != nil {
		t.Fatal(err)
	}
	if len(entries) != maxSessions {
		t.Fatalf("got %d session files, want %d", len(entries), maxSessions)
	}
}

func TestSaveRetriesAfterAFailure(t *testing.T) {
	dir := t.TempDir()
	blocked := filepath.Join(dir, documentName)
	if err := os.Mkdir(blocked, 0o700); err != nil {
		t.Fatal(err)
	}
	r := record("retry", "17", "document")
	if err := Save(dir, r); err == nil {
		t.Fatal("expected a failure while a directory is in the way")
	}
	if err := os.Remove(blocked); err != nil {
		t.Fatal(err)
	}
	if got := save(t, dir, r); got != "document" {
		t.Fatalf("got %q", got)
	}
}
