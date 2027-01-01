package identity

import (
	"os"
	"path/filepath"
	"testing"
)

func TestParsePlanDisplayNameAndDerivedTier(t *testing.T) {
	info := Parse([]byte(`{
		"oauthAccount": {
			"planDisplayName": "Max 20x",
			"emailAddress": "alice@example.com",
			"hasExtraUsageEnabled": true
		}
	}`))
	if info.Plan != "Max 20x" || info.Email != "alice@example.com" || !info.ExtraUsage {
		t.Fatalf("unexpected info: %+v", info)
	}

	derived := Parse([]byte(`{
		"oauthAccount": {
			"organizationType": "claude_max",
			"userRateLimitTier": "default_claude_max_5x",
			"emailAddress": "bob@example.com"
		}
	}`))
	if derived.Plan != "max-5x" || derived.Email != "bob@example.com" || derived.ExtraUsage {
		t.Fatalf("unexpected derived info: %+v", derived)
	}
}

func TestLoadBoundariesAndAPIKeySuppression(t *testing.T) {
	tmp := t.TempDir()
	path := filepath.Join(tmp, ".claude.json")
	if err := os.WriteFile(path, []byte(`{"oauthAccount":{"planDisplayName":"Pro","emailAddress":"user@example.test"}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	if got := Load(path, true); got != (Info{}) {
		t.Errorf("Load with API key should return empty Info, got %+v", got)
	}
	if got := Load(path, false); got.Plan != "Pro" || got.Email != "user@example.test" {
		t.Errorf("Load without API key = %+v", got)
	}
	if got := Load(filepath.Join(tmp, "missing.json"), false); got != (Info{}) {
		t.Errorf("missing file should return empty Info, got %+v", got)
	}

	gotPath := ConfigPath(func(k string) string {
		if k == "CLAUDE_CONFIG_DIR" {
			return "/alt/claude"
		}
		return ""
	}, "/srv/fixture")
	if gotPath != filepath.Join("/alt/claude", ".claude.json") {
		t.Errorf("ConfigPath = %q", gotPath)
	}
}
