import { createRoot } from "react-dom/client";
import { asText, useWidget, type Payload } from "./shared";

type SalesRow = { bucket: unknown; revenue: unknown; units: unknown; orders: unknown };

function salesRows(payload: Payload | null): SalesRow[] {
  const rows = payload?.rows;
  return Array.isArray(rows) ? (rows as SalesRow[]) : [];
}

function SalesChart() {
  const { isConnected, error, payload } = useWidget("SalesChart");

  if (!isConnected) {
    return <div className="wrap"><p className="sub">Connecting…</p></div>;
  }
  if (error) {
    return <div className="wrap"><p className="msg error">{error}</p></div>;
  }

  const rows = salesRows(payload);
  if (rows.length === 0) {
    return (
      <div className="wrap">
        <h2 className="title">Sales summary</h2>
        <p className="msg">No sales totals matched this request.</p>
      </div>
    );
  }

  const values = rows.map((row) => Number(row.revenue) || 0);
  const max = Math.max(...values, 0.01);
  const total = values.reduce((sum, value) => sum + value, 0);

  return (
    <div className="wrap">
      <h2 className="title">Sales by {asText(payload?.group)}</h2>
      {rows.map((row, index) => {
        const revenue = values[index]!;
        const width = Math.max(2, Math.round((revenue / max) * 100));
        return (
          <div key={`${asText(row.bucket)}-${index}`} style={{ marginBottom: 10 }}>
            <div className="sub">
              {asText(row.bucket)} — {revenue.toFixed(2)} ({asText(row.units)} units, {asText(row.orders)} orders)
            </div>
            <div
              role="img"
              aria-label={`${asText(row.bucket)}: ${revenue.toFixed(2)} revenue`}
              style={{ background: "var(--line)", borderRadius: 4, height: 10 }}
            >
              <div style={{ width: `${width}%`, background: "var(--accent)", height: "100%", borderRadius: 4 }} />
            </div>
          </div>
        );
      })}
      <p className="sub">Total revenue: {total.toFixed(2)}</p>
    </div>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<SalesChart />);
