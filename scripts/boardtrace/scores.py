"""The accepted scores of each board's review (scripts/boards/scores.json).

A review (scripts/review-board.py) scores how like its photograph a board's
drawing is: an F1 for the copper, one for the printing, where it has any,
and how square the copper's edges are. The accepted scores are the ones a board is known to reach; a review
that scores lower fails, so a change to the tools, a config, the font or the
layout cannot cost a board its likeness unnoticed.
"""

import json
from pathlib import Path


def judge(path: Path, board: str, found: dict[str, float], accept: bool) -> str | None:
    """Compares a review's scores with the accepted ones kept at `path`:
    None if none fell (or, with `accept`, once these are written there as
    the accepted ones), else what is wrong, to fail the review with. A
    board with no accepted scores fails until its first are accepted."""
    accepted = json.loads(path.read_text(encoding="utf-8")) if path.exists() else {}
    before = accepted.get(board)
    if accept:
        accepted[board] = found
        path.write_text(json.dumps(dict(sorted(accepted.items())), indent=2) + "\n", encoding="utf-8", newline="\n")
        print(f"review-board: {board}'s accepted scores are now {found}")
        return None
    if before is None:
        return f"review-board: {board} has no accepted scores; look at side.png, then run the review again with --accept"
    fell = [f"{what} {before[what]} -> {found.get(what, 'none')}" for what in before if found.get(what, -1.0) < before[what]]
    if fell:
        return f"review-board: {board} scores lower than accepted: {', '.join(fell)}"
    rose = [f"{what} {before.get(what, 'none')} -> {score}" for what, score in found.items() if score > before.get(what, -1.0)]
    if rose:
        print(f"review-board: {board} scores higher than accepted ({', '.join(rose)}); record it with --accept")
    return None
