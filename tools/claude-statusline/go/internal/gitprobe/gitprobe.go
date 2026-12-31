package gitprobe

import (
	"bufio"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"time"
)

const (
	probeTimeout      = 1500 * time.Millisecond
	negativeTTLSec    = 5
	cacheFilePrefix   = "claude-statusline-git-"
	cachePruneMaxAge  = 24 * time.Hour
	cachePruneMaxScan = 64
	shortCommitLength = 7
)

type State struct {
	InRepo      bool   `json:"in_repo"`
	RepoRoot    string `json:"repo_root"`
	GitDir      string `json:"git_dir"`
	UpstreamRef string `json:"upstream_ref,omitempty"`
	Branch      string `json:"branch"`
	Ahead       int    `json:"ahead"`
	Behind      int    `json:"behind"`
	Staged      int    `json:"staged"`
	Modified    int    `json:"modified"`
	Untracked   int    `json:"untracked"`
	Stashes     int    `json:"stashes"`
}

type Options struct {
	CWD       string
	SessionID string
	CacheDir  string
	TTL       time.Duration
	Now       time.Time
}

type cacheEntry struct {
	CWD         string `json:"cwd"`
	Fingerprint string `json:"fingerprint"`
	UpdatedAt   int64  `json:"updated_at"`
	State       State  `json:"state"`
}

func FindRepoRoot(cwd string) string {
	if cwd == "" {
		return ""
	}
	cur := filepath.Clean(cwd)
	for {
		if _, err := os.Stat(filepath.Join(cur, ".git")); err == nil {
			return cur
		}
		parent := filepath.Dir(cur)
		if parent == cur {
			return ""
		}
		cur = parent
	}
}

func Probe(opts Options) State {
	if opts.CWD == "" {
		return State{}
	}
	now := opts.Now
	if now.IsZero() {
		now = time.Now()
	}
	cacheFile := cachePath(opts.CacheDir, opts.SessionID, opts.CWD)
	if opts.TTL > 0 && cacheFile != "" {
		if st, ok := readValidCache(cacheFile, opts.CWD, opts.TTL, now); ok {
			return st
		}
	}
	st, cacheable := probeFresh(opts.CWD)
	if cacheable && opts.TTL > 0 && cacheFile != "" {
		fp := fingerprintGitDir(st.GitDir, st.UpstreamRef)
		writeCache(cacheFile, cacheEntry{
			CWD:         opts.CWD,
			Fingerprint: fp,
			UpdatedAt:   now.Unix(),
			State:       st,
		}, now)
	}
	return st
}

func defaultCacheDir() string {
	if base, err := os.UserCacheDir(); err == nil && base != "" {
		return filepath.Join(base, "claude-statusline")
	}
	if rt := os.Getenv("XDG_RUNTIME_DIR"); rt != "" {
		return filepath.Join(rt, "claude-statusline")
	}
	return ""
}

func cachePath(cacheDir, sessionID, cwd string) string {
	dir := cacheDir
	if dir == "" {
		dir = defaultCacheDir()
	}
	if dir == "" {
		return ""
	}
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return ""
	}
	sum := sha256.Sum256([]byte(sessionID + "|" + cwd))
	return filepath.Join(dir, cacheFilePrefix+hex.EncodeToString(sum[:8])+".json")
}

func readValidCache(path, cwd string, ttl time.Duration, now time.Time) (State, bool) {
	info, err := os.Lstat(path)
	if err != nil || !info.Mode().IsRegular() {
		return State{}, false
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return State{}, false
	}
	var entry cacheEntry
	if err := json.Unmarshal(raw, &entry); err != nil || entry.CWD != cwd {
		return State{}, false
	}
	age := now.Unix() - entry.UpdatedAt
	if age < 0 {
		return State{}, false
	}
	if !entry.State.InRepo {
		if age > negativeTTLSec {
			return State{}, false
		}
		if FindRepoRoot(cwd) != "" {
			return State{}, false
		}
		return entry.State, true
	}
	if time.Duration(age)*time.Second > ttl {
		return State{}, false
	}
	if entry.State.GitDir == "" || fingerprintGitDir(entry.State.GitDir, entry.State.UpstreamRef) != entry.Fingerprint {
		return State{}, false
	}
	return entry.State, true
}

func writeCache(path string, entry cacheEntry, now time.Time) {
	data, err := json.Marshal(entry)
	if err != nil {
		return
	}
	dir := filepath.Dir(path)
	tmp, err := os.CreateTemp(dir, cacheFilePrefix+"*.tmp")
	if err != nil {
		return
	}
	tmpName := tmp.Name()
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		_ = os.Remove(tmpName)
		return
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpName)
		return
	}
	if err := os.Rename(tmpName, path); err != nil {
		_ = os.Remove(tmpName)
		return
	}
	pruneStaleCache(dir, filepath.Base(path), now)
}

func pruneStaleCache(dir, keepName string, now time.Time) {
	f, err := os.Open(dir)
	if err != nil {
		return
	}
	defer func() { _ = f.Close() }()

	entries, err := f.ReadDir(cachePruneMaxScan)
	if err != nil && len(entries) == 0 {
		return
	}
	cutoff := now.Add(-cachePruneMaxAge)
	for _, entry := range entries {
		name := entry.Name()
		if name == keepName || !strings.HasPrefix(name, cacheFilePrefix) {
			continue
		}
		info, err := entry.Info()
		if err != nil || !info.Mode().IsRegular() {
			continue
		}
		if info.ModTime().Before(cutoff) {
			_ = os.Remove(filepath.Join(dir, name))
		}
	}
}

func probeFresh(cwd string) (State, bool) {
	ctx, cancel := context.WithTimeout(context.Background(), probeTimeout)
	defer cancel()

	revOut, err := runGit(ctx, cwd, "rev-parse", "--show-toplevel", "--absolute-git-dir")
	if err != nil {
		return State{}, FindRepoRoot(cwd) == ""
	}
	lines := strings.Split(strings.TrimSpace(revOut), "\n")
	if len(lines) < 2 {
		return State{}, false
	}
	st := State{
		InRepo:   true,
		RepoRoot: strings.TrimSpace(lines[0]),
		GitDir:   strings.TrimSpace(lines[1]),
	}
	statusOut, err := runGit(ctx, cwd, "status", "--porcelain=v2", "--branch")
	st.Stashes = countStashes(st.GitDir)
	if err != nil {
		// Why: cached like a full answer, so that a slow repository does not delay every update.
		st.Branch = branchOfHead(st.GitDir)
		return st, true
	}
	parsePorcelainV2(statusOut, &st)
	return st, true
}

func runGit(ctx context.Context, cwd string, args ...string) (string, error) {
	fullArgs := append([]string{"-c", "core.fsmonitor=false"}, args...)
	cmd := exec.CommandContext(ctx, "git", fullArgs...)
	cmd.Dir = cwd
	cmd.Env = append(os.Environ(), "GIT_OPTIONAL_LOCKS=0", "LC_ALL=C")
	var stdout bytes.Buffer
	cmd.Stdout = &stdout
	if err := cmd.Run(); err != nil {
		return "", err
	}
	return stdout.String(), nil
}

func parsePorcelainV2(out string, st *State) {
	var oid string
	scanner := bufio.NewScanner(strings.NewReader(out))
	for scanner.Scan() {
		line := scanner.Text()
		if strings.HasPrefix(line, "# ") {
			parseBranchHeader(line, st, &oid)
			continue
		}
		classifyStatusLine(line, st)
	}
	if (st.Branch == "" || st.Branch == "(detached)") && oid != "" {
		st.Branch = shortCommit(oid)
	}
}

func shortCommit(oid string) string {
	return "@" + oid[:min(len(oid), shortCommitLength)]
}

func branchOfHead(gitDir string) string {
	raw, err := os.ReadFile(filepath.Join(gitDir, "HEAD"))
	if err != nil {
		return ""
	}
	head := strings.TrimSpace(string(raw))
	if ref, ok := strings.CutPrefix(head, "ref:"); ok {
		return strings.TrimPrefix(strings.TrimSpace(ref), "refs/heads/")
	}
	return shortCommit(head)
}

func parseBranchHeader(line string, st *State, oid *string) {
	switch {
	case strings.HasPrefix(line, "# branch.oid "):
		val := strings.TrimSpace(strings.TrimPrefix(line, "# branch.oid "))
		if val != "(initial)" {
			*oid = val
		}
	case strings.HasPrefix(line, "# branch.head "):
		st.Branch = strings.TrimSpace(strings.TrimPrefix(line, "# branch.head "))
	case strings.HasPrefix(line, "# branch.upstream "):
		st.UpstreamRef = strings.TrimSpace(strings.TrimPrefix(line, "# branch.upstream "))
	case strings.HasPrefix(line, "# branch.ab "):
		parts := strings.Fields(strings.TrimPrefix(line, "# branch.ab "))
		if len(parts) >= 2 {
			st.Ahead = parseSignedCount(parts[0])
			st.Behind = parseSignedCount(parts[1])
		}
	}
}

func classifyStatusLine(line string, st *State) {
	if len(line) < 2 {
		return
	}
	switch line[0] {
	case '?':
		st.Untracked++
	case '1', '2':
		if len(line) >= 4 {
			if line[2] != '.' {
				st.Staged++
			}
			if line[3] != '.' {
				st.Modified++
			}
		}
	case 'u':
		st.Modified++
	}
}

func parseSignedCount(s string) int {
	trimmed := strings.TrimLeft(s, "+-")
	v, err := strconv.Atoi(trimmed)
	if err != nil || v < 0 {
		return 0
	}
	return v
}

func countStashes(gitDir string) int {
	if gitDir == "" {
		return 0
	}
	commonDir := resolveCommonDir(gitDir)
	raw, err := os.ReadFile(filepath.Join(commonDir, "logs", "refs", "stash"))
	if err != nil {
		return 0
	}
	count := 0
	for _, line := range strings.Split(string(raw), "\n") {
		if strings.TrimSpace(line) != "" {
			count++
		}
	}
	return count
}

func resolveCommonDir(gitDir string) string {
	raw, err := os.ReadFile(filepath.Join(gitDir, "commondir"))
	if err != nil {
		return gitDir
	}
	rel := strings.TrimSpace(string(raw))
	if rel == "" {
		return gitDir
	}
	if filepath.IsAbs(rel) {
		return rel
	}
	return filepath.Clean(filepath.Join(gitDir, rel))
}

func fingerprintGitDir(gitDir, upstreamRef string) string {
	if gitDir == "" {
		return ""
	}
	commonDir := resolveCommonDir(gitDir)
	paths := []string{
		filepath.Join(gitDir, "HEAD"),
		filepath.Join(gitDir, "index"),
		filepath.Join(commonDir, "packed-refs"),
		filepath.Join(commonDir, "logs", "refs", "stash"),
		filepath.Join(gitDir, "FETCH_HEAD"),
	}
	if ref := readHeadRef(filepath.Join(gitDir, "HEAD")); ref != "" {
		paths = append(paths, filepath.Join(commonDir, filepath.FromSlash(ref)))
	}
	if upstreamRef != "" {
		paths = append(paths, filepath.Join(commonDir, "refs", "remotes", filepath.FromSlash(upstreamRef)))
	}
	var b strings.Builder
	for _, p := range paths {
		if fi, err := os.Stat(p); err == nil {
			fmt.Fprintf(&b, "%s:%d:%d;", p, fi.Size(), fi.ModTime().UnixNano())
		}
	}
	return b.String()
}

func readHeadRef(headPath string) string {
	raw, err := os.ReadFile(headPath)
	if err != nil {
		return ""
	}
	line := strings.TrimSpace(string(raw))
	if !strings.HasPrefix(line, "ref:") {
		return ""
	}
	return strings.TrimSpace(strings.TrimPrefix(line, "ref:"))
}
