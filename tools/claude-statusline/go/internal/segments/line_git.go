package segments

import (
	"fmt"

	"github.com/melodic-software/tools/tools/claude-statusline/go/internal/render"
)

func renderBranch(ctx Context) Segment {
	if !ctx.Git.InRepo {
		return Segment{}
	}
	branch := render.SanitizeText(ctx.Git.Branch)
	if branch == "" {
		return Segment{}
	}
	return Segment{Text: "branch: " + branch, Sep: SepSpace}
}

func renderSync(ctx Context) Segment {
	if !ctx.Git.InRepo {
		return Segment{}
	}
	a, b := ctx.Git.Ahead, ctx.Git.Behind
	switch {
	case a > 0 && b > 0:
		return Segment{Text: ctx.Palette.Wrap(ctx.Palette.Yellow, fmt.Sprintf("↑%d ↓%d", a, b)), Sep: SepSpace}
	case a > 0:
		return Segment{Text: ctx.Palette.Wrap(ctx.Palette.Green, fmt.Sprintf("↑%d", a)), Sep: SepSpace}
	case b > 0:
		return Segment{Text: ctx.Palette.Wrap(ctx.Palette.Cyan, fmt.Sprintf("↓%d", b)), Sep: SepSpace}
	default:
		return Segment{}
	}
}

func renderStaged(ctx Context) Segment {
	if !ctx.Git.InRepo || ctx.Git.Staged <= 0 {
		return Segment{}
	}
	return Segment{
		Text: ctx.Palette.Wrap(ctx.Palette.Green, fmt.Sprintf("staged: %d", ctx.Git.Staged)),
		Sep:  SepDot,
	}
}

func renderModified(ctx Context) Segment {
	if !ctx.Git.InRepo || ctx.Git.Modified <= 0 {
		return Segment{}
	}
	return Segment{
		Text: ctx.Palette.Wrap(ctx.Palette.Yellow, fmt.Sprintf("modified: %d", ctx.Git.Modified)),
		Sep:  SepDot,
	}
}

func renderUntracked(ctx Context) Segment {
	if !ctx.Git.InRepo || ctx.Git.Untracked <= 0 {
		return Segment{}
	}
	return Segment{
		Text: ctx.Palette.Wrap(ctx.Palette.Dim, fmt.Sprintf("untracked: %d", ctx.Git.Untracked)),
		Sep:  SepDot,
	}
}

func renderStashes(ctx Context) Segment {
	if !ctx.Git.InRepo || ctx.Git.Stashes <= 0 {
		return Segment{}
	}
	return Segment{
		Text: ctx.Palette.Wrap(ctx.Palette.Dim, fmt.Sprintf("stashes: %d", ctx.Git.Stashes)),
		Sep:  SepDot,
	}
}

func renderWorktree(ctx Context) Segment {
	wt := render.SanitizeText(ctx.Snapshot.EffectiveWorktree())
	if wt == "" {
		return Segment{}
	}
	return Segment{
		Text: ctx.Palette.Wrap(ctx.Palette.Yellow, "worktree: "+wt),
		Sep:  SepBar,
	}
}

func renderPR(ctx Context) Segment {
	pr := ctx.Snapshot.PR
	if pr == nil || pr.Number <= 0 {
		return Segment{}
	}
	rawLabel := fmt.Sprintf("PR #%d", pr.Number)
	if pr.Kind == "mr" {
		rawLabel = fmt.Sprintf("MR !%d", pr.Number)
	}
	label := ctx.Palette.Hyperlink(pr.URL, ctx.Palette.Wrap(ctx.Palette.Dim, rawLabel))
	state := render.SanitizeText(pr.ReviewState)
	if state == "" {
		return Segment{Text: label, Sep: SepBar}
	}
	return Segment{
		Text: label + " " + ctx.Palette.Wrap(prReviewColor(ctx.Palette, state), state),
		Sep:  SepBar,
	}
}

func prReviewColor(p render.Palette, state string) string {
	switch state {
	case "approved":
		return p.Green
	case "changes_requested":
		return p.Red
	case "pending":
		return p.Yellow
	default:
		return p.Dim
	}
}
