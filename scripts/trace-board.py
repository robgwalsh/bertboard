"""Traces a circuit board's copper, pads and printing from a photograph.

Run by scripts/trace-board.sh, which fetches the photograph and the
libraries:

    python trace-board.py CONFIG PHOTO OUT.ts [DEBUG.png]

The work is done by the boardtrace package beside this script; see its
__init__ for the modules, and scripts/boards/README.md for the config.
"""

import sys
from pathlib import Path

# The package is loaded from beside this script, which the isolated
# interpreter (python -I) does not search, and leaves no compiled copy there.
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))

from boardtrace.trace import main  # noqa: E402

if __name__ == "__main__":
    main(sys.argv)
