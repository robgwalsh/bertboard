import { useEffect, useRef, type ChangeEvent, type ReactElement } from "react";
import { type OpenedFile, filesFromInput } from "../files";

interface FilePickerOptions {
  /** The file types offered, as `<input accept>` takes them; a folder picker ignores it. */
  readonly accept?: string;
  /** Whether it picks a whole folder instead of files. */
  readonly folder?: boolean;
  /** The hidden input's accessible name. */
  readonly label: string;
  readonly onPick: (files: OpenedFile[]) => void;
}

export interface FilePicker {
  /** The hidden `<input type="file">`, to render where it stays mounted while the browser's picker is open. */
  readonly input: ReactElement;
  /** Opens the browser's picker. */
  readonly pick: () => void;
}

/** A hidden file input and a way to open it, for buttons that pick files or a folder. */
export function useFilePicker({
  accept,
  folder = false,
  label,
  onPick,
}: FilePickerOptions): FilePicker {
  const ref = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // React has no prop for picking folders; the DOM property does it.
    if (ref.current !== null) {
      ref.current.webkitdirectory = folder;
    }
  }, [folder]);

  const change = (event: ChangeEvent<HTMLInputElement>) => {
    const list = event.currentTarget.files;
    if (list !== null && list.length > 0) {
      onPick(filesFromInput(list));
    }
    event.currentTarget.value = "";
  };

  return {
    input: (
      <input
        ref={ref}
        type="file"
        accept={folder ? undefined : accept}
        multiple={!folder}
        hidden
        aria-label={label}
        onChange={change}
      />
    ),
    pick: () => {
      ref.current?.click();
    },
  };
}
