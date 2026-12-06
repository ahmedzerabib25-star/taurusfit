import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const TELEGRAM_BOT_TOKEN = Deno.env.get("TELEGRAM_BOT_TOKEN") || "";
const TELEGRAM_CHAT_ID = Deno.env.get("TELEGRAM_CHAT_ID") || "";
const ECOM_API_KEY = Deno.env.get("ECOM_API_KEY") || "";
const ECOM_API_TOKEN = Deno.env.get("ECOM_API_TOKEN") || "";
const ECOM_BASE_URL = "https://ecom-dz.com/api_v2";
const GOOGLE_SHEETS_WEBHOOK_URL = Deno.env.get("GOOGLE_SHEETS_WEBHOOK_URL") ||
  "https://script.google.com/macros/s/AKfycbz6NiJwraBUx2sUsHVoKIZDJg7_lNjJYa9gSfcTMvO2cOz6mqu32TDXkEmnKgYOSEvU7Q/exec";

const sb = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

async function sendTelegram(message: string) {
  try {
    await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: TELEGRAM_CHAT_ID, text: message, parse_mode: "HTML" }),
    });
  } catch (_) { /* silent */ }
}

async function sendToSheet(order: any) {
  if (!GOOGLE_SHEETS_WEBHOOK_URL) return;
  try {
    const itemsArr: any[] = order.items || [];
    await fetch(GOOGLE_SHEETS_WEBHOOK_URL, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nomComplet: `${order.firstName || ""} ${order.lastName || ""}`.trim(),
        num: order.phone || "",
        article: itemsArr.map((it) => it.name).join(" + "),
        quantite: itemsArr.map((it) => it.qty).join(" + "),
        adresse: order.address || "",
        wilaya: order.wilaya || "",
        commune: order.commune || "",
        totalARamasser: order.total || 0,
        idExterne: order.id,
        stopdesk: order.deliveryType === "office" ? `${order.wilaya || ""} ${order.commune || ""}`.trim() : "",
        refArticle: itemsArr.map((it) => it.productId).join(" + "),
        date: new Date().toLocaleDateString("fr-DZ"),
        variante: itemsArr.map((it) => [it.variant, it.flavor].filter(Boolean).join(" / ")).join(" + "),
      }),
    });
  } catch (_) { /* silent */ }
}

function normalizePhone(raw: string): string {
  const digits = String(raw || "").replace(/\D/g, "");
  if (digits.startsWith("213")) return "0" + digits.slice(3);
  if (!digits.startsWith("0")) return "0" + digits;
  return digits;
}

// Creates the colis on ecom-dz.com for a single-item order and writes the
// result (tracking / error) back onto the order row. Multi-item orders and
// items with no mapped ref_article are skipped, not sent, per current scope.
async function sendToEcomDz(order: {
  id: string; firstName: string; lastName: string; phone: string; address: string;
  idWilaya: number | null; commune: string; codeStopdesk: string; deliveryType: string;
  items: any[]; total: number;
}) {
  const update = (fields: Record<string, unknown>) =>
    sb.from("orders").update(fields).eq("id", order.id);

  if (!order.idWilaya) {
    await update({ ecom_status: "skipped", ecom_error: "missing id_wilaya" });
    return;
  }

  if (!Array.isArray(order.items) || order.items.length !== 1) {
    await update({ ecom_status: "skipped", ecom_error: "multi_item_order" });
    return;
  }

  const item = order.items[0];
  let refArticle = "";
  if (item.productId) {
    const { data: rows } = await sb.from("products").select("variants, ref_article").eq("id", item.productId).limit(1);
    const row = rows && rows[0] ? rows[0] : null;
    const variants: any[] = row ? (row.variants || []) : [];
    const itemVariantLabel = String(item.variant || "").trim().toLowerCase();
    const match = variants.find((v: any) => {
      const vLabel = String(v.labelEn || v.label || "").trim().toLowerCase();
      return vLabel === itemVariantLabel;
    });
    refArticle = match && match.refArticle
      ? String(match.refArticle).trim()
      : (!variants.length && row?.ref_article ? String(row.ref_article).trim() : "");
  }

  if (!refArticle) {
    await update({ ecom_status: "skipped", ecom_error: "no ecom-dz ref_article mapped for this variant" });
    await sendTelegram(
      `⚠️ <b>Delivery not auto-sent</b>\nOrder #${order.id.slice(-8)} — no ecom-dz ref_article mapped for "${item.name || ""}"${item.variant ? " (" + item.variant + ")" : ""}.\nCreate this product/variant on ecom-dz, then add its ref_article in the admin panel.`
    );
    return;
  }

  if (!ECOM_API_KEY || !ECOM_API_TOKEN) {
    await update({ ecom_status: "failed", ecom_error: "ecom-dz credentials not configured" });
    return;
  }

  const isStopdesk = order.deliveryType === "office";
  const colis: Record<string, unknown> = {
    nom_complet: `${order.firstName} ${order.lastName}`.trim().slice(0, 60),
    mobile_1: normalizePhone(order.phone),
    id_wilaya: order.idWilaya,
    stopdesk: isStopdesk ? 1 : 0,
    ref_article: refArticle,
    quantite: Number(item.qty) || 1,
    total: Number(order.total) || 0,
    id_externe: order.id,
    confirmee: 0,
  };
  if (isStopdesk) colis.code_stopdesk = order.codeStopdesk;
  else colis.commune = order.commune;
  if (order.address) colis.adresse = String(order.address).slice(0, 100);

  try {
    const res = await fetch(`${ECOM_BASE_URL}/colis`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-API-Key": ECOM_API_KEY, "X-API-Token": ECOM_API_TOKEN },
      body: JSON.stringify([colis]),
    });
    const data = await res.json().catch(() => null);

    if (!res.ok || !data) {
      const errCode = data?.error?.code || `http_${res.status}`;
      await update({ ecom_status: "failed", ecom_error: errCode });
      await sendTelegram(`🚨 <b>ecom-dz order creation failed</b>\nOrder #${order.id.slice(-8)}: ${errCode}`);
      return;
    }

    const result = Array.isArray(data.resultats) ? data.resultats[0] : null;
    if (result && result.ok) {
      await update({ ecom_status: "sent", ecom_tracking: result.tracking || "", ecom_error: "" });
    } else {
      const reason = result?.erreur || "unknown_error";
      await update({ ecom_status: "failed", ecom_error: reason });
      await sendTelegram(`🚨 <b>ecom-dz order creation failed</b>\nOrder #${order.id.slice(-8)}: ${reason}`);
    }
  } catch (e: any) {
    await update({ ecom_status: "failed", ecom_error: e.message || "network_error" });
    await sendTelegram(`🚨 <b>ecom-dz order creation failed</b>\nOrder #${order.id.slice(-8)}: ${e.message || "network_error"}`);
  }
}

// Port of _adjustStock from code.gs (direction: -1 deduct, +1 restore)
async function adjustStock(items: any[], direction: number) {
  if (!items || items.length === 0) return;

  for (const item of items) {
    if (!item.productId) continue;
    const qty = Number(item.qty) || 1;
    const itemVariantLabel = String(item.variant || "").trim().toLowerCase();
    const itemFlavor = String(item.flavor || "").trim();

    const { data: rows } = await sb.from("products").select("*").eq("id", item.productId).limit(1);
    if (!rows || rows.length === 0) continue;
    const prod = rows[0];
    const variants: any[] = prod.variants || [];
    const flavors: any[] = prod.flavors || [];

    // Try new system: match variant by label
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
        v.flavorStock[itemFlavor] = Math.max(0, (Number(v.flavorStock[itemFlavor]) || 0) + direction * qty);
        v.stock = Object.values(v.flavorStock).reduce((s: number, q: any) => s + Number(q), 0);
        if (direction < 0 && v.flavorStock[itemFlavor] === 0) {
          await sendTelegram(`⚠️ <b>Out of Stock!</b>\n📦 ${prod.name} – ${itemFlavor} (${itemVariantLabel}) is now out of stock.`);
        }
      } else {
        v.stock = Math.max(0, (Number(v.stock) || 0) + direction * qty);
        if (direction < 0 && v.stock === 0) {
          await sendTelegram(`⚠️ <b>Out of Stock!</b>\n📦 ${prod.name} (${itemVariantLabel}) is now out of stock.`);
        }
      }
      const newGlobal = variants.reduce((s: number, vv: any) => s + (typeof vv === "object" ? Number(vv.stock) || 0 : 0), 0);
      await sb.from("products").update({ variants, stock: newGlobal }).eq("id", item.productId);
      continue;
    }

    // Fallback: old system
    let updatedFlavors = flavors;
    if (itemFlavor) {
      let changed = false;
      updatedFlavors = flavors.map((f: any) => {
        const fName = typeof f === "object" ? String(f.name || "") : String(f);
        if (fName.toLowerCase() === itemFlavor.toLowerCase()) {
          changed = true;
          return { ...f, qty: Math.max(0, (Number(f.qty) || 0) + direction * qty) };
        }
        return f;
      });
      if (changed) {
        await sb.from("products").update({ flavors: updatedFlavors }).eq("id", item.productId);
      }
    }
    const newStock = Math.max(0, (Number(prod.stock) || 0) + direction * qty);
    await sb.from("products").update({ stock: newStock }).eq("id", item.productId);
    if (direction < 0 && newStock === 0) {
      await sendTelegram(`⚠️ <b>Out of Stock!</b>\n📦 ${prod.name}${itemFlavor ? " – " + itemFlavor : ""} is now out of stock.`);
    }
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: cors });
  }

  try {
    const body = await req.json();
    const {
      action, firstName, lastName, phone, address, wilaya, commune,
      idWilaya, codeStopdesk,
      deliveryType, deliveryCost, promoCode, promoDiscount,
      items, subtotal, total,
    } = body;

    // Server-side promo re-validation
    if (promoCode) {
      const codes = String(promoCode).split(",").map((c: string) => c.trim().toUpperCase()).filter(Boolean);
      for (const code of codes) {
        const { data: promoRows } = await sb.from("promo_codes").select("*").ilike("code", code).limit(1);
        if (!promoRows || promoRows.length === 0) continue;
        const pr = promoRows[0];
        if (pr.status !== "active") {
          return new Response(JSON.stringify({ success: false, error: `Promo code ${code} is no longer active.` }), {
            headers: { ...cors, "Content-Type": "application/json" },
          });
        }
        if (pr.expiry) {
          const exp = new Date(pr.expiry);
          exp.setHours(23, 59, 59, 999);
          if (exp < new Date()) {
            return new Response(JSON.stringify({ success: false, error: `Promo code ${code} has expired.` }), {
              headers: { ...cors, "Content-Type": "application/json" },
            });
          }
        }
        if (pr.max_uses && Number(pr.uses) >= Number(pr.max_uses)) {
          return new Response(JSON.stringify({ success: false, error: `Promo code ${code} has reached its usage limit.` }), {
            headers: { ...cors, "Content-Type": "application/json" },
          });
        }
      }
    }

    const id = Date.now().toString();
    const source = action === "submitCartOrder" ? "checkout" : "product-detail";

    const { error: insertErr } = await sb.from("orders").insert({
      id,
      source,
      first_name: firstName || "",
      last_name: lastName || "",
      phone: phone || "",
      address: address || "",
      wilaya: wilaya || "",
      commune: commune || "",
      id_wilaya: Number(idWilaya) || null,
      code_stopdesk: codeStopdesk || "",
      delivery_type: deliveryType || "",
      delivery_cost: Number(deliveryCost) || 0,
      promo_code: promoCode || "",
      promo_discount: Number(promoDiscount) || 0,
      items: items || [],
      subtotal: Number(subtotal) || 0,
      total: Number(total) || 0,
      status: "waiting",
      created_at: new Date().toISOString(),
    });

    if (insertErr) {
      return new Response(JSON.stringify({ success: false, error: insertErr.message }), {
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    // Increment promo uses
    if (promoCode) {
      const codes = String(promoCode).split(",").map((c: string) => c.trim().toUpperCase()).filter(Boolean);
      for (const code of codes) {
        const { data: promoRows } = await sb.from("promo_codes").select("id, uses").ilike("code", code).limit(1);
        if (promoRows && promoRows.length > 0) {
          await sb.from("promo_codes").update({ uses: (Number(promoRows[0].uses) || 0) + 1 }).eq("id", promoRows[0].id);
        }
      }
    }

    // Deduct stock
    await adjustStock(items || [], -1);

    // Create the colis on ecom-dz.com (single-item orders with a mapped ref_article only)
    await sendToEcomDz({
      id, firstName: firstName || "", lastName: lastName || "", phone: phone || "", address: address || "",
      idWilaya: Number(idWilaya) || null, commune: commune || "", codeStopdesk: codeStopdesk || "",
      deliveryType: deliveryType || "", items: items || [], total: Number(total) || 0,
    });

    // Google Sheets sync
    await sendToSheet({
      id, firstName, lastName, phone, address, wilaya, commune,
      deliveryType, total, items,
    });

    // Telegram notification
    const orderItems: any[] = items || [];
    const itemLines = orderItems.map((it: any) =>
      `  • ${it.name}${it.flavor ? " – " + it.flavor : ""}${it.variant ? " (" + it.variant + ")" : ""} x${it.qty}`
    ).join("\n");
    const promoLine = promoCode
      ? `🎟️ Promo: ${promoCode} (-${promoDiscount || 0} DA)\n`
      : "🎟️ No promo code\n";
    const now = new Date();
    const timeStr = now.toLocaleString("fr-DZ", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    const totalItems = orderItems.reduce((s: number, it: any) => s + (Number(it.qty) || 1), 0);
    await sendTelegram(
      `🛒 <b>New Order!</b>\n` +
      `🕐 ${timeStr}\n` +
      `📱 Source: ${source === "checkout" ? "Cart" : "Product page"}\n` +
      `👤 ${firstName || ""} ${lastName || ""}\n` +
      `📞 ${phone || ""}\n` +
      `📍 ${wilaya || ""} – ${commune || ""}\n` +
      `📦 ${deliveryType || ""}\n` +
      `🛍️ Items: ${totalItems}\n\n` +
      `${itemLines}\n\n` +
      `🏷️ Products: ${subtotal || 0} DA\n` +
      `🚚 Delivery: ${deliveryCost || 0} DA\n` +
      promoLine +
      `💰 Total: ${total || 0} DA`
    );

    return new Response(JSON.stringify({ success: true, id }), {
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ success: false, error: e.message }), {
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }
});
