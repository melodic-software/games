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
	const both, changed = `{"five_hour":1,"seven_day":2}`, `{"five_hour":3,"seven_day":2}`
	for _, step := range []struct{ session, figures, document, want string }{
		{"a", both, "first", "first"},
		{"b", both, "second", "second"},
		{"a", both, "idle", "second"},
		{"a", `{"seven_day":2}`, "idle after a reset", "second"},
		{"a", changed, "third", "third"},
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
		save(t, dir, record(fmt.Sprintf("../session-%d", i), "{}", "document"))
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
	r := record("retry", "{}", "document")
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

func TestForgetAccountKeepsTheRestAndTheSessions(t *testing.T) {
	dir := t.TempDir()
	if err := ForgetAccount(dir); err != nil {
		t.Fatalf("without a document: %v", err)
	}
	const idle, active = `{"seven_day":1}`, `{"seven_day":2}`
	save(t, dir, record("idle", idle, "older"))
	save(t, dir, record("active", active, `{"account":{"email":"user@example.test"},"captured_at":"then","rate_limits":{"seven_day":2}}`))
	if err := ForgetAccount(dir); err != nil {
		t.Fatal(err)
	}
	const want = `{"captured_at":"then","rate_limits":{"seven_day":2}}` + "\n"
	if got := save(t, dir, record("idle", idle, "older again")); got != want {
		t.Fatalf("got %s, want %s", got, want)
	}
}

func TestSaveReplacesADocumentThatCannotBeRead(t *testing.T) {
	dir := t.TempDir()
	r := record("a", "{}", `{"account":`)
	save(t, dir, r)
	if err := ForgetAccount(dir); err != nil {
		t.Fatal(err)
	}
	if got := save(t, dir, record("a", "{}", "new")); got != "new" {
		t.Fatalf("got %q", got)
	}
}

func TestReplaceFileKeepsAFileThatChanged(t *testing.T) {
	path := filepath.Join(t.TempDir(), "file")
	if err := replaceFile(path, []byte("newer"), always); err != nil {
		t.Fatal(err)
	}
	if err := replaceFile(path, []byte("stale"), func() bool { return false }); err != nil {
		t.Fatal(err)
	}
	raw, err := os.ReadFile(path)
	if err != nil || string(raw) != "newer" {
		t.Fatalf("got %q (%v)", raw, err)
	}
	if entries, _ := os.ReadDir(filepath.Dir(path)); len(entries) != 1 {
		t.Fatalf("a temporary file stayed: %v", entries)
	}
}
