package identity

import (
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
)

const maxFileBytes = 2 << 20

type Info struct {
	Plan       string
	Email      string
	ExtraUsage bool
}

func ConfigPath(getenv func(string) string, homeDir string) string {
	if dir := strings.TrimSpace(getenv("CLAUDE_CONFIG_DIR")); dir != "" {
		return filepath.Join(dir, ".claude.json")
	}
	if homeDir == "" {
		return ""
	}
	return filepath.Join(homeDir, ".claude.json")
}

func Load(path string, apiKeyPresent bool) Info {
	if apiKeyPresent || path == "" {
		return Info{}
	}
	st, err := os.Stat(path)
	if err != nil || st.IsDir() || st.Size() > maxFileBytes {
		return Info{}
	}
	raw, err := os.ReadFile(path)
	if err != nil {
		return Info{}
	}
	return Parse(raw)
}

func Parse(raw []byte) Info {
	var doc claudeJSONDoc
	if err := json.Unmarshal(raw, &doc); err != nil || doc.OAuthAccount == nil {
		return Info{}
	}
	acct := doc.OAuthAccount
	return Info{
		Plan:       derivePlan(acct),
		Email:      strings.TrimSpace(acct.EmailAddress),
		ExtraUsage: acct.HasExtraUsageEnabled,
	}
}

type claudeJSONDoc struct {
	OAuthAccount *oauthAccount `json:"oauthAccount"`
}

type oauthAccount struct {
	PlanDisplayName           string `json:"planDisplayName"`
	OrganizationType          string `json:"organizationType"`
	UserRateLimitTier         string `json:"userRateLimitTier"`
	OrganizationRateLimitTier string `json:"organizationRateLimitTier"`
	EmailAddress              string `json:"emailAddress"`
	HasExtraUsageEnabled      bool   `json:"hasExtraUsageEnabled"`
}

func derivePlan(acct *oauthAccount) string {
	if name := strings.TrimSpace(acct.PlanDisplayName); name != "" {
		return name
	}
	family := strings.TrimPrefix(strings.TrimSpace(acct.OrganizationType), "claude_")
	if family == "" {
		return ""
	}
	tier := strings.TrimSpace(acct.UserRateLimitTier)
	if tier == "" {
		tier = strings.TrimSpace(acct.OrganizationRateLimitTier)
	}
	return family + tierSuffix(tier)
}

func tierSuffix(tier string) string {
	idx := strings.LastIndex(tier, "_")
	if idx < 0 || idx+1 >= len(tier) {
		return ""
	}
	suffix := tier[idx+1:]
	if len(suffix) >= 2 && suffix[len(suffix)-1] == 'x' {
		for i := 0; i < len(suffix)-1; i++ {
			if suffix[i] < '0' || suffix[i] > '9' {
				return ""
			}
		}
		return "-" + suffix
	}
	return ""
}
