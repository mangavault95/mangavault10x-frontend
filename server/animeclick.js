// AnimeClick — la scheda ITALIANA di una serie, per «Compila dal titolo».
//
// Perché sta qui, in una funzione di Vercel, e non nel backend: da Render
// AnimeClick risponde 403 (verifica anti-bot, vedi sql/032 del backend),
// mentre da Vercel risponde — il bot di Telegram, che gira qui accanto, crea
// le serie nuove proprio da AnimeClick. Dal browser non si può: AnimeClick non
// manda gli header CORS.
//
// Cosa dà in più di AniList (che resta la fonte del backend, `/api/manga/enrich`):
//   - la trama già in italiano, scritta da loro (non tradotta);
//   - l'editore italiano;
//   - il prezzo di copertina, dalla tabella delle edizioni;
//   - la copertina del volume 1 ITALIANO (AniList ha quella giapponese);
//   - lo stato della serie in Italia.
//
// ⚠️ Il parser è il gemello di `mangavault10x-bot/src/animeclick.js` (ricerca e
// scheda) e di `mangavault10x-backend/services/providers/animeclick.js`
// (tabella delle edizioni). Se AnimeClick cambia l'HTML, vanno corretti tutti.
//
// Tutte le funzioni accettano `fetchImpl`: le prove (scripts/controlla-animeclick.mjs)
// passano una finta rete che risponde con le pagine d'esempio.

const BASE = "https://www.animeclick.it";

// Uguale a quella del bot e del backend, di proposito: chi gestisce il sito
// sa chi siamo e chi bloccare.
const USER_AGENT = "MangaVault/1.0 (collezione personale; +https://mangavault10x-frontend.vercel.app)";

const INTESTAZIONI = {
  "User-Agent": USER_AGENT,
  "Accept-Language": "it-IT,it;q=0.9"
};

// AnimeClick risponde di norma in uno o due secondi; oltre gli otto è giù.
const ATTESA_MS = 8000;

// --------------------------------------------------
// Lettura dell'HTML
// --------------------------------------------------

const ENTITA = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&quot;": '"',
  "&#039;": "'",
  "&apos;": "'",
  "&agrave;": "à",
  "&egrave;": "è",
  "&eacute;": "é",
  "&igrave;": "ì",
  "&ograve;": "ò",
  "&ugrave;": "ù",
  "&lt;": "<",
  "&gt;": ">",
  "&euro;": "€",
  "&mdash;": "—",
  "&ndash;": "–",
  "&hellip;": "…",
  "&laquo;": "«",
  "&raquo;": "»",
  "&rsquo;": "’",
  "&lsquo;": "‘",
  "&ldquo;": "“",
  "&rdquo;": "”"
};

function entitaNumerica(codice) {
  return Number.isInteger(codice) && codice > 0 && codice <= 0x10ffff ? String.fromCodePoint(codice) : " ";
}

export function decodifica(testo) {
  return String(testo || "")
    .replace(/&#(\d+);/g, (_, n) => entitaNumerica(Number(n)))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => entitaNumerica(parseInt(n, 16)))
    .replace(/&[a-z#0-9]+;/gi, (e) => ENTITA[e.toLowerCase()] ?? ENTITA[e] ?? " ");
}

/** Il testo di un pezzo di HTML, senza tag e senza spazi doppi. */
export function testoDi(html) {
  return decodifica(String(html || "").replace(/<[^>]*>/g, " "))
    .replace(/\s+/g, " ")
    .trim();
}

/** La trama tiene gli a capo fra i paragrafi: un muro di testo non si legge. */
function testoConParagrafi(html) {
  return decodifica(
    String(html || "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/p>/gi, "\n\n")
      .replace(/<[^>]*>/g, " ")
  )
    .replace(/[ \t\f\v\r]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function linkDi(html) {
  return [...String(html || "").matchAll(/<a\b[^>]*>([\s\S]*?)<\/a>/gi)].map((m) => testoDi(m[1])).filter(Boolean);
}

/** Per confrontare due nomi: niente maiuscole, accenti, punteggiatura. */
export function chiave(testo) {
  return String(testo || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]/g, "");
}

function normalizza(testo) {
  return String(testo || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function indirizzoAssoluto(valore) {
  const sciolto = decodifica(valore).trim();

  if (!sciolto) return null;

  try {
    return new URL(sciolto, BASE).href;
  } catch {
    return null;
  }
}

// --------------------------------------------------
// Rete
// --------------------------------------------------

/** Un barattolo di cookie minimo, per una ricerca o una scheda. */
function nuovoBarattolo() {
  const cookie = new Map();

  return {
    prendi(risposta) {
      const intestazioni = risposta.headers;
      const righe =
        typeof intestazioni.getSetCookie === "function"
          ? intestazioni.getSetCookie()
          : (intestazioni.get("set-cookie") || "").split(/,(?=\s*[^;,\s]+=)/);

      for (const riga of righe) {
        const [coppia] = String(riga).split(";");
        const uguale = coppia.indexOf("=");

        if (uguale > 0) cookie.set(coppia.slice(0, uguale).trim(), coppia.slice(uguale + 1).trim());
      }
    },
    testo() {
      return [...cookie].map(([k, v]) => `${k}=${v}`).join("; ");
    }
  };
}

export class AnimeClickRifiuta extends Error {}

/**
 * Una richiesta ad AnimeClick, seguendo i rinvii a mano per tenere i cookie.
 *
 * AnimeClick a volte manda prima a una pagina pubblicitaria
 * (`/video-intro?r=<pagina>&campaign=…`, HTTP 200, senza contenuto): si passa
 * oltre col link «continua» che la pagina stessa offre, come fa il giro di
 * GitHub del backend (`scarica_ac` in .github/workflows/copertine-volumi.yml).
 */
async function prendi(url, { fetchImpl = fetch, barattolo = nuovoBarattolo(), metodo = "GET", corpo, intestazioni = {} } = {}) {
  let indirizzo = url;
  let precedente = null;
  let intro = false;

  for (let salto = 0; salto < 6; salto++) {
    const risposta = await fetchImpl(indirizzo, {
      method: salto === 0 ? metodo : "GET",
      body: salto === 0 ? corpo : undefined,
      redirect: "manual",
      headers: {
        ...INTESTAZIONI,
        ...(salto === 0 ? intestazioni : {}),
        ...(barattolo.testo() ? { Cookie: barattolo.testo() } : {}),
        ...(precedente ? { Referer: precedente } : {})
      },
      signal: AbortSignal.timeout(ATTESA_MS)
    });

    barattolo.prendi(risposta);

    if (risposta.status >= 300 && risposta.status < 400 && risposta.headers.get("location")) {
      precedente = indirizzo;
      indirizzo = new URL(risposta.headers.get("location"), indirizzo).href;

      // La pagina pubblicitaria: invece di aprirla si va dritti a «continua».
      if (/\/video-intro\?/.test(indirizzo) && !intro) {
        intro = true;
        indirizzo = indirizzo.replace("/video-intro?", "/video-intro/continua?");
      }

      continue;
    }

    if (risposta.status === 403 || risposta.status === 429) {
      throw new AnimeClickRifiuta(`AnimeClick ha rifiutato la richiesta (HTTP ${risposta.status})`);
    }

    if (!risposta.ok) throw new Error(`AnimeClick HTTP ${risposta.status} su ${indirizzo}`);

    return risposta;
  }

  throw new Error(`AnimeClick: troppi rinvii su ${url}`);
}

// --------------------------------------------------
// RICERCA
// --------------------------------------------------

export function somiglianza(cercato, trovato) {
  const a = normalizza(cercato);
  const b = normalizza(trovato);

  if (!a || !b) return 0;
  if (a === b) return 100;
  if (b.startsWith(a)) return 80 - (b.length - a.length) * 0.2;
  if (b.includes(a)) return 60 - (b.length - a.length) * 0.2;
  if (a.includes(b)) return 55 - (a.length - b.length) * 0.2;

  const parole = new Set(b.split(" "));
  const comuni = a.split(" ").filter((p) => parole.has(p)).length;

  return comuni === 0 ? 0 : 50 * (comuni / Math.max(a.split(" ").length, b.split(" ").length));
}

/** I risultati della ricerca: blocchi «thumbnail» con il link alla scheda e il titolo. */
export function leggiRisultati(frammento) {
  const blocchi = String(frammento).split(/<div class="[^"]*thumbnail[^"]*"/i).slice(1);
  const trovati = [];

  for (const grezzo of blocchi) {
    // Il tooltip della copertina è HTML dentro un attributo, con un altro <h5>.
    const blocco = grezzo.replace(/data-bs-content="[\s\S]*?"/i, " ");
    const link = blocco.match(/href="\/manga\/(\d+)\/([^"]*)"/i);

    if (!link) continue;

    const didascalia = blocco.match(/<div class="[^"]*caption[^"]*"[\s\S]*?<h5>([\s\S]*?)<\/h5>/i);
    const titolo = didascalia ? testoDi(didascalia[1]) : null;

    if (!titolo) continue;

    const anno =
      blocco.match(/<div class="pull-right">\s*(\d{4})\s*<\/div>/) || grezzo.match(/fa-calendar[^>]*>[\s\S]{0,80}?(\d{4})/i);

    trovati.push({ id: Number(link[1]), titolo, anno: anno ? Number(anno[1]) : null });
  }

  return trovati;
}

/**
 * Le serie che somigliano a un titolo, dalla più probabile in giù.
 *
 * La ricerca risponde solo alla POST del loro JavaScript (con
 * `X-Requested-With`), col token CSRF del modulo e il cookie di sessione.
 * I campi vuoti vanno mandati lo stesso: senza `anno=-1` risponde «0 titoli».
 */
export async function cerca(titolo, { fetchImpl = fetch, quanti = 5 } = {}) {
  const barattolo = nuovoBarattolo();
  const modulo = await prendi(`${BASE}/ricerca/manga`, { fetchImpl, barattolo });
  const html = await modulo.text();
  const token = html.match(/name="search_manga\[_token\]"[^>]*value="([^"]+)"/);

  if (!token) throw new Error("AnimeClick: token della ricerca non trovato");

  const corpo = new URLSearchParams({
    "search_manga[title]": titolo,
    "search_manga[titleOption]": "0",
    "search_manga[anno]": "-1",
    "search_manga[ordinamento]": "titolo",
    "search_manga[versoOrdinamento]": "1",
    "search_manga[_token]": token[1]
  });

  const risposta = await prendi(`${BASE}/ricerca/manga`, {
    fetchImpl,
    barattolo,
    metodo: "POST",
    corpo: corpo.toString(),
    intestazioni: {
      "Content-Type": "application/x-www-form-urlencoded",
      "X-Requested-With": "XMLHttpRequest"
    }
  });

  const json = await risposta.json();
  const frammento = json?.data?.html;

  if (!frammento) return [];

  return leggiRisultati(frammento)
    .map((s) => ({ ...s, punteggio: somiglianza(titolo, s.titolo) }))
    .filter((s) => s.punteggio > 0)
    .sort((a, b) => b.punteggio - a.punteggio)
    .slice(0, quanti);
}

// --------------------------------------------------
// SCHEDA
// --------------------------------------------------

// Come lo scrive AnimeClick → i valori di «Stato serie» in Gestione
// (ETICHETTE_STATO in src/dati/serie.js).
const STATI = [
  [/\bnon\s+(conclus|complet|terminat|finit)/i, "in_corso"],
  [/in corso|in pubblicazione|in uscita/i, "in_corso"],
  [/(complet|conclus|finit|terminat)/i, "conclusa"],
  [/(sospes|interrott|in pausa)/i, "sospesa"],
  [/(annullat|cancellat)/i, "annullata"]
];

export function statoDa(testo) {
  const trovato = STATI.find(([forma]) => forma.test(String(testo || "")));

  return trovato ? trovato[1] : null;
}

const CATEGORIE = [
  [/kodomo/i, "kodomo"],
  [/sh(o|ō|ou)nen/i, "shonen"],
  [/sh(o|ō|ou)(jo|ujo)/i, "shojo"],
  [/seinen/i, "seinen"],
  [/josei/i, "josei"]
];

function categoriaDa(voci) {
  for (const voce of voci) {
    const trovata = CATEGORIE.find(([forma]) => forma.test(voce));

    if (trovata) return trovata[1];
  }

  return voci.some((v) => /pubblico\s+adulto/i.test(v)) ? "adulto" : null;
}

/**
 * La scheda di una serie, già letta. La pagina è un <dl> di coppie
 * etichetta/valore; le etichette ripetute (Storia, Disegni) si raccolgono tutte.
 */
export function leggiScheda(html, animeClickId) {
  // La classe si cerca per pezzo: era `dl-horizontal`, oggi `ac-dl-horizontal`.
  const inizio = html.search(/<dl[^>]*dl-horizontal[^>]*>/i);
  const fine = inizio < 0 ? -1 : html.indexOf("</dl>", inizio);
  const dl = inizio < 0 ? "" : html.slice(inizio, fine < 0 ? undefined : fine);

  const campi = new Map();

  for (const [, dt, dd] of dl.matchAll(/<dt>([\s\S]*?)<\/dt>\s*<dd>([\s\S]*?)<\/dd>/g)) {
    const nome = testoDi(dt).replace(/:$/, "");

    if (!campi.has(nome)) campi.set(nome, []);
    campi.get(nome).push(dd);
  }

  const valore = (nome) => (campi.get(nome) || []).map(testoDi).join(", ") || null;
  const persone = (nome) => [...new Set((campi.get(nome) || []).flatMap(linkDi))].join(", ") || null;

  const titolo = decodifica((html.match(/<meta property="og:title" content="([^"]*)"/) || [])[1] || "").trim();
  const copertina = (html.match(/<meta property="og:image" content="([^"]*)"/) || [])[1] || null;

  // La trama è il blocco `trama-div`. Le «Note:» in coda sono redazionali.
  const div = html.match(/<div id="trama-div"[^>]*>([\s\S]*?)<\/div>/i);
  const trama = div
    ? testoConParagrafi(div[1])
        .replace(/^Trama:\s*/i, "")
        .split(/\s*\bNote:\s*/)[0]
        .trim()
    : null;

  // L'editore sta in «Disponibilità», insieme al pulsante del negozio partner.
  const editori = linkDi((campi.get("Disponibilità") || [])[0]).filter((n) => !/mangayo|compralo|acquista/i.test(n));

  const generi = [...new Set((campi.get("Genere") || []).flatMap(linkDi))];
  const volumi = Number(valore("Volumi"));
  const anno = Number((valore("Anno") || "").match(/\d{4}/)?.[0]);

  return {
    id: Number(animeClickId),
    titolo: titolo || null,
    titoloOriginale: valore("Titolo originale"),
    autore: persone("Storia"),
    disegnatore: persone("Disegni"),
    generi,
    categoria: categoriaDa((campi.get("Categoria") || []).flatMap(linkDi)),
    annoInizio: Number.isFinite(anno) && anno > 0 ? anno : null,
    volumi: Number.isFinite(volumi) && volumi > 0 ? volumi : null,
    statoItalia: statoDa(valore("Stato in Italia")),
    statoPatria: statoDa(valore("Stato in patria")),
    editore: editori[0] || null,
    trama: trama || null,
    copertina: copertina ? indirizzoAssoluto(copertina) : null
  };
}

// --------------------------------------------------
// EDIZIONI: prezzo e copertina italiana
// --------------------------------------------------

const RISTAMPA = /ristampa/i;

// Gemella di MARCHI_EDIZIONE nel backend e nel bot: le edizioni speciali
// costano tre volte tanto e hanno un'altra copertina.
const MARCHI_EDIZIONE =
  /\b(variant|discovery|deluxe|instant|perfect|ultimate|complete|gold|silver|omnibus|box\s*set|cofanetto|anniversary|kanzenban|bunko|new\s+edition|reloaded|collection|gazzetta|pack|limited|early\s+access)\b/i;

function leggiRigaEdizione(tr) {
  const celle = (tr.match(/<td[\s\S]*?<\/td>/gi) || []).map(testoDi);

  if (!celle.length) return null;

  // Le celle si riconoscono dalla forma, non dalla posizione.
  const prezzo = celle.find((c) => /^\d{1,4}[,.]\d{2}\s*€$/.test(c));
  const data = celle.find((c) => /^\d{2}\/\d{2}\/\d{4}$/.test(c));
  const titolo = celle.find((c) => /\D\s+\d{1,3}$/.test(c) && !/^[\d.,\s€]+$/.test(c));

  if (!titolo) return null;

  const numero = Number(titolo.match(/(\d{1,3})\s*$/)?.[1]);

  if (!numero) return null;

  // `data-img` è l'immagine vera; `src` può essere un segnaposto.
  const immagine = tr.match(/data-img="([^"]+)"/i) || tr.match(/<img[^>]*class="anteprima-img"[^>]*src="([^"]+)"/i);
  const copertina = immagine ? indirizzoAssoluto(immagine[1]) : null;

  return {
    numero,
    titolo,
    nome: titolo.replace(/\s*\d{1,3}\s*$/, "").trim(),
    celle,
    prezzo: prezzo ? Number(prezzo.replace(/[^\d,.]/g, "").replace(",", ".")) : null,
    // gg/mm/aaaa girata al contrario si ordina da sé.
    quando: data ? data.split("/").reverse().join("-") : "",
    ristampa: RISTAMPA.test(celle.join(" ")),
    // Solo immagini di AnimeClick: finiscono in un <img> del sito.
    copertina: copertina && copertina.startsWith(`${BASE}/`) ? copertina : null
  };
}

/**
 * Dalla tabella delle edizioni: il prezzo di copertina di oggi e la copertina
 * del volume 1 italiano.
 *
 * Quale edizione: quella normale (senza marchi di edizione speciale), o quella
 * che nomina `edizione` se la serie ne ha una; fra quelle, chi si chiama come la
 * scheda e chi nomina l'editore della scheda. Se un filtro non lascia niente si
 * torna indietro di un passo: meglio un'altra edizione che niente.
 *
 * Il prezzo è quello della riga uscita più di recente (ristampe comprese:
 * la domanda è «quanto lo paghi oggi»), non dei volumi annunciati.
 */
export function leggiEdizioni(html, { titolo = null, editore = null, edizione = null, oggi = new Date() } = {}) {
  const tbody = (String(html || "").match(/<tbody[\s\S]*?<\/tbody>/i) || [])[0];

  if (!tbody) return { prezzoCopertina: null, copertina: null, volumiItalia: null };

  const etichetta = edizione ? String(edizione).trim().toLowerCase() : null;
  const righe = (tbody.match(/<tr[\s\S]*?<\/tr>/gi) || []).map(leggiRigaEdizione).filter(Boolean);

  const candidate = righe.filter((r) => {
    const nome = r.nome.replace(RISTAMPA, "").trim();

    return etichetta ? nome.toLowerCase().includes(etichetta) : !MARCHI_EDIZIONE.test(nome);
  });

  const titoloChiave = chiave(titolo);
  const esatte = titoloChiave
    ? candidate.filter((r) => chiave(r.nome.replace(RISTAMPA, "")) === titoloChiave + chiave(etichetta))
    : [];
  const base = esatte.length ? esatte : candidate;

  const voluto = chiave(editore);
  const dellEditore = voluto.length >= 2 ? base.filter((r) => r.celle.some((c) => c !== r.titolo && chiave(c).includes(voluto))) : [];
  const scelte = dellEditore.length ? dellEditore : base;

  const oggiIso = oggi.toISOString().slice(0, 10);
  const uscite = scelte.filter((r) => r.quando && r.quando <= oggiIso);

  // Il prezzo: l'ultima uscita; se non ne è uscita nessuna, il primo annuncio.
  const conPrezzo = (elenco) => elenco.filter((r) => r.prezzo > 0);
  const ultima = conPrezzo(uscite).sort((a, b) => b.quando.localeCompare(a.quando))[0];
  const annunciata = conPrezzo(scelte).sort((a, b) => (a.quando || "9").localeCompare(b.quando || "9"))[0];
  const prezzoCopertina = (ultima || annunciata)?.prezzo ?? null;

  // La copertina: il volume 1 (prima edizione, poi ristampa), altrimenti il numero più basso.
  const conImmagine = scelte.filter((r) => r.copertina).sort((a, b) => a.numero - b.numero || Number(a.ristampa) - Number(b.ristampa));
  const copertina = conImmagine[0]?.copertina ?? null;

  const numeriUsciti = uscite.filter((r) => !r.ristampa).map((r) => r.numero);
  const volumiItalia = numeriUsciti.length ? Math.max(...numeriUsciti) : null;

  return { prezzoCopertina, copertina, volumiItalia };
}

// --------------------------------------------------
// Tutto insieme
// --------------------------------------------------

// Sotto questo punteggio il titolo trovato non somiglia abbastanza a quello
// scritto: meglio non compilare niente che compilare la serie sbagliata.
const SOGLIA = 45;

/**
 * La scheda italiana di una serie, cercata per titolo (o per id).
 *
 * Risponde `{ trovato: false }` se non c'è niente di abbastanza simile.
 */
export async function schedaItaliana({ titolo, id = null, edizione = null, fetchImpl = fetch, oggi = new Date() }) {
  let scelta = id ? { id: Number(id), titolo: null, punteggio: 100 } : null;
  let candidati = [];

  if (!scelta) {
    candidati = await cerca(titolo, { fetchImpl });

    if (!candidati.length || candidati[0].punteggio < SOGLIA) {
      return { trovato: false, candidati };
    }

    scelta = candidati[0];
  }

  const indirizzo = `${BASE}/manga/${scelta.id}/-/`;

  // Scheda ed edizioni sono due pagine indipendenti: in parallelo.
  const [paginaScheda, paginaEdizioni] = await Promise.allSettled([
    prendi(indirizzo, { fetchImpl }).then((r) => r.text()),
    prendi(`${indirizzo}edizioni`, { fetchImpl }).then((r) => r.text())
  ]);

  if (paginaScheda.status === "rejected") throw paginaScheda.reason;

  const scheda = leggiScheda(paginaScheda.value, scelta.id);
  const edizioni =
    paginaEdizioni.status === "fulfilled"
      ? leggiEdizioni(paginaEdizioni.value, { titolo: scheda.titolo || scelta.titolo, editore: scheda.editore, edizione, oggi })
      : { prezzoCopertina: null, copertina: null, volumiItalia: null };

  const statoSerie = scheda.statoItalia || scheda.statoPatria;

  return {
    trovato: true,
    animeClickId: scheda.id,
    titoloAnimeClick: scheda.titolo || scelta.titolo,
    url: indirizzo,

    titoloOriginale: scheda.titoloOriginale,
    autore: scheda.autore,
    disegnatore: scheda.disegnatore,
    genere: scheda.generi.length ? scheda.generi.join(", ") : null,
    categoria: scheda.categoria,
    annoInizio: scheda.annoInizio,

    trama: scheda.trama,
    editore: scheda.editore,
    prezzoCopertina: edizioni.prezzoCopertina,
    // Prima il volume 1 italiano; la copertina della scheda è spesso quella giapponese.
    coverurl: edizioni.copertina || scheda.copertina,
    copertinaItaliana: Boolean(edizioni.copertina),

    // Il totale lo sa solo una serie finita; in corso resta vuoto, come fa AniList.
    volumitotali: scheda.statoItalia === "conclusa" ? edizioni.volumiItalia || scheda.volumi : scheda.statoPatria === "conclusa" ? scheda.volumi : null,
    statoSerie,

    candidati: candidati.slice(0, 5).map(({ id: c, titolo: t, anno }) => ({ id: c, titolo: t, anno }))
  };
}
