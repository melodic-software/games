package main

import (
	"flag"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/config"
	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/gitprobe"
	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/identity"
	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/payload"
	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/render"
	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/segments"
	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/statedir"
	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/usage"
	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/usagestore"
)

type runtimeEnv struct {
	stdin    io.Reader
	stdout   io.Writer
	getenv   func(string) string
	homeDir  string
	cacheDir string
	now      time.Time
}

func main() {
	homeDir, _ := os.UserHomeDir()
	os.Exit(run(os.Args[1:], runtimeEnv{
		stdin:   os.Stdin,
		stdout:  os.Stdout,
		getenv:  os.Getenv,
		homeDir: homeDir,
		now:     time.Now(),
	}))
}

func run(args []string, rt runtimeEnv) int {
	configPath := parseConfigFlag(args)
	snap := payload.ParseReader(rt.stdin)
	if snap.EmptyInput || snap.ParseFailed {
		return 0
	}
	if configPath == "" {
		configPath = config.DefaultPath(rt.getenv, rt.homeDir)
	}
	cfg := config.Load(configPath)

	var gitState gitprobe.State
	if cfg.NeedsGit() {
		gitState = gitprobe.Probe(gitprobe.Options{
			CWD:       snap.EffectiveDir(),
			SessionID: snap.SessionID,
			CacheDir:  rt.cacheDir,
			TTL:       time.Duration(cfg.GitCacheTTLSec) * time.Second,
			Now:       rt.now,
		})
	} else if cfg.NeedsRepoRoot() {
		gitState.RepoRoot = gitprobe.FindRepoRoot(snap.EffectiveDir())
	}

	var idInfo identity.Info
	if cfg.NeedsIdentity() || (cfg.Identity.Enabled && snap.RateLimits != nil) {
		idPath := identity.ConfigPath(rt.getenv, rt.homeDir)
		idInfo = identity.Load(idPath, rt.getenv("ANTHROPIC_API_KEY") != "")
	}
	if snap.RateLimits != nil || !cfg.Identity.Enabled {
		saveUsage(snap, idInfo.Email, cfg, rt)
	}

	cols := parseColumns(rt.getenv("COLUMNS"))
	palette := render.NewPalette(cfg.Color, cfg.Hyperlinks, rt.getenv("NO_COLOR"), rt.getenv("TERM"))
	ctx := segments.Context{
		Snapshot: snap,
		Git:      gitState,
		Identity: idInfo,
		Config:   cfg,
		Palette:  palette,
		Columns:  cols,
		HomeDirs: collectHomeDirs(rt.homeDir, rt.getenv),
		Now:      rt.now,
	}
	lines := segments.DefaultRegistry().RenderLines(ctx)
	for _, line := range lines {
		_, _ = fmt.Fprintln(rt.stdout, line)
	}
	return 0
}

func saveUsage(snap payload.Snapshot, email string, cfg config.Config, rt runtimeEnv) {
	places := statedir.Places{GOOS: runtime.GOOS, Home: rt.homeDir, Getenv: rt.getenv}
	stateDirectory, configDirectory := places.Resolve(cfg.StateDirectory), places.ConfigDirectory()
	if stateDirectory == "" || configDirectory == "" {
		return
	}
	configDirectory, err := filepath.Abs(configDirectory)
	if err != nil {
		return
	}
	instance := places.Instance(stateDirectory, configDirectory)
	if !cfg.Identity.Enabled {
		_ = usagestore.ForgetAccount(instance)
	}
	if record, ok := usage.NewRecord(snap, email, configDirectory, rt.now); ok {
		_ = usagestore.Save(instance, record)
	}
}

func parseConfigFlag(args []string) string {
	fs := flag.NewFlagSet("claude-statusline", flag.ContinueOnError)
	fs.SetOutput(io.Discard)
	cfgPath := fs.String("config", "", "path to optional config.json")
	_ = fs.Parse(args)
	return strings.TrimSpace(*cfgPath)
}

func parseColumns(raw string) int {
	v, err := strconv.Atoi(strings.TrimSpace(raw))
	if err != nil || v <= 0 {
		return 0
	}
	return v
}

func collectHomeDirs(homeDir string, getenv func(string) string) []string {
	var dirs []string
	for _, candidate := range []string{homeDir, getenv("HOME"), getenv("USERPROFILE")} {
		if candidate != "" {
			dirs = append(dirs, candidate)
		}
	}
	return dirs
}
