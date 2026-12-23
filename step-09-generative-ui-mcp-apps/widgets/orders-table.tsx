import { createRoot } from "react-dom/client";
import { asText, useWidget, type Payload } from "./shared";

function orderRows(payload: Payload | null): Array<Record<string, unknown>> {
  const orders = payload?.orders;
  return Array.isArray(orders) ? (orders as Array<Record<string, unknown>>) : [];
}

function OrdersTable() {
  const { isConnected, error, payload } = useWidget("OrdersTable");

  if (!isConnected) {
    return <div className="wrap"><p className="sub">Connecting…</p></div>;
  }
  if (error) {
    return <div className="wrap"><p className="msg error">{error}</p></div>;
  }

  const orders = orderRows(payload);
  if (orders.length === 0) {
    return (
      <div className="wrap">
        <h2 className="title">Orders</h2>
        <p className="msg">No orders matched this request.</p>
      </div>
    );
  }

  return (
    <div className="wrap">
      <h2 className="title">Orders</h2>
      <table>
        <thead>
          <tr>
            <th scope="col">Order</th>
            <th scope="col">Date</th>
            <th scope="col">Customer</th>
            <th scope="col">Revenue</th>
            <th scope="col">Units</th>
          </tr>
        </thead>
        <tbody>
          {orders.map((order, index) => (
            <tr key={asText(order.order_id) || index}>
              <td>{asText(order.order_id)}</td>
              <td>{asText(order.order_date)}</td>
              <td>
                <div>{asText(order.customer_name)}</div>
                <div className="sub">{asText(order.customer_email)}</div>
              </td>
              <td>{asText(order.revenue)}</td>
              <td>{asText(order.units)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {payload?.nextCursor ? (
        <p className="sub">More orders are available. Ask for the next page in the chat.</p>
      ) : null}
    </div>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<OrdersTable />);
