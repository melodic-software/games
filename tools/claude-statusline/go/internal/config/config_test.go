package config

import (
	"os"
	"path/filepath"
	"reflect"
	"testing"
)

func TestDefaultAndPartialMerge(t *testing.T) {
	base := Default()
	if !base.NeedsGit() {
		t.Fatal("default layout should require git")
	}
	if len(base.Lines) != 6 {
		t.Fatalf("default lines = %d, want 6", len(base.Lines))
	}

	merged := MergeJSON(base, []byte(`{
		"color": "never",
		"padding": 2,
		"stateDirectory": "/srv/state",
		"showCostPerLine": true,
		"contextBands": {"yellow": 40, "orange": 70, "red": 85},
		"burnThresholds": {"yellow": 3.5, "red": 12.0},
		"burnThresholdsByModel": {
			"opus": {"yellow": 10.0, "red": 30.0},
			"opus 5": {"yellow": 15.0, "red": 45.0}
		},
		"identity": {"showEmail": false},
		"lines": [
			{"segments": ["model", "context", "cost"]}
		]
	}`))

	if merged.StateDirectory != "/srv/state" {
		t.Fatalf("state directory = %q", merged.StateDirectory)
	}
	if merged.Color != ColorNever || merged.Padding != 2 || !merged.ShowCostPerLine {
		t.Errorf("top-level overrides not applied: %+v", merged)
	}
	if merged.NeedsGit() {
		t.Errorf("custom layout without git segments should report NeedsGit() == false")
	}
	if merged.ContextBands != (FourTierBands{Yellow: 40, Orange: 70, Red: 85}) {
		t.Errorf("contextBands = %+v", merged.ContextBands)
	}
	if !merged.Identity.Enabled || !merged.Identity.ShowPlan || merged.Identity.ShowEmail {
		t.Errorf("partial identity merge failed: %+v", merged.Identity)
	}
	if got := merged.BurnForModel("Opus 5.5", "claude-opus-5-5"); got.Red != 45.0 {
		t.Errorf("longest burnThresholdsByModel match failed: %+v", got)
	}
	if got := merged.BurnForModel("Sonnet", "claude-sonnet"); got.Red != 12.0 {
		t.Errorf("fallback burnThresholds failed: %+v", got)
	}
}

func TestNeedsRepoRootAndDeterministicBurnTieBreak(t *testing.T) {
	base := Default()
	locOnly := MergeJSON(base, []byte(`{"lines":[{"segments":["model","location"]}]}`))
	if locOnly.NeedsGit() || !locOnly.NeedsRepoRoot() {
		t.Errorf("location-only layout should need RepoRoot without full git status: git=%v root=%v", locOnly.NeedsGit(), locOnly.NeedsRepoRoot())
	}
	tie := MergeJSON(base, []byte(`{"burnThresholdsByModel":{"beta":{"yellow":2,"red":4},"alfa":{"yellow":8,"red":16}}}`))
	for range 20 {
		if got := tie.BurnForModel("alfa beta", ""); got.Red != 16 {
			t.Fatalf("equal-length BurnForModel tie-break was non-deterministic: %+v", got)
		}
	}
}

func TestInvalidConfigFallsBackSafely(t *testing.T) {
	base := Default()
	badJSON := MergeJSON(base, []byte(`{invalid`))
	if len(badJSON.Lines) != len(base.Lines) {
		t.Errorf("malformed JSON should keep defaults")
	}

	badBands := MergeJSON(base, []byte(`{
		"contextBands": {"yellow": 90, "orange": 50, "red": 40},
		"cacheBands": {"green": 30, "yellow": 80},
		"burnThresholds": {"yellow": 20, "red": 10}
	}`))
	if badBands.ContextBands != base.ContextBands {
		t.Errorf("non-monotonic contextBands should be ignored: %+v", badBands.ContextBands)
	}
	if badBands.CacheBands != base.CacheBands {
		t.Errorf("inverted cacheBands should be ignored: %+v", badBands.CacheBands)
	}
	if badBands.BurnThresholds != base.BurnThresholds {
		t.Errorf("inverted burnThresholds should be ignored: %+v", badBands.BurnThresholds)
	}
}

func TestLoadFromDiskAndDefaultPath(t *testing.T) {
	tmp := t.TempDir()
	cfgFile := filepath.Join(tmp, "config.json")
	if err := os.WriteFile(cfgFile, []byte(`{"gitCacheTtlSec": 12}`), 0o600); err != nil {
		t.Fatal(err)
	}
	cfg := Load(cfgFile)
	if cfg.GitCacheTTLSec != 12 {
		t.Errorf("GitCacheTTLSec = %d, want 12", cfg.GitCacheTTLSec)
	}
	missing := Load(filepath.Join(tmp, "missing.json"))
	if missing.GitCacheTTLSec != 5 {
		t.Errorf("missing file should return default TTL 5, got %d", missing.GitCacheTTLSec)
	}

	env := map[string]string{"XDG_CONFIG_HOME": "/xdg"}
	got := DefaultPath(func(k string) string { return env[k] }, "/srv/fixture")
	want := filepath.Join("/xdg", "claude-statusline", "config.json")
	if got != want {
		t.Errorf("DefaultPath with XDG = %q, want %q", got, want)
	}
	env["CLAUDE_STATUSLINE_CONFIG"] = "/custom/sl.json"
	if got := DefaultPath(func(k string) string { return env[k] }, "/srv/fixture"); got != "/custom/sl.json" {
		t.Errorf("DefaultPath explicit = %q", got)
	}
}

func TestHiddenSegmentsGatesGitAndIdentityProbes(t *testing.T) {
	base := Default()
	if !base.NeedsIdentity() {
		t.Fatal("default layout should enable identity")
	}
	if !base.NeedsRepoRoot() {
		t.Fatal("default layout should need repo root")
	}
	hidden := MergeJSON(base, []byte(`{
		"hiddenSegments": ["branch", "sync", "staged", "modified", "untracked", "stashes", "identity", "location", "repo", "from"]
	}`))
	if hidden.NeedsGit() {
		t.Error("hiding all git segments should report NeedsGit() == false")
	}
	if hidden.NeedsIdentity() {
		t.Error("hiding identity should report NeedsIdentity() == false")
	}
	if hidden.NeedsRepoRoot() {
		t.Error("hiding location/repo/from should report NeedsRepoRoot() == false")
	}
	if !hidden.IsSegmentHidden("branch") || hidden.IsSegmentHidden("model") {
		t.Errorf("unexpected IsSegmentHidden results for hidden=%v", hidden.HiddenSegments)
	}
	cleared := MergeJSON(hidden, []byte(`{"hiddenSegments": []}`))
	if len(cleared.HiddenSegments) != 0 || !cleared.NeedsGit() || !cleared.NeedsIdentity() || !cleared.NeedsRepoRoot() {
		t.Errorf("empty hiddenSegments override should clear prior hidden list: %+v", cleared.HiddenSegments)
	}
}

func TestLoadReadsTheExampleOfTheSchema(t *testing.T) {
	got := Load(filepath.Join("..", "..", "../schemas/config.example.json"))
	want := Default()
	want.Padding = 2
	want.ShowCostPerLine = true
	want.StateDirectory = "/srv/state/claude-statusline"
	want.ContextBands = FourTierBands{Yellow: 40, Orange: 70, Red: 85}
	want.HiddenSegments = []string{"vim"}
	want.Lines = []LineConfig{
		{Segments: []string{"model", "location"}},
		{Prefix: "usage ", Segments: []string{"five_hour", "seven_day"}},
	}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got  %+v\nwant %+v", got, want)
	}
}

func TestSettingsThatCannotBeReadTurnIdentityOff(t *testing.T) {
	tooLarge := filepath.Join(t.TempDir(), "config.json")
	if err := os.WriteFile(tooLarge, make([]byte, maxConfigBytes+1), 0o600); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{t.TempDir(), tooLarge} {
		if Load(path).Identity.Enabled {
			t.Errorf("identity stayed on with the unreadable settings %s", path)
		}
	}
}

func TestOneWrongSettingKeepsTheOthers(t *testing.T) {
	got := MergeJSON(Default(), []byte(`{"padding": "2", "barWidth": {"narrow": 1.5}, "stateDirectory": "/srv/state", "hiddenSegments": ["vim"]}`))
	want := Default()
	want.StateDirectory = "/srv/state"
	want.HiddenSegments = []string{"vim"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got  %+v\nwant %+v", got, want)
	}
}
