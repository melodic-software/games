package render

import "testing"

func TestSanitizeTextSkipsWholeEscapeSequences(t *testing.T) {
	for text, want := range map[string]string{
		"a\x1b":                "a",
		"a\x1b[1;31mb":         "ab",
		"a\x1b[1;31":           "a",
		"a\x1b]8;;url\x07b":    "ab",
		"a\x1b]8;;url\x1b\\b":  "ab",
		"a\x1b]8;;url\x1b[0mb": "a",
		"a\x1b]8;;url\x1b":     "a",
		"a\x1b(b":              "ab",
	} {
		if got := SanitizeText(text); got != want {
			t.Errorf("SanitizeText(%q) = %q, want %q", text, got, want)
		}
	}
}
