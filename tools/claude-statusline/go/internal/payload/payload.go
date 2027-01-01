package payload

import (
	"bytes"
	"encoding/json"
	"io"
	"math"
)

const MaxBytes = 1 << 20

type Snapshot struct {
	CWD            string        `json:"cwd"`
	SessionID      string        `json:"session_id"`
	SessionName    string        `json:"session_name"`
	PromptID       string        `json:"prompt_id"`
	TranscriptPath string        `json:"transcript_path"`
	Version        string        `json:"version"`
	Model          Model         `json:"model"`
	Workspace      Workspace     `json:"workspace"`
	OutputStyle    OutputStyle   `json:"output_style"`
	Cost           Cost          `json:"cost"`
	ContextWindow  ContextWindow `json:"context_window"`
	Exceeds200K    bool          `json:"exceeds_200k_tokens"`
	PromptCache    *PromptCache  `json:"prompt_cache"`
	FastMode       bool          `json:"fast_mode"`
	Effort         *Effort       `json:"effort"`
	Thinking       *Thinking     `json:"thinking"`
	RateLimits     *RateLimits   `json:"rate_limits"`
	Vim            *Vim          `json:"vim"`
	Agent          *Agent        `json:"agent"`
	PR             *PullRequest  `json:"pr"`
	Worktree       *Worktree     `json:"worktree"`
	ParseFailed    bool          `json:"-"`
	EmptyInput     bool          `json:"-"`
}

type Model struct {
	ID          string `json:"id"`
	DisplayName string `json:"display_name"`
}

func (m Model) Display() string {
	if m.DisplayName != "" {
		return m.DisplayName
	}
	return m.ID
}

type Workspace struct {
	CurrentDir  string   `json:"current_dir"`
	ProjectDir  string   `json:"project_dir"`
	AddedDirs   []string `json:"added_dirs"`
	GitWorktree string   `json:"git_worktree"`
	Repo        *Repo    `json:"repo"`
}

type Repo struct {
	Host  string `json:"host"`
	Owner string `json:"owner"`
	Name  string `json:"name"`
}

type OutputStyle struct {
	Name string `json:"name"`
}

type Cost struct {
	TotalCostUSD       float64 `json:"total_cost_usd"`
	TotalDurationMS    int64   `json:"total_duration_ms"`
	TotalAPIDurationMS int64   `json:"total_api_duration_ms"`
	TotalLinesAdded    int64   `json:"total_lines_added"`
	TotalLinesRemoved  int64   `json:"total_lines_removed"`
}

type ContextWindow struct {
	TotalInputTokens    int64         `json:"total_input_tokens"`
	TotalOutputTokens   int64         `json:"total_output_tokens"`
	ContextWindowSize   int64         `json:"context_window_size"`
	UsedPercentage      *float64      `json:"used_percentage"`
	RemainingPercentage *float64      `json:"remaining_percentage"`
	CurrentUsage        *CurrentUsage `json:"current_usage"`
}

type CurrentUsage struct {
	InputTokens              int64 `json:"input_tokens"`
	OutputTokens             int64 `json:"output_tokens"`
	CacheCreationInputTokens int64 `json:"cache_creation_input_tokens"`
	CacheReadInputTokens     int64 `json:"cache_read_input_tokens"`
}

type PromptCache struct {
	Warm                bool           `json:"warm"`
	CachingObserved     bool           `json:"caching_observed"`
	TTL                 string         `json:"ttl"`
	ExpiresAt           *int64         `json:"expires_at"`
	Requests            int64          `json:"requests"`
	Misses              int64          `json:"misses"`
	ExpectedRebuilds    int64          `json:"expected_rebuilds"`
	HitRatio            *float64       `json:"hit_ratio"`
	CacheWriteTokens    int64          `json:"cache_write_tokens"`
	MissRecacheTokens   int64          `json:"miss_recache_tokens"`
	LastMissAt          *int64         `json:"last_miss_at"`
	LastMissCause       *MissCause     `json:"last_miss_cause"`
	MissCauses          map[string]int `json:"miss_causes"`
	RecacheTokensIfCold *int64         `json:"recache_tokens_if_cold"`
}

type MissCause struct {
	Causes          []string `json:"causes"`
	ToolsAdded      int      `json:"tools_added"`
	ToolsRemoved    int      `json:"tools_removed"`
	SystemCharDelta int      `json:"system_char_delta"`
}

type Effort struct {
	Level string `json:"level"`
}

type Thinking struct {
	Enabled *bool `json:"enabled"`
}

type RateLimits struct {
	FiveHour   *RateWindow `json:"five_hour"`
	SevenDay   *RateWindow `json:"seven_day"`
	SpendLimit *SpendLimit `json:"spend_limit"`
}

type RateWindow struct {
	UsedPercentage *float64 `json:"used_percentage"`
	ResetsAt       *int64   `json:"resets_at"`
}

type SpendLimit struct {
	UsedPercentage *float64 `json:"used_percentage"`
	ResetsAt       *int64   `json:"resets_at"`
	UsedUSD        *float64 `json:"used_usd"`
	LimitUSD       *float64 `json:"limit_usd"`
	Period         string   `json:"period"`
}

type Vim struct {
	Mode string `json:"mode"`
}

type Agent struct {
	Name string `json:"name"`
}

type PullRequest struct {
	Number      int    `json:"number"`
	URL         string `json:"url"`
	ReviewState string `json:"review_state"`
	Kind        string `json:"kind"`
}

type Worktree struct {
	Name           string `json:"name"`
	Path           string `json:"path"`
	Branch         string `json:"branch"`
	OriginalCWD    string `json:"original_cwd"`
	OriginalBranch string `json:"original_branch"`
}

func (s Snapshot) EffectiveDir() string {
	if s.Workspace.CurrentDir != "" {
		return s.Workspace.CurrentDir
	}
	return s.CWD
}

func (s Snapshot) EffectiveWorktree() string {
	if s.Worktree != nil && s.Worktree.Name != "" {
		return s.Worktree.Name
	}
	return s.Workspace.GitWorktree
}

func ParseReader(r io.Reader) Snapshot {
	if r == nil {
		return Snapshot{EmptyInput: true}
	}
	raw, err := io.ReadAll(io.LimitReader(r, MaxBytes))
	if err != nil {
		return Snapshot{ParseFailed: true}
	}
	return ParseBytes(raw)
}

func ParseBytes(raw []byte) Snapshot {
	trimmed := bytes.TrimSpace(raw)
	if len(trimmed) == 0 {
		return Snapshot{EmptyInput: true}
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(trimmed, &fields); err != nil || fields == nil {
		return Snapshot{ParseFailed: true}
	}
	var snap Snapshot
	decodeCoreFields(fields, &snap)
	decodeOptionalFields(fields, &snap)
	normalize(&snap)
	return snap
}

func decodeField[T any](fields map[string]json.RawMessage, key string, dst *T) {
	raw, ok := fields[key]
	if !ok || len(raw) == 0 || bytes.Equal(bytes.TrimSpace(raw), []byte("null")) {
		return
	}
	var val T
	if err := json.Unmarshal(raw, &val); err == nil {
		*dst = val
	}
}

func decodeCoreFields(fields map[string]json.RawMessage, snap *Snapshot) {
	decodeField(fields, "cwd", &snap.CWD)
	decodeField(fields, "session_id", &snap.SessionID)
	decodeField(fields, "session_name", &snap.SessionName)
	decodeField(fields, "prompt_id", &snap.PromptID)
	decodeField(fields, "transcript_path", &snap.TranscriptPath)
	decodeField(fields, "version", &snap.Version)
	decodeField(fields, "model", &snap.Model)
	decodeField(fields, "workspace", &snap.Workspace)
	decodeField(fields, "output_style", &snap.OutputStyle)
	decodeField(fields, "cost", &snap.Cost)
	decodeField(fields, "context_window", &snap.ContextWindow)
	decodeField(fields, "exceeds_200k_tokens", &snap.Exceeds200K)
}

func decodeOptionalFields(fields map[string]json.RawMessage, snap *Snapshot) {
	decodeField(fields, "fast_mode", &snap.FastMode)
	decodeField(fields, "effort", &snap.Effort)
	decodeField(fields, "thinking", &snap.Thinking)
	decodeField(fields, "rate_limits", &snap.RateLimits)
	decodeField(fields, "vim", &snap.Vim)
	decodeField(fields, "agent", &snap.Agent)
	decodeField(fields, "pr", &snap.PR)
	decodeField(fields, "worktree", &snap.Worktree)
	if raw, ok := fields["prompt_cache"]; ok {
		snap.PromptCache = decodePromptCache(raw)
	}
}

func decodePromptCache(raw json.RawMessage) *PromptCache {
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(raw, &fields); err != nil || fields == nil {
		return nil
	}
	pc := &PromptCache{}
	decodeField(fields, "warm", &pc.Warm)
	decodeField(fields, "caching_observed", &pc.CachingObserved)
	decodeField(fields, "ttl", &pc.TTL)
	decodeField(fields, "expires_at", &pc.ExpiresAt)
	decodeField(fields, "requests", &pc.Requests)
	decodeField(fields, "misses", &pc.Misses)
	decodeField(fields, "expected_rebuilds", &pc.ExpectedRebuilds)
	decodeField(fields, "hit_ratio", &pc.HitRatio)
	decodeField(fields, "cache_write_tokens", &pc.CacheWriteTokens)
	decodeField(fields, "miss_recache_tokens", &pc.MissRecacheTokens)
	decodeField(fields, "last_miss_at", &pc.LastMissAt)
	decodeField(fields, "last_miss_cause", &pc.LastMissCause)
	decodeField(fields, "miss_causes", &pc.MissCauses)
	decodeField(fields, "recache_tokens_if_cold", &pc.RecacheTokensIfCold)
	return pc
}

func normalize(s *Snapshot) {
	normalizeCost(&s.Cost)
	normalizeContext(&s.ContextWindow)
	normalizeCache(s.PromptCache)
	normalizeRateLimits(s.RateLimits)
}

func normalizeCost(c *Cost) {
	if math.IsNaN(c.TotalCostUSD) || math.IsInf(c.TotalCostUSD, 0) || c.TotalCostUSD < 0 {
		c.TotalCostUSD = 0
	}
	clampNonNegInt64(&c.TotalDurationMS)
	clampNonNegInt64(&c.TotalAPIDurationMS)
	clampNonNegInt64(&c.TotalLinesAdded)
	clampNonNegInt64(&c.TotalLinesRemoved)
}

func normalizeContext(cw *ContextWindow) {
	clampNonNegInt64(&cw.TotalInputTokens)
	clampNonNegInt64(&cw.TotalOutputTokens)
	clampNonNegInt64(&cw.ContextWindowSize)
	clampFloatPtr(cw.UsedPercentage, 0, 100)
	clampFloatPtr(cw.RemainingPercentage, 0, 100)
	if cw.CurrentUsage != nil {
		clampNonNegInt64(&cw.CurrentUsage.InputTokens)
		clampNonNegInt64(&cw.CurrentUsage.OutputTokens)
		clampNonNegInt64(&cw.CurrentUsage.CacheCreationInputTokens)
		clampNonNegInt64(&cw.CurrentUsage.CacheReadInputTokens)
	}
}

func normalizeCache(pc *PromptCache) {
	if pc == nil {
		return
	}
	clampFloatPtr(pc.HitRatio, 0, 1)
	if pc.RecacheTokensIfCold != nil && *pc.RecacheTokensIfCold < 0 {
		*pc.RecacheTokensIfCold = 0
	}
}

func normalizeRateLimits(rl *RateLimits) {
	if rl == nil {
		return
	}
	if rl.FiveHour != nil {
		clampFloatPtr(rl.FiveHour.UsedPercentage, 0, 100)
	}
	if rl.SevenDay != nil {
		clampFloatPtr(rl.SevenDay.UsedPercentage, 0, 100)
	}
	if rl.SpendLimit != nil {
		clampMinFloatPtr(rl.SpendLimit.UsedPercentage, 0)
		clampMinFloatPtr(rl.SpendLimit.UsedUSD, 0)
		clampMinFloatPtr(rl.SpendLimit.LimitUSD, 0)
	}
}

func clampNonNegInt64(v *int64) {
	if *v < 0 {
		*v = 0
	}
}

func clampMinFloatPtr(v *float64, lo float64) {
	if v == nil {
		return
	}
	if math.IsNaN(*v) || math.IsInf(*v, 0) || *v < lo {
		*v = lo
	}
}

func clampFloatPtr(v *float64, lo, hi float64) {
	if v == nil {
		return
	}
	if math.IsNaN(*v) || math.IsInf(*v, 0) {
		*v = lo
		return
	}
	if *v < lo {
		*v = lo
	} else if *v > hi {
		*v = hi
	}
}
