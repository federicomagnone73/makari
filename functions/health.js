export async function onRequestGet() {
  const body = {
    status: "ok",
    app: "krabbler",
    stateless: true,
    timestamp: new Date().toISOString()
  };

  return new Response(JSON.stringify(body, null, 2), {
    status: 200,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}
