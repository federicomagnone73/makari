function computeConfidence(card, { name, number, hp }) {
  let score = 0;
  let maxWeight = 0;

  if (name) {
    maxWeight += 50;
    const targetName = name.toLowerCase();
    const cardName = (card.name || "").toLowerCase();
    if (cardName === targetName) score += 50;
    else if (cardName.includes(targetName)) score += 35;
  }

  if (number) {
    maxWeight += 35;
    const targetNum = number.toLowerCase().trim();
    const cardNum = String(card.number || "").toLowerCase().trim();
    const cardId = String(card.id || "").toLowerCase().trim();
    const numPrefix = targetNum.split("/")[0];

    if (cardId === targetNum || cardNum === targetNum) score += 35;
    else if (cardNum === numPrefix || cardId.endsWith(`-${numPrefix}`)) score += 28;
  }

  if (hp) {
    maxWeight += 15;
    if (String(card.hp || "").trim() === String(hp).trim()) score += 15;
  }

  if (maxWeight === 0) return 50;
  return Math.min(100, Math.round((score / maxWeight) * 100));
}

export async function onRequestGet(context) {
  const url = new URL(context.request.url);
  const name = (url.searchParams.get("name") || "").trim();
  const number = (url.searchParams.get("number") || "").trim();
  const hp = (url.searchParams.get("hp") || "").trim();

  if (!name && !number && !hp) {
    return new Response(
      JSON.stringify({ error: "Specificare almeno un parametro: name, number oppure hp." }),
      { status: 400, headers: { "Content-Type": "application/json" } }
    );
  }

  const queryParts = [];
  if (name) {
    const safeName = name.replace(/"/g, "");
    queryParts.push(`name:"*${safeName}*"`);
  }
  if (number) {
    const numPrefix = number.split("/")[0].replace(/"/g, "");
    if (numPrefix.includes("-")) {
      queryParts.push(`id:"${numPrefix}"`);
    } else {
      queryParts.push(`number:"${numPrefix}"`);
    }
  }
  if (hp && /^\d+$/.test(hp)) {
    queryParts.push(`hp:${hp}`);
  }

  const apiUrl = new URL("https://api.pokemontcg.io/v2/cards");
  apiUrl.searchParams.set("pageSize", "12");
  if (queryParts.length > 0) {
    apiUrl.searchParams.set("q", queryParts.join(" "));
  }

  const headers = { Accept: "application/json" };
  if (context.env && context.env.POKEMON_TCG_API_KEY) {
    headers["X-Api-Key"] = context.env.POKEMON_TCG_API_KEY;
  }

  try {
    const upstream = await fetch(apiUrl.toString(), { headers });
    if (!upstream.ok) {
      return new Response(
        JSON.stringify({ error: `Errore dal database Pokémon TCG (${upstream.status}).` }),
        { status: 502, headers: { "Content-Type": "application/json" } }
      );
    }

    const payload = await upstream.json();
    const rawCards = Array.isArray(payload.data) ? payload.data : [];

    const candidates = rawCards
      .map((card) => ({
        id: card.id,
        name: card.name,
        number: card.number,
        hp: card.hp || null,
        rarity: card.rarity || null,
        setName: card.set ? card.set.name : null,
        image: (card.images && (card.images.small || card.images.large)) || null,
        confidence: computeConfidence(card, { name, number, hp })
      }))
      .sort((a, b) => b.confidence - a.confidence);

    return new Response(JSON.stringify({ candidates }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  } catch (err) {
    return new Response(
      JSON.stringify({ error: `Impossibile contattare il database online: ${err.message}` }),
      { status: 500, headers: { "Content-Type": "application/json" } }
    );
  }
}
