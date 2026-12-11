// @vitest-environment jsdom
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { afterEach, describe, expect, it } from "vitest";
import { runningLine, runningLineOf, showRunningLine } from "./running-line";

const views: EditorView[] = [];

function viewOf(doc: string): EditorView {
  const view = new EditorView({ state: EditorState.create({ doc, extensions: runningLine }) });
  views.push(view);
  return view;
}

afterEach(() => {
  for (const view of views.splice(0)) {
    view.destroy();
  }
});

describe("the running line", () => {
  it("marks one line, and none when told", () => {
    const view = viewOf("one\ntwo\nthree");
    expect(runningLineOf(view.state)).toBeUndefined();
    showRunningLine(view, 2, false);
    expect(runningLineOf(view.state)).toBe(2);
    expect(view.dom.querySelector(".cm-running-line")?.textContent).toBe("two");
    showRunningLine(view, undefined, false);
    expect(runningLineOf(view.state)).toBeUndefined();
    expect(view.dom.querySelector(".cm-running-line")).toBeNull();
  });

  it("marks nothing for a line the text does not have", () => {
    const view = viewOf("one\ntwo");
    showRunningLine(view, 3, true);
    expect(runningLineOf(view.state)).toBeUndefined();
  });

  it("follows its line as lines are added above it", () => {
    const view = viewOf("one\ntwo\nthree");
    showRunningLine(view, 3, false);
    view.dispatch({ changes: { from: 0, insert: "zero\n" } });
    expect(runningLineOf(view.state)).toBe(4);
    expect(view.dom.querySelector(".cm-running-line")?.textContent).toBe("three");
  });
});
