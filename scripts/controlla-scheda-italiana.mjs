// «Compila dal titolo» da AnimeClick (server/animeclick.js), con una finta rete.
//
//   node scripts/controlla-scheda-italiana.mjs     (gira da solo, vedi `npm run controlla`)
//
// Le pagine qui sotto sono COSTRUITE A MANO sulla forma di quelle vere (come le
// fixtures del bot e del backend): proteggono il nostro codice dai cambiamenti
// nostri, non si accorgono se AnimeClick cambia l'HTML.
import { leggiEdizioni, leggiScheda, schedaItaliana, statoDa } from "../server/animeclick.js";

let errori = 0;

function uguale(ottenuto, atteso, nome) {
  const ok = JSON.stringify(ottenuto) === JSON.stringify(atteso);

  if (!ok) errori++;

  console.log(`${ok ? "✓" : "✗"} ${nome}${ok ? "" : `\n    atteso:   ${JSON.stringify(atteso)}\n    ottenuto: ${JSON.stringify(ottenuto)}`}`);
}

const MODULO = `<form name="search_manga"><input type="hidden" name="search_manga[_token]" value="tok3n" /></form>`;

const RICERCA = {
  data: {
    html:
      `<div class="col-sm-3"><div class="ac-thumbnail" data-bs-content="<h5>tooltip</h5>"><a href="/manga/9607/berserk"><img></a>` +
      `<div class="ac-caption"><h5>Berserk</h5><div class="pull-right">1989</div></div></div></div>` +
      `<div class="col-sm-3"><div class="ac-thumbnail"><a href="/manga/777/gogo-berserk"><img></a>` +
      `<div class="ac-caption"><h5>Gogo Berserk</h5></div></div></div>`
  }
};

const SCHEDA = `<!doctype html><html><head>
<meta property="og:title" content="Berserk" />
<meta property="og:image" content="https://www.animeclick.it/immagini/manga/Berserk/cover-giapponese.jpg" />
</head><body>
<dl class="ac-dl-horizontal">
  <dt>Titolo originale</dt><dd>ベルセルク (Berserk)</dd>
  <dt>Storia</dt><dd><a href="/staff/101">Kentaro Miura</a></dd>
  <dt>Storia</dt><dd><a href="/staff/102">Kouji Mori</a></dd>
  <dt>Disegni</dt><dd><a href="/staff/101">Kentaro Miura</a></dd>
  <dt>Genere</dt><dd><a href="#">Azione</a>, <a href="#">Dark Fantasy</a></dd>
  <dt>Categoria</dt><dd><a href="#">Seinen</a> <a href="#">Pubblico Adulto</a></dd>
  <dt>Anno</dt><dd>1989 - in corso</dd>
  <dt>Volumi</dt><dd>43</dd>
  <dt>Stato in patria</dt><dd>Non concluso</dd>
  <dt>Stato in Italia</dt><dd>In corso</dd>
  <dt>Disponibilit&agrave;</dt><dd><a href="/editore/panini">Panini Comics</a> <a href="https://mangayo.example">Compralo su Mangayo</a></dd>
</dl>
<div id="trama-div" class="well">Trama:<br>Guts &egrave; un mercenario.<br><br>Porta una spada enorme. Note: la serie prosegue con un altro disegnatore.</div>
</body></html>`;

const riga = (titolo, editore, data, prezzo, immagine) =>
  `<tr><td>${immagine ? `<img class="anteprima-img" src="/segnaposto.gif" data-img="${immagine}">` : ""}<a href="#">${titolo}</a></td>` +
  `<td>${editore}</td><td>${data}</td><td>${prezzo} &euro;</td></tr>`;

const EDIZIONI = `<table><tbody>
${riga("Berserk Deluxe 1", "Panini Comics", "20/09/2019", "18,90", "/images/Manga_Cover/BerserkDeluxe1.jpg")}
${riga("Berserk 1", "Panini Comics", "05/03/1999", "5,16", "/images/Manga_Cover/Berserk1.jpg")}
${riga("Berserk 2", "Panini Comics", "10/04/1999", "5,16", "/images/Manga_Cover/Berserk2.jpg")}
${riga("Berserk Ristampa 2", "Panini Comics", "01/02/2020", "4,90", "/images/Manga_Cover/BerserkR2.jpg")}
${riga("Berserk (La Gazzetta dello Sport) 1", "Gazzetta", "02/06/2014", "7,99", null)}
${riga("Berserk 3", "Panini Comics", "01/12/2099", "6,90", "/images/Manga_Cover/Berserk3.jpg")}
</tbody></table>`;

// ------------------------------------------------------------------
// Pezzi singoli
// ------------------------------------------------------------------

const scheda = leggiScheda(SCHEDA, 9607);

uguale(scheda.editore, "Panini Comics", "editore dalla riga Disponibilità, senza il negozio");
uguale(scheda.trama, "Guts è un mercenario.\n\nPorta una spada enorme.", "trama in italiano, con i paragrafi e senza le Note");
uguale(scheda.autore, "Kentaro Miura, Kouji Mori", "due sceneggiatori");
uguale(scheda.categoria, "seinen", "categoria");
uguale([scheda.statoItalia, scheda.statoPatria], ["in_corso", "in_corso"], "«Non concluso» non è «conclusa»");

const oggi = new Date("2026-12-09T12:00:00Z");
const edizioni = leggiEdizioni(EDIZIONI, { titolo: "Berserk", editore: "Panini Comics", oggi });

uguale(edizioni.prezzoCopertina, 4.9, "prezzo: l'ultima uscita (la ristampa), non l'annuncio né la Deluxe");
uguale(edizioni.copertina, "https://www.animeclick.it/images/Manga_Cover/Berserk1.jpg", "copertina: il volume 1 italiano, non la Deluxe");
uguale(edizioni.volumiItalia, 2, "volumi usciti in Italia (non il 3 annunciato)");

uguale(
  leggiEdizioni(EDIZIONI, { titolo: "Berserk", edizione: "Deluxe", oggi }).prezzoCopertina,
  18.9,
  "con un'edizione scritta si prende quella"
);
uguale(leggiEdizioni("<p>niente</p>").prezzoCopertina, null, "pagina senza tabella: niente, senza errori");
uguale(statoDa("Completato"), "conclusa", "Completato → conclusa");
uguale(statoDa("Sospeso"), "sospesa", "Sospeso → sospesa");

// ------------------------------------------------------------------
// Tutto il giro, con una finta rete (e la pagina pubblicitaria)
// ------------------------------------------------------------------

function finta(pagine) {
  const chieste = [];

  const fetchImpl = async (url, opzioni) => {
    chieste.push(`${opzioni.method} ${url}`);

    const voce = pagine[`${opzioni.method} ${url}`] ?? pagine[url];

    if (!voce) return new Response("non trovata", { status: 404 });
    if (voce.rinvio) return new Response(null, { status: 302, headers: { location: voce.rinvio, "set-cookie": "s=1; path=/" } });
    if (voce.status) return new Response("", { status: voce.status });

    if (voce.cookie && !String(opzioni.headers.Cookie || "").includes(voce.cookie)) {
      return new Response("senza cookie", { status: 400 });
    }

    return new Response(typeof voce.corpo === "string" ? voce.corpo : JSON.stringify(voce.corpo), {
      status: 200,
      headers: {
        "content-type": typeof voce.corpo === "string" ? "text/html" : "application/json",
        ...(voce.imposta ? { "set-cookie": voce.imposta } : {})
      }
    });
  };

  return { fetchImpl, chieste };
}

const B = "https://www.animeclick.it";

{
  const { fetchImpl, chieste } = finta({
    [`GET ${B}/ricerca/manga`]: { corpo: MODULO, imposta: "PHPSESSID=abc; path=/" },
    [`POST ${B}/ricerca/manga`]: { corpo: RICERCA, cookie: "PHPSESSID=abc" },
    [`${B}/manga/9607/-/`]: { corpo: SCHEDA },
    // La pagina pubblicitaria: si va dritti a «continua».
    [`${B}/manga/9607/-/edizioni`]: { rinvio: `${B}/video-intro?r=/manga/9607/-/edizioni&campaign=281` },
    [`${B}/video-intro/continua?r=/manga/9607/-/edizioni&campaign=281`]: { corpo: EDIZIONI, cookie: "s=1" }
  });

  const r = await schedaItaliana({ titolo: "berserk", fetchImpl, oggi });

  uguale(r.trovato, true, "giro completo: trovata");
  uguale(r.animeClickId, 9607, "giro completo: l'opera giusta, non «Gogo Berserk»");
  uguale(
    [r.editore, r.prezzoCopertina, r.coverurl, r.statoSerie, r.genere],
    ["Panini Comics", 4.9, `${B}/images/Manga_Cover/Berserk1.jpg`, "in_corso", "Azione, Dark Fantasy"],
    "giro completo: editore, prezzo, copertina italiana, stato, generi"
  );
  uguale(r.volumitotali, null, "serie in corso: il totale resta vuoto");
  uguale(chieste.some((c) => c.includes("/video-intro?")), false, "la pagina pubblicitaria non si apre nemmeno");
}

{
  const { fetchImpl } = finta({
    [`GET ${B}/ricerca/manga`]: { corpo: MODULO },
    [`POST ${B}/ricerca/manga`]: { corpo: RICERCA }
  });

  const r = await schedaItaliana({ titolo: "Kingdom Hearts", fetchImpl, oggi });

  uguale(r.trovato, false, "nessun titolo somigliante: non si compila la serie sbagliata");
}

{
  const { fetchImpl } = finta({
    [`GET ${B}/ricerca/manga`]: { corpo: MODULO },
    [`POST ${B}/ricerca/manga`]: { corpo: RICERCA },
    [`${B}/manga/9607/-/`]: { corpo: SCHEDA },
    [`${B}/manga/9607/-/edizioni`]: { status: 500 }
  });

  const r = await schedaItaliana({ titolo: "Berserk", fetchImpl, oggi });

  uguale(
    [r.trovato, r.trama !== null, r.prezzoCopertina, r.copertinaItaliana],
    [true, true, null, false],
    "edizioni giù: la scheda vale lo stesso, senza prezzo né copertina italiana"
  );
}

{
  const { fetchImpl } = finta({ [`GET ${B}/ricerca/manga`]: { status: 403 } });
  let messaggio = null;

  try {
    await schedaItaliana({ titolo: "Berserk", fetchImpl, oggi });
  } catch (e) {
    messaggio = e.constructor.name;
  }

  uguale(messaggio, "AnimeClickRifiuta", "un 403 si riconosce come rifiuto");
}

if (errori) {
  console.error(`\n✗ ${errori} controlli falliti`);
  process.exit(1);
}

console.log("\n✓ Scheda italiana da AnimeClick: tutto a posto");
