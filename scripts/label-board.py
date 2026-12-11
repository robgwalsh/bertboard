"""Proposes a board's printed labels with OCR, and accepts them once reviewed.

Run by scripts/label-board.sh; see boardtrace/propose.py.
"""

import sys
from pathlib import Path

# The package is loaded from beside this script, which the isolated
# interpreter (python -I) does not search, and leaves no compiled copy there.
sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))

from boardtrace.propose import main  # noqa: E402

if __name__ == "__main__":
    main(sys.argv)
