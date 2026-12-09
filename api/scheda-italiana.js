// GET /api/scheda-italiana?titolo=…[&edizione=…]   oppure   ?id=<AnimeClickID>
//
// La scheda italiana di una serie letta da AnimeClick, per «Compila dal
// titolo»: trama in italiano, editore, prezzo di copertina, copertina del
// volume 1 italiano. Il perché sta qui (Vercel) e non nel backend è in
// `server/animeclick.js`: da Render AnimeClick risponde 403.
//
// Solo lettura, nessun dato nostro: la risposta si tiene in cache sulla rete di
// Vercel per un giorno, così la stessa ricerca non torna a bussare ad AnimeClick.

import { AnimeClickRifiuta, schedaItaliana } from "../server/animeclick.js";

const testo = (v, massimo) => String(Array.isArray(v) ? v[0] : v ?? "").trim().slice(0, massimo);

export default async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    return res.status(405).json({ error: "Solo GET" });
  }

  const titolo = testo(req.query.titolo, 120);
  const edizione = testo(req.query.edizione, 60) || null;
  const id = testo(req.query.id, 9);

  if (id && !/^\d{1,9}$/.test(id)) return res.status(400).json({ error: "id non valido" });
  if (!id && titolo.length < 2) return res.status(400).json({ error: "Serve un titolo" });

  try {
    const scheda = await schedaItaliana({ titolo, id: id || null, edizione });

    // Il «non trovato» si ricorda meno: una serie appena annunciata può comparire domani.
    res.setHeader(
      "Cache-Control",
      scheda.trovato ? "public, s-maxage=86400, stale-while-revalidate=86400" : "public, s-maxage=21600"
    );

    return res.status(200).json(scheda);
  } catch (err) {
    console.error("AnimeClick:", err.message);

    res.setHeader("Cache-Control", "no-store");

    return res.status(err instanceof AnimeClickRifiuta ? 503 : 502).json({
      error: err instanceof AnimeClickRifiuta ? "AnimeClick ha rifiutato la richiesta" : "AnimeClick non ha risposto"
    });
  }
}
