// «Compila dal titolo»: due fonti, una scheda sola.
//
//   AnimeClick (api/scheda-italiana.js) → quello che è dell'edizione ITALIANA:
//       trama in italiano, editore, prezzo di copertina, copertina del
//       volume 1 italiano, stato della serie in Italia.
//   AniList (backend, /api/manga/enrich) → il resto, e il ripiego quando
//       AnimeClick non conosce la serie o non risponde.
//
// Prima c'era solo AniList: niente prezzo, niente editore, trama in inglese
// (o tradotta a macchina) e la copertina giapponese.

import { enrichManga, schedaItaliana } from "../services/api";

/** Il primo valore che c'è: stringhe vuote e zeri contano come «manca». */
function primo(...valori) {
  for (const v of valori) {
    if (v === null || v === undefined) continue;
    if (typeof v === "string" && !v.trim()) continue;
    if (typeof v === "number" && !(v > 0)) continue;

    return v;
  }

  return null;
}

/**
 * Le due fonti in parallelo; un fallimento dell'una non ferma l'altra.
 *
 * Restituisce `null` se nessuna ha trovato niente, altrimenti i dati uniti più
 * `fonti`: `{ animeClick, aniList, titoloAnimeClick }`, per dire a chi guarda
 * da dove vengono.
 */
export async function compilaDalTitolo(titolo, autore, { edizione } = {}) {
  const [ac, al] = await Promise.allSettled([
    schedaItaliana(titolo, { edizione }),
    enrichManga(titolo, autore)
  ]);

  const it = ac.status === "fulfilled" && ac.value?.trovato ? ac.value : null;
  const en = al.status === "fulfilled" && !al.value?.error ? al.value : null;

  if (!it && !en) return null;

  // La trama tradotta a macchina da AniList vale meno di quella scritta in
  // italiano da AnimeClick, ma più di quella inglese.
  const trama = primo(it?.trama, en?.trama);

  return {
    autore: primo(it?.autore, en?.autore),
    disegnatore: primo(it?.disegnatore, en?.disegnatore),
    editore: primo(it?.editore, en?.editore),
    // I generi di AnimeClick sono già in italiano.
    genere: primo(it?.genere, en?.genere),
    categoria: primo(it?.categoria),
    coverurl: primo(it?.copertinaItaliana ? it.coverurl : null, en?.coverurl, it?.coverurl),
    trama,
    volumitotali: primo(it?.volumitotali, en?.volumitotali),
    statoSerie: primo(it?.statoSerie, en?.statoSerie),
    prezzoCopertina: primo(it?.prezzoCopertina, en?.prezzoCopertina),
    titoloOriginale: primo(it?.titoloOriginale, en?.titoloOriginale),
    annoInizio: primo(it?.annoInizio, en?.annoInizio),
    animeClickId: it?.animeClickId ?? null,

    fonti: {
      animeClick: Boolean(it),
      aniList: Boolean(en),
      titoloAnimeClick: it?.titoloAnimeClick ?? null
    }
  };
}

/** Una riga per chi ha premuto il bottone: da dove vengono i dati. */
export function provenienza(dati) {
  if (!dati?.fonti) return null;

  const { animeClick, aniList, titoloAnimeClick } = dati.fonti;

  if (animeClick) {
    return `Dati da AnimeClick${titoloAnimeClick ? ` («${titoloAnimeClick}»)` : ""}${aniList ? " e AniList" : ""}. Controlla e salva.`;
  }

  return "AnimeClick non ha trovato la serie: dati da AniList (prezzo ed editore vanno scritti a mano).";
}
