package segments

import (
	"fmt"
	"math"
	"strings"

	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/config"
	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/payload"
	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/render"
)

const (
	contextPctMatchTolerance = 1
	minBurnDurationSec       = 60
)

func renderContext(ctx Context) Segment {
	cw := ctx.Snapshot.ContextWindow
	if cw.UsedPercentage == nil && cw.ContextWindowSize <= 0 && cw.TotalInputTokens <= 0 {
		return Segment{}
	}
	pct := 0
	if cw.UsedPercentage != nil {
		pct = int(math.Round(*cw.UsedPercentage))
	} else if cw.ContextWindowSize > 0 {
		pct = int(cw.TotalInputTokens * 100 / cw.ContextWindowSize)
	}
	color := ctx.Palette.FourTierColor(pct, ctx.Config.ContextBands)
	barW := render.BarWidthForColumns(ctx.Columns, ctx.Config.BarWidth)
	bar := ctx.Palette.ProgressBar(pct, color, barW)
	label := contextWindowLabel(pct, cw.TotalInputTokens, cw.ContextWindowSize)
	text := fmt.Sprintf("context: %s%s%s %s%s",
		ctx.Palette.Wrap(ctx.Palette.Dim, "["),
		bar,
		ctx.Palette.Wrap(ctx.Palette.Dim, "]"),
		ctx.Palette.Wrap(color, fmt.Sprintf("%d%%", pct)),
		label,
	)
	return Segment{Text: text, Sep: SepSpace}
}

func contextWindowLabel(pct int, tokens, size int64) string {
	if size <= 0 {
		return ""
	}
	full := render.FormatWindow(size)
	if tokens <= 0 {
		return " / " + full
	}
	fullPct := int(math.Round(float64(tokens) * 100 / float64(size)))
	diff := fullPct - pct
	if diff < 0 {
		diff = -diff
	}
	if diff <= contextPctMatchTolerance {
		return " / " + full
	}
	return " / auto-compact of " + full
}

func renderTokens(ctx Context) Segment {
	tokens := ctx.Snapshot.ContextWindow.TotalInputTokens
	if tokens <= 0 {
		return Segment{}
	}
	return Segment{
		Text: ctx.Palette.Wrap(ctx.Palette.Dim, render.FormatTokens(tokens)),
		Sep:  SepDot,
	}
}

func renderCache(ctx Context) Segment {
	pc := ctx.Snapshot.PromptCache
	pct, hasPct := resolveCacheHitPct(ctx.Snapshot)
	if !hasPct && pc == nil {
		return Segment{}
	}
	parts := make([]string, 0, 4)
	if hasPct {
		color := ctx.Palette.CacheColor(pct, ctx.Config.CacheBands)
		if pc != nil && pc.CachingObserved && !pc.Warm {
			color = ctx.Palette.Red
		}
		barW := cacheBarWidth(ctx.Columns)
		bar := ctx.Palette.ProgressBar(pct, color, barW)
		parts = append(parts, fmt.Sprintf("%s%s%s %s",
			ctx.Palette.Wrap(ctx.Palette.Dim, "["),
			bar,
			ctx.Palette.Wrap(ctx.Palette.Dim, "]"),
			ctx.Palette.Wrap(color, fmt.Sprintf("%d%%", pct)),
		))
	}
	if pc != nil && pc.CachingObserved {
		parts = append(parts, formatCacheState(pc, ctx.Palette)...)
	}
	if len(parts) == 0 {
		return Segment{}
	}
	return Segment{Text: "cache: " + strings.Join(parts, " "), Sep: SepBar}
}

func resolveCacheHitPct(snap payload.Snapshot) (int, bool) {
	if snap.PromptCache != nil && snap.PromptCache.HitRatio != nil {
		return clampPct(int(math.Round(*snap.PromptCache.HitRatio * 100))), true
	}
	u := snap.ContextWindow.CurrentUsage
	if u == nil {
		return 0, false
	}
	total := u.CacheReadInputTokens + u.InputTokens + u.CacheCreationInputTokens
	if total <= 0 {
		return 0, false
	}
	return clampPct(int(u.CacheReadInputTokens * 100 / total)), true
}

func clampPct(pct int) int {
	if pct < 0 {
		return 0
	}
	if pct > 100 {
		return 100
	}
	return pct
}

func cacheBarWidth(cols int) int {
	return render.BarWidthForColumns(cols, config.BarWidth{Narrow: 3, Default: 5, Wide: 8})
}

func formatCacheState(pc *payload.PromptCache, p render.Palette) []string {
	var out []string
	if pc.Warm {
		out = append(out, p.Wrap(p.Green, "warm"))
	} else {
		out = append(out, p.Wrap(p.Red, "cold"))
		if pc.RecacheTokensIfCold != nil && *pc.RecacheTokensIfCold > 0 {
			out = append(out, p.Wrap(p.Dim, "recache ~"+render.FormatTokens(*pc.RecacheTokensIfCold)))
		}
	}
	if cause := formatMissCause(pc.LastMissCause); cause != "" {
		out = append(out, p.Wrap(p.Yellow, "("+cause+")"))
	}
	return out
}

func formatMissCause(mc *payload.MissCause) string {
	if mc == nil || len(mc.Causes) == 0 {
		return ""
	}
	clean := make([]string, 0, len(mc.Causes))
	for _, c := range mc.Causes {
		if s := render.SanitizeText(c); s != "" {
			clean = append(clean, s)
		}
	}
	if len(clean) == 0 {
		return ""
	}
	detail := strings.Join(clean, ",")
	if mc.ToolsAdded > 0 || mc.ToolsRemoved > 0 {
		detail += fmt.Sprintf(" +%d/-%d", mc.ToolsAdded, mc.ToolsRemoved)
	} else if mc.SystemCharDelta != 0 {
		detail += fmt.Sprintf(" %+dch", mc.SystemCharDelta)
	}
	return "miss: " + detail
}

func renderCost(ctx Context) Segment {
	if !ctx.Config.ShowTotalCost {
		return Segment{}
	}
	c := ctx.Snapshot.Cost
	if c.TotalCostUSD == 0 && c.TotalDurationMS == 0 && c.TotalLinesAdded == 0 && c.TotalLinesRemoved == 0 {
		return Segment{}
	}
	return Segment{
		Text: "cost: " + ctx.Palette.Wrap(ctx.Palette.Dim, fmt.Sprintf("$%.2f", c.TotalCostUSD)),
		Sep:  SepSpace,
	}
}

func renderBurn(ctx Context) Segment {
	rate, ok := computeBurnRate(ctx.Snapshot.Cost)
	if !ok {
		return Segment{}
	}
	threshold := ctx.Config.BurnForModel(ctx.Snapshot.Model.DisplayName, ctx.Snapshot.Model.ID)
	code := ctx.Palette.Dim
	switch {
	case rate >= threshold.Red:
		code = ctx.Palette.Underline + ctx.Palette.Bold + ctx.Palette.Red
	case rate >= threshold.Yellow:
		code = ctx.Palette.Underline + ctx.Palette.Yellow
	}
	if !ctx.Config.ShowTotalCost {
		return Segment{
			Text: "burn: " + ctx.Palette.Wrap(code, fmt.Sprintf("$%.2f/hr", rate)),
			Sep:  SepSpace,
		}
	}
	return Segment{
		Text: ctx.Palette.Wrap(code, fmt.Sprintf("($%.2f/hr)", rate)),
		Sep:  SepSpace,
	}
}

func computeBurnRate(c payload.Cost) (float64, bool) {
	sec := c.TotalDurationMS / 1000
	if sec < minBurnDurationSec || c.TotalCostUSD <= 0 {
		return 0, false
	}
	return c.TotalCostUSD * 3600 / float64(sec), true
}

func renderCostPerLine(ctx Context) Segment {
	if !ctx.Config.ShowCostPerLine {
		return Segment{}
	}
	c := ctx.Snapshot.Cost
	lines := c.TotalLinesAdded + c.TotalLinesRemoved
	if lines <= 0 || c.TotalCostUSD <= 0 {
		return Segment{}
	}
	return Segment{
		Text: ctx.Palette.Wrap(ctx.Palette.Dim, fmt.Sprintf("$%.2f/line", c.TotalCostUSD/float64(lines))),
		Sep:  SepDot,
	}
}

func renderTime(ctx Context) Segment {
	c := ctx.Snapshot.Cost
	if c.TotalDurationMS <= 0 && c.TotalCostUSD <= 0 {
		return Segment{}
	}
	dur := render.FormatDuration(c.TotalDurationMS / 1000)
	return Segment{Text: "time: " + ctx.Palette.Wrap(ctx.Palette.Dim, dur), Sep: SepBar}
}

func renderAPI(ctx Context) Segment {
	apiSec := ctx.Snapshot.Cost.TotalAPIDurationMS / 1000
	if apiSec <= 0 {
		return Segment{}
	}
	return Segment{
		Text: ctx.Palette.Wrap(ctx.Palette.Dim, fmt.Sprintf("(api: %s)", render.FormatDuration(apiSec))),
		Sep:  SepSpace,
	}
}

func renderEdits(ctx Context) Segment {
	add := ctx.Snapshot.Cost.TotalLinesAdded
	del := ctx.Snapshot.Cost.TotalLinesRemoved
	if add <= 0 && del <= 0 {
		return Segment{}
	}
	text := fmt.Sprintf("edits: %s / %s",
		ctx.Palette.Wrap(ctx.Palette.Green, fmt.Sprintf("+%d", add)),
		ctx.Palette.Wrap(ctx.Palette.Red, fmt.Sprintf("-%d", del)),
	)
	return Segment{Text: text, Sep: SepBar}
}
