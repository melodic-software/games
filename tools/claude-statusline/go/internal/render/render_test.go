package render

import (
	"strings"
	"testing"

	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/config"
)

func TestSanitizeTextStripsEscapesAndControls(t *testing.T) {
	hostile := "repo\x1b[31mRED\x1b[0m\x1b]8;;https://evil.example\x07click\x1b]8;;\x07\r\n\t\\n%b\x00ok"
	got := SanitizeText(hostile)
	if strings.Contains(got, "\x1b") || strings.Contains(got, "\x00") || strings.Contains(got, "\r") || strings.Contains(got, "\n") {
		t.Fatalf("SanitizeText left escape/control chars: %q", got)
	}
	if !strings.Contains(got, `\\n`[1:]) || !strings.Contains(got, "%b") {
		t.Fatalf("SanitizeText should preserve literal backslashes and percent signs: %q", got)
	}
	if !strings.Contains(got, "repoREDclick") {
		t.Fatalf("SanitizeText corrupted visible text: %q", got)
	}
}

func TestHyperlinkValidationAndNoColor(t *testing.T) {
	p := NewPalette(config.ColorAuto, true, "", "xterm-256color")
	link := p.Hyperlink("https://github.com/org/repo/pull/1", "PR #1")
	if !strings.HasPrefix(link, "\x1b]8;;https://github.com/org/repo/pull/1\x1b\\PR #1\x1b]8;;\x1b\\") {
		t.Fatalf("unexpected OSC-8 link: %q", link)
	}
	if bad := p.Hyperlink("javascript:alert(1)", "PR #1"); bad != "PR #1" {
		t.Errorf("unsafe scheme should not be linked: %q", bad)
	}
	if bad := p.Hyperlink("https://example.com/\x1b[31m", "PR #1"); bad != "PR #1" {
		t.Errorf("control char in URL should not be linked: %q", bad)
	}
	if bad := p.Hyperlink("https://", "PR #1"); bad != "PR #1" {
		t.Errorf("hostless URL should not be linked: %q", bad)
	}

	noColor := NewPalette(config.ColorAuto, true, "1", "xterm-256color")
	if noColor.Enabled {
		t.Error("NO_COLOR=1 must disable color")
	}
	if got := noColor.Wrap(noColor.Red, "alert"); got != "alert" {
		t.Errorf("NO_COLOR wrap emitted escapes: %q", got)
	}
}

func TestVisualWidthAndTruncateClosesEscapes(t *testing.T) {
	p := NewPalette(config.ColorAuto, true, "", "xterm-256color")
	styled := p.Wrap(p.Cyan, "[Opus]") + " " + p.Hyperlink("https://github.com/a/b/pull/9", p.Wrap(p.Green, "PR #9 approved"))
	if w := VisualWidth(styled); w != len("[Opus] PR #9 approved") {
		t.Fatalf("VisualWidth = %d, want %d", w, len("[Opus] PR #9 approved"))
	}

	trunc := Truncate(styled, 12, p)
	if w := VisualWidth(trunc); w > 12 {
		t.Fatalf("truncated VisualWidth = %d, want <= 12 (raw=%q)", w, trunc)
	}
	if !strings.HasSuffix(trunc, "\x1b]8;;\x1b\\"+p.Reset+"…") {
		t.Errorf("truncated string did not close OSC-8 and ANSI SGR before ellipsis: %q", trunc)
	}

	if got := MaxLineWidth(80, 0); got != 76 {
		t.Errorf("MaxLineWidth(80, 0) = %d, want 76", got)
	}
	if got := MaxLineWidth(80, 2); got != 72 {
		t.Errorf("MaxLineWidth(80, 2) = %d, want 72", got)
	}

	atBoundary := "branch: " + p.Hyperlink("https://github.com/a/b/pull/9", p.Wrap(p.Dim, "PR #9"))
	cut := Truncate(atBoundary, 9, p)
	if cut != "branch: …" {
		t.Errorf("boundary truncation leaked zero-width escapes: got %q, want %q", cut, "branch: …")
	}

	unstyledClose := Truncate("\x1b[32mabcdefghij\x1b[0m", 5, Palette{})
	if unstyledClose != "\x1b[32mabcd\x1b[0m…" {
		t.Errorf("truncate with disabled palette missed SGR reset: %q", unstyledClose)
	}
}

func TestFormatHelpers(t *testing.T) {
	if got := FormatTokens(1_500_000); got != "1.5M" {
		t.Errorf("FormatTokens(1.5M) = %q", got)
	}
	if got := FormatTokens(15_500); got != "15K" {
		t.Errorf("FormatTokens(15.5K) = %q", got)
	}
	if got := FormatTokens(1_500); got != "1.5K" {
		t.Errorf("FormatTokens(1.5K) = %q", got)
	}
	if got := FormatWindow(1_000_000); got != "1M" {
		t.Errorf("FormatWindow(1M) = %q", got)
	}
	if got := FormatDuration(3665); got != "1h 1m" {
		t.Errorf("FormatDuration(3665) = %q", got)
	}
}

func TestColorModes(t *testing.T) {
	for _, tc := range []struct {
		mode          config.ColorMode
		noColor, term string
		want          bool
	}{
		{config.ColorAuto, "", "xterm", true},
		{config.ColorAuto, "", "dumb", false},
		{config.ColorAlways, "", "dumb", true},
		{config.ColorAlways, "1", "xterm", false},
		{config.ColorNever, "", "xterm", false},
	} {
		if got := NewPalette(tc.mode, false, tc.noColor, tc.term).Enabled; got != tc.want {
			t.Errorf("%+v: got %t", tc, got)
		}
	}
}
