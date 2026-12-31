package gitprobe

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
	"time"
)

func runGitCmd(t *testing.T, dir string, args ...string) {
	t.Helper()
	cmd := exec.Command("git", args...)
	cmd.Dir = dir
	cmd.Env = append(os.Environ(),
		"GIT_CONFIG_GLOBAL="+os.DevNull,
		"GIT_CONFIG_NOSYSTEM=1",
		"GIT_AUTHOR_NAME=Test",
		"GIT_AUTHOR_EMAIL=test@example.com",
		"GIT_COMMITTER_NAME=Test",
		"GIT_COMMITTER_EMAIL=test@example.com",
	)
	if out, err := cmd.CombinedOutput(); err != nil {
		t.Fatalf("git %v failed: %v\n%s", args, err, out)
	}
}

func writeFile(t *testing.T, path, content string) {
	t.Helper()
	if err := os.WriteFile(path, []byte(content), 0o600); err != nil {
		t.Fatal(err)
	}
}

func initRepo(t *testing.T, name, content string) string {
	t.Helper()
	repo := t.TempDir()
	runGitCmd(t, repo, "init", "-q", "-b", "main")
	writeFile(t, filepath.Join(repo, name), content)
	runGitCmd(t, repo, "add", name)
	runGitCmd(t, repo, "commit", "-q", "-m", "init")
	return repo
}

func TestProbeRepoAndStatInvalidatedCache(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git not installed")
	}
	cacheDir := t.TempDir()
	repo := initRepo(t, "a.txt", "one\n")

	writeFile(t, filepath.Join(repo, "a.txt"), "two\n")
	writeFile(t, filepath.Join(repo, "b.txt"), "staged\n")
	runGitCmd(t, repo, "add", "b.txt")
	writeFile(t, filepath.Join(repo, "c.txt"), "untracked\n")

	now := time.Unix(1700000000, 0)
	opts := Options{
		CWD:       repo,
		SessionID: "sess-test",
		CacheDir:  cacheDir,
		TTL:       30 * time.Second,
		Now:       now,
	}
	st := Probe(opts)
	if !st.InRepo || st.Branch != "main" {
		t.Fatalf("unexpected git state: %+v", st)
	}
	if st.Staged != 1 || st.Modified != 1 || st.Untracked != 1 {
		t.Fatalf("counts = staged:%d mod:%d unt:%d, want 1/1/1", st.Staged, st.Modified, st.Untracked)
	}

	t.Setenv("PATH", "")
	opts.Now = now.Add(2 * time.Second)
	cached := Probe(opts)
	if cached != st {
		t.Fatalf("warm cache miss or mismatch: got %+v, want %+v", cached, st)
	}
}

func TestProbeNonRepoAndInvalidationOnBranchSwitch(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git not installed")
	}
	nonRepo := t.TempDir()
	cacheDir := t.TempDir()
	now := time.Unix(1700000100, 0)

	st := Probe(Options{CWD: nonRepo, SessionID: "s1", CacheDir: cacheDir, TTL: 10 * time.Second, Now: now})
	if st.InRepo {
		t.Fatalf("non-repo should report InRepo=false: %+v", st)
	}

	repo := initRepo(t, "f.txt", "v1\n")

	first := Probe(Options{CWD: repo, SessionID: "s2", CacheDir: cacheDir, TTL: 60 * time.Second, Now: now})
	if first.Branch != "main" {
		t.Fatalf("first branch = %q, want main", first.Branch)
	}
	runGitCmd(t, repo, "checkout", "-q", "-b", "feat-next")
	second := Probe(Options{CWD: repo, SessionID: "s2", CacheDir: cacheDir, TTL: 60 * time.Second, Now: now.Add(time.Second)})
	if second.Branch != "feat-next" {
		t.Fatalf("stat invalidation failed on branch switch: got %q, want feat-next", second.Branch)
	}
}

func TestParsePorcelainV2AheadBehindAndDetached(t *testing.T) {
	var st State
	parsePorcelainV2("# branch.oid abcdef1234567890\n# branch.head (detached)\n# branch.ab +3 -2\n1 M. N... 100644 100644 100644 a b file1\n1 .M N... 100644 100644 100644 a b file2\n? new.txt\n", &st)
	if st.Branch != "@abcdef1" || st.Ahead != 3 || st.Behind != 2 || st.Staged != 1 || st.Modified != 1 || st.Untracked != 1 {
		t.Fatalf("unexpected parsed state: %+v", st)
	}
}

func TestPruneStaleCacheRemovesExpiredAndKeepsFresh(t *testing.T) {
	dir := t.TempDir()
	now := time.Unix(1700000000, 0)
	stale := filepath.Join(dir, cacheFilePrefix+"old.json")
	fresh := filepath.Join(dir, cacheFilePrefix+"fresh.json")
	keep := filepath.Join(dir, cacheFilePrefix+"active.json")
	unrelated := filepath.Join(dir, "other.txt")
	for _, p := range []string{stale, fresh, keep, unrelated} {
		writeFile(t, p, "{}")
	}
	oldTime := now.Add(-48 * time.Hour)
	recentTime := now.Add(-1 * time.Hour)
	for _, p := range []string{stale, unrelated} {
		if err := os.Chtimes(p, oldTime, oldTime); err != nil {
			t.Fatal(err)
		}
	}
	for _, p := range []string{fresh, keep} {
		if err := os.Chtimes(p, recentTime, recentTime); err != nil {
			t.Fatal(err)
		}
	}

	pruneStaleCache(dir, filepath.Base(keep), now)

	if _, err := os.Stat(stale); !os.IsNotExist(err) {
		t.Errorf("stale cache file was not pruned: err=%v", err)
	}
	for _, p := range []string{fresh, keep, unrelated} {
		if _, err := os.Stat(p); err != nil {
			t.Errorf("expected file %s to be preserved: %v", filepath.Base(p), err)
		}
	}
}

func TestPruneStaleCacheBoundsEnumeration(t *testing.T) {
	dir := t.TempDir()
	now := time.Unix(1700000000, 0)
	oldTime := now.Add(-48 * time.Hour)
	total := cachePruneMaxScan + 12
	for i := range total {
		p := filepath.Join(dir, fmt.Sprintf("%s%03d.json", cacheFilePrefix, i))
		writeFile(t, p, "{}")
		if err := os.Chtimes(p, oldTime, oldTime); err != nil {
			t.Fatal(err)
		}
	}

	pruneStaleCache(dir, "", now)

	remaining, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	if len(remaining) != 12 {
		t.Errorf("remaining stale files = %d, want 12 (bounded by cachePruneMaxScan=%d)", len(remaining), cachePruneMaxScan)
	}
}

func TestProbeKeepsAndCachesTheBranchWhenStatusFails(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("git not installed")
	}
	repo := initRepo(t, "a.txt", "one\n")
	writeFile(t, filepath.Join(repo, ".git", "index"), "damaged")
	now := time.Unix(1700000000, 0)
	opts := Options{CWD: repo, SessionID: "s", CacheDir: t.TempDir(), TTL: time.Minute, Now: now}
	if got := Probe(opts); got.Branch != "main" || !got.InRepo {
		t.Fatalf("got %+v, want the branch main", got)
	}
	if _, ok := readValidCache(cachePath(opts.CacheDir, opts.SessionID, repo), repo, opts.TTL, now); !ok {
		t.Fatal("the partial answer was not cached")
	}
}

func TestBranchOfADetachedHead(t *testing.T) {
	dir := t.TempDir()
	writeFile(t, filepath.Join(dir, "HEAD"), "0123456789abcdef0123456789abcdef01234567\n")
	if got := branchOfHead(dir); got != "@0123456" {
		t.Fatalf("got %q", got)
	}
}
