import type { RegisterGroup } from "../../views/dies/die";

/**
 * Registers as cards: each one's address, name and value, and what each of
 * its fields means now. `only` picks the registers named.
 */
export function Registers({
  group,
  only,
}: {
  readonly group: RegisterGroup;
  readonly only?: readonly string[] | undefined;
}) {
  const rows =
    only === undefined ? group.rows : group.rows.filter(({ name }) => only.includes(name));
  return (
    <section className="register-cards" aria-label={group.title}>
      {rows.map((row) => (
        <div
          key={`${row.address ?? ""}${row.name}`}
          role="group"
          aria-label={row.name}
          className="register-cards__card"
        >
          <p className="register-cards__head">
            {row.address !== undefined && (
              <span className="register-cards__address">{row.address}</span>
            )}
            <span className="register-cards__name">{row.name}</span>
            <span className="register-cards__value">{row.value}</span>
          </p>
          {row.note !== undefined && <p className="register-cards__note">{row.note}</p>}
          {row.fields.length > 0 && (
            <dl className="register-cards__fields">
              {row.fields.map((field) => (
                <div key={`${field.bits}${field.name}`}>
                  <dt>
                    <span className="register-cards__bits">{field.bits}</span> {field.name}
                  </dt>
                  <dd>{field.meaning}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      ))}
    </section>
  );
}
