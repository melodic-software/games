#!/bin/sh
# lefthook skips a plain command when the branch that is checked out has nothing to push, whichever one is sent:
# https://github.com/evilmartians/lefthook/blob/v2.3.3/internal/run/controller/command/build_command.go
npm run --silent --script-shell=bash shared-files </dev/null || exit 1
exec npm run --silent check -- --files-only --before-push
