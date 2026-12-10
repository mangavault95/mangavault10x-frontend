import { ricordaUtente, utenteDalToken, utenteRicordato } from "../dati/sessione";
import { copertinaLocale } from "../dati/copertine";

const API_URL = import.meta.env.VITE_API_URL;

if (!API_URL) {
  console.error(
    "VITE_API_URL non configurato. In locale: crea un file .env partendo da .env.example. " +
      "Su Vercel: impostalo nelle Environment Variables."
  );
}

/* ==================================================
   TOKEN
   ================================================== */

export function getToken() {
  try {
    return localStorage.getItem("token");
  } catch {
    return null;
  }
}

// I `catch` vuoti sono voluti: in navigazione privata, o con i dati
// dei siti bloccati, `localStorage` solleva un'eccezione. Non poter
// ricordare il token non è un errore da mostrare — significa solo che
// l'accesso durerà quanto la scheda del browser.
export function setToken(token) {
  try {
    localStorage.setItem("token", token);
  } catch {
    /* archiviazione non disponibile: si prosegue senza ricordare */
  }
}

export function clearToken() {
  try {
    localStorage.removeItem("token");
  } catch {
    /* niente da ripulire se non si è potuto scrivere */
  }
}

/* ==================================================
   CLIENT
   ================================================== */

export class ApiError extends Error {
  constructor(message, status, dettagli, motivo = null) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    // Perché è andata male, in una parola sola che il codice possa
    // confrontare. Serve per i «no» che non sono guasti: `biblioteca`
    // vuol dire "sei entrato benissimo, ma questa stanza non è tua", e
    // va trattato in modo opposto a un token scaduto — l'uno si spiega,
    // l'altro si risolve chiedendo di nuovo la password.
    this.motivo = motivo;
    // Quello che il server sa e il messaggio generico non dice: il nome
    // del vincolo violato, la colonna che dà fastidio. Senza, davanti a
    // un "Errore server" tocca rifare a mano la stessa richiesta per
    // scoprire cosa non è andato.
    this.dettagli = dettagli;
  }
}

/** L'evento che avvisa il sito quando il server non riconosce più l'accesso. */
export const SESSIONE_CADUTA = "mangavault:sessione-caduta";

async function request(path, { method = "GET", body, signal } = {}) {
  const headers = {};

  if (body !== undefined) headers["Content-Type"] = "application/json";

  // Il token parte SEMPRE, se c'è, e non solo dove `auth` è vero.
  //
  // Prima le letture pubbliche (la videoteca, il calendario, le letture)
  // non lo mandavano: chi leggeva si dichiarava con `?utente=<id>` e il
  // server si fidava. Dal 26/11/2026 il server legge `?utente=` solo per
  // chi ha un token firmato — era un buco: bastava un numero per leggere
  // la videoteca di chiunque — e senza il token un utente entrato che non
  // sia il proprietario riceverebbe i dati del proprietario.
  //
  // L'opzione `auth: true` che le chiamate scrivono ancora è rimasta come
  // documentazione («questa ha senso solo con un accesso») ma non cambia
  // niente: un token vecchio sulle rotte pubbliche il server lo ignora, non
  // lo respinge.
  const token = getToken();

  if (token) headers.Authorization = `Bearer ${token}`;

  let res;

  try {
    res = await fetch(`${API_URL}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      // Per le ricerche che si aggiornano mentre si scrive: la richiesta
      // della lettera prima va annullata, o si finisce per mostrare la
      // risposta più lenta invece della più recente.
      signal
    });
  } catch (e) {
    // Una richiesta annullata non è un guasto: chi ha annullato sa
    // perché, e trasformarla in «impossibile contattare il server»
    // farebbe comparire un errore rosso ogni volta che si scrive una
    // lettera in più.
    if (e?.name === "AbortError") throw e;

    // fetch fallisce solo se la rete è giù o il server non risponde
    throw new ApiError("Impossibile contattare il server", 0);
  }

  const isJson = res.headers.get("content-type")?.includes("application/json");
  const payload = isJson ? await res.json().catch(() => null) : null;

  // Il token è scaduto o non è valido: lo butto via, così la UI
  // può rimandare al login invece di riprovare all'infinito.
  //
  // Non ogni 403 è un token morto, però: "riservato al proprietario" e
  // "in attesa di approvazione" arrivano con lo stesso stato e sono
  // risposte legittime a chi è entrato benissimo. Buttare la sessione
  // lì significherebbe sloggiare qualcuno per avergli detto di no.
  const sessioneCaduta =
    res.status === 401 || (res.status === 403 && /token/i.test(payload?.error || ""));

  if (sessioneCaduta) {
    const eroDentro = Boolean(getToken());

    clearToken();
    ricordaUtente(null);

    // Buttare il token non basta: `SessioneProvider` tiene chi sei in
    // uno stato suo, e senza saperlo continuava a mostrare i comandi
    // di chi è entrato — ogni tocco dopo era un errore senza motivo
    // apparente, fino a ricaricare la pagina. Glielo si dice.
    if (eroDentro && typeof window !== "undefined") {
      window.dispatchEvent(new Event(SESSIONE_CADUTA));
    }
  }

  if (!res.ok) {
    throw new ApiError(
      payload?.error || `Errore ${res.status}`,
      res.status,
      payload?.details,
      payload?.motivo ?? null
    );
  }

  return payload;
}

/* ==================================================
   COPIA DI SICUREZZA
   ================================================== */

const COPIE = {
  tutto: { percorso: "/api/esporta/tutto", estensione: "json" },
  collezione: { percorso: "/api/esporta/collezione.csv", estensione: "csv" },
  acquisti: { percorso: "/api/esporta/acquisti.csv", estensione: "csv" }
};

/**
 * Scarica una copia dei dati (solo il proprietario: il server risponde 403 agli altri).
 *
 * Non può essere un semplice link: l'accesso viaggia in un'intestazione, quindi si
 * chiede con fetch e il file si salva dopo (vedi `ui/gestione/CopiaDati.jsx`).
 * Il nome del file lo si fa qui: `Content-Disposition` non è leggibile da un altro
 * dominio, e comunque la data che conta è quella di chi scarica.
 */
export async function scaricaCopia(tipo) {
  const copia = COPIE[tipo];

  if (!copia) throw new Error(`Copia sconosciuta: ${tipo}`);

  const token = getToken();
  let res;

  try {
    res = await fetch(`${API_URL}${copia.percorso}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {}
    });
  } catch {
    throw new ApiError("Impossibile contattare il server", 0);
  }

  if (!res.ok) {
    const payload = await res.json().catch(() => null);

    throw new ApiError(payload?.error || `Errore ${res.status}`, res.status);
  }

  const giorno = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" });
  const nome = tipo === "tutto" ? `mangavault-copia-${giorno}` : `mangavault-${tipo}-${giorno}`;

  return { blob: await res.blob(), nome: `${nome}.${copia.estensione}` };
}

/* ==================================================
   COPERTINE
   ================================================== */

/**
 * L'indirizzo di una copertina servito dal NOSTRO dominio.
 *
 * Serve perché né AniList né AnimeClick mandano gli header CORS:
 * disegnare una di quelle immagini su una canvas la rende
 * illeggibile, quindi non si potrebbero ricavare i colori del dorso.
 *
 * Prima passava tutto dal ponte del backend. Funzionava, ma il backend
 * sta su Render gratuito, che dorme dopo un quarto d'ora: la prima
 * apertura della Videoteca aspettava il risveglio e mezza griglia
 * restava grigia (misurato il 04/10/2026: 3 copertine su 16 mai
 * arrivate). Gli inoltri di Vercel — gli stessi che usa la stanza in
 * 3D, vedi `dati/copertine.js` — non dormono mai, e da qui le immagini
 * sono dello stesso dominio, quindi la canvas resta leggibile.
 *
 * Il ponte resta per gli host che Vercel non inoltra (Google Books, le
 * miniature di Google): meglio lenti che rotti.
 */
export function urlCopertina(originale, larghezza = 384) {
  // `larghezza` sono i pixel che SERVONO, non quelli che il riquadro
  // occupa: uno schermo di telefono ne mette due o tre per ogni pixel
  // CSS, quindi un riquadro largo 44 vuole 128, uno da 64-90 vuole 256,
  // e solo una carta da 130 in su i 384 di partenza. Dimenticarsene
  // costa: una miniatura da 40 pixel scaricava la stessa immagine di
  // una carta grande, tre volte più pesante del dovuto.
  if (!originale) return null;

  // Un'immagine già nostra o già in formato dati non va rimbalzata.
  if (originale.startsWith("data:") || originale.startsWith("/")) return originale;

  const pulito = riparaIndirizzo(originale);

  if (RIDIMENSIONA && HOST_RIDIMENSIONABILI.test(pulito)) {
    return `/_vercel/image?url=${encodeURIComponent(pulito)}&w=${misuraPer(larghezza)}&q=72`;
  }

  return senzaRidimensionare(pulito);
}

/**
 * L'immagine intera, senza il ridimensionatore: dal nostro dominio (gli inoltri di
 * Vercel), dal ponte del backend per gli host che il ponte ammette, e DIRETTA per
 * tutti gli altri.
 *
 * L'ultima strada è del 15/11/2026. Dalla Gestione si può incollare l'indirizzo di
 * una copertina presa da qualsiasi sito (la copertina di un volume, quella di una
 * serie), e il ponte, che giustamente non scarica da chiunque (`routes/cover.js`,
 * `DOMINI_AMMESSI`), la rifiutava: l'indirizzo era salvato e la copertina non si
 * vedeva mai. Un `<img>` invece può mostrare un'immagine di qualsiasi sito https
 * (lo permette la CSP, `img-src https:`) senza che passi da noi.
 */
function senzaRidimensionare(originale) {
  const locale = copertinaLocale(originale);

  if (locale) return locale;
  if (HOST_DEL_PONTE.test(originale) || !/^https:\/\//i.test(originale)) return `${API_URL}/api/cover?url=${encodeURIComponent(originale)}`;

  return originale;
}

// Gli host che il ponte del backend scarica (`DOMINI_AMMESSI` in `routes/cover.js`): se lì
// cambia, cambia qui. Uno che manca qui va diretto al browser invece che al ponte, che è
// comunque una copertina che si vede.
const HOST_DEL_PONTE =
  /^https:\/\/(s[1-4]\.anilist\.co|(www\.)?animeclick\.it|(cdn\.)?myanimelist\.net|books\.google(usercontent)?\.com|encrypted-tbn[0-3]\.gstatic\.com)\//i;

/**
 * Un indirizzo con dentro le entità HTML (`Yu-Gi-Oh&#33;1.jpg`, `&Egrave;`), salvato prima
 * del 15/11/2026: il backend le leggeva dalle pagine di AnimeClick senza scioglierle (vedi
 * `indirizzoImmagine` in `providers/animeclick.js`). Il `#` di `&#33;` per un indirizzo è
 * l'inizio di un'àncora: il browser chiedeva il file fino alla `&`, che non esiste. Qui si
 * sciolgono, così si vedono anche le copertine già salvate così.
 */
const ENTITA_CON_NOME = { amp: "&", quot: '"', apos: "'", nbsp: " ", Agrave: "À", agrave: "à", Egrave: "È", egrave: "è", Eacute: "É", eacute: "é", Igrave: "Ì", igrave: "ì", Ograve: "Ò", ograve: "ò", Ugrave: "Ù", ugrave: "ù" };

export function riparaIndirizzo(indirizzo) {
  const testo = String(indirizzo ?? "");

  if (!/&(#\d+|#x[0-9a-f]+|[a-z]+);/i.test(testo)) return testo;

  const sciolto = testo
    .replace(/&#(\d+);/g, (tutto, n) => (Number(n) > 0 && Number(n) <= 0x10ffff ? String.fromCodePoint(Number(n)) : tutto))
    .replace(/&#x([0-9a-f]+);/gi, (tutto, n) => (parseInt(n, 16) > 0 && parseInt(n, 16) <= 0x10ffff ? String.fromCodePoint(parseInt(n, 16)) : tutto))
    .replace(/&([a-z]+);/gi, (tutto, nome) => ENTITA_CON_NOME[nome] ?? tutto);

  try {
    return new URL(sciolto).href;
  } catch {
    return testo;
  }
}

/*
 * LE COPERTINE RIMPICCIOLITE (04/10/2026)
 *
 * Una copertina pesava in media 100 KB, con punte di mezzo megabyte, per
 * finire in un riquadro largo 120 pixel: la Collezione ne scaricava 204,
 * una ventina di megabyte su un telefono. E Vercel non le teneva da
 * parte — ogni apertura le richiedeva da capo ad AniList e AnimeClick.
 *
 * In produzione passano dal ridimensionatore di Vercel (`/_vercel/image`,
 * configurato in `vercel.json`): la misura giusta, in WebP o AVIF, tenuta
 * in cache un mese. Di solito un decimo del peso. Resta dello stesso
 * dominio, quindi la canvas che legge i colori del dorso funziona ancora.
 *
 * Se un'immagine rimpicciolita non arriva (il servizio rifiuta il file, o
 * il tetto mensile del piano gratuito è finito), `main.jsx` la sostituisce
 * con l'originale: più lenta, mai rotta.
 *
 * In sviluppo `/_vercel/image` non esiste e si usano gli inoltri di sempre.
 */
const RIDIMENSIONA = import.meta.env.PROD;
const HOST_RIDIMENSIONABILI =
  /^https:\/\/([a-z0-9-]+\.anilist\.co|(www\.)?animeclick\.it|(cdn\.)?myanimelist\.net|books\.google(usercontent)?\.com)\//i;

// Le misure ammesse da `vercel.json` (`images.sizes`): si sceglie la
// prima che basta, contando che uno schermo di telefono raddoppia o
// triplica i pixel.
const MISURE_COPERTINA = [128, 256, 384, 640];

function misuraPer(larghezza) {
  return MISURE_COPERTINA.find((m) => m >= larghezza) || MISURE_COPERTINA[MISURE_COPERTINA.length - 1];
}

/**
 * Per gli `onError` delle copertine: lascia passare il primo errore di
 * un'immagine rimpicciolita, perché `main.jsx` la sta già richiedendo
 * intera, e agisce solo se fallisce anche quella. Senza, il riquadro
 * vuoto comparirebbe proprio mentre l'originale sta arrivando.
 */
export function dopoIlRipiego(azione) {
  return (evento) => {
    const immagine = evento.currentTarget;

    if (immagine?.dataset.ripiego === "1" && !immagine.dataset.ripiegoTentato) {
      immagine.dataset.ripiegoTentato = "1";
      return;
    }

    azione(evento);
  };
}

/**
 * Da un indirizzo rimpicciolito all'originale, per il ripiego di
 * `main.jsx`. Torna `null` se l'indirizzo non è uno dei nostri.
 */
export function copertinaOriginale(indirizzo) {
  if (!String(indirizzo).includes("/_vercel/image")) return null;

  try {
    const originale = new URL(indirizzo, window.location.origin).searchParams.get("url");

    return originale ? senzaRidimensionare(riparaIndirizzo(originale)) : null;
  } catch {
    return null;
  }
}

/* ==================================================
   MANGA
   ================================================== */

export const getManga = () => request("/api/manga");

/**
 * I volumi in uscita per le serie in collezione, nella stessa edizione
 * (vedi `services/usciteManga.js` sul backend). Se AnimeClick non
 * risponde arriva un elenco vuoto con `errore`, mai un'eccezione.
 */
export const getUsciteManga = (giorni = 7) => request(`/api/manga/uscite?giorni=${giorni}`);

/** Le uscite di un mese (AAAA-MM), passato o futuro, delle serie in collezione. */
/** La copertina di ogni volume: `{ base, copertine: { [idSerie]: { [numero]: percorso } } }`. */
export const getCopertineVolumi = () => request("/api/manga/copertine-volumi");

/** Sceglie a mano la copertina di un volume (`copertina` = indirizzo https), o la toglie (null). */
export const setCopertinaVolume = (idSerie, numero, copertina) =>
  request(`/api/manga/${idSerie}/copertine-volumi/${numero}`, {
    method: "PUT",
    body: { copertina: copertina || null },
    auth: true
  });

export const getUsciteArchivio = (mese) => request(`/api/manga/uscite/archivio?mese=${mese}`);

/**
 * Un acquisto registrato dal sito, con le regole del bot di Telegram
 * (vedi `services/acquisti.js` sul backend). `volumi` vuoto = il
 * prossimo; `prezzo` è il totale, `null` usa il prezzo della scheda.
 */
export const registraAcquisto = (mangaId, { volumi = null, prezzo = null, data = null, senzaDoppioni = false } = {}) =>
  request(`/api/manga/${mangaId}/acquisto`, {
    method: "POST",
    // `senzaDoppioni`: dalle liste («Da comprare», «Uscite», la scheda) un
    // volume già in casa non si registra una seconda volta; la lista può
    // essere rimasta indietro. Cerca e scanner non lo chiedono: lì un
    // doppione può essere voluto, e il sito avvisa prima.
    body: { volumi, prezzo, data, senzaDoppioni },
    auth: true
  });

/** Il riassunto di un mese di casa (`routes/mese.js`); senza mese, quello scorso. */
/** Puntate viste, volumi letti e spesa degli ultimi sette giorni (la riga della domenica sera). */
export const getSettimana = () => request("/api/settimana");

export const getMese = (mese = null) => request(`/api/mese${mese ? `?m=${mese}` : ""}`);

/**
 * Cos'è un codice a barre e a che punto siete (`routes/isbn.js`). Serve l'accesso.
 * `aggiunta` sono le cifre piccole accanto al codice, quando la fotocamera le ha lette.
 */
export const getIsbn = (codice, { aggiunta = null } = {}) =>
  request(`/api/isbn/${encodeURIComponent(codice)}${aggiunta ? `?aggiunta=${encodeURIComponent(aggiunta)}` : ""}`, { auth: true });

/** Ricorda che un codice è il volume N di una serie; risponde come `getIsbn`. */
export const collegaIsbn = ({ codice, aggiunta = null, mangaId, numero, cambiaSerie = false }) =>
  request("/api/isbn/collega", { method: "POST", body: { codice, aggiunta, mangaId, numero, cambiaSerie }, auth: true });

/** Dimentica quello che si sapeva di un codice. */
export const scollegaIsbn = ({ codice, aggiunta = null }) =>
  request("/api/isbn/scollega", { method: "POST", body: { codice, aggiunta }, auth: true });

/** L'anno in rassegna di una persona (`routes/rassegna.js`). */
export const getRassegna = (anno, utente) =>
  request(`/api/rassegna?anno=${encodeURIComponent(anno)}${utente ? `&utente=${encodeURIComponent(utente)}` : ""}`);

export const annullaAcquisti = (ids) =>
  request("/api/manga/acquisti/annulla", { method: "POST", body: { ids }, auth: true });

/**
 * Il pezzo di indirizzo che dice di chi sono i dati che si chiedono.
 *
 * Vale solo per le letture personali — cronologia e segnalibri. Chi
 * guarda senza essere entrato non lo manda, e il server risponde con
 * quelle del proprietario: da fuori la biblioteca è la sua, come è
 * sempre stata.
 *
 * In scrittura non serve e non conta: là chi sei lo dice il token, e
 * un numero nell'indirizzo non deve poter cambiare la risposta.
 */
function diChi(extra = "", utenteId = null) {
  // Chiesto esplicitamente: è il caso della collezione filtrata per
  // «lette da Nanaki» e della scheda che si apre da lì. Vale solo in
  // lettura, e solo perché il server lo consente in lettura — provare
  // a scrivere con un numero nell'indirizzo non porta da nessuna parte.
  const id = utenteId ?? utenteRicordato()?.id;

  if (!id) return extra ? `?${extra}` : "";

  return `?utente=${id}${extra ? `&${extra}` : ""}`;
}

// La vista di riepilogo calcola completamento, spesa e volumi
// mancanti direttamente in SQL: meglio che rifare i conti in ogni
// pagina, e i numeri restano gli stessi ovunque.
export const getRiepilogo = () => request("/api/manga/riepilogo");

export const getStatistiche = () => request("/api/manga/statistiche");

export const updateManga = (id, data) =>
  request(`/api/manga/${id}`, { method: "PUT", body: data, auth: true });

// Una serie nuova, direttamente in collezione — non nella wishlist.
// Serve solo il titolo; il resto è come per updateManga.
export const creaManga = (data) =>
  request("/api/manga", { method: "POST", body: data, auth: true });

// Cancella la scheda e tutto ciò che le è legato (acquisti, prezzi,
// letture). Risponde con quanto se n'è andato insieme: senza cestino,
// è l'unico modo di sapere cos'è successo davvero.
export const eliminaManga = (id) =>
  request(`/api/manga/${id}`, { method: "DELETE", auth: true });

export const updateRating = (id, rating) =>
  request("/api/manga/updateRating", {
    method: "POST",
    body: { id, rating },
    auth: true
  });

export const enrichManga = (titolo, autore) =>
  request("/api/manga/enrich", { method: "POST", body: { titolo, autore } });

/**
 * La scheda ITALIANA di una serie, da AnimeClick: trama in italiano, editore,
 * prezzo di copertina, copertina del volume 1 italiano.
 *
 * Non passa dal backend: da Render AnimeClick risponde 403. La chiede la
 * funzione di Vercel accanto al sito (`api/scheda-italiana.js`), quindi
 * l'indirizzo è relativo, sullo stesso dominio della pagina. Sul computer di
 * casa (`npm run dev`) quella funzione non c'è: risponde un errore e si
 * compila con il solo AniList, come prima.
 */
export async function schedaItaliana(titolo, { edizione } = {}) {
  const parametri = new URLSearchParams({ titolo });

  if (edizione) parametri.set("edizione", edizione);

  const risposta = await fetch(`/api/scheda-italiana?${parametri}`, {
    signal: AbortSignal.timeout(30000)
  });

  if (!risposta.ok || !(risposta.headers.get("content-type") || "").includes("json")) {
    throw new ApiError("AnimeClick non disponibile", risposta.status);
  }

  return risposta.json();
}

/**
 * I titoli che i lettori italiani accostano a una serie, letti da
 * AnimeClick.
 *
 * Passa dal server perché AnimeClick non manda gli header CORS, e
 * perché una risposta costa tre richieste al loro sito: là restano in
 * cache per un giorno. L'`id` è quello già verificato in tabella per il
 * controllo dei volumi italiani — quando c'è, il server salta la
 * ricerca per titolo e con essa il rischio di agganciare un omonimo.
 */
/**
 * Le opere di un autore uscite in Italia, da AnimeClick.
 *
 * AniList conosce la bibliografia intera, ma metà di quei titoli qui
 * non è mai arrivato e non si può comprare: la domanda vera la sa solo
 * chi tiene il catalogo italiano.
 */
export function getOpereAutore(nome, riferimento) {
  const parametri = new URLSearchParams({ nome });

  // L'id AnimeClick di una serie sua che abbiamo già: al server serve
  // solo se il nome, così com'è scritto da noi, non trova niente.
  if (riferimento) parametri.set("riferimento", String(riferimento));

  return request(`/api/autore/opere?${parametri.toString()}`);
}

export function getSimiliAnimeClick({ titolo, autore, id }) {
  const parametri = new URLSearchParams();

  if (titolo) parametri.set("titolo", titolo);
  if (autore) parametri.set("autore", autore);
  if (id) parametri.set("id", String(id));

  return request(`/api/simili/animeclick?${parametri.toString()}`);
}

/* ==================================================
   PERSONE
   ================================================== */

export const login = async (username, password) => {
  const data = await request("/api/utenti/login", {
    method: "POST",
    body: { username, password }
  });

  if (data?.token) {
    setToken(data.token);

    // Chi sei viene messo da parte insieme al token: `anticipo.js`
    // chiede la collezione prima che React esista e non può
    // decodificare niente, gli serve già pronto.
    ricordaUtente(data.utente ?? utenteDalToken(data.token));
  }

  return data;
};

export function esci() {
  clearToken();
  ricordaUtente(null);
}

/**
 * Chiede di entrare. Non fa entrare: crea una richiesta che il
 * proprietario vedrà in Gestione e potrà accettare.
 */
export const registrazione = ({ username, nickname, password }) =>
  request("/api/utenti/registrazione", {
    method: "POST",
    body: { username, nickname, password }
  });

/** I soprannomi di chi può votare, per scrivere "Voto Nicer". */
export const getLettori = () => request("/api/utenti/pubblici");

/* ---- Le notifiche push (26/11/2026) ----
   La chiave pubblica è aperta; il resto vuole un accesso. Se il server non ha
   le chiavi risponde 404 e l'interruttore non compare (vedi `dati/push.js`). */

export const getChiavePush = () => request("/api/push/chiave");

export const iscriviPush = (sottoscrizione) =>
  request("/api/push/sottoscrivi", { method: "POST", body: sottoscrizione, auth: true });

export const annullaPush = (endpoint) =>
  request("/api/push/sottoscrivi", { method: "DELETE", body: { endpoint }, auth: true });


/* ---- La faccia e lo striscione ----

   Le immagini di profilo NON viaggiano dentro il JSON: hanno un
   indirizzo loro. È la scelta che tiene leggero il Cineforum, dove la
   stessa faccia comparirebbe quindici volte per pagina — così invece
   il browser la scarica una volta e se la tiene.

   ⚠️ Il `?v=` è obbligatorio e non è un vezzo: quelle immagini si
   servono con un anno di cache e `immutable`, quindi senza qualcosa
   che cambi nell'indirizzo chi si cambia la foto continuerebbe a
   vedere quella di prima — e a rifarlo altre tre volte convinto che
   il sito non salvi. Il valore è il momento in cui è stata messa. */

export function urlFaccia(utenteId, quando) {
  if (!utenteId || !quando) return null;

  return `${API_URL}/api/utenti/${utenteId}/faccia?v=${quando}`;
}

export function urlStriscione(immagineId) {
  if (!immagineId) return null;

  // Qui il `v` non serve: l'identificativo dell'immagine è già
  // irripetibile — cambiarla vuol dire un'altra riga, quindi un altro
  // indirizzo.
  return `${API_URL}/api/utenti/striscione/${immagineId}`;
}

export const salvaFaccia = (immagine) =>
  request("/api/utenti/io/faccia", { method: "PUT", body: { immagine }, auth: true });

export const togliFaccia = () =>
  request("/api/utenti/io/faccia", { method: "DELETE", auth: true });

/**
 * Lo striscione si riscrive per intero.
 *
 * `immagini` è l'elenco nell'ordine voluto: un numero è un'immagine
 * già lì che resta, un data URI è una nuova. Un solo indirizzo per
 * aggiungere, togliere e riordinare — sono la stessa cosa vista da
 * tre lati.
 */
export const salvaStriscione = (immagini) =>
  request("/api/utenti/io/striscione", { method: "PUT", body: { immagini }, auth: true });

/**
 * Quale pezzo di un'immagine si vede: due percentuali, come
 * `object-position`.
 *
 * Non passa da `salvaStriscione` apposta: quello riscrive la fascia
 * intera e fa viaggiare le immagini, questo manda due numeri — e si
 * chiama a ogni rilascio del dito mentre si trascina la foto.
 */
export const salvaFuocoStriscione = (id, x, y) =>
  request(`/api/utenti/io/striscione/${id}/fuoco`, {
    method: "PUT",
    body: { x, y },
    auth: true
  });

/** Le richieste di accesso ancora in sospeso (solo il proprietario). */
export const getRichiesteAccesso = () => request("/api/utenti/richieste", { auth: true });

export const getUtenti = () => request("/api/utenti", { auth: true });

/** Solo il proprietario: genera un link monouso (30 minuti) per chi ha perso la password. */
export const creaResetPassword = (id) =>
  request(`/api/utenti/${id}/reset-password`, { method: "POST", auth: true });

/** Chi ha il link sceglie la nuova password. */
export const resetPassword = (token, password) =>
  request("/api/utenti/reset-password", { method: "POST", body: { token, password } });

export const decidiAccesso = (id, approva) =>
  request(`/api/utenti/${id}/${approva ? "approva" : "rifiuta"}`, {
    method: "POST",
    auth: true
  });

/**
 * Apre o chiude la biblioteca a qualcuno.
 *
 * Accettare una richiesta dà la videoteca e basta: questa è l'altra
 * porta, e la apre solo il proprietario, una persona alla volta, dalla
 * Gestione. Non esiste un modo di prendersela da soli.
 */
export const impostaAccessoBiblioteca = (id, dentro) =>
  request(`/api/utenti/${id}/biblioteca`, {
    method: "POST",
    body: { dentro },
    auth: true
  });

/* ==================================================
   WISHLIST
   ================================================== */

export const getWishlist = () => request("/api/wishlist/all");

/* I desideri si leggono da fuori e si scrivono da casa: sono la lista
   della spesa della collezione di carta, e quello che ci finisce sopra
   poi entra in biblioteca. Il `auth: true` è arrivato con la 018 —
   prima queste tre erano le uniche rotte del sito che non chiedevano
   niente a nessuno. */

export const addToWishlist = (item) =>
  request("/api/wishlist", { method: "POST", body: item, auth: true });

export const updateWishlistItem = (id, item) =>
  request(`/api/wishlist/${id}`, { method: "PUT", body: item, auth: true });

export const deleteWishlistItem = (id) =>
  request(`/api/wishlist/${id}`, { method: "DELETE", auth: true });

/**
 * Sposta un desiderio in collezione.
 *
 * I dettagli li dà chi ha comprato: quanti volumi ha preso e di quale
 * edizione. Il desiderio non può saperlo — "Berserk" sono 42 volumi
 * nella serie rossa e 14 nella Deluxe — e senza sarebbe una serie in
 * collezione con zero volumi in casa.
 */
export const purchaseWishlistItem = (id, dettagli) =>
  request(`/api/wishlist-actions/purchase/${id}`, {
    method: "POST",
    body: dettagli ?? {},
    auth: true
  });

/* ==================================================
   LETTURA
   ================================================== */

// Le letture sono di chi le ha fatte: in lettura si dice di chi
// (`diChi`), in scrittura lo dice il token e basta.
export const getReadingHistory = (limite = 60) =>
  request(`/api/reading-history${diChi(`limit=${limite}`)}`);

// La cronologia vista per scaffale: una riga per serie, con dentro
// i volumi letti. Il raggruppamento lo fa il database.
//
// `utenteId` serve a guardare quella di un altro: senza, la scheda di
// una serie aperta dalla collezione di Nanaki mostrava i volumi letti
// da CHI GUARDA — cioè tutti spenti, come se lei non l'avesse mai
// aperta.
export const getStoricoPerSerie = (utenteId = null) =>
  request(`/api/reading-history/per-serie${diChi("", utenteId)}`);

export const addReadingHistory = (entry) =>
  request("/api/reading-history", { method: "POST", body: entry, auth: true });

// Serve a correggere un volume segnato per sbaglio: senza questo
// lo storico accumula errori e si smette di fidarsene.
export const deleteReadingHistory = (id) =>
  request(`/api/reading-history/${id}`, { method: "DELETE", auth: true });

// La stessa correzione, ma detta come la si pensa stando sul libro
// aperto: "il 5 non l'ho letto". Senza, tornare indietro di un volume
// vuol dire ritrovarlo in fondo alla cronologia.
export const deleteReadingHistoryVolume = (mangaId, volume) =>
  request(`/api/reading-history/serie/${mangaId}/volume/${volume}`, {
    method: "DELETE",
    auth: true
  });

// "Questa l'avevo già letta tutta": segna in un colpo i volumi da 1 a
// N che mancano. Una serie da venticinque letta prima di iscriversi
// erano venticinque click e venticinque richieste per dire una cosa
// sola.
export const segnaLettiFinoA = (mangaId, volume) =>
  request(`/api/reading-history/serie/${mangaId}/fino-a/${volume}`, {
    method: "POST",
    auth: true
  });

// E il contrario: togliere un'intera serie da quelle lette.
export const deleteReadingHistorySerie = (mangaId) =>
  request(`/api/reading-history/serie/${mangaId}`, { method: "DELETE", auth: true });

export const getReadingSessions = () => request(`/api/reading-sessions${diChi()}`);

export const saveReadingSession = (session) =>
  request("/api/reading-sessions", { method: "POST", body: session, auth: true });

export const updateReadingSession = (mangaId, volume) =>
  request(`/api/reading-sessions/${mangaId}`, {
    method: "PUT",
    body: { volume },
    auth: true
  });

export const deleteReadingSession = (mangaId) =>
  request(`/api/reading-sessions/${mangaId}`, { method: "DELETE", auth: true });

// Mollare una serie non è un fatto della serie ma di chi la stava
// leggendo: era una colonna di "Manga", ed è per questo che una serie
// droppata da uno spariva anche dall'elenco dell'altra. Le droppate si
// leggono dalle schede (campo `Droppate`), qui si scrivono.
export const droppaSerie = (mangaId) =>
  request(`/api/letture-droppate/${mangaId}`, { method: "POST", auth: true });

export const riprendiSerie = (mangaId) =>
  request(`/api/letture-droppate/${mangaId}`, { method: "DELETE", auth: true });

/* ==================================================
   NOTE
   ================================================== */

// Non c'è una lettura: le note arrivano attaccate alle schede
// (`Note` in /api/manga), perché sono una cosa che si sa dell'opera e
// non un elenco a sé. Qui si scrive soltanto — e solo le proprie.
export const creaNota = (mangaId, testo) =>
  request("/api/note", {
    method: "POST",
    body: { manga_id: mangaId, testo },
    auth: true
  });

export const modificaNota = (id, testo) =>
  request(`/api/note/${id}`, { method: "PUT", body: { testo }, auth: true });

export const eliminaNota = (id) =>
  request(`/api/note/${id}`, { method: "DELETE", auth: true });

/* ==================================================
   KACHINUKI-SEN
   ================================================== */

/**
 * Le partite giocate, dalla più recente.
 *
 * Si vedono tutte, di chiunque abbia giocato, e senza essere entrati:
 * la cronologia è un albo appeso al muro, non un diario. Salvare
 * invece vuole il token — una partita è di chi l'ha giocata, e chi
 * l'ha giocata lo dice la firma, non l'indirizzo.
 */
export const getTornei = (limite = 40) => request(`/api/tornei?limite=${limite}`);

export const getTorneo = (id) => request(`/api/tornei/${id}`);

export const salvaTorneo = (partita) =>
  request("/api/tornei", { method: "POST", body: partita, auth: true });

export const eliminaTorneo = (id) =>
  request(`/api/tornei/${id}`, { method: "DELETE", auth: true });

/* ==================================================
   VIDEOTECA
   ==================================================

   Gli anime visti. Vale la stessa regola del resto del sito: in
   lettura si può guardare la videoteca di un altro (`diChi()`), in
   scrittura chi sei lo dice il token e nient'altro.

   Qui però non c'è niente in comune: un anime non si possiede, quindi
   progresso, voti e note sono di ciascuno — non esiste l'equivalente
   dei «volumi posseduti». Nemmeno l'elenco: la videoteca è di chi la
   guarda, e ogni account ha la sua. */

/**
 * La videoteca di qualcuno.
 *
 * Senza argomenti è la propria (o quella del padrone di casa, per chi
 * guarda senza entrare). Con un identificativo è quella di un altro:
 * è così che la pagina personale di Nanaki mostra le sue copertine a
 * chiunque apra `/videoteca/chi/Nanaki`, e non è un permesso nuovo —
 * il server accetta `?utente=` in lettura da quando i lettori sono
 * due, e in scrittura continua a non guardarlo.
 */
export const getVideoteca = (utenteId = null) => request(`/api/anime${diChi("", utenteId)}`);

/** La serie con tutte le sue stagioni: l'indirizzo ne porta una, torna il gruppo. */
export const getAnime = (id) => request(`/api/anime/${id}${diChi()}`);

/**
 * «Se ti è piaciuto questo»: i consigli in fondo alla scheda.
 *
 * Chiamata a parte e non dentro `getAnime` perché ha tempi diversi di
 * un ordine di grandezza: la scheda è roba nostra e torna subito,
 * questa interroga AniList e AnimeClick. Unite, ogni apertura di un
 * anime aspetterebbe due siti esterni per mostrare le puntate.
 *
 * Porta `?utente=` come tutto il resto in lettura: i consigli si
 * dividono fra «da scoprire» e «riprendile» guardando chi ha visto
 * cosa, quindi cambiano da lettore a lettore.
 */
export const getSimiliAnime = (id) => request(`/api/anime/${id}/simili${diChi()}`);

/**
 * Cos'è una serie consigliata: trama in italiano, generi, dove si vede.
 *
 * Si passa quello che si ha. I consigli che vengono da AnimeClick
 * portano già il loro `animeclickId` e non c'è niente da cercare;
 * quelli di AniList hanno solo dei titoli, e il server li prova in
 * ordine — l'originale funziona meglio dell'inglese, quindi l'ordine
 * in cui arrivano è quello in cui vanno provati.
 */
export const getAnteprimaConsiglio = ({ animeclickId = null, titoli = [] }) => {
  const q = new URLSearchParams();

  if (animeclickId) q.set("animeclick_id", animeclickId);
  else q.set("titolo", titoli.slice(0, 3).join("\n"));

  return request(`/api/anime/consiglio/anteprima?${q}`, { auth: true });
};

/**
 * Toglie una serie dalla videoteca di chi ha premuto.
 *
 * Non è una cancellazione dal catalogo, se non quando non la guarda
 * più nessuno: spariscono le tue spunte, il tuo voto e le tue note, e
 * la scheda resta a chi la sta ancora guardando.
 */
export const togliDallaVideoteca = (id) =>
  request(`/api/anime/${id}`, { method: "DELETE", auth: true });

/* ---- I gruppi: le stagioni della stessa serie ----
   AnimeClick tiene Frieren in una scheda sola e Isekai Farming in due.
   Quando la seconda strada non si riconosce da sé, queste tre chiamate
   la sistemano a mano. */

export const accorpaStagione = (id, conId) =>
  request(`/api/anime/${id}/gruppo`, { method: "PUT", body: { con: conId }, auth: true });

export const staccaStagione = (id) =>
  request(`/api/anime/${id}/gruppo`, { method: "PUT", body: { stacca: true }, auth: true });

export const rinominaStagione = (id, { etichetta, ordine }) =>
  request(`/api/anime/${id}/gruppo`, {
    method: "PUT",
    body: { etichetta, ordine },
    auth: true
  });

export const rinominaGruppoAnime = (gruppoId, titolo) =>
  request(`/api/anime/gruppi/${gruppoId}`, { method: "PUT", body: { titolo }, auth: true });

/* ---- I tagli: le stagioni dentro una scheda sola ----
   L'altra faccia del problema. Frieren è UNA scheda con dentro 38
   puntate che sono due stagioni (28 + 10) numerate di seguito, e
   AnimeClick non segna il confine da nessuna parte: lo dà AniList, che
   tiene un media per stagione. `tagli` sono i numeri delle puntate da
   cui comincia una stagione nuova — per Frieren, [29]. */

export const impostaTagliStagioni = (id, tagli) =>
  request(`/api/anime/${id}/stagioni`, { method: "PUT", body: { tagli }, auth: true });

export const cercaTagliStagioni = (id) =>
  request(`/api/anime/${id}/stagioni/cerca`, { method: "POST", auth: true });

/**
 * Le uscite, già in ora italiana: `giorni` in avanti e `indietro`
 * all'indietro.
 *
 * Il passato non è un di più: "mi è sfuggito qualcosa?" è metà del
 * motivo per cui si apre un calendario. `indietro = 0` toglie del
 * tutto la finestra all'indietro.
 */
export const getCalendarioAnime = (giorni = 14, indietro = 14) =>
  request(`/api/anime/calendario${diChi(`giorni=${giorni}&indietro=${indietro}`)}`);

/**
 * I candidati su AnimeClick per un titolo.
 *
 * Restituisce una lista da far scegliere, mai una risposta sola: la
 * ricerca di AnimeClick ordina per titolo e non per pertinenza, e
 * "one piece" propone per primo un crossover con Dragon Ball.
 *
 * `segnale` serve alla ricerca che si aggiorna mentre si scrive: la
 * richiesta della lettera prima si annulla, così l'ultima risposta che
 * arriva è sempre quella dell'ultima cosa scritta.
 *
 * `per` è il numero di UN'ALTRA persona, e lo passa solo il pannello
 * dei consigli: ogni risultato torna con `giaSua`, cioè se quella
 * persona ce l'ha già in videoteca. Senza, consigliare una serie che
 * l'altro ha finito e votato sarebbe l'errore più facile da fare.
 */
export const cercaAnime = (titolo, segnale, { per = null } = {}) =>
  request(
    `/api/anime/cerca?titolo=${encodeURIComponent(titolo)}${per ? `&per=${per}` : ""}`,
    { auth: true, signal: segnale }
  );

/**
 * Di quante parti è fatta la serie a cui appartiene questa scheda.
 *
 * È la risposta a «cercare il titolo una volta sola»: si sceglie una
 * scheda e questo dice quali sono le sue stagioni, i suoi film e i
 * suoi OAV, ognuno con scritto se conviene prenderlo e perché. Non
 * aggiunge niente — è la proposta che si vede prima di premere.
 */
export const getFranchiseAnime = (animeclickId, segnale) =>
  request(`/api/anime/franchise/${animeclickId}`, { auth: true, signal: segnale });

/**
 * Cosa racconta una delle parti proposte, prima di aggiungerla.
 *
 * La proposta elenca dei titoli, e certi titoli non dicono niente —
 * «Koyomimonogatari», «Zoku Owarimonogatari». La trama non sta nella
 * pagina delle relazioni: va chiesta scheda per scheda, quindi si
 * chiede solo quella che si guarda.
 */
export const getAnteprimaAnime = (animeclickId, segnale) =>
  request(`/api/anime/anteprima/${animeclickId}`, { auth: true, signal: segnale });

/**
 * Aggiunge la serie alla videoteca. Con `parti`, la aggiunge INTERA.
 *
 * ⚠️ Può rispondere con `restanti`: le parti che non sono entrate nel
 * tempo di una richiesta. Non è un errore, è una serie lunga — si
 * richiama con le stesse parti finché quell'elenco non è vuoto.
 */
export const agganciaAnime = (animeclickId, { parti, nome } = {}) =>
  request("/api/anime", {
    method: "POST",
    body: { animeclick_id: animeclickId, parti, nome },
    auth: true
  });

/**
 * Ripassa la videoteca e rimette insieme le stagioni sparse.
 *
 * Serve a quello che c'era prima che il riconoscimento migliorasse:
 * una videoteca riempita una serie per volta si ritrova Shakugan no
 * Shana in tre copertine. Non aggiunge e non toglie niente.
 */
export const riunisciVideoteca = () =>
  request("/api/anime/riunisci", { method: "POST", auth: true });

/** Rilegge scheda ed episodi: serve alle serie in corso. */
export const rileggiAnime = (id) =>
  request(`/api/anime/${id}/rileggi`, { method: "POST", auth: true });

export const collegaAnimeAlManga = (id, mangaId) =>
  request(`/api/anime/${id}/manga`, {
    method: "PUT",
    body: { manga_id: mangaId },
    auth: true
  });

export const impostaVisione = (id, stato) =>
  request(`/api/anime/${id}/visione`, { method: "PUT", body: { stato }, auth: true });

/**
 * Spunta un episodio. Con `fino` spunta anche tutti quelli prima —
 * il gesto di chi torna dopo una serata e non vuole toccare otto
 * caselle una per una.
 */
export const segnaEpisodio = (id, numero, { fino = false } = {}) =>
  request(`/api/anime/${id}/episodi/${numero}`, {
    method: "POST",
    body: { fino },
    auth: true
  });

export const togliEpisodio = (id, numero) =>
  request(`/api/anime/${id}/episodi/${numero}`, { method: "DELETE", auth: true });

export const votaAnime = (id, voto) =>
  request(`/api/anime/${id}/voto`, { method: "PUT", body: { voto }, auth: true });

export const togliVotoAnime = (id) =>
  request(`/api/anime/${id}/voto`, { method: "DELETE", auth: true });

/**
 * Un commento: con `numeroEpisodio` parla di quella puntata, senza
 * parla della serie intera.
 */
export const creaNotaAnime = (id, { testo, numeroEpisodio = null, spoiler = false }) =>
  request(`/api/anime/${id}/note`, {
    method: "POST",
    body: { testo, numero_episodio: numeroEpisodio, spoiler },
    auth: true
  });

export const modificaNotaAnime = (noteId, { testo, spoiler }) =>
  request(`/api/anime/note/${noteId}`, {
    method: "PUT",
    body: { testo, spoiler },
    auth: true
  });

export const eliminaNotaAnime = (noteId) =>
  request(`/api/anime/note/${noteId}`, { method: "DELETE", auth: true });

/**
 * Il ripiano in vetrina: mettere e togliere sono lo stesso indirizzo.
 *
 * Non è «le ho dato cinque stelle» — quella è la classifica, e si
 * ricava dai voti. I preferiti sono le poche serie che uno sceglie di
 * mostrare in fondo alla propria pagina.
 */
export const preferisciAnime = (id) =>
  request(`/api/anime/${id}/preferito`, { method: "POST", auth: true });

/* ==================================================
   CINEFORUM
   ==================================================

   La piazza della videoteca: quello che hanno fatto tutti, senza
   doversi seguire.

   Vale la regola di sempre e conviene ripeterla, perché qui si vede
   più che altrove: LEGGERE è di tutti, anche di chi non è entrato —
   è il senso della cosa — e SCRIVERE lo dice solo il token. */

/**
 * Il feed. `prima` è l'istante da cui riprendere, e arriva dalla
 * risposta precedente invece di essere ricalcolato qui: due post
 * possono cadere nello stesso millisecondo, e ripartire da «l'ultimo
 * che ho visto» ne salterebbe uno.
 */
export const getCineforum = ({ prima = null, quanti = null, utente = null } = {}) => {
  const parametri = new URLSearchParams();

  if (prima) parametri.set("prima", new Date(prima).toISOString());
  if (quanti) parametri.set("quanti", String(quanti));
  if (utente) parametri.set("utente", String(utente));

  const coda = parametri.toString();

  return request(`/api/cineforum${coda ? `?${coda}` : ""}`);
};

export const scriviMessaggio = ({ testo, animeId = null }) =>
  request("/api/cineforum/messaggi", { method: "POST", body: { testo, animeId }, auth: true });

export const modificaMessaggio = (id, testo) =>
  request(`/api/cineforum/messaggi/${id}`, { method: "PUT", body: { testo }, auth: true });

export const eliminaMessaggio = (id) =>
  request(`/api/cineforum/messaggi/${id}`, { method: "DELETE", auth: true });

/** Il cuore commuta: lo stesso bottone lo mette e lo toglie. */
export const cuoreCineforum = (chiave) =>
  request("/api/cineforum/cuore", { method: "POST", body: { chiave }, auth: true });

export const rispondiCineforum = (chiave, testo) =>
  request("/api/cineforum/risposte", { method: "POST", body: { chiave, testo }, auth: true });

export const modificaRisposta = (id, testo) =>
  request(`/api/cineforum/risposte/${id}`, { method: "PUT", body: { testo }, auth: true });

export const eliminaRisposta = (id) =>
  request(`/api/cineforum/risposte/${id}`, { method: "DELETE", auth: true });

/* ---- La campanella ----
   Cosa è successo che TI riguarda: risposte ai tuoi post, cuori,
   commenti su serie che hai visto. Solo per chi è entrato — senza
   sapere chi sei non c'è niente da calcolare. */

export const getAvvisi = () => request("/api/cineforum/avvisi", { auth: true });

export const segnaAvvisiLetti = () =>
  request("/api/cineforum/avvisi/letti", { method: "POST", auth: true });

/* ---- Le pagine delle persone ----
   Il soprannome è l'indirizzo pubblico di ciascuno: si cerca per
   nome, non per numero, e l'indirizzo che ne esce si può mandare. */

export const getProfiloVideoteca = (nickname) =>
  request(`/api/cineforum/profilo/${encodeURIComponent(nickname)}`);

export const getCommentiDi = (nickname) =>
  request(`/api/cineforum/commenti/${encodeURIComponent(nickname)}`);

export const getConfronto = (a, b) =>
  request(`/api/cineforum/confronto/${encodeURIComponent(a)}/${encodeURIComponent(b)}`);

/** Chi c'è, con quante serie ha: serve alla ricerca per soprannome. */
export const getPersone = () => request("/api/cineforum/chi");

/**
 * Il soprannome di chi guarda.
 *
 * La barra punta a `/videoteca/io`, che è un indirizzo fisso perché
 * si disegna prima di sapere chi sei; questa chiamata è come quella
 * pagina scopre di chi deve mostrare la videoteca. Chi non è entrato
 * riceve il padrone di casa, come ovunque nel sito.
 */
export const getIoVideoteca = () => request("/api/cineforum/io", { auth: true });

/* ---- I consigli ----
   «Guarda questo», detto a una persona sola. Non è il Cineforum con
   un destinatario: lì si racconta, qui si consegna qualcosa — una
   copertina, due righe di perché — e si vuole sapere se è arrivata.

   Si consiglia anche quello che nessuno dei due ha in videoteca (la
   ricerca è la stessa di «aggiungi una serie»), quindi la cartolina
   si porta dietro titolo e copertina invece di puntare a una scheda
   che potrebbe non esistere. */

export const mandaConsiglio = ({ a, animeclickId, titolo, coverUrl, testo }) =>
  request("/api/cineforum/consigli", {
    method: "POST",
    body: { a, animeclickId, titolo, coverUrl, testo },
    auth: true
  });

/**
 * Le cartoline che non hai ancora aperto.
 *
 * La chiede la cornice a ogni apertura del mondo videoteca: è la
 * lettura che decide se mostrare l'animazione a schermo intero, e sul
 * server ha un indice tutto suo perché costi quanto una chiave.
 */
export const getConsigliInArrivo = () =>
  request("/api/cineforum/consigli/in-arrivo", { auth: true });

/**
 * «L'ho vista».
 *
 * Si manda quando la cartolina COMPARE, non quando si chiude: chi
 * chiude la scheda a metà animazione l'ha comunque vista, e
 * rimostrargliela per sempre sarebbe il modo sbagliato di sbagliare.
 * È anche il momento in cui scatta l'avviso per chi l'ha mandata.
 */
export const segnaConsiglioAperto = (id) =>
  request(`/api/cineforum/consigli/${id}/aperto`, { method: "POST", auth: true });

/* ==================================================
   MERCATO
   ================================================== */

// Niente parametro "months": la Browse API di eBay vede solo gli
// annunci attivi, non le vendite passate, quindi non esiste una
// finestra temporale da chiedere.
//
// `edizione`/`altreEdizioni` servono a non mischiare i prezzi di
// edizioni diverse della stessa opera (es. Perfect Edition vs
// classica); `volumiTotali` al server per riconoscere se un annuncio
// sembra la serie completa.
export function getMarketPrice({ titolo, edizione, altreEdizioni, volumiTotali }) {
  const parametri = new URLSearchParams({ query: titolo });

  if (edizione) parametri.set("edizione", edizione);
  if (altreEdizioni?.length) parametri.set("altreEdizioni", altreEdizioni.join(","));
  if (volumiTotali) parametri.set("volumiTotali", String(volumiTotali));

  return request(`/api/marketplace/avg-price?${parametri.toString()}`);
}
