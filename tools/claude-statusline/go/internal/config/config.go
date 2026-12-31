package config

import (
	"encoding/json"
	"errors"
	"io/fs"
	"os"
	"path/filepath"
	"strings"
)

const maxConfigBytes = 256 << 10

type ColorMode string

const (
	ColorAuto   ColorMode = "auto"
	ColorAlways ColorMode = "always"
	ColorNever  ColorMode = "never"
)

type FourTierBands struct {
	Yellow int `json:"yellow"`
	Orange int `json:"orange"`
	Red    int `json:"red"`
}

type CacheBands struct {
	Green  int `json:"green"`
	Yellow int `json:"yellow"`
}

type BurnThreshold struct {
	Yellow float64 `json:"yellow"`
	Red    float64 `json:"red"`
}

type BarWidth struct {
	Narrow  int `json:"narrow"`
	Default int `json:"default"`
	Wide    int `json:"wide"`
}

type IdentityConfig struct {
	Enabled        bool `json:"enabled"`
	ShowPlan       bool `json:"showPlan"`
	ShowEmail      bool `json:"showEmail"`
	ShowExtraUsage bool `json:"showExtraUsage"`
}

type LineConfig struct {
	Prefix   string   `json:"prefix,omitempty"`
	Segments []string `json:"segments"`
}

type Config struct {
	Color                 ColorMode                `json:"color"`
	Hyperlinks            bool                     `json:"hyperlinks"`
	Padding               int                      `json:"padding"`
	GitCacheTTLSec        int                      `json:"gitCacheTtlSec"`
	ShowResetClock        bool                     `json:"showResetClock"`
	ShowTotalCost         bool                     `json:"showTotalCost"`
	ShowCostPerLine       bool                     `json:"showCostPerLine"`
	ExpectedAddedDirs     []string                 `json:"expectedAddedDirs"`
	StateDirectory        string                   `json:"stateDirectory"`
	BarWidth              BarWidth                 `json:"barWidth"`
	ContextBands          FourTierBands            `json:"contextBands"`
	RateLimitBands        FourTierBands            `json:"rateLimitBands"`
	CacheBands            CacheBands               `json:"cacheBands"`
	BurnThresholds        BurnThreshold            `json:"burnThresholds"`
	BurnThresholdsByModel map[string]BurnThreshold `json:"burnThresholdsByModel"`
	Identity              IdentityConfig           `json:"identity"`
	HiddenSegments        []string                 `json:"hiddenSegments"`
	Lines                 []LineConfig             `json:"lines"`
}

func Default() Config {
	return Config{
		Color:          ColorAuto,
		Hyperlinks:     true,
		Padding:        0,
		GitCacheTTLSec: 5,
		ShowResetClock: true,
		ShowTotalCost:  true,
		BarWidth: BarWidth{
			Narrow:  6,
			Default: 10,
			Wide:    16,
		},
		ContextBands: FourTierBands{
			Yellow: 50,
			Orange: 75,
			Red:    90,
		},
		RateLimitBands: FourTierBands{
			Yellow: 50,
			Orange: 75,
			Red:    90,
		},
		CacheBands: CacheBands{
			Green:  80,
			Yellow: 50,
		},
		BurnThresholds: BurnThreshold{
			Yellow: 5.0,
			Red:    15.0,
		},
		Identity: IdentityConfig{
			Enabled:        true,
			ShowPlan:       true,
			ShowEmail:      true,
			ShowExtraUsage: true,
		},
		Lines: []LineConfig{
			{Segments: []string{"model", "location", "repo", "from", "dirs", "vim", "agent", "effort", "fast", "thinking", "style", "version"}},
			{Segments: []string{"session"}},
			{Segments: []string{"branch", "sync", "staged", "modified", "untracked", "stashes", "worktree", "pr"}},
			{Segments: []string{"context", "tokens", "cache"}},
			{Segments: []string{"cost", "burn", "cost_per_line", "time", "api", "edits"}},
			{Segments: []string{"five_hour", "seven_day", "spend", "identity"}},
		},
	}
}

func DefaultPath(getenv func(string) string, homeDir string) string {
	if explicit := strings.TrimSpace(getenv("CLAUDE_STATUSLINE_CONFIG")); explicit != "" {
		return explicit
	}
	if xdg := strings.TrimSpace(getenv("XDG_CONFIG_HOME")); xdg != "" {
		return filepath.Join(xdg, "claude-statusline", "config.json")
	}
	if homeDir == "" {
		return ""
	}
	return filepath.Join(homeDir, ".config", "claude-statusline", "config.json")
}

func Load(path string) Config {
	cfg := Default()
	if path == "" {
		return cfg
	}
	info, err := os.Stat(path)
	if errors.Is(err, fs.ErrNotExist) {
		return cfg
	}
	if err != nil || info.IsDir() || info.Size() > maxConfigBytes {
		return withoutIdentity(cfg)
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return withoutIdentity(cfg)
	}
	return MergeJSON(cfg, raw)
}

// Why: settings that cannot be read may contain an opt-out.
func withoutIdentity(cfg Config) Config {
	cfg.Identity.Enabled = false
	return cfg
}

func MergeJSON(base Config, raw []byte) Config {
	var settings map[string]json.RawMessage
	if err := json.Unmarshal(raw, &settings); err != nil {
		return withoutIdentity(base)
	}
	var ov rawConfig
	// Why: one setting of the wrong type must not discard the others.
	for name, value := range settings {
		one, err := json.Marshal(map[string]json.RawMessage{name: value})
		if err != nil {
			continue
		}
		next := ov
		if json.Unmarshal(one, &next) == nil {
			ov = next
		} else if name == "identity" {
			base = withoutIdentity(base)
		}
	}
	applyTopLevel(&base, &ov)
	applyNested(&base, &ov)
	return base
}

func (c Config) IsSegmentHidden(name string) bool {
	for _, hidden := range c.HiddenSegments {
		if hidden == name {
			return true
		}
	}
	return false
}

func (c Config) NeedsIdentity() bool {
	if !c.Identity.Enabled || c.IsSegmentHidden("identity") {
		return false
	}
	for _, line := range c.Lines {
		for _, seg := range line.Segments {
			if seg == "identity" {
				return true
			}
		}
	}
	return false
}

func (c Config) NeedsGit() bool {
	for _, line := range c.Lines {
		for _, seg := range line.Segments {
			if isGitSegment(seg) && !c.IsSegmentHidden(seg) {
				return true
			}
		}
	}
	return false
}

func (c Config) NeedsRepoRoot() bool {
	for _, line := range c.Lines {
		for _, seg := range line.Segments {
			if !c.IsSegmentHidden(seg) && (seg == "location" || seg == "repo" || seg == "from") {
				return true
			}
		}
	}
	return false
}

func (c Config) BurnForModel(modelName, modelID string) BurnThreshold {
	best := c.BurnThresholds
	bestLen := -1
	bestPattern := ""
	lowerName := strings.ToLower(modelName)
	lowerID := strings.ToLower(modelID)
	for pattern, threshold := range c.BurnThresholdsByModel {
		p := strings.ToLower(strings.TrimSpace(pattern))
		if p == "" {
			continue
		}
		if !strings.Contains(lowerName, p) && !strings.Contains(lowerID, p) {
			continue
		}
		if len(p) > bestLen || (len(p) == bestLen && p < bestPattern) {
			best = threshold
			bestLen = len(p)
			bestPattern = p
		}
	}
	return best
}

func isGitSegment(name string) bool {
	switch name {
	case "branch", "sync", "staged", "modified", "untracked", "stashes":
		return true
	default:
		return false
	}
}

type rawConfig struct {
	Color                 *ColorMode         `json:"color"`
	Hyperlinks            *bool              `json:"hyperlinks"`
	Padding               *int               `json:"padding"`
	GitCacheTTLSec        *int               `json:"gitCacheTtlSec"`
	ShowResetClock        *bool              `json:"showResetClock"`
	ShowTotalCost         *bool              `json:"showTotalCost"`
	ShowCostPerLine       *bool              `json:"showCostPerLine"`
	ExpectedAddedDirs     []string           `json:"expectedAddedDirs"`
	StateDirectory        *string            `json:"stateDirectory"`
	BarWidth              *rawBarWidth       `json:"barWidth"`
	ContextBands          *rawFourTier       `json:"contextBands"`
	RateLimitBands        *rawFourTier       `json:"rateLimitBands"`
	CacheBands            *rawCacheBands     `json:"cacheBands"`
	BurnThresholds        *rawBurn           `json:"burnThresholds"`
	BurnThresholdsByModel map[string]rawBurn `json:"burnThresholdsByModel"`
	Identity              *rawIdentity       `json:"identity"`
	HiddenSegments        []string           `json:"hiddenSegments"`
	Lines                 []LineConfig       `json:"lines"`
}

type rawBarWidth struct {
	Narrow  *int `json:"narrow"`
	Default *int `json:"default"`
	Wide    *int `json:"wide"`
}

type rawFourTier struct {
	Yellow *int `json:"yellow"`
	Orange *int `json:"orange"`
	Red    *int `json:"red"`
}

type rawCacheBands struct {
	Green  *int `json:"green"`
	Yellow *int `json:"yellow"`
}

type rawBurn struct {
	Yellow *float64 `json:"yellow"`
	Red    *float64 `json:"red"`
}

type rawIdentity struct {
	Enabled        *consent `json:"enabled"`
	ShowPlan       *consent `json:"showPlan"`
	ShowEmail      *consent `json:"showEmail"`
	ShowExtraUsage *consent `json:"showExtraUsage"`
}

// Why: a value of the wrong type must not show or store account data.
type consent bool

func (c *consent) UnmarshalJSON(raw []byte) error {
	*c = string(raw) == "true"
	return nil
}

func applyTopLevel(dst *Config, ov *rawConfig) {
	applyDisplayOptions(dst, ov)
	applyLayoutOptions(dst, ov)
	if ov.StateDirectory != nil {
		dst.StateDirectory = *ov.StateDirectory
	}
}

func applyDisplayOptions(dst *Config, ov *rawConfig) {
	if ov.Color != nil {
		switch *ov.Color {
		case ColorAuto, ColorAlways, ColorNever:
			dst.Color = *ov.Color
		}
	}
	if ov.Hyperlinks != nil {
		dst.Hyperlinks = *ov.Hyperlinks
	}
	if ov.Padding != nil && *ov.Padding >= 0 && *ov.Padding <= 40 {
		dst.Padding = *ov.Padding
	}
	if ov.GitCacheTTLSec != nil && *ov.GitCacheTTLSec >= 0 && *ov.GitCacheTTLSec <= 3600 {
		dst.GitCacheTTLSec = *ov.GitCacheTTLSec
	}
	if ov.ShowResetClock != nil {
		dst.ShowResetClock = *ov.ShowResetClock
	}
	if ov.ShowTotalCost != nil {
		dst.ShowTotalCost = *ov.ShowTotalCost
	}
	if ov.ShowCostPerLine != nil {
		dst.ShowCostPerLine = *ov.ShowCostPerLine
	}
}

func applyLayoutOptions(dst *Config, ov *rawConfig) {
	if ov.ExpectedAddedDirs != nil {
		dst.ExpectedAddedDirs = ov.ExpectedAddedDirs
	}
	if ov.HiddenSegments != nil {
		dst.HiddenSegments = ov.HiddenSegments
	}
	if len(ov.Lines) > 0 {
		dst.Lines = ov.Lines
	}
}

func applyNested(dst *Config, ov *rawConfig) {
	mergeBarWidth(&dst.BarWidth, ov.BarWidth)
	mergeFourTier(&dst.ContextBands, ov.ContextBands)
	mergeFourTier(&dst.RateLimitBands, ov.RateLimitBands)
	mergeCacheBands(&dst.CacheBands, ov.CacheBands)
	mergeBurn(&dst.BurnThresholds, ov.BurnThresholds)
	mergeBurnByModel(dst, ov.BurnThresholdsByModel)
	mergeIdentity(&dst.Identity, ov.Identity)
}

func mergeBarWidth(dst *BarWidth, ov *rawBarWidth) {
	if ov == nil {
		return
	}
	if ov.Narrow != nil && *ov.Narrow >= 3 && *ov.Narrow <= 40 {
		dst.Narrow = *ov.Narrow
	}
	if ov.Default != nil && *ov.Default >= 3 && *ov.Default <= 40 {
		dst.Default = *ov.Default
	}
	if ov.Wide != nil && *ov.Wide >= 3 && *ov.Wide <= 40 {
		dst.Wide = *ov.Wide
	}
}

func mergeBurnByModel(dst *Config, overrides map[string]rawBurn) {
	if len(overrides) == 0 {
		return
	}
	dst.BurnThresholdsByModel = make(map[string]BurnThreshold, len(overrides))
	for k, v := range overrides {
		threshold := dst.BurnThresholds
		raw := v
		mergeBurn(&threshold, &raw)
		dst.BurnThresholdsByModel[k] = threshold
	}
}

func mergeIdentity(dst *IdentityConfig, ov *rawIdentity) {
	if ov == nil {
		return
	}
	if ov.Enabled != nil {
		dst.Enabled = bool(*ov.Enabled)
	}
	if ov.ShowPlan != nil {
		dst.ShowPlan = bool(*ov.ShowPlan)
	}
	if ov.ShowEmail != nil {
		dst.ShowEmail = bool(*ov.ShowEmail)
	}
	if ov.ShowExtraUsage != nil {
		dst.ShowExtraUsage = bool(*ov.ShowExtraUsage)
	}
}

func mergeFourTier(dst *FourTierBands, ov *rawFourTier) {
	if ov == nil {
		return
	}
	next := *dst
	if ov.Yellow != nil {
		next.Yellow = *ov.Yellow
	}
	if ov.Orange != nil {
		next.Orange = *ov.Orange
	}
	if ov.Red != nil {
		next.Red = *ov.Red
	}
	if next.Yellow >= 1 && next.Yellow < next.Orange && next.Orange < next.Red && next.Red <= 100 {
		*dst = next
	}
}

func mergeCacheBands(dst *CacheBands, ov *rawCacheBands) {
	if ov == nil {
		return
	}
	next := *dst
	if ov.Green != nil {
		next.Green = *ov.Green
	}
	if ov.Yellow != nil {
		next.Yellow = *ov.Yellow
	}
	if next.Yellow >= 0 && next.Yellow < next.Green && next.Green <= 100 {
		*dst = next
	}
}

func mergeBurn(dst *BurnThreshold, ov *rawBurn) {
	if ov == nil {
		return
	}
	next := *dst
	if ov.Yellow != nil {
		next.Yellow = *ov.Yellow
	}
	if ov.Red != nil {
		next.Red = *ov.Red
	}
	if next.Yellow >= 0 && next.Red >= next.Yellow {
		*dst = next
	}
}
