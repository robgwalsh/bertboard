import type { CpuState } from "../../chip-state";
import type { BankWindows } from "../../emulator";
import type { Registers } from "../../trace/events";
import { cpuRegisterTable, type NamePlace } from "../../views/dies/cpu";

interface CpuRegistersProps {
  readonly cpu: CpuState;
  /** The registers before the instruction that holds the selected cycle, to show what it changed. */
  readonly before: Registers | undefined;
  /** Names a code address, for the program counter. */
  readonly name: NamePlace;
  readonly banks: BankWindows;
}

/** The 6502's registers and their values, as a table, for the board's CPU's explanation. */
export function CpuRegisters({ cpu, before, name, banks }: CpuRegistersProps) {
  return (
    <section className="registers-table" aria-label="CPU registers">
      <h3 className="registers-table__title">Registers</h3>
      <table>
        <thead>
          <tr>
            <th scope="col">Register</th>
            <th scope="col">Value</th>
            <th scope="col">Holds</th>
          </tr>
        </thead>
        <tbody>
          {cpuRegisterTable(cpu, before, name, banks).map((row) => (
            <tr key={row.name}>
              <th scope="row">{row.name}</th>
              <td className="registers-table__value">{row.value}</td>
              <td>{row.holds}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
