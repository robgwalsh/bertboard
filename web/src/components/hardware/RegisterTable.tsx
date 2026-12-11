import { Fragment } from "react";
import type { RegisterGroup } from "../../views/dies/die";

/** A block's registers: each one's value, and what each of its fields means now. */
export function RegisterTable({ group }: { readonly group: RegisterGroup }) {
  return (
    <section className="registers-table" aria-label={group.title}>
      <h3 className="registers-table__title">{group.title}</h3>
      <p className="registers-table__summary">{group.summary}</p>
      {group.rows.length > 0 && (
        <table>
          <thead>
            <tr>
              <th scope="col">Address</th>
              <th scope="col">Register</th>
              <th scope="col">Value</th>
              <th scope="col">Meaning</th>
            </tr>
          </thead>
          <tbody>
            {group.rows.map((row) => (
              <Fragment key={`${row.address ?? ""}${row.name}`}>
                <tr className="registers-table__register">
                  <td className="registers-table__address">{row.address ?? ""}</td>
                  <th scope="row">{row.name}</th>
                  <td className="registers-table__value">{row.value}</td>
                  <td className="registers-table__note">{row.note ?? ""}</td>
                </tr>
                {row.fields.map((field) => (
                  <tr key={`${field.bits}${field.name}`} className="registers-table__field">
                    <td className="registers-table__address">{field.bits}</td>
                    <td colSpan={2}>{field.name}</td>
                    <td>{field.meaning}</td>
                  </tr>
                ))}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
