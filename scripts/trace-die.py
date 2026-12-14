"""Traces a chip's metal from its reconstructed mask.

Run by scripts/trace-die.sh, which fetches the masks and the libraries:

    python trace-die.py CONFIG SOURCES OUT.ts [DEBUG.png]

The work is done by boardtrace/die.py.
"""

import sys
from pathlib import Path

# The package is loaded from beside this script, which the isolated
# interpreter (python -I) does not search, and leaves no compiled copy there.
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))

from boardtrace.die import main  # noqa: E402

if __name__ == "__main__":
    main(sys.argv[1:])
