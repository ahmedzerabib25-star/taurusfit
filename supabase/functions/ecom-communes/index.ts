// Server-side proxy for GET /communes on ecom-dz.com — keeps ECOM_API_KEY/TOKEN off the client.
// Returns only communes with livrable:true for the requested wilaya.

const ECOM_API_KEY = Deno.env.get("ECOM_API_KEY")!;
const ECOM_API_TOKEN = Deno.env.get("ECOM_API_TOKEN")!;
const ECOM_BASE_URL = "https://ecom-dz.com/api_v2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
};

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: cors });
  }

  try {
    const idWilaya = new URL(req.url).searchParams.get("id_wilaya");
    if (!idWilaya || !/^\d+$/.test(idWilaya)) {
      return new Response(JSON.stringify({ success: false, error: "id_wilaya (int) is required" }), {
        status: 400,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    const res = await fetch(`${ECOM_BASE_URL}/communes?id_wilaya=${idWilaya}`, {
      headers: { "X-API-Key": ECOM_API_KEY, "X-API-Token": ECOM_API_TOKEN },
    });
    const data = await res.json();

    if (!res.ok) {
      return new Response(JSON.stringify({ success: false, error: data?.error?.code || "ecom_dz_error" }), {
        status: res.status,
        headers: { ...cors, "Content-Type": "application/json" },
      });
    }

    const communes = (Array.isArray(data) ? data : [])
      .filter((c: any) => c.livrable === true)
      .map((c: any) => ({ commune: c.commune, codePostal: c.code_postal }));

    return new Response(JSON.stringify({ success: true, communes }), {
      headers: { ...cors, "Content-Type": "application/json" },
    });
  } catch (e: any) {
    return new Response(JSON.stringify({ success: false, error: e.message }), {
      status: 500,
      headers: { ...cors, "Content-Type": "application/json" },
    });
  }
});
