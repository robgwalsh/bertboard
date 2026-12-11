import { useId, useRef, useState } from "react";
import { download } from "../download";
import { useSession, useSessionState } from "./session-context";

/**
 * For a game whose cartridge has a battery: a button in the bar that opens
 * what can be done with its save. Download it as a `.sav` file, load one, or
 * erase it and start the game afresh.
 */
export function SaveControls() {
  const session = useSession();
  const { program } = useSessionState();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [confirming, setConfirming] = useState(false);

  if (program?.cartridge.battery !== true) {
    return null;
  }
  const close = () => {
    setConfirming(false);
    dialogRef.current?.close();
  };

  return (
    <>
      <button
        type="button"
        className="battery"
        title="The cartridge has a battery: the game's saves are kept in this browser"
        onClick={() => {
          dialogRef.current?.showModal();
        }}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <path d="M2 5h11v6H2zM13 7h1.5v2H13M4.5 7v2M7 7v2" />
        </svg>
        Battery save
      </button>
      <dialog
        ref={dialogRef}
        className="dialog"
        aria-labelledby={titleId}
        onClose={() => {
          setConfirming(false);
        }}
      >
        <h2 id={titleId}>Battery save</h2>
        <p className="dialog__text">
          {program.romName}’s cartridge has a battery, so the game can save. Its saves are kept in
          this browser. A <code>.sav</code> file holds the same bytes, and moves them to and from
          other emulators.
        </p>
        <div className="dialog__actions">
          <button
            type="button"
            onClick={() => {
              const file = session.saveFile();
              if (file !== undefined) {
                download(file.name, file.bytes);
              }
            }}
          >
            Download .sav
          </button>
          <label className="button">
            Load .sav…
            <input
              type="file"
              accept=".sav"
              hidden
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file !== undefined) {
                  close();
                  void file
                    .arrayBuffer()
                    .then((bytes) => session.importSave(file.name, new Uint8Array(bytes)));
                }
              }}
            />
          </label>
          <button
            type="button"
            className="button--danger"
            disabled={confirming}
            onClick={() => {
              setConfirming(true);
            }}
          >
            Erase save…
          </button>
        </div>
        {confirming && (
          <div className="dialog__confirm" role="alert">
            <p>
              Erase the save kept in this browser? The game restarts without it, and this cannot be
              undone. Download it first to keep a copy.
            </p>
            <div className="dialog__actions">
              <button
                type="button"
                className="button--danger"
                onClick={() => {
                  close();
                  void session.eraseSave();
                }}
              >
                Erase save
              </button>
              <button
                type="button"
                onClick={() => {
                  setConfirming(false);
                }}
              >
                Keep it
              </button>
            </div>
          </div>
        )}
        <form method="dialog">
          <button type="submit" className="button--primary">
            Close
          </button>
        </form>
      </dialog>
    </>
  );
}
