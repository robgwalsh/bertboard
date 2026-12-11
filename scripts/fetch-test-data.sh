#!/bin/sh
# Downloads third-party test data into tests/roms/ (gitignored).
#
#   scripts/fetch-test-data.sh roms         every test ROM the scoreboard runs (~6 MB; needs 7z or bsdtar)
#   scripts/fetch-test-data.sh singlestep   SingleStepTests nes6502, every opcode that does not jam (~1 GB)
#   scripts/fetch-test-data.sh all          both
#
# The scoreboard's catalogue (crates/nes-conformance) lists the ROMs and their
# SHA-256s, through `nes conformance files`; sources are pinned to exact
# commits so results are reproducible. Credits and licences: see CREDITS.md.
set -eu

HOLY_MAPPEREL_RELEASE=v0.02
SINGLE_STEP_COMMIT=2f6980a2d95757486c7bee24355c360e40e2a224

root=$(cd "$(dirname "$0")/.." && pwd)
dest="$root/tests/roms"

# fetch URL FILE: download unless FILE already exists.
fetch() {
    [ -f "$2" ] && return 0
    mkdir -p "$(dirname "$2")"
    curl --fail --silent --show-error --location --retry 3 --output "$2.part" "$1"
    mv "$2.part" "$2"
}

# unpack_7z ARCHIVE DIR: extracts a 7-Zip archive with whatever can.
unpack_7z() {
    if command -v 7z >/dev/null; then
        7z x -y -o"$2" "$1" >/dev/null
    elif command -v bsdtar >/dev/null; then
        bsdtar -xf "$1" -C "$2"
    elif [ -x /c/Windows/System32/tar.exe ]; then
        # Git Bash's tar is GNU tar; Windows' own is bsdtar.
        /c/Windows/System32/tar.exe -xf "$(cygpath -w "$1")" -C "$(cygpath -w "$2")"
    else
        echo "fetch-test-data: need 7z or bsdtar to unpack $1" >&2
        exit 1
    fi
}

fetch_roms() {
    files=$(cd "$root" && cargo run --quiet --package nes-cli -- conformance files)
    printf '%s\n' "$files" | while read -r sum url path; do
        fetch "$url" "$dest/$path"
        echo "$sum  $path"
    done | (cd "$dest" && sha256sum --check --quiet)

    archive="holy-mapperel/holy-mapperel-bin-0.02.7z"
    fetch "https://github.com/pinobatch/holy-mapperel/releases/download/$HOLY_MAPPEREL_RELEASE/holy-mapperel-bin-0.02.7z" \
        "$dest/$archive"
    echo "70f85671e21f293599baebb662faeb06a4c04e9c9ceb283d96d4197f09e4ce7a  $archive" |
        (cd "$dest" && sha256sum --check --quiet)
    if [ ! -d "$dest/holy-mapperel/testroms" ]; then
        unpack_7z "$dest/$archive" "$dest/holy-mapperel"
    fi
    echo "roms: ok"
}

fetch_singlestep() {
    base="https://raw.githubusercontent.com/SingleStepTests/65x02/$SINGLE_STEP_COMMIT/nes6502/v1"
    # The emulator's own decode table is the single source of truth for which
    # opcodes run: all but the twelve that jam the CPU.
    opcodes=$(cd "$root" && cargo run --quiet --package nes-cli -- opcodes)
    count=0
    for opcode in $opcodes; do
        fetch "$base/$opcode.json" "$dest/nes6502/$opcode.json"
        count=$((count + 1))
    done
    echo "singlestep: $count opcode files ok"
}

case "${1:-}" in
    roms) fetch_roms ;;
    singlestep) fetch_singlestep ;;
    all) fetch_roms && fetch_singlestep ;;
    *)
        echo "usage: $0 roms|singlestep|all" >&2
        exit 2
        ;;
esac
