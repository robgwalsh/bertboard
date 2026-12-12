# Sourced by trace-board.sh and review-board.sh, with $root, $config, $work
# and $board set: fetches the board's photograph into $work, checked against
# the SHA-256 in its config, and makes the Python environment
# (scripts/board-venv.sh). Sets $photo and $venv_python.

. "$root/scripts/board-venv.sh"

# sha256 FILE: the file's SHA-256, with whichever tool this system has.
sha256() {
    if command -v sha256sum >/dev/null; then
        sha256sum "$1" | cut -d ' ' -f 1
    else
        shasum -a 256 "$1" | cut -d ' ' -f 1
    fi
}

# The photograph's address and sum, from the config.
photo_field() {
    "$python" -c 'import json, sys; print(json.load(open(sys.argv[1], encoding="utf-8"))["photo"][sys.argv[2]])' \
        "$config" "$1"
}
url=$(photo_field url)
sum=$(photo_field sha256)
photo="$work/$sum.jpg"
mkdir -p "$work"
if [ ! -f "$photo" ]; then
    curl --fail --silent --show-error --location --retry 3 \
        --user-agent "trace-board/1" \
        --output "$photo.part" "$url"
    mv "$photo.part" "$photo"
fi
actual=$(sha256 "$photo")
if [ "$actual" != "$sum" ]; then
    echo "trace-board: $photo has SHA-256 $actual, expected $sum" >&2
    exit 1
fi
