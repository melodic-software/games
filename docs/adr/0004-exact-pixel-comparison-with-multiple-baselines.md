# Require exact pixel matches against multiple baselines instead of a tolerance

`compare-pictures` has no pixel-difference tolerance, because any threshold hides real visual regressions such as shifted text or missing thin lines. To tolerate benign rendering jitter on static pages, callers capture several `--before` runs and pass if the new image matches any baseline identically; images that still vary are reported as `moving` for a person to inspect.
