# Sourced by trace-board.sh and review-board.sh, with $root, $config, $work
# and $board set: fetches the board's photograph into $work, checked against
# the SHA-256 in its config, and a Python environment with the libraries
# pinned in scripts/trace-board.requirements.txt. Sets $photo and $venv_python.

# The Python to build the environment with: python3 where it is, python otherwise.
if command -v python3 >/dev/null && python3 -c '' 2>/dev/null; then
    python=python3
else
    python=python
fi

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

# A virtual environment with the pinned libraries, rebuilt when the pins change.
venv="$work/venv"
pins="$root/scripts/trace-board.requirements.txt"
if [ -x "$venv/bin/python" ]; then
    venv_python="$venv/bin/python"
else
    venv_python="$venv/Scripts/python"
fi
if [ ! -x "$venv_python" ] || ! cmp -s "$pins" "$venv/requirements.txt"; then
    "$python" -m venv "$venv"
    if [ -x "$venv/bin/python" ]; then
        venv_python="$venv/bin/python"
    else
        venv_python="$venv/Scripts/python"
    fi
    "$venv_python" -m pip install --quiet --disable-pip-version-check --no-deps --requirement "$pins"
    cp "$pins" "$venv/requirements.txt"
fi
