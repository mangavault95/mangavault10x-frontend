import { useState } from "react";
import { segnaEpisodio, togliEpisodio } from "../../services/api";
import { useAccessoProtetto } from "../../dati/accesso";
import useTocco from "../tocco";
import { vibra } from "../../dati/tatto";
import { Pillola } from "./Foglio";
import { dataPuntata } from "./formati";

/**
 * Come si chiama una puntata che non ha un titolo.
 *
 * Le serie vecchie e quelle fiume ne hanno a centinaia: di One Piece
 * AnimeClick elenca 1196 puntate e 846 non hanno un titolo linkato.
 * Prima lì c'era scritto «senza titolo», che è vero e non serve a
 * niente — ripetuto ottocento volte diventa una colonna di rumore che
 * sembra un guasto nostro.
 *
 * «Episodio 847» invece è una riga completa: non manca niente, quella
 * puntata si chiama così.
 */
function nomeDi(ep) {
  if (ep.titolo) return ep.titolo;

  return ep.numero === 0 ? "Speciale" : `Episodio ${ep.numero}`;
}

/**
 * L'elenco delle puntate, con la casella per ognuna.
 *
 * Due gesti, non uno: la casella spunta quella puntata, «fino a qui»
 * spunta anche tutte le precedenti — che è quello che serve quando
 * torni dopo una serata e non vuoi toccare otto caselle in fila.
 *
 * La spunta si vede subito e si corregge dopo: il cambio è disegnato
 * appena tocchi, e se il server dice di no la casella torna com'era.
 * Su una lista di ottanta puntate, aspettare la rete a ogni tocco
 * renderebbe la pagina inservibile.
 */
export default function ListaEpisodi({ animeId, episodi, spuntati, puoiScrivere, alCambio }) {
  const [inCorso, setInCorso] = useState(null);
  const [errore, setErrore] = useState(null);

  // Col dito la riga è più alta (almeno 48 px) e «fino a qui» non sta
  // più nascosto dietro un passaggio del mouse che non esiste.
  const tocco = useTocco();

  // Come in biblioteca: se il server non riconosce più l'accesso (il
  // token dura trenta giorni) si riapre il modulo e la spunta riparte
  // da sola, invece di tornare indietro con un errore.
  const eseguiProtetto = useAccessoProtetto();

  // Senza accesso la casella NON è spenta: toccarla apre il modulo
  // d'accesso (`eseguiProtetto`) e, a login fatto, la spunta riparte da
  // sola. Una casella disabilitata e muta non dice perché non si può.
  async function cambia(numero, giaVisto) {
    vibra("leggero");
    setInCorso(numero);
    setErrore(null);

    // Ottimista: la casella si accende adesso.
    alCambio(giaVisto ? { togli: numero } : { aggiungi: [numero] });

    try {
      await eseguiProtetto(() => (giaVisto ? togliEpisodio(animeId, numero) : segnaEpisodio(animeId, numero)));
    } catch (e) {
      // Chi chiude il modulo d'accesso ha deciso di non farlo: la
      // casella torna com'era, ma non c'è nessun errore da mostrare.
      if (!e?.annullato) setErrore(e);
      // Rimetto le cose com'erano: la casella non ha diritto di
      // mostrare uno stato che il database non ha.
      alCambio(giaVisto ? { aggiungi: [numero] } : { togli: numero });
    } finally {
      setInCorso(null);
    }
  }

  async function finoA(numero) {
    if (!puoiScrivere) return;

    setInCorso(numero);
    setErrore(null);

    const prima = episodi.filter((e) => e.numero > 0 && e.numero <= numero).map((e) => e.numero);

    alCambio({ aggiungi: prima });

    try {
      await eseguiProtetto(() => segnaEpisodio(animeId, numero, { fino: true }));
    } catch (e) {
      if (!e?.annullato) setErrore(e);
      alCambio({ ripristina: true });
    } finally {
      setInCorso(null);
    }
  }

  if (episodi.length === 0) {
    return (
      <p className="py-6 text-center text-sm text-quaderno-tenue">
        Di questa serie non ho ancora l'elenco delle puntate.
      </p>
    );
  }

  return (
    <div>
      {errore && (
        <p className="mb-2 rounded-lg bg-quaderno-carta px-3 py-2 text-sm text-quaderno-inchiostro">
          {errore.message}
        </p>
      )}

      <ul className="divide-y divide-quaderno-riga">
        {episodi.map((ep) => {
          const visto = spuntati.has(ep.numero);
          const futuro = ep.uscita_italia && new Date(ep.uscita_italia) > new Date();

          // Quella italiana quando c'è: è la data che riguarda chi
          // guarda da qui. Per le serie vecchie non ce l'abbiamo e
          // resta quella in patria, che è comunque il giorno in cui
          // quella puntata è esistita per la prima volta.
          const quando = dataPuntata(ep.uscita_italia || ep.uscita_giappone);

          return (
            <li
              key={`${ep.numero}-${ep.titolo ?? ""}`}
              className="group flex items-center gap-2 py-0.5"
            >
              {/* Tutta la riga è la casella: il numero e il titolo
                  spuntano come il cerchio. Il cerchio è disegnato (26 px,
                  stessa tinta del sito) e non il quadratino del browser,
                  che col dito si mancava; l'input vero resta, nascosto
                  ma raggiungibile da tastiera e da lettore di schermo. */}
              <label
                className={`flex min-w-0 flex-1 cursor-pointer items-center gap-3 ${
                  tocco ? "min-h-[3rem]" : "min-h-[2.25rem]"
                }`}
              >
                <input
                  type="checkbox"
                  checked={visto}
                  disabled={inCorso === ep.numero}
                  onChange={() => cambia(ep.numero, visto)}
                  className="peer sr-only"
                />

                <span
                  aria-hidden="true"
                  className={`grid h-[1.625rem] w-[1.625rem] shrink-0 place-items-center rounded-full border-2 transition-[background-color,border-color,transform] duration-quick
                    peer-focus-visible:ring-2 peer-focus-visible:ring-quaderno-blu peer-focus-visible:ring-offset-2 peer-focus-visible:ring-offset-quaderno-foglio
                    peer-active:scale-90
                    ${visto ? "border-quaderno-blu bg-quaderno-blu text-white" : "border-quaderno-riga bg-transparent text-transparent"}`}
                >
                  <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M3.5 8.5l3 3 6-7" />
                  </svg>
                </span>

                <span className="w-8 shrink-0 font-numeric text-xs text-quaderno-tenue">
                  {ep.numero === 0 ? "sp" : ep.numero}
                </span>

                <span
                  className={`min-w-0 flex-1 truncate text-sm ${
                    visto || !ep.titolo ? "text-quaderno-tenue" : "text-quaderno-inchiostro"
                  }`}
                >
                  {nomeDi(ep)}
                </span>
              </label>

              {/* La data, in due modi diversi perché sono due fatti
                  diversi. Una puntata già uscita porta la sua data in
                  grigio, come un'annotazione a margine; una che deve
                  ancora uscire è la sola cosa accesa della riga, perché
                  è l'unica su cui c'è qualcosa da fare — aspettare. */}
              {futuro ? (
                <Pillola tono="blu">{dataPuntata(ep.uscita_italia)}</Pillola>
              ) : (
                quando && (
                  <span className="shrink-0 font-numeric text-micro text-quaderno-tenue">
                    {quando}
                  </span>
                )
              )}

              {ep.durata && (
                <span className="hidden shrink-0 font-numeric text-xs text-quaderno-tenue sm:block">
                  {ep.durata}′
                </span>
              )}

              {puoiScrivere && !visto && ep.numero > 1 && (
                <button
                  type="button"
                  onClick={() => finoA(ep.numero)}
                  disabled={inCorso === ep.numero}
                  className={`bersaglio shrink-0 rounded px-2 py-1 text-micro font-medium text-quaderno-tenue transition-opacity hover:text-quaderno-blu focus-visible:opacity-100 group-hover:opacity-100 ${
                    tocco ? "opacity-100" : "opacity-0"
                  }`}
                >
                  fino a qui
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
