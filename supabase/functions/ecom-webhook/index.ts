import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

// Receives delivery status updates pushed by ecom-dz.com (PUT /webhook subscription).
// Auth is via HMAC signature (X-Webhook-Signature), NOT a Supabase JWT — this
// function must be deployed with verify_jwt=false.

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const ECOM_WEBHOOK_SECRET = Deno.env.get("ECOM_WEBHOOK_SECRET") || "";
const TELEGRAM_BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") || "";
const TELEGRAM_CHAT_ID = Deno.env.get("TELEGRAM_CHAT_ID") || "";

const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

// From GET /situations on ecom-dz.com (fetched live, not guessed).
const DELIVERED_IDS = new Set([7]);            // Livrée
const CANCELED_IDS = new Set([5, 6, 18]);       // Annuler, Annuler x3, Commande Annuler
const CONFIRMED_IDS = new Set([19]);            // Commande Confirmée
const IN_PROGRESS_IDS = new Set([23, 24, 25, 26, 27]); // Retour de Dispatche, Retour Navette, Au Bureau, Sortir en livraison, Dispatcher

async function sendTelegram(message: string) {
  try {
    await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text: message, parse_mode: "HTML" }),
    });
  } catch (_) { /* silent */ }
}

async function verifySignature(secret: string, rawBody: string, header: string): Promise<boolean> {
  if (!header.startsWith("sha256=")) return false;
  const expectedHex = header.slice(7).toLowerCase();
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sigBuf = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody));
  const computedHex = Array.from(new Uint8Array(sigBuf)).map((b) => b.toString(16).padStart(2, "0")).join("");
  if (computedHex.length !== expectedHex.length) return false;
  let diff = 0;
  for (let i = 0; i < computedHex.length; i++) diff |= computedHex.charCodeAt(i) ^ expectedHex.charCodeAt(i);
  return diff === 0;
}

// Restocks order items (direction +1) — mirrors submit-order's adjustStock,
// duplicated here since edge functions don't share code across deploys.
async function restockItems(items: any[]) {
  for (const item of items || []) {
    if (!item.productId) continue;
    const qty = Number(item.qty) || 1;
    const itemVariantLabel = String(item.variant || "").trim().toLowerCase();
    const itemFlavor = String(item.flavor || "").trim();

    const { data: rows } = await sb.from("products").select("*").eq("id", item.productId).limit(1);
    if (!rows || rows.length === 0) continue;
    const prod = rows[0];
    const variants: any[] = prod.variants || [];
    const flavors: any[] = prod.flavors || [];

    let matchedIdx = -1;
    if (itemVariantLabel && variants.length > 0) {
      matchedIdx = variants.findIndex((v: any) => {
        if (typeof v !== "object") return String(v).toLowerCase() === itemVariantLabel;
        const vLabel = v.weight
          ? `${v.weight}${v.unit || ""}`.trim().toLowerCase()
          : String(v.label || v.name || "").trim().toLowerCase();
        return vLabel === itemVariantLabel;
      });
    }

    if (matchedIdx >= 0) {
      const v = variants[matchedIdx];
      if (itemFlavor && v.flavorStock && v.flavorStock[itemFlavor] !== undefined) {
        v.flavorStock[itemFlavor] = (Number(v.flavorStock[itemFlavor]) || 0) + qty;
        v.stock = Object.values(v.flavorStock).reduce((s: number, q: any) => s + Number(q), 0);
      } else {
        v.stock = (Number(v.stock) || 0) + qty;
      }
      const newGlobal = variants.reduce((s: number, vv: any) => s + (typeof vv === "object" ? Number(vv.stock) || 0 : 0), 0);
      await sb.from("products").update({ variants, stock: newGlobal }).eq("id", item.productId);
      continue;
    }

    let updatedFlavors = flavors;
    if (itemFlavor) {
      updatedFlavors = flavors.map((f: any) => {
        const fName = typeof f === "object" ? String(f.name || "") : String(f);
        if (fName.toLowerCase() === itemFlavor.toLowerCase()) {
          return { ...f, qty: (Number(f.qty) || 0) + qty };
        }
        return f;
      });
      await sb.from("products").update({ flavors: updatedFlavors }).eq("id", item.productId);
    }
    const newStock = (Number(prod.stock) || 0) + qty;
    await sb.from("products").update({ stock: newStock }).eq("id", item.productId);
  }
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") {
    return new Response("Method Not Allowed", { status: 405 });
  }

  const rawBody = await req.text();
  const sigHeader = req.headers.get("X-Webhook-Signature") || "";
  const eventId = req.headers.get("X-Webhook-Id") || "";

  if (!ECOM_WEBHOOK_SECRET || !(await verifySignature(ECOM_WEBHOOK_SECRET, rawBody, sigHeader))) {
    return new Response(JSON.stringify({ error: "invalid signature" }), {
      status: 401,
      headers: { "Content-Type": "application/json" },
    });
  }

  // Dedup: X-Webhook-Id may be delivered more than once. Claim it now; if
  // processing below fails we release the claim so a real retry can reprocess.
  let claimed = false;
  if (eventId) {
    const { error: insertErr } = await sb.from("ecom_webhook_events").insert({ id: eventId });
    if (insertErr) {
      // Unique violation → already successfully processed this event.
      return new Response(JSON.stringify({ ok: true, duplicate: true }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    claimed = true;
  }

  let payload: any;
  try {
    payload = JSON.parse(rawBody);
  } catch (_) {
    if (claimed) await sb.from("ecom_webhook_events").delete().eq("id", eventId);
    return new Response("Bad Request", { status: 400 });
  }

  try {
    const tracking = payload.tracking;
    if (!tracking) {
      return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
    }

    const { data: rows } = await sb.from("orders").select("id, items, status, ecom_locked").eq("ecom_tracking", tracking).limit(1);
    const order = rows && rows[0];
    if (!order) {
      return new Response(JSON.stringify({ ok: true, unmatched: true }), { status: 200, headers: { "Content-Type": "application/json" } });
    }

    const idSituation = Number(payload.id_situation);
    const situationText = String(payload.situation || "");
    const etatText = String(payload.etat_logistique || "");

    const update: Record<string, unknown> = { ecom_situation: situationText, ecom_etat_logistique: etatText };

    let mappedStatus: string | null = null;
    if (DELIVERED_IDS.has(idSituation)) mappedStatus = "delivered";
    else if (CANCELED_IDS.has(idSituation)) mappedStatus = "canceled";
    else if (CONFIRMED_IDS.has(idSituation)) mappedStatus = "confirmed";
    else if (IN_PROGRESS_IDS.has(idSituation)) mappedStatus = "chez_livreur";

    // Only a recognized real transition updates status and locks manual edits —
    // informational pings (call attempts, SMS sent, etc.) are stored but don't
    // touch status.
    if (mappedStatus) {
      update.status = mappedStatus;
      update.ecom_locked = true;
    }

    await sb.from("orders").update(update).eq("id", order.id);

    if (mappedStatus === "canceled" && order.status !== "canceled") {
      await restockItems(Array.isArray(order.items) ? order.items : []);
      await sendTelegram(
        `↩️ <b>Order canceled by ecom-dz — restocked</b>\nOrder #${order.id.slice(-8)}\nTracking: ${tracking}\nReason: ${situationText || "unknown"}`
      );
    } else if (mappedStatus === "delivered") {
      await sendTelegram(`✅ <b>Order delivered!</b>\nOrder #${order.id.slice(-8)}\nTracking: ${tracking}`);
    }

    return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } });
  } catch (e: any) {
    // Release the dedup claim so ecom-dz's retry actually reprocesses this event.
    if (claimed) await sb.from("ecom_webhook_events").delete().eq("id", eventId);
    return new Response(JSON.stringify({ ok: false, error: e.message }), {
      status: 500,
      headers: { "Content-Type": "application/json" },
    });
  }
});
