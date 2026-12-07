// Sends the restaurant owner an email for every table booking and delivery order.
const TYPES = { dine: "Table booking", delivery: "Delivery order" };
const hits = new Map(); // simple per-IP throttle (per instance)

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const clean = (s, max) => (typeof s === "string" ? s.replace(/[\r\n]+/g, " ").trim().slice(0, max) : "");

export default async (req, context) => {
  const url = new URL(req.url);
  if (url.pathname !== "/api/notify") return new Response("Not found", { status: 404 });
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });

  const now = Date.now();
  const ip = context.ip || "unknown";
  const recent = (hits.get(ip) || []).filter((t) => now - t < 10 * 60 * 1000);
  if (recent.length >= 10) return Response.json({ ok: false, error: "Too many requests" }, { status: 429 });
  recent.push(now);
  hits.set(ip, recent);

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ ok: false, error: "Invalid JSON" }, { status: 400 });
  }

  const type = body?.type;
  const restaurant = clean(body?.restaurant, 80);
  const ref = clean(body?.ref, 40);
  const message = typeof body?.message === "string" ? body.message.slice(0, 6000) : "";
  if (!TYPES[type] || !restaurant || !ref || !message.trim()) {
    return Response.json({ ok: false, error: "Missing details" }, { status: 400 });
  }

  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.OWNER_EMAIL;
  if (!apiKey || !to) {
    console.error("RESEND_API_KEY or OWNER_EMAIL is not set");
    return Response.json({ ok: false, error: "Email not configured" }, { status: 500 });
  }

  const subject = `${TYPES[type]} ${ref} – ${restaurant}`;
  const html = `<div style="font-family:system-ui,Arial,sans-serif;max-width:560px">
<h2 style="margin:0 0 4px">${esc(TYPES[type])}</h2>
<p style="margin:0 0 16px;color:#555">${esc(restaurant)} · Reference <b>${esc(ref)}</b></p>
<pre style="white-space:pre-wrap;font:15px/1.5 system-ui,Arial,sans-serif;background:#f6f4ef;padding:16px;border-radius:8px">${esc(message)}</pre>
<p style="color:#888;font-size:12px">Sent from the Aarya website.</p></div>`;

  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: process.env.RESEND_FROM || "Aarya Orders <onboarding@resend.dev>",
      to: [to],
      subject,
      html,
      text: `${TYPES[type]} – ${restaurant} – ${ref}\n\n${message}`,
    }),
  });

  if (!res.ok) {
    console.error("Resend error", res.status, (await res.text()).slice(0, 500));
    return Response.json({ ok: false, error: "Email failed" }, { status: 502 });
  }
  return Response.json({ ok: true });
};

export const config = { path: "/api/notify" };
