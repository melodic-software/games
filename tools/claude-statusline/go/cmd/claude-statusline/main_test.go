package main

import (
	"bytes"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestRunGracefulExitZeroOnEmptyAndMalformed(t *testing.T) {
	home := t.TempDir()
	env := func(string) string { return "" }
	now := time.Unix(1738422000, 0)

	var out bytes.Buffer
	rt := runtimeEnv{stdin: strings.NewReader(""), stdout: &out, getenv: env, homeDir: home, cacheDir: home, now: now}
	if code := run(nil, rt); code != 0 || out.Len() != 0 {
		t.Fatalf("empty stdin: code=%d out=%q", code, out.String())
	}
	rt.stdin = strings.NewReader("{corrupt")
	if code := run(nil, rt); code != 0 || out.Len() != 0 {
		t.Fatalf("malformed stdin: code=%d out=%q", code, out.String())
	}
}

func TestRunHostilePayloadAndNarrowColumnsNoColor(t *testing.T) {
	tmp := t.TempDir()
	cfgPath := filepath.Join(tmp, "config.json")
	if err := os.WriteFile(cfgPath, []byte(`{
		"lines": [
			{"segments": ["model", "location", "effort", "fast", "version"]},
			{"segments": ["session"]}
		]
	}`), 0o600); err != nil {
		t.Fatal(err)
	}

	input := `{
		"model": {"display_name": "Opus\u001b[31mINJECT\u001b[0m"},
		"workspace": {"current_dir": "/tmp/a-very-long-directory-name-for-narrow-terminal-truncation-test"},
		"effort": {"level": "high"},
		"fast_mode": true,
		"version": "2.1.353",
		"session_name": "hello\\n%b\u001b]8;;https://evil.test\u0007bad\u001b]8;;\u0007"
	}`

	envMap := map[string]string{
		"NO_COLOR": "1",
		"COLUMNS":  "44",
	}
	var out bytes.Buffer
	code := run([]string{"-config", cfgPath}, runtimeEnv{
		stdin:    strings.NewReader(input),
		stdout:   &out,
		getenv:   func(k string) string { return envMap[k] },
		homeDir:  tmp,
		cacheDir: tmp,
		now:      time.Unix(1738422000, 0),
	})
	if code != 0 {
		t.Fatalf("exit code = %d, want 0", code)
	}
	lines := strings.Split(strings.TrimSpace(out.String()), "\n")
	if len(lines) != 2 {
		t.Fatalf("expected 2 lines, got %d: %q", len(lines), out.String())
	}
	for _, line := range lines {
		if strings.Contains(line, "\x1b") {
			t.Errorf("NO_COLOR output leaked ANSI escape: %q", line)
		}
		if len([]rune(line)) > 40 {
			t.Errorf("line exceeded COLUMNS-4 (40): len=%d line=%q", len([]rune(line)), line)
		}
	}
}

func TestRunPreservesRateLimitsOnIdleAccountSwitch(t *testing.T) {
	tmp := t.TempDir()
	claudeDir := filepath.Join(tmp, "claude-cfg")
	stateDir := filepath.Join(tmp, "state")
	if err := os.MkdirAll(claudeDir, 0o700); err != nil {
		t.Fatal(err)
	}
	accountPath := filepath.Join(claudeDir, ".claude.json")
	if err := os.WriteFile(accountPath, []byte(`{"oauthAccount":{"emailAddress":"worker@example.test"}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	input := `{
		"session_id": "session-1",
		"model": {"display_name": "Opus"},
		"rate_limits": {
			"five_hour": {"used_percentage": 55, "resets_at": 1798444800},
			"seven_day": {"used_percentage": 72, "resets_at": 1798848000}
		}
	}`
	var out bytes.Buffer
	rt := runtimeEnv{
		stdin:  strings.NewReader(input),
		stdout: &out,
		getenv: func(k string) string {
			return map[string]string{
				"CLAUDE_CONFIG_DIR":           claudeDir,
				"CLAUDE_STATUSLINE_STATE_DIR": stateDir,
			}[k]
		},
		homeDir:  tmp,
		cacheDir: tmp,
		now:      time.Unix(1798422000, 0).UTC(),
	}
	if code := run(nil, rt); code != 0 {
		t.Fatalf("exit code = %d, want 0", code)
	}
	found, err := filepath.Glob(filepath.Join(stateDir, "instances", "*", "rate-limits.json"))
	if err != nil || len(found) != 1 {
		t.Fatalf("found %v (%v), want one usage document", found, err)
	}
	usagePath := found[0]
	raw, err := os.ReadFile(usagePath)
	if err != nil {
		t.Fatal(err)
	}
	body := string(raw)
	if !strings.Contains(body, `"worker@example.test"`) || !strings.Contains(body, `"used_percentage":55`) || !strings.Contains(body, `"used_percentage":72`) {
		t.Fatalf("unexpected usage document: %s", body)
	}
	if !strings.Contains(body, `"captured_at":"`+rt.now.Format(time.RFC3339)+`"`) {
		t.Fatalf("missing capture time: %s", body)
	}

	if err := os.WriteFile(accountPath, []byte(`{"oauthAccount":{"emailAddress":"next@example.test"}}`), 0o600); err != nil {
		t.Fatal(err)
	}
	rt.stdin = strings.NewReader(input)
	rt.now = rt.now.Add(time.Minute)
	if code := run(nil, rt); code != 0 {
		t.Fatalf("refresh exit code = %d, want 0", code)
	}
	refreshed, err := os.ReadFile(usagePath)
	if err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(refreshed, raw) {
		t.Fatalf("idle refresh changed the capture: %s", refreshed)
	}
}

func TestRunKeepsRelativeConfigDirectoriesApart(t *testing.T) {
	stateDir := t.TempDir()
	env := map[string]string{"CLAUDE_CONFIG_DIR": "profile", "CLAUDE_STATUSLINE_STATE_DIR": stateDir}
	for range 2 {
		t.Chdir(t.TempDir())
		run(nil, runtimeEnv{
			stdin:    strings.NewReader(`{"session_id":"s","rate_limits":{"five_hour":{"used_percentage":5}}}`),
			stdout:   &bytes.Buffer{},
			getenv:   func(k string) string { return env[k] },
			homeDir:  stateDir,
			cacheDir: stateDir,
			now:      time.Unix(1798422000, 0).UTC(),
		})
	}
	found, err := filepath.Glob(filepath.Join(stateDir, "instances", "*", "rate-limits.json"))
	if err != nil {
		t.Fatal(err)
	}
	if len(found) != 2 {
		t.Fatalf("found %v, want one usage document for each directory", found)
	}
}

func writeAll(t *testing.T, dir string, files map[string]string) {
	t.Helper()
	for name, content := range files {
		if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o600); err != nil {
			t.Fatal(err)
		}
	}
}

const withLimits = `{"session_id":"s","rate_limits":{"five_hour":{"used_percentage":5}}}`

func usageDocuments(t *testing.T, dir, settings, payload string) string {
	t.Helper()
	writeAll(t, dir, map[string]string{
		"settings.json": settings,
		".claude.json":  `{"oauthAccount":{"emailAddress":"user@example.test"}}`,
	})
	env := map[string]string{"CLAUDE_CONFIG_DIR": dir, "CLAUDE_STATUSLINE_STATE_DIR": filepath.Join(dir, "state")}
	run([]string{"--config", filepath.Join(dir, "settings.json")}, runtimeEnv{
		stdin:    strings.NewReader(payload),
		stdout:   &bytes.Buffer{},
		getenv:   func(k string) string { return env[k] },
		homeDir:  dir,
		cacheDir: dir,
		now:      time.Unix(1798422000, 0).UTC(),
	})
	found, err := filepath.Glob(filepath.Join(dir, "state", "instances", "*", "rate-limits.json"))
	if err != nil {
		t.Fatal(err)
	}
	var documents strings.Builder
	for _, path := range found {
		raw, err := os.ReadFile(path)
		if err != nil {
			t.Fatal(err)
		}
		documents.Write(raw)
	}
	return documents.String()
}

func TestRunKeepsTheAccountOutWhenIdentityIsOff(t *testing.T) {
	for settings, want := range map[string]bool{
		`{"identity": {"enabled": false}}`:                    false,
		`{"identity": {"enabled": false, "showEmail": "no"}}`: false,
		`{"identity": {"enabled": "no"}}`:                     false,
		`{"identity": "off"}`:                                 false,
		`{"identity": {"enabled": false},}`:                   false,
		`{"identity": {}, "padding": "2"}`:                    true,
		`{"identity": {"showEmail": false}}`:                  true,
	} {
		t.Run(settings, func(t *testing.T) {
			document := usageDocuments(t, t.TempDir(), settings, withLimits)
			if !strings.Contains(document, "used_percentage") {
				t.Fatalf("no figures: %s", document)
			}
			if got := strings.Contains(document, "user@example.test"); got != want {
				t.Fatalf("account in the document: %t, want %t: %s", got, want, document)
			}
		})
	}
}

func TestTurningIdentityOffRemovesTheStoredAccount(t *testing.T) {
	for payload, figures := range map[string]bool{withLimits: true, `{"session_id":"s"}`: false} {
		t.Run(payload, func(t *testing.T) {
			dir := t.TempDir()
			if on := usageDocuments(t, dir, "{}", withLimits); !strings.Contains(on, "user@example.test") {
				t.Fatalf("no account while identity is on: %s", on)
			}
			off := usageDocuments(t, dir, `{"identity": {"enabled": false}}`, payload)
			if strings.Contains(off, "user@example.test") {
				t.Fatalf("the account stayed: %s", off)
			}
			if got := strings.Contains(off, "used_percentage"); got != figures {
				t.Fatalf("figures present: %t, want %t", got, figures)
			}
		})
	}
}
