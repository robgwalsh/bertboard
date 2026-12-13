/** The editor's look, in the app's colours (the CSS variables in `styles.css`). */
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";

const view = EditorView.theme(
  {
    "&": {
      height: "100%",
      backgroundColor: "var(--inset)",
      color: "var(--text)",
      fontSize: "13px",
    },
    ".cm-scroller": { fontFamily: "var(--mono)", lineHeight: "var(--row)" },
    ".cm-content": { caretColor: "var(--amber)" },
    ".cm-cursor, .cm-dropCursor": { borderLeftColor: "var(--amber)" },
    "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground":
      { backgroundColor: "#1d3a44" },
    ".cm-activeLine": { backgroundColor: "#0d1513" },
    ".cm-gutters": {
      backgroundColor: "var(--inset)",
      color: "var(--faint)",
      borderRight: "1px solid var(--line)",
    },
    ".cm-activeLineGutter": { backgroundColor: "#0d1513", color: "var(--text)" },
    // The line that ran at the selected cycle, as the trace marks it.
    ".cm-running-line, .cm-running-line.cm-activeLine": {
      backgroundColor: "var(--current)",
      boxShadow: "inset 3px 0 var(--cyan)",
      color: "#e6faff",
    },
    ".cm-matchingBracket": { outline: "1px solid var(--faint)", backgroundColor: "transparent" },
    ".cm-searchMatch": { backgroundColor: "#3a3016" },
    ".cm-panels": { backgroundColor: "var(--panel)", color: "var(--text)" },
    ".cm-tooltip": {
      backgroundColor: "var(--panel)",
      border: "1px solid var(--line-strong)",
      color: "var(--text)",
    },
    // An instruction explained (`instruction-hover.ts`).
    ".cm-instruction": {
      maxWidth: "300px",
      padding: "8px 12px",
      font: "13px/18px var(--sans)",
    },
    ".cm-instruction p": { margin: "0 0 4px" },
    ".cm-instruction p:first-child": { color: "var(--muted)" },
    ".cm-instruction strong": {
      marginRight: "4px",
      color: "var(--amber)",
      font: "700 13px var(--mono)",
    },
    ".cm-instruction button": {
      minHeight: "0",
      padding: "0",
      border: "0",
      background: "none",
      color: "var(--amber)",
      font: "500 11px var(--mono)",
      cursor: "pointer",
    },
    ".cm-instruction button:hover": { textDecoration: "underline" },
    ".cm-diagnostic-error": { borderLeftColor: "var(--pink)" },
    ".cm-diagnostic-warning": { borderLeftColor: "var(--amber)" },
    ".cm-diagnostic-info": { borderLeftColor: "var(--cyan)" },
    ".cm-lintRange-error": {
      backgroundImage: "none",
      textDecoration: "underline wavy var(--pink)",
      textUnderlineOffset: "3px",
    },
    ".cm-lintRange-warning": {
      backgroundImage: "none",
      textDecoration: "underline wavy var(--amber)",
      textUnderlineOffset: "3px",
    },
  },
  { dark: true },
);

const highlighting = HighlightStyle.define([
  { tag: tags.lineComment, color: "var(--faint)", fontStyle: "italic" },
  { tag: tags.keyword, color: "var(--amber)" },
  { tag: tags.labelName, color: "var(--white)", fontWeight: "600" },
  { tag: tags.processingInstruction, color: "var(--violet)" },
  { tag: tags.macroName, color: "var(--cyan)" },
  { tag: tags.definition(tags.constant(tags.variableName)), color: "var(--white)" },
  { tag: [tags.number, tags.string], color: "var(--green)" },
  { tag: tags.atom, color: "var(--pink)" },
  { tag: tags.heading, color: "var(--amber)", fontWeight: "600" },
  { tag: tags.propertyName, color: "var(--cyan)" },
]);

export const editorTheme = [view, syntaxHighlighting(highlighting)];
