export default async () => new Response(JSON.stringify({ ok: true, sie_key_present: !!process.env.SIE_API_KEY }), { headers: { "content-type": "application/json" } });
