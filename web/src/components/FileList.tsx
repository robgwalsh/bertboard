import { type KeyboardEvent, useId, useRef } from "react";
import type { ProblemCount } from "../views/editor-model";

interface FileListProps {
  /** The files the editor can show, in order. */
  readonly paths: readonly string[];
  /** The project's other files, which are not text: listed below, not shown. */
  readonly others: readonly { readonly path: string; readonly size: number }[];
  /** The file shown. */
  readonly active: string | undefined;
  /** The latest build's errors and warnings, by file. */
  readonly problems: ReadonlyMap<string, ProblemCount>;
  /** The file holding the line that ran at the selected cycle. */
  readonly running: string | undefined;
  readonly onSelect: (path: string) => void;
}

/** A size in bytes, as the file list shows it. */
export function kilobytes(bytes: number): string {
  return bytes < 1024 ? `${String(bytes)} B` : `${(bytes / 1024).toFixed(1)} KB`;
}

/** A file's name, with the folder it is in dimmed before it. */
function FileName({ path }: { readonly path: string }) {
  const slash = path.lastIndexOf("/");
  return (
    <span className="file__name">
      {slash >= 0 && <span className="file__folder">{path.slice(0, slash + 1)}</span>}
      {path.slice(slash + 1)}
    </span>
  );
}

function countText({ errors, warnings }: ProblemCount): string {
  const parts = [];
  if (errors > 0) {
    parts.push(`${String(errors)} ${errors === 1 ? "error" : "errors"}`);
  }
  if (warnings > 0) {
    parts.push(`${String(warnings)} ${warnings === 1 ? "warning" : "warnings"}`);
  }
  return parts.join(", ");
}

/** What a file's marks say: whether the running line is in it, and its problems. */
function describe(path: string, count: ProblemCount | undefined, running: string | undefined) {
  return [
    path === running ? "The running line is here." : "",
    count === undefined ? "" : countText(count),
  ]
    .filter((part) => part !== "")
    .join(" ");
}

/** The key a file list moves by, to the index it moves to; undefined for any other key. */
function moveTo(key: string, index: number, count: number): number | undefined {
  switch (key) {
    case "ArrowDown":
    case "ArrowRight":
      return (index + 1) % count;
    case "ArrowUp":
    case "ArrowLeft":
      return (index - 1 + count) % count;
    case "Home":
      return 0;
    case "End":
      return count - 1;
    default:
      return undefined;
  }
}

/**
 * The project's files, down the side of the editor, as tabs: the arrow keys,
 * Home and End move between them. Each shows its folder dimmed, the count of
 * the latest build's errors and warnings in it, and a dot when the line that
 * ran at the selected cycle is in it. Files that are not text are listed
 * below with their sizes.
 */
export function FileList({ paths, others, active, problems, running, onSelect }: FileListProps) {
  const buttonsRef = useRef(new Map<string, HTMLButtonElement>());
  const descriptionsId = useId();
  const focusable = active !== undefined && paths.includes(active) ? active : paths[0];

  const keyDown = (event: KeyboardEvent) => {
    const index = focusable === undefined ? -1 : paths.indexOf(focusable);
    const next = moveTo(event.key, index, paths.length);
    const path = next === undefined ? undefined : paths[next];
    if (path === undefined) {
      return;
    }
    event.preventDefault();
    onSelect(path);
    buttonsRef.current.get(path)?.focus();
  };

  return (
    <nav className="file-list" aria-label="Project files">
      <div
        className="file-list__files"
        role="tablist"
        aria-label="Files"
        aria-orientation="vertical"
        onKeyDown={keyDown}
      >
        {paths.map((path, index) => {
          const count = problems.get(path);
          const here = path === running;
          const description = describe(path, count, running);
          const descriptionId = `${descriptionsId}-${String(index)}`;
          return (
            <button
              key={path}
              ref={(button) => {
                if (button === null) {
                  buttonsRef.current.delete(path);
                } else {
                  buttonsRef.current.set(path, button);
                }
              }}
              type="button"
              role="tab"
              className="file"
              aria-selected={path === active}
              aria-describedby={description === "" ? undefined : descriptionId}
              tabIndex={path === focusable ? 0 : -1}
              title={path}
              onClick={() => {
                onSelect(path);
              }}
            >
              <span
                className={here ? "file__running file__running--here" : "file__running"}
                aria-hidden="true"
              />
              <FileName path={path} />
              {count !== undefined && (
                <span
                  className={count.errors > 0 ? "file__count file__count--error" : "file__count"}
                  aria-hidden="true"
                >
                  {count.errors + count.warnings}
                </span>
              )}
            </button>
          );
        })}
      </div>
      {/* What each file's marks say, for its tab's description. */}
      <div hidden>
        {paths.map((path, index) => {
          const description = describe(path, problems.get(path), running);
          return (
            description !== "" && (
              <span key={path} id={`${descriptionsId}-${String(index)}`}>
                {description}
              </span>
            )
          );
        })}
      </div>
      {others.length > 0 && (
        <ul className="file-list__others" aria-label="Other files, not shown here">
          {others.map((file) => (
            <li key={file.path} className="file file--other" title="Not text: not shown here">
              <FileName path={file.path} />
              <span className="file__size">{kilobytes(file.size)}</span>
            </li>
          ))}
        </ul>
      )}
    </nav>
  );
}
