import { memo, useEffect, useRef, useState, type Ref } from "react";
import type { Opcode } from "../chip-state";
import {
  FLAGS,
  FORMS,
  GROUPS,
  INSTRUCTIONS,
  formsOf,
  searchInstructions,
  wikiPage,
} from "../instructions/dictionary";
import type { InstructionEntry, InstructionGroup } from "../instructions/types";
import { PageDialog } from "./PageDialog";
import { useSession } from "./session-context";

/** The CPU's registers, as the dictionary's introduction explains them. */
const REGISTERS = [
  { name: "A", meaning: "the main one: arithmetic happens here" },
  { name: "X", meaning: "for counting, and for picking items out of a list" },
  { name: "Y", meaning: "the same, and for following pointers" },
  { name: "S", meaning: "the stack pointer: where the top of the stack is" },
] as const;

interface InstructionDictionaryProps {
  /** The name of the instruction it was opened at, which is marked and scrolled to. */
  readonly asked: string | undefined;
  readonly onClose: () => void;
}

/**
 * The Instruction Dictionary: every instruction of the NES's CPU in plain
 * words, by what it is for, under a search that stays put as the list
 * scrolls. Memoised, as the page draws again with every frame of a game
 * running behind it.
 */
export const InstructionDictionary = memo(function InstructionDictionary({
  asked,
  onClose,
}: InstructionDictionaryProps) {
  const { opcodes } = useSession();
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState<InstructionGroup>();
  const searchRef = useRef<HTMLInputElement>(null);
  const askedRef = useRef<HTMLLIElement>(null);

  // Runs after the dialog has opened, which puts the focus on its close button.
  useEffect(() => {
    searchRef.current?.focus();
    askedRef.current?.scrollIntoView({ block: "start" });
  }, []);

  const found = searchInstructions(query, group);
  const searching = query.trim() !== "";
  const rows = (entries: readonly InstructionEntry[]) => (
    <ol className="instructions">
      {entries.map((entry) => (
        <InstructionRow
          key={entry.name}
          ref={entry.name === asked ? askedRef : undefined}
          entry={entry}
          opcodes={opcodes}
          asked={entry.name === asked}
        />
      ))}
    </ol>
  );

  return (
    <PageDialog
      label="Instruction Dictionary"
      closeLabel="Close the Instruction Dictionary"
      size="page"
      onClose={onClose}
    >
      <div className="library library--instructions">
        <div className="library__top">
          <header className="library__head">
            <h2>Instruction Dictionary</h2>
          </header>
          <div className="library__search">
            <input
              ref={searchRef}
              type="search"
              aria-label="Search the instructions"
              placeholder="Search by name or by what it does: lda, add, jump, divide…"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
              }}
            />
            <span className="library__count" role="status">
              {found.length === INSTRUCTIONS.length
                ? `${String(found.length)} instructions`
                : `${String(found.length)} of ${String(INSTRUCTIONS.length)} instructions`}
            </span>
          </div>
          <div className="instruction-groups" role="group" aria-label="Show">
            {[{ group: undefined, title: "All" }, ...GROUPS].map((choice) => (
              <button
                key={choice.title}
                type="button"
                className="chip"
                aria-pressed={group === choice.group}
                onClick={() => {
                  setGroup(choice.group);
                }}
              >
                {choice.title}
              </button>
            ))}
          </div>
        </div>
        <div className="library__body">
          {!searching && group === undefined && <Introduction />}
          {searching
            ? // By how well they match, so not in sections.
              found.length > 0 && rows(found)
            : GROUPS.map((section) => {
                const members = found.filter((entry) => entry.group === section.group);
                return (
                  members.length > 0 && (
                    <section
                      key={section.group}
                      className="library__family"
                      aria-labelledby={`instructions-${section.group}`}
                    >
                      <h3 id={`instructions-${section.group}`}>{section.title}</h3>
                      {section.group === "unofficial" && (
                        <p className="library__blurb">
                          The CPU runs these, but its makers never documented them. A few games use
                          them; you can ignore them all.
                        </p>
                      )}
                      {rows(members)}
                    </section>
                  )
                );
              })}
          {found.length === 0 && <p className="library__none">No instruction matches “{query}”.</p>}
        </div>
      </div>
    </PageDialog>
  );
});

/** How to read a line of assembly: the registers, the flags, and the ways to write an operand. */
function Introduction() {
  return (
    <section className="instruction-intro" aria-labelledby="instruction-intro">
      <h3 id="instruction-intro">How to read an instruction</h3>
      <p>
        Each line gives the CPU one small instruction: a three-letter name, and usually what to work
        on. <code>lda #$05</code> is <code>lda</code>, “load A”, and <code>#$05</code>, the number
        5. A <code>$</code> starts a hexadecimal number (<code>$10</code> is 16) and a{" "}
        <code>%</code> a binary one.
      </p>
      <p className="instruction-intro__key">
        Mind the <code>#</code>. <code>lda #$05</code> loads the number 5, but <code>lda $05</code>{" "}
        loads whatever is stored in memory at address 5.
      </p>
      <div className="instruction-intro__columns">
        <div>
          <h4>Registers: the CPU’s own few bytes</h4>
          <dl>
            {REGISTERS.map(({ name, meaning }) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{meaning}</dd>
              </div>
            ))}
          </dl>
          <h4>Flags: yes or no, set when</h4>
          <dl>
            {FLAGS.map(({ letter, name, meaning }) => (
              <div key={letter}>
                <dt>{letter}</dt>
                <dd>
                  <b>{name}</b>: {meaning}
                </dd>
              </div>
            ))}
          </dl>
        </div>
        <div>
          <h4>What to work on</h4>
          <dl className="instruction-intro__forms">
            {FORMS.filter(({ written }) => written !== "").map(({ mode, written, meaning }) => (
              <div key={mode}>
                <dt>{written}</dt>
                <dd>{meaning}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </section>
  );
}

interface InstructionRowProps {
  readonly ref: Ref<HTMLLIElement> | undefined;
  readonly entry: InstructionEntry;
  readonly opcodes: readonly Opcode[];
  /** Whether the dictionary was opened at this instruction. */
  readonly asked: boolean;
}

/** One instruction: its name, what it does, an example, and what it takes and changes. */
function InstructionRow({ ref, entry, opcodes, asked }: InstructionRowProps) {
  const { name, aka, standsFor, summary, detail, example, flags } = entry;
  const forms = formsOf(entry, opcodes).filter((form) => form.written !== "");
  const changed = FLAGS.filter((flag) => flags.includes(flag.letter));
  return (
    <li ref={ref} className={asked ? "instruction instruction--asked" : "instruction"}>
      <div className="instruction__name">
        <h4>{name}</h4>
        <p>{standsFor}</p>
        {aka !== undefined && <p className="instruction__aka">also {aka.join(", ")}</p>}
      </div>
      <div className="instruction__about">
        <p className="instruction__summary">{summary}</p>
        <p>{detail}</p>
      </div>
      <div className="instruction__facts">
        <p className="instruction__example">
          <code>{example.code}</code> {example.result}
        </p>
        <dl>
          {forms.length > 0 && (
            <div>
              <dt>Takes</dt>
              <dd>
                {forms.map((form) => (
                  <code key={form.mode} title={`${form.name}: ${form.meaning}`}>
                    {form.written}
                  </code>
                ))}
              </dd>
            </div>
          )}
          <div>
            <dt>Changes</dt>
            <dd>
              {changed.length === 0
                ? "no flags"
                : `${changed.map((flag) => flag.name).join(", ")} ${changed.length === 1 ? "flag" : "flags"}`}
            </dd>
          </div>
        </dl>
        <a
          href={wikiPage(entry)}
          target="_blank"
          rel="noreferrer"
          aria-label={`${name} on the NESdev wiki`}
        >
          On the NESdev wiki <span aria-hidden="true">↗</span>
        </a>
      </div>
    </li>
  );
}
