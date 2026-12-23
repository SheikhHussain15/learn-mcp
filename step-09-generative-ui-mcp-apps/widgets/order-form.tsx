import { useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { asText, useWidget } from "./shared";

type Item = { productName: string; quantity: string };

function OrderForm() {
  const { app, isConnected, error: connectionError, payload } = useWidget("OrderForm");
  const [customerEmail, setCustomerEmail] = useState("");
  const [orderDate, setOrderDate] = useState(new Date().toISOString().slice(0, 10));
  const [items, setItems] = useState<Item[]>([{ productName: "", quantity: "1" }]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Record<string, unknown> | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!app) return;
    setBusy(true);
    setSubmitError(null);
    setResult(null);
    try {
      // The host sends this call as the signed-in user; the server validates it.
      const reply = await app.callServerTool({
        name: "create_order",
        arguments: {
          customerEmail: customerEmail.trim(),
          orderDate,
          items: items.map((item) => ({
            productName: item.productName.trim(),
            quantity: Number(item.quantity),
          })),
        },
      });
      if (reply.isError) {
        const text = reply.content?.find((part) => part.type === "text")?.text;
        setSubmitError(text ?? "The order was not created. Check the chat reply for details.");
        return;
      }
      const structured = reply.structuredContent as Record<string, unknown> | undefined;
      setResult(structured ?? { summary: "Order created." });
    } catch (cause) {
      setSubmitError(cause instanceof Error ? cause.message : "Could not submit the order.");
    } finally {
      setBusy(false);
    }
  }

  if (!isConnected) {
    return <div className="wrap"><p className="sub">Connecting…</p></div>;
  }

  const completed = result ?? (payload?.orderId ? (payload as Record<string, unknown>) : null);

  return (
    <div className="wrap">
      <h2 className="title">New order</h2>
      {completed ? (
        <div className="msg">
          <p>{asText(completed.summary ?? `Created order ${asText(completed.orderId)}.`)}</p>
          <p className="sub">Total: {asText(completed.total)} · Items: {asText(completed.itemCount)}</p>
        </div>
      ) : null}
      {submitError ? <p className="msg error">{submitError}</p> : null}
      {connectionError ? <p className="msg error">{connectionError}</p> : null}
      <form onSubmit={submit}>
        <p>
          <label>Customer email<br />
            <input type="email" required value={customerEmail} onChange={(e) => setCustomerEmail(e.target.value)} />
          </label>
        </p>
        <p>
          <label>Order date<br />
            <input type="date" required value={orderDate} onChange={(e) => setOrderDate(e.target.value)} />
          </label>
        </p>
        <p className="sub">Products (prices come from the catalog on the server)</p>
        {items.map((item, index) => (
          <p key={index}>
            <label>
              Product {index + 1}<br />
              <input
                required
                value={item.productName}
                placeholder="Product name"
                onChange={(e) => {
                  const next = [...items];
                  next[index] = { ...item, productName: e.target.value };
                  setItems(next);
                }}
              />
            </label>{" "}
            <label>
              Qty<br />
              <input
                type="number"
                min="1"
                step="1"
                required
                value={item.quantity}
                onChange={(e) => {
                  const next = [...items];
                  next[index] = { ...item, quantity: e.target.value };
                  setItems(next);
                }}
              />
            </label>{" "}
            {items.length > 1 ? (
              <button type="button" onClick={() => setItems(items.filter((_, i) => i !== index))}>Remove</button>
            ) : null}
          </p>
        ))}
        {items.length < 5 ? (
          <p><button type="button" onClick={() => setItems([...items, { productName: "", quantity: "1" }])}>Add product</button></p>
        ) : null}
        <p><button type="submit" disabled={busy || !app}>{busy ? "Submitting…" : "Create order"}</button></p>
      </form>
    </div>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<OrderForm />);
