// Server-side proxy for POST /produits on ecom-dz.com — keeps ECOM_API_KEY/TOKEN
// off the client. Called from panel4rz to auto-create ecom-dz products for
// new product/variant rows that don't have a ref_article yet.

const ECOM_API_KEY = Deno.env.get("ECOM_API_KEY") || "";
const ECOM_API_TOKEN = Deno.env.get("ECOM_API_TOKEN") || "";
const ECOM_BASE_URL = "https://ecom-dz.com/api_v2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: cors });
  }

  try {
    const body = await req.json();
    const items: { refArticle: string; article: string }[] = Array.isArray(body.items) ? body.items : [];
    if (!items.length) {
      return new Response(JSON.stringify({ success: false, error: "items required" }), {
        status: 400,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }
    if (!ECOM_API_KEY || !ECOM_API_TOKEN) {
      return new Response(JSON.stringify({ success: false, error: "ecom-dz credentials not configured" }), {
        status: 500,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    const results: { refArticle: string; ok: boolean; id?: number; error?: string }[] = [];
    for (const item of items) {
      const refArticle = String(item.refArticle || "").trim();
      const article = String(item.article || "").trim().slice(0, 255);
      if (!refArticle || !article) {
        results.push({ refArticle, ok: false, error: "refArticle and article are required" });
        continue;
      }
      try {
        const res = await fetch(`${ECOM_BASE_URL}/produits`, {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-API-Key": ECOM_API_KEY, "X-API-Token": ECOM_API_TOKEN },
          body: JSON.stringify({ ref_article: refArticle, article }),
        });
        const data = await res.json().catch(() => null);
        if (res.ok && data && data.ref_article) {
          results.push({ refArticle, ok: true, id: data.id });
        } else {
          const errMsg = data?.error?.details?.[0]?.raison || data?.error?.message || data?.error?.code || `http_${res.status}`;
          results.push({ refArticle, ok: false, error: errMsg });
        }
      } catch (e: any) {
        results.push({ refArticle, ok: false, error: e.message || "network_error" });
      }
    }

    return new Response(JSON.stringify({ success: true, results }), {
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ success: false, error: e.message }), {
      status: 500,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }
});
