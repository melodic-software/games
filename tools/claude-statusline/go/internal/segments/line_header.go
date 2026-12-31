package segments

import (
	"fmt"
	"strings"

	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/render"
)

const (
	locationMaxSubdirs = 2
	addedDirsNameLimit = 2
)

func renderModel(ctx Context) Segment {
	name := render.SanitizeText(ctx.Snapshot.Model.Display())
	if name == "" {
		return Segment{}
	}
	return Segment{
		Text: ctx.Palette.Wrap(ctx.Palette.Cyan, "["+name+"]"),
		Sep:  SepSpace,
	}
}

func renderLocation(ctx Context) Segment {
	loc := formatLocation(ctx.Snapshot.EffectiveDir(), ctx.Git.RepoRoot, ctx.HomeDirs)
	loc = render.SanitizeText(loc)
	if loc == "" {
		return Segment{}
	}
	return Segment{Text: loc, Sep: SepSpace}
}

func renderRepo(ctx Context) Segment {
	id := resolveRepoID(ctx)
	if id == "" {
		return Segment{}
	}
	return Segment{
		Text: ctx.Palette.Wrap(ctx.Palette.Dim, "repo: "+id),
		Sep:  SepDot,
	}
}

func renderFrom(ctx Context) Segment {
	proj := ctx.Snapshot.Workspace.ProjectDir
	if proj == "" || pathIsWithin(ctx.Snapshot.EffectiveDir(), proj) {
		return Segment{}
	}
	repoID := resolveRepoID(ctx)
	projBase := pathBase(proj)
	if repoID != "" && ctx.Snapshot.Workspace.Repo != nil &&
		strings.EqualFold(projBase, ctx.Snapshot.Workspace.Repo.Name) {
		return Segment{}
	}
	loc := render.SanitizeText(formatLocation(proj, "", ctx.HomeDirs))
	if loc == "" {
		return Segment{}
	}
	return Segment{
		Text: ctx.Palette.Wrap(ctx.Palette.Dim, "from: "+loc),
		Sep:  SepDot,
	}
}

func renderDirs(ctx Context) Segment {
	expected := buildExpectedSet(ctx.Config.ExpectedAddedDirs)
	kept := make([]string, 0, len(ctx.Snapshot.Workspace.AddedDirs))
	for _, rawDir := range ctx.Snapshot.Workspace.AddedDirs {
		norm := normalizePath(rawDir)
		base := render.SanitizeText(pathBase(norm))
		if base == "" {
			continue
		}
		if expected[strings.ToLower(norm)] || expected[strings.ToLower(base)] {
			continue
		}
		kept = append(kept, base)
	}
	if len(kept) == 0 {
		return Segment{}
	}
	label := fmt.Sprintf("+%d dirs", len(kept))
	if len(kept) <= addedDirsNameLimit {
		label = "+dirs: " + strings.Join(kept, ", ")
	}
	return Segment{
		Text: ctx.Palette.Wrap(ctx.Palette.Dim, label),
		Sep:  SepDot,
	}
}

func renderVim(ctx Context) Segment {
	if ctx.Snapshot.Vim == nil {
		return Segment{}
	}
	mode := render.SanitizeText(ctx.Snapshot.Vim.Mode)
	if mode == "" {
		return Segment{}
	}
	color := ctx.Palette.Cyan
	if mode == "INSERT" {
		color = ctx.Palette.Green
	}
	return Segment{Text: ctx.Palette.Wrap(color, mode), Sep: SepSpace}
}

func renderAgent(ctx Context) Segment {
	if ctx.Snapshot.Agent == nil {
		return Segment{}
	}
	name := render.SanitizeText(ctx.Snapshot.Agent.Name)
	if name == "" {
		return Segment{}
	}
	return Segment{Text: ctx.Palette.Wrap(ctx.Palette.Dim, "agent: "+name), Sep: SepBar}
}

func renderEffort(ctx Context) Segment {
	if ctx.Snapshot.Effort == nil {
		return Segment{}
	}
	level := render.SanitizeText(ctx.Snapshot.Effort.Level)
	if level == "" {
		return Segment{}
	}
	color := ctx.Palette.Dim
	switch level {
	case "max":
		color = ctx.Palette.Orange
	case "xhigh":
		color = ctx.Palette.Yellow
	}
	return Segment{Text: ctx.Palette.Wrap(color, "effort: "+level), Sep: SepDot}
}

func renderFast(ctx Context) Segment {
	if !ctx.Snapshot.FastMode {
		return Segment{}
	}
	return Segment{Text: ctx.Palette.Wrap(ctx.Palette.Orange, "fast: on"), Sep: SepDot}
}

func renderThinking(ctx Context) Segment {
	if ctx.Snapshot.Thinking == nil || ctx.Snapshot.Thinking.Enabled == nil {
		return Segment{}
	}
	if *ctx.Snapshot.Thinking.Enabled {
		return Segment{}
	}
	return Segment{Text: ctx.Palette.Wrap(ctx.Palette.Yellow, "thinking: off"), Sep: SepDot}
}

func renderStyle(ctx Context) Segment {
	name := render.SanitizeText(ctx.Snapshot.OutputStyle.Name)
	if name == "" || strings.EqualFold(name, "default") {
		return Segment{}
	}
	return Segment{Text: ctx.Palette.Wrap(ctx.Palette.Dim, "style: "+name), Sep: SepBar}
}

func renderVersion(ctx Context) Segment {
	ver := render.SanitizeText(ctx.Snapshot.Version)
	if ver == "" {
		return Segment{}
	}
	return Segment{Text: ctx.Palette.Wrap(ctx.Palette.Dim, "v"+ver), Sep: SepDot}
}

func renderSession(ctx Context) Segment {
	name := render.SanitizeText(ctx.Snapshot.SessionName)
	id := render.SanitizeText(ctx.Snapshot.SessionID)
	var text string
	switch {
	case name != "" && id != "":
		text = fmt.Sprintf("session: %s · id: %s", name, id)
	case name != "":
		text = "session: " + name
	case id != "":
		text = "session-id: " + id
	default:
		return Segment{}
	}
	return Segment{Text: ctx.Palette.Wrap(ctx.Palette.Dim, text), Sep: SepNone}
}

func resolveRepoID(ctx Context) string {
	repo := ctx.Snapshot.Workspace.Repo
	if repo == nil || repo.Owner == "" || repo.Name == "" {
		return ""
	}
	owner := render.SanitizeText(repo.Owner)
	name := render.SanitizeText(repo.Name)
	host := render.SanitizeText(repo.Host)
	if owner == "" || name == "" {
		return ""
	}
	locRoot := pathBase(ctx.Git.RepoRoot)
	if locRoot == "" {
		locRoot = pathBase(ctx.Snapshot.EffectiveDir())
	}
	nonGH := host != "" && !strings.EqualFold(host, "github.com")
	if !nonGH && strings.EqualFold(name, locRoot) {
		return ""
	}
	id := owner + "/" + name
	if nonGH {
		return host + "/" + id
	}
	return id
}

func buildExpectedSet(items []string) map[string]bool {
	set := make(map[string]bool, len(items))
	for _, item := range items {
		norm := strings.ToLower(normalizePath(item))
		if norm != "" {
			set[norm] = true
		}
	}
	return set
}

func normalizePath(p string) string {
	norm := strings.ReplaceAll(strings.TrimSpace(p), "\\", "/")
	if len(norm) >= 2 && norm[0] == '/' && isASCIIAlpha(norm[1]) && (len(norm) == 2 || norm[2] == '/') {
		norm = strings.ToUpper(norm[1:2]) + ":" + norm[2:]
	}
	if len(norm) > 1 {
		norm = strings.TrimRight(norm, "/")
	}
	return norm
}

func isASCIIAlpha(b byte) bool {
	return (b >= 'a' && b <= 'z') || (b >= 'A' && b <= 'Z')
}

func pathBase(p string) string {
	norm := normalizePath(p)
	if norm == "" || norm == "/" {
		return norm
	}
	if idx := strings.LastIndex(norm, "/"); idx >= 0 {
		return norm[idx+1:]
	}
	return norm
}

func pathIsWithin(candidate, ancestor string) bool {
	c := strings.ToLower(normalizePath(candidate))
	a := strings.ToLower(normalizePath(ancestor))
	if a == "" {
		return false
	}
	return c == a || strings.HasPrefix(c, a+"/")
}

func formatLocation(cwd, repoRoot string, homes []string) string {
	normCWD := normalizePath(cwd)
	if normCWD == "" {
		return ""
	}
	if normRoot := normalizePath(repoRoot); normRoot != "" {
		rootName := pathBase(normRoot)
		if strings.EqualFold(normCWD, normRoot) {
			return rootName
		}
		if strings.HasPrefix(strings.ToLower(normCWD), strings.ToLower(normRoot)+"/") {
			rel := normCWD[len(normRoot)+1:]
			if strings.Count(rel, "/") >= locationMaxSubdirs {
				rel = "…/" + pathBase(rel)
			}
			return rootName + "/" + rel
		}
	}
	for _, home := range homes {
		if normHome := normalizePath(home); normHome != "" && strings.EqualFold(normCWD, normHome) {
			return "~"
		}
	}
	return pathBase(normCWD)
}
