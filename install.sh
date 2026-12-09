#!/bin/sh
set -eu

usage() {
    printf '%s\n' 'Usage: sh ./install.sh --auto | --launcher' \
        '  --auto      Load the extension when starting omo.' \
        '  --launcher  Load the extension when starting omo-bili.'
}

case "$#:${1-}" in
    0:|1:--help|1:-h) usage; exit 0 ;;
    1:--auto|1:--launcher) ;;
    *) usage >&2; exit 2 ;;
esac

case "$(uname -s)" in
    Darwin|Linux) ;;
    *) printf '%s\n' 'This installer supports macOS and Linux.' >&2; exit 1 ;;
esac

for dependency in node npm omo; do
    if ! command -v "$dependency" >/dev/null 2>&1; then
        printf 'Required command missing: %s\n' "$dependency" >&2
        exit 1
    fi
done

source_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
exec node "$source_dir/scripts/install.mjs" "$1"
