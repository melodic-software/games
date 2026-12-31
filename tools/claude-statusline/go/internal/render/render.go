package render

import (
	"fmt"
	"strings"
	"unicode"
	"unicode/utf8"

	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/config"
)

const (
	GlyphFilled    = "█"
	GlyphAvailable = "░"
	ClaudeMargin   = 4
	TermWide       = 120
	TermNarrow     = 80
)

type Palette struct {
	Enabled    bool
	Hyperlinks bool
	Cyan       string
	Green      string
	Yellow     string
	Orange     string
	Red        string
	Dim        string
	Bold       string
	Underline  string
	Reset      string
}

func NewPalette(mode config.ColorMode, hyperlinks bool, noColor, term string) Palette {
	wanted := mode == config.ColorAlways || (mode == config.ColorAuto && term != "dumb")
	colorOn := wanted && noColor == ""
	linksOn := hyperlinks && term != "dumb"
	if !colorOn {
		return Palette{Enabled: false, Hyperlinks: linksOn}
	}
	return Palette{
		Enabled:    true,
		Hyperlinks: linksOn,
		Cyan:       "\x1b[36m",
		Green:      "\x1b[32m",
		Yellow:     "\x1b[33m",
		Orange:     "\x1b[38;5;208m",
		Red:        "\x1b[31m",
		Dim:        "\x1b[90m",
		Bold:       "\x1b[1m",
		Underline:  "\x1b[4m",
		Reset:      "\x1b[0m",
	}
}

func (p Palette) Wrap(code, text string) string {
	if !p.Enabled || code == "" || text == "" {
		return text
	}
	return code + text + p.Reset
}

func (p Palette) Hyperlink(rawURL, label string) string {
	if !p.Hyperlinks || label == "" || !isSafeHTTPURL(rawURL) {
		return label
	}
	return "\x1b]8;;" + rawURL + "\x1b\\" + label + "\x1b]8;;\x1b\\"
}

func (p Palette) SepDot() string {
	return " " + p.Wrap(p.Dim, "·") + " "
}

func (p Palette) SepBar() string {
	return " " + p.Wrap(p.Dim, "│") + " "
}

func (p Palette) FourTierColor(pct int, bands config.FourTierBands) string {
	switch {
	case pct >= bands.Red:
		return p.Red
	case pct >= bands.Orange:
		return p.Orange
	case pct >= bands.Yellow:
		return p.Yellow
	default:
		return p.Green
	}
}

func (p Palette) CacheColor(pct int, bands config.CacheBands) string {
	switch {
	case pct >= bands.Green:
		return p.Green
	case pct >= bands.Yellow:
		return p.Yellow
	default:
		return p.Red
	}
}

func (p Palette) ProgressBar(pct int, color string, width int) string {
	if width < 1 {
		width = 1
	}
	if pct < 0 {
		pct = 0
	}
	if pct > 100 {
		pct = 100
	}
	filled := pct * width / 100
	if filled > width {
		filled = width
	}
	empty := width - filled
	var b strings.Builder
	if filled > 0 {
		b.WriteString(p.Wrap(color, strings.Repeat(GlyphFilled, filled)))
	}
	if empty > 0 {
		b.WriteString(p.Wrap(p.Dim, strings.Repeat(GlyphAvailable, empty)))
	}
	return b.String()
}

func BarWidthForColumns(cols int, bw config.BarWidth) int {
	if cols <= 0 {
		return bw.Default
	}
	if cols >= TermWide {
		return bw.Wide
	}
	if cols >= TermNarrow {
		return bw.Default
	}
	return bw.Narrow
}

func MaxLineWidth(cols, padding int) int {
	if cols <= 0 {
		return 0
	}
	if padding < 0 {
		padding = 0
	}
	w := cols - ClaudeMargin - (2 * padding)
	if w < 1 {
		return 1
	}
	return w
}

func SanitizeText(s string) string {
	if s == "" {
		return ""
	}
	var b strings.Builder
	b.Grow(len(s))
	i := 0
	for i < len(s) {
		if s[i] == 0x1b {
			i = skipEscape(s, i)
			continue
		}
		r, size := utf8.DecodeRuneInString(s[i:])
		i += size
		if r == '\t' || r == '\n' || r == '\r' {
			b.WriteByte(' ')
			continue
		}
		if r < 0x20 || r == 0x7f || (r >= 0x80 && r <= 0x9f) || unicode.Is(unicode.Cf, r) {
			continue
		}
		b.WriteRune(r)
	}
	return strings.TrimSpace(b.String())
}

func VisualWidth(s string) int {
	w := 0
	i := 0
	for i < len(s) {
		if s[i] == 0x1b {
			i = skipEscape(s, i)
			continue
		}
		r, size := utf8.DecodeRuneInString(s[i:])
		i += size
		w += runeWidth(r)
	}
	return w
}

func Truncate(s string, maxWidth int, _ Palette) string {
	if maxWidth <= 0 || VisualWidth(s) <= maxWidth {
		return s
	}
	if maxWidth == 1 {
		return "…"
	}
	limit := maxWidth - 1
	var out strings.Builder
	out.Grow(len(s))
	var pending []string
	w := 0
	inSGR := false
	inOSC := false
	for i := 0; i < len(s); {
		if s[i] == 0x1b {
			next := skipEscape(s, i)
			pending = append(pending, s[i:next])
			i = next
			continue
		}
		r, size := utf8.DecodeRuneInString(s[i:])
		rw := runeWidth(r)
		if w+rw > limit {
			break
		}
		for _, seq := range pending {
			out.WriteString(seq)
			inSGR, inOSC = trackEscapeState(seq, inSGR, inOSC)
		}
		pending = pending[:0]
		out.WriteRune(r)
		w += rw
		i += size
	}
	if inOSC {
		out.WriteString("\x1b]8;;\x1b\\")
	}
	if inSGR {
		out.WriteString("\x1b[0m")
	}
	out.WriteRune('…')
	return out.String()
}

func FormatTokens(tokens int64) string {
	switch {
	case tokens >= 1_000_000:
		return fmt.Sprintf("%.1fM", float64(tokens)/1_000_000)
	case tokens >= 10_000:
		return fmt.Sprintf("%dK", tokens/1000)
	case tokens >= 1_000:
		return fmt.Sprintf("%.1fK", float64(tokens)/1000)
	default:
		return fmt.Sprintf("%d", tokens)
	}
}

func FormatWindow(size int64) string {
	if size >= 1_000_000 && size%1_000_000 == 0 {
		return fmt.Sprintf("%dM", size/1_000_000)
	}
	return fmt.Sprintf("%dK", size/1000)
}

func FormatDuration(totalSec int64) string {
	if totalSec < 0 {
		totalSec = 0
	}
	if totalSec >= 3600 {
		h := totalSec / 3600
		m := (totalSec % 3600) / 60
		if m > 0 {
			return fmt.Sprintf("%dh %dm", h, m)
		}
		return fmt.Sprintf("%dh", h)
	}
	if totalSec >= 60 {
		m := totalSec / 60
		s := totalSec % 60
		if s > 0 {
			return fmt.Sprintf("%dm %ds", m, s)
		}
		return fmt.Sprintf("%dm", m)
	}
	return fmt.Sprintf("%ds", totalSec)
}

func isSafeHTTPURL(raw string) bool {
	var rest string
	switch {
	case strings.HasPrefix(raw, "https://"):
		rest = raw[len("https://"):]
	case strings.HasPrefix(raw, "http://"):
		rest = raw[len("http://"):]
	default:
		return false
	}
	if rest == "" || rest[0] == '/' {
		return false
	}
	for i := 0; i < len(raw); i++ {
		c := raw[i]
		if c <= 0x20 || c >= 0x7f {
			return false
		}
	}
	return true
}

func skipEscape(s string, start int) int {
	if start+1 >= len(s) {
		return len(s)
	}
	parameters := start + 2
	switch s[start+1] {
	case '[':
		return parameters + controlSequenceLength(s[parameters:])
	case ']':
		return parameters + systemCommandLength(s[parameters:])
	default:
		return parameters
	}
}

func controlSequenceLength(s string) int {
	for i := range len(s) {
		if s[i] >= 0x40 && s[i] <= 0x7e {
			return i + 1
		}
	}
	return len(s)
}

func systemCommandLength(s string) int {
	for i := range len(s) {
		if s[i] == 0x07 {
			return i + 1
		}
		if strings.HasPrefix(s[i:], "\x1b\\") {
			return i + 2
		}
	}
	return len(s)
}

func trackEscapeState(seq string, inSGR, inOSC bool) (bool, bool) {
	if strings.HasPrefix(seq, "\x1b[") {
		if seq == "\x1b[0m" || seq == "\x1b[m" {
			return false, inOSC
		}
		return true, inOSC
	}
	if strings.HasPrefix(seq, "\x1b]8;;") {
		if seq == "\x1b]8;;\x1b\\" || seq == "\x1b]8;;\x07" {
			return inSGR, false
		}
		return inSGR, true
	}
	return inSGR, inOSC
}

func runeWidth(r rune) int {
	if r == 0 || unicode.Is(unicode.Mn, r) || unicode.Is(unicode.Me, r) || unicode.Is(unicode.Cf, r) {
		return 0
	}
	if isWideRune(r) {
		return 2
	}
	return 1
}

var wideRuneRanges = [][2]rune{
	{0x1100, 0x115F},
	{0x231A, 0x231B},
	{0x23E9, 0x23EC},
	{0x23F0, 0x23F0},
	{0x23F3, 0x23F3},
	{0x2614, 0x2615},
	{0x2648, 0x2653},
	{0x267F, 0x267F},
	{0x2693, 0x2693},
	{0x26A1, 0x26A1},
	{0x26AA, 0x26AB},
	{0x26BD, 0x26BE},
	{0x26C4, 0x26C5},
	{0x26CE, 0x26CE},
	{0x26D4, 0x26D4},
	{0x26EA, 0x26EA},
	{0x26F2, 0x26F3},
	{0x26F5, 0x26F5},
	{0x26FA, 0x26FA},
	{0x26FD, 0x26FD},
	{0x2705, 0x2705},
	{0x270A, 0x270B},
	{0x2728, 0x2728},
	{0x274C, 0x274C},
	{0x274E, 0x274E},
	{0x2753, 0x2755},
	{0x2757, 0x2757},
	{0x2795, 0x2797},
	{0x27B0, 0x27B0},
	{0x27BF, 0x27BF},
	{0x2E80, 0x303E},
	{0x3040, 0xA4CF},
	{0xAC00, 0xD7A3},
	{0xF900, 0xFAFF},
	{0xFE10, 0xFE6F},
	{0xFF00, 0xFF60},
	{0xFFE0, 0xFFE6},
	{0x1F300, 0x1FAFF},
	{0x20000, 0x3FFFD},
}

func isWideRune(r rune) bool {
	for _, span := range wideRuneRanges {
		if r >= span[0] && r <= span[1] {
			return true
		}
	}
	return false
}
