import { createContext, use, useSyncExternalStore } from "react";
import type { Library, LibraryState } from "../library/store";

export const LibraryContext = createContext<Library | undefined>(undefined);

/** The Game Browser's store: the games made here and the user's library. */
export function useLibrary(): Library {
  const library = use(LibraryContext);
  if (library === undefined) {
    throw new Error("useLibrary needs a LibraryContext provider");
  }
  return library;
}

/** The library's state, re-rendering whenever it changes. */
export function useLibraryState(): LibraryState {
  const library = useLibrary();
  return useSyncExternalStore(library.subscribe, library.getState);
}
