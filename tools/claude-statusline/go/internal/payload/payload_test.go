package payload

import (
	"strings"
	"testing"
)

func TestParseBytesFull21353Payload(t *testing.T) {
	raw := `{
		"cwd": "/fallback/dir",
		"session_id": "sess-123",
		"session_name": "Refactor statusline",
		"prompt_id": "550e8400-e29b-41d4-a716-446655440000",
		"version": "2.1.353",
		"model": {"id": "claude-opus-5-5", "display_name": "Opus"},
		"workspace": {
			"current_dir": "/repo/sub",
			"project_dir": "/repo",
			"added_dirs": ["/extra/one"],
			"git_worktree": "wt-fallback",
			"repo": {"host": "github.com", "owner": "octo-org", "name": "example"}
		},
		"output_style": {"name": "concise"},
		"cost": {
			"total_cost_usd": 1.25,
			"total_duration_ms": 120000,
			"total_api_duration_ms": 15000,
			"total_lines_added": 42,
			"total_lines_removed": 7
		},
		"context_window": {
			"total_input_tokens": 50000,
			"total_output_tokens": 2000,
			"context_window_size": 200000,
			"used_percentage": 25.4,
			"remaining_percentage": 74.6,
			"current_usage": {
				"input_tokens": 5000,
				"output_tokens": 2000,
				"cache_creation_input_tokens": 5000,
				"cache_read_input_tokens": 40000
			}
		},
		"prompt_cache": {
			"warm": false,
			"caching_observed": true,
			"ttl": "1h",
			"hit_ratio": 0.88,
			"last_miss_cause": {
				"causes": ["tools_changed"],
				"tools_added": 2,
				"tools_removed": 1
			},
			"recache_tokens_if_cold": 45000
		},
		"fast_mode": true,
		"effort": {"level": "xhigh"},
		"thinking": {"enabled": false},
		"rate_limits": {
			"five_hour": {"used_percentage": 23.5, "resets_at": 1738425600},
			"seven_day": {"used_percentage": 41.2, "resets_at": 1738857600},
			"spend_limit": {
				"used_percentage": 62.8,
				"resets_at": 1740787200,
				"used_usd": 314.12,
				"limit_usd": 500,
				"period": "monthly"
			}
		},
		"vim": {"mode": "NORMAL"},
		"agent": {"name": "reviewer"},
		"pr": {"number": 42, "url": "https://github.com/octo-org/example/pull/42", "review_state": "approved"},
		"worktree": {"name": "feat-sl"}
	}`

	snap := ParseBytes([]byte(raw))
	if snap.EmptyInput || snap.ParseFailed {
		t.Fatalf("unexpected degraded flags: empty=%v failed=%v", snap.EmptyInput, snap.ParseFailed)
	}
	if snap.EffectiveDir() != "/repo/sub" {
		t.Errorf("EffectiveDir() = %q, want /repo/sub", snap.EffectiveDir())
	}
	if snap.EffectiveWorktree() != "feat-sl" {
		t.Errorf("EffectiveWorktree() = %q, want feat-sl", snap.EffectiveWorktree())
	}
	if !snap.FastMode || snap.Effort == nil || snap.Effort.Level != "xhigh" {
		t.Errorf("unexpected fast_mode/effort: %v %+v", snap.FastMode, snap.Effort)
	}
	if snap.PromptCache == nil || snap.PromptCache.RecacheTokensIfCold == nil || *snap.PromptCache.RecacheTokensIfCold != 45000 {
		t.Fatalf("prompt_cache not parsed properly: %+v", snap.PromptCache)
	}
	if snap.RateLimits == nil || snap.RateLimits.SpendLimit == nil || snap.RateLimits.SpendLimit.Period != "monthly" {
		t.Fatalf("spend_limit not parsed properly: %+v", snap.RateLimits)
	}
}

func TestParseEdgeCases(t *testing.T) {
	if s := ParseReader(nil); !s.EmptyInput {
		t.Errorf("nil reader should set EmptyInput")
	}
	if s := ParseReader(strings.NewReader("   \n\t  ")); !s.EmptyInput {
		t.Errorf("whitespace reader should set EmptyInput")
	}
	if s := ParseReader(strings.NewReader("{bad json")); !s.ParseFailed {
		t.Errorf("malformed JSON should set ParseFailed")
	}
	snap := ParseBytes([]byte(`{
		"cwd": "/only-cwd",
		"model": {"id": "claude-sonnet-4"},
		"cost": {"total_cost_usd": -5, "total_duration_ms": -10},
		"context_window": {"used_percentage": 150, "current_usage": null},
		"prompt_cache": {"hit_ratio": -0.5}
	}`))
	if snap.Model.Display() != "claude-sonnet-4" {
		t.Errorf("Model.Display fallback = %q", snap.Model.Display())
	}
	if snap.EffectiveDir() != "/only-cwd" {
		t.Errorf("EffectiveDir fallback = %q", snap.EffectiveDir())
	}
	if snap.Cost.TotalCostUSD != 0 || snap.Cost.TotalDurationMS != 0 {
		t.Errorf("negative cost/duration not clamped: %+v", snap.Cost)
	}
	if snap.ContextWindow.UsedPercentage == nil || *snap.ContextWindow.UsedPercentage != 100 {
		t.Errorf("used_percentage not clamped to 100: %v", snap.ContextWindow.UsedPercentage)
	}
	if snap.PromptCache == nil || snap.PromptCache.HitRatio == nil || *snap.PromptCache.HitRatio != 0 {
		t.Errorf("hit_ratio not clamped to 0: %+v", snap.PromptCache)
	}
}

func TestParseResilientToSingleFieldTypeDrift(t *testing.T) {
	raw := `{
		"model": {"display_name": "Opus"},
		"workspace": {"current_dir": "/tmp/demo"},
		"effort": "unexpected-string-instead-of-object",
		"prompt_cache": {
			"warm": false,
			"caching_observed": true,
			"hit_ratio": 0.91,
			"last_miss_cause": "unexpected-string-instead-of-object"
		}
	}`
	snap := ParseBytes([]byte(raw))
	if snap.ParseFailed || snap.EmptyInput {
		t.Fatalf("unexpected degraded flags: %+v", snap)
	}
	if snap.Model.Display() != "Opus" || snap.EffectiveDir() != "/tmp/demo" {
		t.Fatalf("valid fields dropped after single field type mismatch: %+v", snap)
	}
	if snap.Effort != nil {
		t.Errorf("mismatched effort should remain nil, got %+v", snap.Effort)
	}
	if snap.PromptCache == nil || !snap.PromptCache.CachingObserved || snap.PromptCache.LastMissCause != nil {
		t.Fatalf("prompt_cache sibling fields lost on last_miss_cause mismatch: %+v", snap.PromptCache)
	}
	if nonObj := ParseBytes([]byte(`null`)); !nonObj.ParseFailed {
		t.Errorf("JSON null should set ParseFailed")
	}
	if arr := ParseBytes([]byte(`[1, 2, 3]`)); !arr.ParseFailed {
		t.Errorf("JSON array should set ParseFailed")
	}
}

func TestNormalizeClampsAllNumericFields(t *testing.T) {
	raw := `{
		"prompt_cache": {"recache_tokens_if_cold": -123},
		"context_window": {
			"total_output_tokens": -5,
			"current_usage": {
				"input_tokens": 1000,
				"output_tokens": -2,
				"cache_creation_input_tokens": -3,
				"cache_read_input_tokens": -50
			}
		},
		"rate_limits": {
			"five_hour": {"used_percentage": -10},
			"seven_day": {"used_percentage": 140},
			"spend_limit": {"used_percentage": 115.5, "used_usd": -4, "limit_usd": -10}
		}
	}`
	snap := ParseBytes([]byte(raw))
	if snap.PromptCache == nil || *snap.PromptCache.RecacheTokensIfCold != 0 {
		t.Errorf("negative recache_tokens_if_cold not clamped: %+v", snap.PromptCache)
	}
	cu := snap.ContextWindow.CurrentUsage
	if snap.ContextWindow.TotalOutputTokens != 0 || cu == nil || cu.OutputTokens != 0 || cu.CacheCreationInputTokens != 0 || cu.CacheReadInputTokens != 0 {
		t.Errorf("negative context_window/current_usage fields not clamped: %+v", snap.ContextWindow)
	}
	rl := snap.RateLimits
	if rl == nil || *rl.FiveHour.UsedPercentage != 0 || *rl.SevenDay.UsedPercentage != 100 {
		t.Errorf("five_hour/seven_day not clamped to [0,100]: %+v", rl)
	}
	sp := rl.SpendLimit
	if *sp.UsedPercentage != 115.5 || *sp.UsedUSD != 0 || *sp.LimitUSD != 0 {
		t.Errorf("spend_limit normalization wrong (must allow >100%%, clamp <0): %+v", sp)
	}
}
