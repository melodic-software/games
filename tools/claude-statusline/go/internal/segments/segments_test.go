package segments

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"sort"
	"strings"
	"testing"
	"time"

	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/config"
	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/gitprobe"
	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/identity"
	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/payload"
	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/render"
)

func floatPtr(v float64) *float64 { return &v }
func int64Ptr(v int64) *int64     { return &v }
func boolPtr(v bool) *bool        { return &v }

func TestFullSixLineLayoutAndModernFields(t *testing.T) {
	now := time.Unix(1738422000, 0).UTC()
	ctx := Context{
		Snapshot: payload.Snapshot{
			SessionID:   "abc123",
			SessionName: "Statusline refactor",
			Version:     "2.1.353",
			Model:       payload.Model{ID: "claude-opus-5-5", DisplayName: "Opus"},
			Workspace: payload.Workspace{
				CurrentDir: "/srv/fixture/repos/example/src/feature",
				ProjectDir: "/srv/fixture/repos/other",
				AddedDirs:  []string{"/extra/lib", "/extra/ignore-me"},
				Repo:       &payload.Repo{Host: "gitlab.com", Owner: "octo/team", Name: "example"},
			},
			OutputStyle: payload.OutputStyle{Name: "concise"},
			Cost: payload.Cost{
				TotalCostUSD:       1.50,
				TotalDurationMS:    360000,
				TotalAPIDurationMS: 45000,
				TotalLinesAdded:    100,
				TotalLinesRemoved:  20,
			},
			ContextWindow: payload.ContextWindow{
				TotalInputTokens:  80000,
				ContextWindowSize: 200000,
				UsedPercentage:    floatPtr(52.0),
			},
			PromptCache: &payload.PromptCache{
				Warm:                false,
				CachingObserved:     true,
				HitRatio:            floatPtr(0.65),
				LastMissCause:       &payload.MissCause{Causes: []string{"tools_changed"}, ToolsAdded: 2},
				RecacheTokensIfCold: int64Ptr(45000),
			},
			FastMode: true,
			Effort:   &payload.Effort{Level: "max"},
			Thinking: &payload.Thinking{Enabled: boolPtr(false)},
			RateLimits: &payload.RateLimits{
				FiveHour: &payload.RateWindow{UsedPercentage: floatPtr(78), ResetsAt: int64Ptr(now.Unix() + 3600)},
				SevenDay: &payload.RateWindow{UsedPercentage: floatPtr(92), ResetsAt: int64Ptr(now.Unix() + 172800)},
				SpendLimit: &payload.SpendLimit{
					UsedPercentage: floatPtr(62.8),
					ResetsAt:       int64Ptr(now.Unix() + 86400),
					UsedUSD:        floatPtr(314.12),
					LimitUSD:       floatPtr(500),
					Period:         "monthly",
				},
			},
			Vim:      &payload.Vim{Mode: "INSERT"},
			Agent:    &payload.Agent{Name: "reviewer"},
			PR:       &payload.PullRequest{Number: 99, URL: "https://gitlab.com/octo/team/example/-/merge_requests/99", ReviewState: "approved", Kind: "mr"},
			Worktree: &payload.Worktree{Name: "wt-sl"},
		},
		Git: gitprobe.State{
			InRepo:    true,
			RepoRoot:  "/srv/fixture/repos/example",
			Branch:    "feat/sl",
			Ahead:     2,
			Behind:    1,
			Staged:    3,
			Modified:  4,
			Untracked: 1,
			Stashes:   2,
		},
		Identity: identity.Info{
			Plan:       "Max 20x",
			Email:      "dev@example.com",
			ExtraUsage: true,
		},
		Config: func() config.Config {
			c := config.Default()
			c.ShowCostPerLine = true
			c.ExpectedAddedDirs = []string{"ignore-me"}
			return c
		}(),
		Palette:  render.NewPalette(config.ColorNever, true, "1", "xterm-256color"),
		Columns:  0,
		HomeDirs: []string{"/srv/fixture"},
		Now:      now,
	}

	lines := DefaultRegistry().RenderLines(ctx)
	if len(lines) != 6 {
		t.Fatalf("expected 6 lines, got %d:\n%s", len(lines), strings.Join(lines, "\n"))
	}
	assertContains(t, lines[0], "[Opus]", "example/src/feature", "repo: gitlab.com/octo/team/example", "from: other", "+dirs: lib", "INSERT", "agent: reviewer", "effort: max", "fast: on", "thinking: off", "style: concise", "v2.1.353")
	if strings.Contains(lines[0], "ignore-me") {
		t.Errorf("expectedAddedDirs did not filter ignore-me: %s", lines[0])
	}
	assertContains(t, lines[1], "session: Statusline refactor · id: abc123")
	assertContains(t, lines[2], "branch: feat/sl", "↑2 ↓1", "staged: 3", "modified: 4", "untracked: 1", "stashes: 2", "worktree: wt-sl", "MR !99", "approved")
	assertContains(t, lines[3], "context:", "52%", "auto-compact of 200K", "80K", "cache:", "65%", "cold", "recache ~45K", "(miss: tools_changed +2/-0)")
	assertContains(t, lines[4], "cost: $1.50", "($15.00/hr)", "$0.01/line", "time: 6m", "(api: 45s)", "edits: +100 / -20")
	assertContains(t, lines[5], "5h-limit: 78%", "7d-limit: 92%", "spend-limit: 63% ($314.12/$500.00 monthly)", "Max 20x", "dev@example.com", "extra-usage: on")
}

func TestEmptyLinesAndNakedPrefixesOmitted(t *testing.T) {
	ctx := Context{
		Snapshot: payload.Snapshot{
			Model: payload.Model{DisplayName: "Sonnet"},
		},
		Config:  config.Default(),
		Palette: render.NewPalette(config.ColorNever, false, "1", "dumb"),
		Now:     time.Unix(1738422000, 0),
	}
	lines := DefaultRegistry().RenderLines(ctx)
	if len(lines) != 1 || lines[0] != "[Sonnet]" {
		t.Fatalf("expected only line 1 '[Sonnet]' with zero naked prefixes, got %q", lines)
	}
}

func TestColorTiersForContextAndBurn(t *testing.T) {
	p := render.NewPalette(config.ColorAuto, false, "", "xterm-256color")
	cfg := config.Default()

	ctx := Context{
		Snapshot: payload.Snapshot{
			Model:         payload.Model{DisplayName: "Opus"},
			ContextWindow: payload.ContextWindow{UsedPercentage: floatPtr(92), ContextWindowSize: 200000, TotalInputTokens: 184000},
			Cost:          payload.Cost{TotalCostUSD: 2.0, TotalDurationMS: 360000},
		},
		Config:  cfg,
		Palette: p,
		Now:     time.Unix(1738422000, 0),
	}
	segCtx := renderContext(ctx)
	if !strings.Contains(segCtx.Text, p.Red) {
		t.Errorf("92%% context should render RED, got %q", segCtx.Text)
	}
	segBurn := renderBurn(ctx)
	if !strings.Contains(segBurn.Text, p.Red) {
		t.Errorf("$20/hr burn should render RED, got %q", segBurn.Text)
	}
}

func TestSpendLimitWithoutDollarFields(t *testing.T) {
	now := time.Unix(1738422000, 0)
	ctx := Context{
		Snapshot: payload.Snapshot{
			RateLimits: &payload.RateLimits{
				SpendLimit: &payload.SpendLimit{
					UsedPercentage: floatPtr(35.4),
					ResetsAt:       int64Ptr(now.Unix() + 1800),
				},
			},
		},
		Config:  config.Default(),
		Palette: render.NewPalette(config.ColorNever, false, "1", "dumb"),
		Now:     now,
	}
	seg := renderSpend(ctx)
	if !strings.Contains(seg.Text, "spend-limit: 35%") || strings.Contains(seg.Text, "$") {
		t.Errorf("spend limit without USD fields rendered unexpectedly: %q", seg.Text)
	}
}

func assertContains(t *testing.T, haystack string, needles ...string) {
	t.Helper()
	for _, needle := range needles {
		if !strings.Contains(haystack, needle) {
			t.Errorf("expected %q to contain %q", haystack, needle)
		}
	}
}

func TestNoBogusRowPrefixesAndShowTotalCostFalse(t *testing.T) {
	now := time.Unix(1738422000, 0).UTC()
	cfg := config.Default()
	cfg.ShowTotalCost = false
	ctx := Context{
		Snapshot: payload.Snapshot{
			Model: payload.Model{DisplayName: "Opus"},
			PR:    &payload.PullRequest{Number: 42, URL: "https://github.com/org/repo/pull/42", ReviewState: "approved"},
			PromptCache: &payload.PromptCache{
				Warm:                false,
				CachingObserved:     true,
				HitRatio:            floatPtr(0.90),
				RecacheTokensIfCold: int64Ptr(45000),
				LastMissCause:       &payload.MissCause{Causes: []string{"ttl_expired_5m"}},
			},
			Cost: payload.Cost{
				TotalCostUSD:    1.25,
				TotalDurationMS: 30000,
			},
		},
		Config:  cfg,
		Palette: render.NewPalette(config.ColorAuto, false, "", "xterm-256color"),
		Now:     now,
	}
	lines := DefaultRegistry().RenderLines(ctx)
	if len(lines) != 4 {
		t.Fatalf("expected 4 lines, got %d:\n%s", len(lines), strings.Join(lines, "\n"))
	}
	if strings.Contains(lines[1], "branch:") {
		t.Errorf("PR line without git branch leaked bogus 'branch:' prefix: %q", lines[1])
	}
	if strings.Contains(lines[2], "context:") {
		t.Errorf("cache-only line leaked bogus 'context:' prefix: %q", lines[2])
	}
	if !strings.Contains(lines[2], ctx.Palette.Red) || strings.Contains(lines[2], ctx.Palette.Green) {
		t.Errorf("cold cache with 90%% hit ratio must render RED bar/pct, not GREEN: %q", lines[2])
	}
	if strings.Contains(lines[3], "$1.25") || strings.Contains(lines[3], "cost:") {
		t.Errorf("showTotalCost=false under 60s leaked cost: %q", lines[3])
	}

	ctx.Snapshot.Cost.TotalDurationMS = 360000
	ctx.Palette = render.NewPalette(config.ColorNever, false, "1", "dumb")
	burnLines := DefaultRegistry().RenderLines(ctx)
	assertContains(t, burnLines[3], "burn: $12.50/hr")
	if strings.Contains(burnLines[3], "($12.50/hr)") || strings.Contains(burnLines[3], "$1.25") {
		t.Errorf("showTotalCost=false with burn rendered unexpected text: %q", burnLines[3])
	}

	dupCfg := config.Default()
	dupCfg.Lines = []config.LineConfig{{Prefix: "branch:", Segments: []string{"branch"}}}
	dupCtx := Context{
		Git:     gitprobe.State{InRepo: true, Branch: "main"},
		Config:  dupCfg,
		Palette: render.NewPalette(config.ColorNever, false, "1", "dumb"),
		Now:     now,
	}
	dupLines := DefaultRegistry().RenderLines(dupCtx)
	if len(dupLines) != 1 || dupLines[0] != "branch: main" {
		t.Errorf("explicit matching prefix doubled label: %q", dupLines)
	}
}

func TestContextLabelWithoutTokensAndMultiDayReset(t *testing.T) {
	now := time.Unix(1738422000, 0).UTC()
	ctx := Context{
		Snapshot: payload.Snapshot{
			ContextWindow: payload.ContextWindow{
				ContextWindowSize: 200000,
				UsedPercentage:    floatPtr(25),
			},
			RateLimits: &payload.RateLimits{
				SevenDay: &payload.RateWindow{
					UsedPercentage: floatPtr(40),
					ResetsAt:       int64Ptr(now.Unix() + 86400 + 12*3600),
				},
			},
		},
		Config:  config.Default(),
		Palette: render.NewPalette(config.ColorNever, false, "1", "dumb"),
		Now:     now,
	}
	segCtx := renderContext(ctx)
	if strings.Contains(segCtx.Text, "auto-compact") || !strings.Contains(segCtx.Text, "/ 200K") {
		t.Errorf("context with 0 input tokens should not claim auto-compact: %q", segCtx.Text)
	}
	seg7d := renderSevenDay(ctx)
	if !strings.Contains(seg7d.Text, "1d 12h") {
		t.Errorf("multi-day reset should include hours (1d 12h), got %q", seg7d.Text)
	}
}

func TestRegistryMatchesConfigSchemaEnum(t *testing.T) {
	raw, err := os.ReadFile(filepath.Join("..", "..", "../schemas/config.schema.json"))
	if err != nil {
		t.Fatalf("read config.schema.json: %v", err)
	}
	var doc struct {
		Defs struct {
			SegmentName struct {
				Enum []string `json:"enum"`
			} `json:"segmentName"`
		} `json:"$defs"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatalf("parse config.schema.json: %v", err)
	}
	schemaNames := append([]string(nil), doc.Defs.SegmentName.Enum...)
	sort.Strings(schemaNames)
	regNames := DefaultRegistry().Names()
	if !slices.Equal(regNames, schemaNames) {
		t.Fatalf("registry/schema mismatch:\nregistry=%v\nschema  =%v", regNames, schemaNames)
	}
}

func TestHiddenSegmentsSuppressesFiveHourAndIdentity(t *testing.T) {
	p5 := 12.0
	p7 := 67.0
	cfg := config.MergeJSON(config.Default(), []byte(`{"hiddenSegments": ["five_hour", "identity"]}`))
	ctx := Context{
		Snapshot: payload.Snapshot{
			Model: payload.Model{DisplayName: "Opus 5.5"},
			RateLimits: &payload.RateLimits{
				FiveHour: &payload.RateWindow{UsedPercentage: &p5},
				SevenDay: &payload.RateWindow{UsedPercentage: &p7},
			},
		},
		Identity: identity.Info{Plan: "Ultra", Email: "user@example.com"},
		Config:   cfg,
		Palette:  render.NewPalette(config.ColorNever, false, "1", ""),
		Now:      time.Unix(1700000000, 0),
	}
	lines := DefaultRegistry().RenderLines(ctx)
	joined := strings.Join(lines, "\n")
	if strings.Contains(joined, "5h-limit") {
		t.Errorf("hidden five_hour still rendered: %q", joined)
	}
	if strings.Contains(joined, "Ultra") || strings.Contains(joined, "user@example.com") {
		t.Errorf("hidden identity still rendered: %q", joined)
	}
	if !strings.Contains(joined, "7d-limit: 67%") {
		t.Errorf("visible seven_day missing: %q", joined)
	}
}
