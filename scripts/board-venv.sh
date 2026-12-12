# Sourced with $root and $work set: makes the Python environment the board
# tools run in, with the libraries pinned in
# scripts/trace-board.requirements.txt, rebuilt when the pins change. Sets
# $python (the system's) and $venv_python (the environment's).

# The Python to build the environment with: python3 where it is, python otherwise.
if command -v python3 >/dev/null && python3 -c '' 2>/dev/null; then
    python=python3
else
    python=python
fi

venv="$work/venv"
pins="$root/scripts/trace-board.requirements.txt"
if [ -x "$venv/bin/python" ]; then
    venv_python="$venv/bin/python"
else
    venv_python="$venv/Scripts/python"
fi
if [ ! -x "$venv_python" ] || ! cmp -s "$pins" "$venv/requirements.txt"; then
    mkdir -p "$work"
    "$python" -m venv "$venv"
    if [ -x "$venv/bin/python" ]; then
        venv_python="$venv/bin/python"
    else
        venv_python="$venv/Scripts/python"
    fi
    "$venv_python" -m pip install --quiet --disable-pip-version-check --no-deps --requirement "$pins"
    cp "$pins" "$venv/requirements.txt"
fi
