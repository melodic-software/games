package segments

import (
	"sort"
	"strings"
	"time"

	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/config"
	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/gitprobe"
	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/identity"
	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/payload"
	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/render"
)

type Sep int

const (
	SepNone Sep = iota
	SepSpace
	SepDot
	SepBar
)

type Segment struct {
	Text string
	Sep  Sep
}

type Context struct {
	Snapshot payload.Snapshot
	Git      gitprobe.State
	Identity identity.Info
	Config   config.Config
	Palette  render.Palette
	Columns  int
	HomeDirs []string
	Now      time.Time
}

type Renderer func(ctx Context) Segment

type Registry struct {
	renderers map[string]Renderer
}

func DefaultRegistry() *Registry {
	return &Registry{
		renderers: map[string]Renderer{
			"model":         renderModel,
			"location":      renderLocation,
			"repo":          renderRepo,
			"from":          renderFrom,
			"dirs":          renderDirs,
			"vim":           renderVim,
			"agent":         renderAgent,
			"effort":        renderEffort,
			"fast":          renderFast,
			"thinking":      renderThinking,
			"style":         renderStyle,
			"version":       renderVersion,
			"session":       renderSession,
			"branch":        renderBranch,
			"sync":          renderSync,
			"staged":        renderStaged,
			"modified":      renderModified,
			"untracked":     renderUntracked,
			"stashes":       renderStashes,
			"worktree":      renderWorktree,
			"pr":            renderPR,
			"context":       renderContext,
			"tokens":        renderTokens,
			"cache":         renderCache,
			"cost":          renderCost,
			"burn":          renderBurn,
			"cost_per_line": renderCostPerLine,
			"time":          renderTime,
			"api":           renderAPI,
			"edits":         renderEdits,
			"five_hour":     renderFiveHour,
			"seven_day":     renderSevenDay,
			"spend":         renderSpend,
			"identity":      renderIdentity,
		},
	}
}

func (r *Registry) Names() []string {
	names := make([]string, 0, len(r.renderers))
	for name := range r.renderers {
		names = append(names, name)
	}
	sort.Strings(names)
	return names
}

func (r *Registry) RenderLines(ctx Context) []string {
	maxWidth := render.MaxLineWidth(ctx.Columns, ctx.Config.Padding)
	out := make([]string, 0, len(ctx.Config.Lines))
	for _, lineCfg := range ctx.Config.Lines {
		line := r.assembleLine(lineCfg, ctx)
		if line == "" {
			continue
		}
		if maxWidth > 0 {
			line = render.Truncate(line, maxWidth, ctx.Palette)
		}
		out = append(out, line)
	}
	return out
}

func (r *Registry) assembleLine(lineCfg config.LineConfig, ctx Context) string {
	var parts []Segment
	for _, name := range lineCfg.Segments {
		if ctx.Config.IsSegmentHidden(name) {
			continue
		}
		fn, ok := r.renderers[name]
		if !ok {
			continue
		}
		seg := fn(ctx)
		if seg.Text != "" {
			parts = append(parts, seg)
		}
	}
	if len(parts) == 0 {
		return ""
	}
	var b strings.Builder
	if prefix := render.SanitizeText(lineCfg.Prefix); prefix != "" && !strings.HasPrefix(parts[0].Text, prefix+" ") {
		b.WriteString(prefix)
		b.WriteByte(' ')
	}
	for i, seg := range parts {
		if i > 0 {
			writeSep(&b, seg.Sep, ctx.Palette)
		}
		b.WriteString(seg.Text)
	}
	return b.String()
}

func writeSep(b *strings.Builder, sep Sep, p render.Palette) {
	switch sep {
	case SepSpace:
		b.WriteByte(' ')
	case SepDot:
		b.WriteString(p.SepDot())
	case SepBar:
		b.WriteString(p.SepBar())
	}
}
