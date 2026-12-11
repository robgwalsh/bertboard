import type { Reference } from "../../boards/types";

/** The pages some facts came from, as links. */
export function Sources({ references }: { readonly references: readonly Reference[] }) {
  return (
    <ul>
      {references.map((reference) => (
        <li key={reference.url}>
          <a href={reference.url} target="_blank" rel="noreferrer">
            {reference.label}
          </a>
        </li>
      ))}
    </ul>
  );
}
