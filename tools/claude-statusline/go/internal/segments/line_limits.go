package segments

import (
	"fmt"
	"math"
	"strings"
	"time"

	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/payload"
	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/render"
)

func renderFiveHour(ctx Context) Segment {
	if ctx.Snapshot.RateLimits == nil || ctx.Snapshot.RateLimits.FiveHour == nil {
		return Segment{}
	}
	return renderRateWindow("5h-limit", ctx.Snapshot.RateLimits.FiveHour, "", ctx)
}

func renderSevenDay(ctx Context) Segment {
	if ctx.Snapshot.RateLimits == nil || ctx.Snapshot.RateLimits.SevenDay == nil {
		return Segment{}
	}
	return renderRateWindow("7d-limit", ctx.Snapshot.RateLimits.SevenDay, "", ctx)
}

func renderSpend(ctx Context) Segment {
	if ctx.Snapshot.RateLimits == nil || ctx.Snapshot.RateLimits.SpendLimit == nil {
		return Segment{}
	}
	sp := ctx.Snapshot.RateLimits.SpendLimit
	if sp.UsedPercentage == nil {
		return Segment{}
	}
	detail := formatSpendDetail(sp, ctx.Palette)
	win := &payload.RateWindow{
		UsedPercentage: sp.UsedPercentage,
		ResetsAt:       sp.ResetsAt,
	}
	return renderRateWindow("spend-limit", win, detail, ctx)
}

func formatSpendDetail(sp *payload.SpendLimit, p render.Palette) string {
	if sp.UsedUSD == nil || sp.LimitUSD == nil {
		return ""
	}
	inner := fmt.Sprintf("$%.2f/$%.2f", *sp.UsedUSD, *sp.LimitUSD)
	if period := render.SanitizeText(sp.Period); period != "" {
		inner += " " + period
	}
	return " " + p.Wrap(p.Dim, "("+inner+")")
}

func renderRateWindow(label string, win *payload.RateWindow, detail string, ctx Context) Segment {
	if win == nil || win.UsedPercentage == nil {
		return Segment{}
	}
	pct := int(math.Round(*win.UsedPercentage))
	color := ctx.Palette.FourTierColor(pct, ctx.Config.RateLimitBands)
	resetStr := formatReset(win.ResetsAt, ctx.Now, color, ctx)
	text := fmt.Sprintf("%s: %s%s%s",
		label,
		ctx.Palette.Wrap(color, fmt.Sprintf("%d%%", pct)),
		detail,
		resetStr,
	)
	return Segment{Text: text, Sep: SepBar}
}

func formatReset(resetsAt *int64, now time.Time, color string, ctx Context) string {
	if resetsAt == nil || *resetsAt <= 0 {
		return ""
	}
	p := ctx.Palette
	prefix := " " + p.Wrap(p.Dim, "(resets: ")
	suffix := p.Wrap(p.Dim, ")")
	remain := *resetsAt - now.Unix()
	if remain <= 0 {
		return prefix + p.Wrap(color, "now") + suffix
	}
	resetTime := time.Unix(*resetsAt, 0).In(now.Location())
	var dur, clock string
	if remain >= 86400 {
		days := remain / 86400
		hours := (remain % 86400) / 3600
		if hours > 0 {
			dur = fmt.Sprintf("%dd %dh", days, hours)
		} else {
			dur = fmt.Sprintf("%dd", days)
		}
		clock = resetTime.Format("Mon 3:04 PM")
	} else {
		dur = render.FormatDuration(remain)
		clock = resetTime.Format("3:04 PM")
	}
	if ctx.Config.ShowResetClock {
		sep := p.Wrap(p.Dim, " | ")
		return prefix + p.Wrap(color, dur) + sep + p.Wrap(color, clock) + suffix
	}
	return prefix + p.Wrap(color, dur) + suffix
}

func renderIdentity(ctx Context) Segment {
	cfg := ctx.Config.Identity
	if !cfg.Enabled {
		return Segment{}
	}
	parts := make([]string, 0, 3)
	if cfg.ShowPlan {
		if plan := render.SanitizeText(ctx.Identity.Plan); plan != "" {
			parts = append(parts, ctx.Palette.Wrap(ctx.Palette.Dim, plan))
		}
	}
	if cfg.ShowEmail {
		if email := render.SanitizeText(ctx.Identity.Email); email != "" {
			parts = append(parts, ctx.Palette.Wrap(ctx.Palette.Dim, email))
		}
	}
	if cfg.ShowExtraUsage && ctx.Identity.ExtraUsage {
		parts = append(parts, ctx.Palette.Wrap(ctx.Palette.Orange, "extra-usage: on"))
	}
	if len(parts) == 0 {
		return Segment{}
	}
	return Segment{Text: strings.Join(parts, ctx.Palette.SepDot()), Sep: SepBar}
}
