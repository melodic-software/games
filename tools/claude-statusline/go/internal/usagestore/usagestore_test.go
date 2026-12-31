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

func TestForgetAccountRemovesOnlyADocumentWithAnAccount(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "instance")
	if err := ForgetAccount(dir); err != nil {
		t.Fatalf("without a document: %v", err)
	}
	for document, kept := range map[string]bool{
		`{"rate_limits":{}}`: true,
		`{"account":{"email":"user@example.test"},"rate_limits":{}}`: false,
		`{"account":`: false,
	} {
		save(t, dir, record(document, "{}", document))
		if err := ForgetAccount(dir); err != nil {
			t.Fatal(err)
		}
		_, err := os.Stat(dir)
		if got := err == nil; got != kept {
			t.Errorf("%s: kept %t, want %t", document, got, kept)
		}
	}
}
