import type { ReactNode } from "react";

export type DetailTableRow = {
  label: ReactNode;
  value: ReactNode;
};

export type DetailTableGroup = {
  label: ReactNode;
  rows: DetailTableRow[];
};

/** Two-column facts table with category header rows. */
export function DetailTable({ groups }: { groups: DetailTableGroup[] }) {
  const visible = groups.filter((group) => group.rows.length > 0);
  if (!visible.length) return null;
  return (
    <table className="processing-detail-table grouped-detail-table">
      {visible.map((group, groupIndex) => (
        <tbody key={groupIndex}>
          <tr className="processing-detail-group">
            <th colSpan={2}>{group.label}</th>
          </tr>
          {group.rows.map((row, rowIndex) => (
            <tr key={rowIndex}>
              <th scope="row">{row.label}</th>
              <td>{row.value}</td>
            </tr>
          ))}
        </tbody>
      ))}
    </table>
  );
}
