import { type FilePicker, useFilePicker } from "./file-picker";
import { useWorkbench } from "./workbench-context";

/** What Open ROM… offers: a ROM, its debug information and sources, or a `.zip` of them. */
const ROM_TYPES = ".nes,.zip,.dbg,.s,.asm,.inc,.cfg,.chr,.dmc";

/**
 * Picks a ROM (with its `.dbg` and sources, if any) and opens it, calling
 * `onPicked` first.
 */
export function useRomPicker(onPicked?: () => void): FilePicker {
  const workbench = useWorkbench();
  return useFilePicker({
    accept: ROM_TYPES,
    label: "A ROM to open",
    onPick: (files) => {
      onPicked?.();
      void workbench.open(files);
    },
  });
}

/** Picks a folder of sources and opens it as a project, calling `onPicked` first. */
export function useProjectPicker(onPicked?: () => void): FilePicker {
  const workbench = useWorkbench();
  return useFilePicker({
    folder: true,
    label: "A project folder to open",
    onPick: (files) => {
      onPicked?.();
      void workbench.open(files);
    },
  });
}
