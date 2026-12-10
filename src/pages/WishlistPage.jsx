import { useMemo, useState } from "react";
import Pagina from "../ui/Pagina";
import Icon from "../app/Icon";
import { Bottone, CampoRicerca } from "../ui/Controlli";
import { CaricamentoElenco, Errore, Vuoto } from "../ui/Stati";
import useRisorsa from "../dati/useRisorsa";
import { useSessione } from "../dati/sessione";
import { useAccessoProtetto } from "../dati/accesso";
import { useCollezione } from "../dati/collezione";
import {
  addToWishlist,
  annullaAcquisti,
  deleteWishlistItem,
  getUsciteManga,
  getWishlist,
  purchaseWishlistItem,
  registraAcquisto,
  updateWishlistItem
} from "../services/api";
import { vibra } from "../dati/tatto";
import { chiedi } from "../dati/conferme";
import { chiudibile, euro, numeriMancantiUsciti } from "../dati/serie";
import {
  Mucchio,
  RigaSpesa,
  CartaMancanti,
  PopupVolumi,
  RigaDesiderio
} from "../ui/wishlist/Righe";
import { ModuloComprato, ModuloDesiderio } from "../ui/wishlist/Moduli";

/**
 * DA COMPRARE — la lista della spesa (04/10/2026).
 *
 * Era la pagina dei desideri: una riga per serie con la trama, tre
 * bottoni e un «Elimina» rosso sempre a un millimetro da «Comprato».
 * Prometteva «con dove trovarle» e non lo diceva mai. Adesso risponde
 * a «cosa devo comprare?», in tre mucchi:
 *
 *   ESCONO ORA       i volumi delle vostre serie in uscita nelle due
 *                    settimane, nella vostra edizione (`/api/manga/uscite`)
 *   PER CHIUDERE     le serie a cui mancano uno, due o tre volumi
 *   DESIDERI         le serie che non avete ancora, come prima
 *
 * e in fondo quanto costano le prime due. «Preso» registra l'acquisto
 * come il bot di Telegram, subito, con un tocco solo (10/12/2026: prima
 * aspettava cinque secondi con «Annulla»). Il volume resta in lista
 * spuntato, e la conferma si chiede solo per togliere la spunta, che
 * annulla l'acquisto. Modifica ed Elimina stanno sotto i puntini.
 *
 * Dei desideri il modulo fa il lavoro pesante: basta il titolo, il resto
 * lo cerca il bottone «Compila» con lo stesso servizio delle schede.
 */

const GIORNO = new Intl.DateTimeFormat("it-IT", { weekday: "long", day: "numeric", timeZone: "Europe/Rome" });

function giornoBreve(data) {
  return GIORNO.format(new Date(`${data}T12:00:00`));
}

const VUOTO = {
  titolo: "",
  autori: "",
  coverurl: "",
  trama: "",
  generi: "",
  volumitotali: "",
  dovecomprare: ""
};

export default function WishlistPage() {
  const { dati, inCorso, errore, ricarica, setDati } = useRisorsa(getWishlist, { chiave: "wishlist" });

  // I desideri sono la lista della spesa della collezione di carta:
  // si leggono da fuori, li scrive la casa. Da quando le registrazioni
  // valgono per la videoteca il server rifiuta le scritture di chi in
  // biblioteca sta solo guardando — e i comandi qui spariscono invece
  // di restare lì a promettere qualcosa.
  const { bibliotecaSolaLettura } = useSessione();
  const eseguiProtetto = useAccessoProtetto();

  const [modulo, setModulo] = useState(null); // null = chiuso
  const [ricercaTesto, setRicerca] = useState("");
  const [problema, setProblema] = useState(null);

  // La serie di cui si sta dicendo quanti volumi si sono presi, e la
  // riga di spiegazione che resta dopo (per esempio quando l'edizione
  // in collezione c'era già).
  const [daComprare, setDaComprare] = useState(null);
  const [nota, setNota] = useState(null);

  // Le uscite e le serie quasi complete.
  const { serie: collezione, ricarica: ricaricaCollezione } = useCollezione();
  const uscite = useRisorsa(() => getUsciteManga(14), { chiave: "uscite:14" });

  // I volumi spuntati in questa visita: chiave «serie:numero» → gli id degli
  // acquisti scritti, che servono per annullarli. Restano in lista, spuntati,
  // finché non si lascia la pagina: così la spunta si può ancora togliere.
  const [spuntati, setSpuntati] = useState(() => new Map());
  const [prendendo, setPrendendo] = useState(null);

  // Le uscite si ricordano fra una visita e l'altra: un volume comprato nel
  // frattempo (da qui, dal bot, da un altro telefono) ci può comparire ancora
  // come «da prendere». La collezione è ricaricata, e ha l'ultima parola: se il
  // numero è già in casa non si offre. Era il modo di comprare due volte lo
  // stesso volume.
  const escono = useMemo(() => {
    const inCasa = new Map((collezione || []).map((s) => [String(s.id), new Set(s.numeri)]));

    return (uscite.dati?.uscite || []).filter((u) => {
      if (spuntati.has(`${u.serie.id}:${u.numero}`)) return true;
      if (u.stato === "gia") return false;

      return !inCasa.get(String(u.serie.id))?.has(u.numero);
    });
  }, [uscite.dati, spuntati, collezione]);

  // Una carta per serie, con i numeri che mancano FRA QUELLI GIÀ USCITI,
  // più quelli spuntati adesso (la collezione ricaricata li ha già in casa).
  // I volumi in arrivo stanno solo in «Escono ora»: qui non compaiono,
  // né come mancanti né nel conto.
  const perChiudere = useMemo(() => {
    const inUscita = new Set(escono.map((u) => `${u.serie.id}:${u.numero}`));

    return (collezione || [])
      // Smessa = non la compriamo più: i buchi restano, ma non sono spesa.
      .filter((s) => !s.droppato && !s.smessa)
      .map((s) => {
        const appenaPresi = [...spuntati.keys()]
          .filter((k) => k.startsWith(`${s.id}:`))
          .map((k) => Number(k.split(":")[1]));
        const numeri = [...new Set([...numeriMancantiUsciti(s), ...appenaPresi])]
          .filter((n) => !inUscita.has(`${s.id}:${n}`))
          .sort((x, y) => x - y);

        return { serie: s, numeri };
      })
      .filter((c) => c.numeri.length > 0)
      // Le più vicine alla fine per prime, a parità quelle più avanti.
      .sort((a, b) => a.numeri.length - b.numeri.length || b.serie.posseduti - a.serie.posseduti);
  }, [collezione, escono, spuntati]);

  // La serie di cui è aperto il riquadro con i numeri da segnare.
  const [apertaId, setApertaId] = useState(null);

  /** Un tocco: se non è spuntato si registra subito; se lo è, si chiede prima di annullare. */
  const segna = (serieId, numero, titolo) => {
    const chiave = `${serieId}:${numero}`;

    if (prendendo) return;

    if (spuntati.has(chiave)) togli(chiave, titolo, numero);
    else preso(serieId, numero, titolo);
  };

  const chiaveUscita = (u) => `${u.serie.id}:${u.numero}`;
  // I numeri già spuntati non contano più nella spesa.
  const ancoraDaPrendere = (c) => c.numeri.filter((n) => !spuntati.has(`${c.serie.id}:${n}`));

  const daSpendere = {
    uscite: escono.filter((u) => !spuntati.has(chiaveUscita(u))),
    chiudere: perChiudere.map((c) => ({ ...c, numeri: ancoraDaPrendere(c) }))
  };

  // Volumi, non righe: una carta può valerne molti.
  const volumiDaPrendere =
    daSpendere.uscite.length + daSpendere.chiudere.reduce((n, c) => n + c.numeri.length, 0);

  const totale =
    daSpendere.uscite.reduce((t, u) => t + (u.serie.prezzo_stimato || 0), 0) +
    daSpendere.chiudere.reduce((t, c) => t + (c.serie.costo || 0) * c.numeri.length, 0);

  // Le due specie di «ti mancano»: chiudere una serie e rimettersi in
  // pari su una in corso non sono la stessa spesa.
  const perCompletare = perChiudere.filter((c) => chiudibile(c.serie));
  const perEssereInPari = perChiudere.filter((c) => !chiudibile(c.serie));
  const serieAperta = perChiudere.find((c) => Number(c.serie.id) === apertaId) || null;

  async function preso(serieId, numero, titolo) {
    const chiave = `${serieId}:${numero}`;

    vibra("conferma");
    setProblema(null);
    setNota(null);
    setPrendendo(chiave);

    try {
      const esito = await eseguiProtetto(() => registraAcquisto(serieId, { volumi: [numero], senzaDoppioni: true }));

      if (esito?.giaPresenti?.length && !esito?.acquisti?.length) {
        // Era già in casa: niente acquisto, e la lista si rimette in pari.
        setNota(`${titolo} ${numero} era già in casa: non l'ho registrato di nuovo.`);
        uscite.ricarica?.();
      } else {
        setSpuntati((m) => new Map(m).set(chiave, (esito?.acquisti || []).map(Number)));
        setNota(`${titolo} ${numero} registrato.`);
      }

      ricaricaCollezione();
    } catch (e) {
      if (!e?.annullato) setProblema(`${titolo} ${numero} non è stato registrato.`);
    } finally {
      setPrendendo(null);
    }
  }

  async function togli(chiave, titolo, numero) {
    const ok = await chiedi({
      titolo: `Togliere la spunta da ${titolo} ${numero}?`,
      testo: "L'acquisto viene annullato e il volume torna fra quelli da comprare.",
      conferma: "Togli la spunta"
    });

    if (!ok) return;

    setProblema(null);
    setNota(null);
    setPrendendo(chiave);

    try {
      const ids = spuntati.get(chiave) || [];

      if (ids.length) await eseguiProtetto(() => annullaAcquisti(ids));

      setSpuntati((m) => {
        const n = new Map(m);

        n.delete(chiave);

        return n;
      });
      setNota(`${titolo} ${numero}: acquisto annullato.`);
      ricaricaCollezione();
    } catch (e) {
      if (!e?.annullato) setProblema(`Non sono riuscito ad annullare ${titolo} ${numero}.`);
    } finally {
      setPrendendo(null);
    }
  }

  // `dati || []` sta dentro il useMemo: fuori creerebbe un array nuovo
  // a ogni render, e il filtro si rifarebbe da capo anche quando non
  // è cambiato niente.
  const visibili = useMemo(() => {
    const elementi = dati || [];
    const testo = ricercaTesto.trim().toLowerCase();

    if (!testo) return elementi;

    return elementi.filter((e) =>
      [e.titolo, e.autori, e.generi, e.dovecomprare]
        .filter(Boolean)
        .some((campo) => String(campo).toLowerCase().includes(testo))
    );
  }, [dati, ricercaTesto]);

  /* -------------------- Azioni -------------------- */

  async function salva(valori) {
    setProblema(null);

    const corpo = {
      ...valori,
      volumitotali: valori.volumitotali === "" ? null : Number(valori.volumitotali)
    };

    try {
      if (valori.id) {
        await eseguiProtetto(() => updateWishlistItem(valori.id, corpo));
      } else {
        await eseguiProtetto(() => addToWishlist(corpo));
      }

      setModulo(null);
      ricarica();
    } catch {
      setProblema("Il salvataggio non è andato a buon fine.");
    }
  }

  // La conferma la chiede il menu (secondo tocco): niente finestra del browser.
  async function elimina(elemento) {
    setProblema(null);
    setDati((precedenti) => (precedenti || []).filter((e) => e.id !== elemento.id));

    try {
      await eseguiProtetto(() => deleteWishlistItem(elemento.id));
    } catch (e) {
      // «Annullato» vuol dire che l'accesso è stato chiuso o che la
      // biblioteca non è sua: l'ha già detto il riquadro, e un secondo
      // avviso rosso qui sotto direbbe che si è rotto qualcosa.
      if (!e?.annullato) setProblema("Non sono riuscito a eliminare la voce.");
      ricarica();
    }
  }

  async function comprato(elemento, dettagli) {
    setProblema(null);
    setNota(null);

    try {
      const esito = await eseguiProtetto(() =>
        purchaseWishlistItem(elemento.id, dettagli)
      );

      setDaComprare(null);

      // Il server risponde così quando quell'edizione in collezione c'era
      // già: la voce sparisce comunque dalla wishlist, ed è bene dire
      // perché invece di lasciar credere di averla appena aggiunta.
      if (esito?.duplicated) {
        setNota(`«${elemento.titolo}» era già in collezione: ho tolto solo il desiderio.`);
      }

      ricarica();
    } catch (errore) {
      console.error("Spostamento in collezione fallito:", errore);

      // Col solo "non ci sono riuscito" un vincolo del database sembra
      // un problema di quella serie lì. Dirlo cambia la domanda che ci
      // si fa davanti all'avviso.
      setProblema(
        errore?.dettagli
          ? `Non sono riuscito a spostare la serie in collezione: ${errore.dettagli}`
          : "Non sono riuscito a spostare la serie in collezione."
      );
    }
  }

  return (
    <Pagina
      titolo="Da comprare"
      sommario="Uscite, ultimi volumi e desideri, in un posto solo."
      azioni={
        <div className="flex flex-wrap items-center gap-3">
          <CampoRicerca
            valore={ricercaTesto}
            onCambia={setRicerca}
            segnaposto="Cerca fra i desideri…"
            risultati={visibili.length}
          />

          {/* Sul telefono «Aggiungi» è il tondo in basso a destra, come
              nella Collezione e negli Anime: qui occupava una riga sua. */}
          {!bibliotecaSolaLettura && (
            <Bottone onClick={() => setModulo(VUOTO)} className="hidden md:inline-flex">
              Aggiungi
            </Bottone>
          )}
        </div>
      }
    >
      {!bibliotecaSolaLettura && (
        <button
          type="button"
          onClick={() => setModulo(VUOTO)}
          aria-label="Aggiungi un desiderio"
          className="tondo-fisso fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom))] right-4 z-sticky grid h-14 w-14 place-items-center rounded-full insegna transition-transform duration-quick active:scale-95 md:hidden
            focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brass-400 focus-visible:ring-offset-2 focus-visible:ring-offset-shelf"
        >
          <Icon nome="plus" dimensione={24} />
        </button>
      )}

      <div className="space-y-8">
        {/* Il riepilogo sta in cima: i soldi sono la prima cosa che si
            vuole sapere prima di entrare in fumetteria, e i desideri
            stavano sotto tutto senza nessun segno che esistessero. */}
        {!ricercaTesto && (volumiDaPrendere > 0 || (dati || []).length > 0) && (
          <p className="-mb-3 flex flex-wrap items-baseline gap-x-2 gap-y-1 px-1 text-sm text-ink-muted">
            {volumiDaPrendere > 0 && (
              <>
                <span className="font-numeric text-2xl font-semibold text-ambra [text-shadow:0_0_18px_rgb(var(--c-ambra)/0.35)]">{euro(totale)}</span>
                <span>per {volumiDaPrendere === 1 ? "1 volume" : `${volumiDaPrendere} volumi`}</span>
              </>
            )}

            {(dati || []).length > 0 && (
              <>
                {volumiDaPrendere > 0 && <span aria-hidden="true">·</span>}
                <button
                  type="button"
                  onClick={() => document.getElementById("desideri")?.scrollIntoView({ block: "start" })}
                  className="underline decoration-ink-faint decoration-dotted underline-offset-4 hover:text-ink-bright"
                >
                  {(dati || []).length === 1 ? "1 desiderio" : `${(dati || []).length} desideri`}
                </button>
              </>
            )}
          </p>
        )}

        {problema && (
          <p
            role="alert"
            className="rounded-card border border-ember/25 bg-ember/10 px-4 py-3 text-sm text-ember"
          >
            {problema}
          </p>
        )}

        {nota && (
          <p
            role="status"
            className="rounded-card border border-lapis/25 bg-lapis/10 px-4 py-3 text-sm text-lapis"
          >
            {nota}
          </p>
        )}

        {modulo && (
          <ModuloDesiderio
            valori={modulo}
            onSalva={salva}
            onAnnulla={() => setModulo(null)}
          />
        )}

        {daComprare && (
          <ModuloComprato
            elemento={daComprare}
            onConferma={(dettagli) => comprato(daComprare, dettagli)}
            onAnnulla={() => setDaComprare(null)}
          />
        )}

        {!ricercaTesto && escono.length > 0 && (
          <Mucchio titolo="Escono ora">
            {escono.map((u) => (
              <RigaSpesa
                key={`u${u.serie.id}:${u.numero}`}
                a={`/serie/${u.serie.id}`}
                idSerie={u.serie.id}
                copertina={u.copertina}
                ripiego={u.serie.copertina}
                titolo={`${u.serie.titolo} ${u.numero}`}
                sotto={[giornoBreve(u.data), u.editore].filter(Boolean).join(" · ")}
                avviso={u.stato === "manca" ? `prima te ne ${u.mancanti === 1 ? "manca 1" : `mancano ${u.mancanti}`}` : null}
                prezzo={u.serie.prezzo_stimato}
                occupato={prendendo === `${u.serie.id}:${u.numero}`}
                spuntato={spuntati.has(chiaveUscita(u))}
                onPreso={bibliotecaSolaLettura ? null : () => segna(u.serie.id, u.numero, u.serie.titolo)}
              />
            ))}
          </Mucchio>
        )}

        {[
          { titolo: "Per completare", voci: perCompletare },
          { titolo: "Per essere in pari", voci: perEssereInPari }
        ].map(
          ({ titolo, voci }) =>
            !ricercaTesto &&
            voci.length > 0 && (
              <Mucchio key={titolo} titolo={titolo}>
                {voci.map((c) => (
                  <CartaMancanti
                    key={`c${c.serie.id}`}
                    serie={c.serie}
                    numeri={ancoraDaPrendere(c)}
                    presi={c.numeri.length - ancoraDaPrendere(c).length}
                    primo={Math.min(...c.numeri)}
                    onApri={() => setApertaId(Number(c.serie.id))}
                  />
                ))}
              </Mucchio>
            )
        )}

        {serieAperta && (
          <PopupVolumi
            serie={serieAperta.serie}
            numeri={serieAperta.numeri}
            spuntati={spuntati}
            prendendo={prendendo}
            soloLettura={bibliotecaSolaLettura}
            onSegna={(n) => segna(Number(serieAperta.serie.id), n, serieAperta.serie.titolo)}
            onChiudere={() => setApertaId(null)}
          />
        )}

        {!ricercaTesto && (dati || []).length > 0 && (
          <h2 id="desideri" className="-mb-4 scroll-mt-4 px-1 text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">Desideri</h2>
        )}

        {errore ? (
          <Errore errore={errore} riprova={ricarica} />
        ) : inCorso && !dati ? (
          <CaricamentoElenco />
        ) : visibili.length ? (
          <ul className="divide-y divide-hairline rounded-card bg-alcove px-3.5">
            {visibili.map((e) => (
              <li key={e.id}>
                <RigaDesiderio
                  elemento={e}
                  soloLettura={bibliotecaSolaLettura}
                  onModifica={() =>
                    setModulo({
                      ...VUOTO,
                      ...e,
                      volumitotali: e.volumitotali ?? ""
                    })
                  }
                  onElimina={() => elimina(e)}
                  onComprato={() => {
                    setNota(null);
                    setProblema(null);
                    setDaComprare(e);
                  }}
                />
              </li>
            ))}
          </ul>
        ) : (
          <Vuoto
            titolo={ricercaTesto ? "Nessun desiderio corrisponde" : "La lista è vuota"}
            testo={
              ricercaTesto
                ? "Prova con meno parole."
                : "Aggiungi le serie che vuoi comprare: quando le prendi, un click le sposta in collezione."
            }
            azione={
              !ricercaTesto &&
              !bibliotecaSolaLettura && (
                <Bottone onClick={() => setModulo(VUOTO)}>Aggiungi la prima</Bottone>
              )
            }
          />
        )}
      </div>
    </Pagina>
  );
}
