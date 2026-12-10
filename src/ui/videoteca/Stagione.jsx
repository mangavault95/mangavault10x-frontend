import { Pillola, Progresso, Scheda } from "./Foglio";
import { NOMI_STATO, NOMI_TIPO, formattaVoto } from "./formati";
import { etichettaStagione } from "../../dati/videoteca";
import ListaEpisodi from "./ListaEpisodi";
import Stelle from "./Stelle";

/**
 * Il colore di ogni stato di visione, con i ruoli che i colori hanno già
 * in tutto il sito: viola ciò che si sta guardando (come ogni «progresso»
 * e come «in pari» in collezione), verde ciò che è finito (`completa` in
 * `dati/statoSerie`), rosso ciò che è stato mollato (come «Mollala»).
 * «Da vedere» e «In pausa» non hanno un ruolo di colore nel sito: restano
 * neutri, e si distinguono dal fondo pieno e dal testo.
 */
const NEUTRO = "border-quaderno-tenue/60 bg-quaderno-tenue/15 text-quaderno-inchiostro";

const COLORI_STATO = {
  da_vedere: { pillola: NEUTRO, barra: null },
  in_visione: { pillola: "border-quaderno-blu/60 bg-quaderno-blu/15 text-quaderno-blu", barra: "bg-quaderno-blu" },
  in_pausa: { pillola: NEUTRO, barra: null },
  droppata: { pillola: "border-ember/60 bg-ember/15 text-ember", barra: "bg-ember" },
  completa: { pillola: "border-jade/60 bg-jade/15 text-jade", barra: "bg-jade" }
};

/**
 * Una stagione dentro la scheda di una serie.
 *
 * Nasce da un problema concreto: AnimeClick tiene Frieren in una scheda
 * sola (38 puntate su due stagioni) e Isekai Farming in due, e in
 * videoteca la seconda diventava due pannelli della stessa serie. Ora
 * le stagioni stanno tutte nella stessa scheda, una sotto l'altra, e
 * questo è il pezzo che ne disegna una.
 *
 * Ogni stagione tiene il SUO stato e il SUO voto, e non è pignoleria:
 * sono righe diverse nel database perché sono opere diverse per
 * AnimeClick, e capita davvero di aver finito la prima, mollato la
 * seconda e non aver ancora cominciato il film.
 *
 * Si apre una alla volta. Con tre stagioni da ventiquattro puntate,
 * settantadue caselle aperte insieme sono un muro: si apre quella su
 * cui si è, le altre si chiedono con un tocco.
 */
export default function Stagione({
  stagione,
  indice,
  // Tutte le stagioni della serie. Serve a dare il nome a questa: la
  // seconda stagione si chiama così solo dopo aver contato quante
  // stagioni vere vengono prima, saltando i film — che stagioni non
  // sono, e che prima si prendevano il numero come tutti gli altri.
  tutte = null,
  sola = false,
  aperta,
  apri,
  puoiScrivere,
  azione,
  alCambio,
  alVoto,
  alStato,
  // Togliere QUESTA parte, non la serie. Arriva solo quando ha senso:
  // con una parte sola il comando è già in cima alla pagina e vale per
  // tutto, e ripeterlo qui sotto vorrebbe dire due bottoni che fanno
  // la stessa cosa a un passo l'uno dall'altro.
  alTogli = null
}) {
  const episodi = stagione.episodi || [];
  const spuntati = new Set(episodi.filter((e) => e.visto).map((e) => e.numero));

  // I comandi stanno solo sul primo blocco di ogni scheda: lo stato
  // della visione e il voto appartengono alla RIGA, non al pezzo di
  // elenco — Frieren è una scheda sola con dentro due stagioni, e due
  // file di stelle che cambiano insieme sarebbero una promessa falsa.
  const comandi = puoiScrivere && stagione.comandi !== false;

  const disponibili = episodi.filter((e) => e.numero > 0).length;
  const su = disponibili || Number(stagione.episodi_totali) || null;

  const nome = etichettaStagione(stagione, indice, tutte);
  const altrui = (stagione.voti || []).filter((v) => Number(v.voto) > 0);

  return (
    <Scheda className="relative overflow-hidden">
      {/* Un filo di colore sul bordo: lo stato di questa stagione si
          legge anche a pannello chiuso, scorrendo. */}
      {COLORI_STATO[stagione.stato_visione]?.barra && (
        <span
          aria-hidden="true"
          className={`absolute inset-y-0 left-0 w-[3px] ${COLORI_STATO[stagione.stato_visione].barra}`}
        />
      )}

      {/* L'intestazione è tutta cliccabile ma non è un bottone solo:
          dentro ci stanno le stelle e gli stati, che sono comandi loro.
          Il bottone copre il titolo e i numeri, il resto sta accanto. */}
      <div className="space-y-2.5 p-3">
        <button
          type="button"
          onClick={apri}
          aria-expanded={aperta}
          // Il nome scritto a parte: dentro il bottone ci sono un titolo,
          // una barra e delle percentuali, e messi in fila fanno
          // un'etichetta che nessuno vorrebbe sentirsi leggere.
          aria-label={sola ? "Gli episodi" : `${nome}: ${stagione.sottotitolo || stagione.titolo}`}
          className="flex w-full min-w-0 items-center gap-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-quaderno-blu"
        >
          <span
            aria-hidden="true"
            className={`shrink-0 text-quaderno-tenue transition-transform duration-quick ${aperta ? "rotate-90" : ""}`}
          >
            ›
          </span>

          <span className="min-w-0 flex-1">
            {/* Il titolo ha tutta la larghezza e non la divide con le
                stelle: prima, con due voti altrui accanto, la riga delle
                stelle gli toglieva lo spazio e «Stagione 1» andava a
                capo lettera per lettera. */}
            <span className="flex items-center gap-x-2">
              {!sola && (
                <span className="shrink-0 whitespace-nowrap text-sm font-semibold text-quaderno-inchiostro">{nome}</span>
              )}

              <span
                className={
                  sola
                    ? "text-sm font-semibold text-quaderno-inchiostro"
                    : "min-w-0 truncate text-xs text-quaderno-tenue"
                }
              >
                {sola ? "Episodi" : stagione.sottotitolo || stagione.titolo}
              </span>

              {stagione.tipo && stagione.tipo !== "serie_tv" && (
                <Pillola tono="contorno" className="shrink-0">{NOMI_TIPO[stagione.tipo] || stagione.tipo}</Pillola>
              )}
            </span>

            <span className="mt-1.5 block">
              <Progresso visti={spuntati.size} su={su} />
            </span>
          </span>
        </button>

        {/* Il voto sta sotto, allineato al titolo: le stelle hanno la loro
            riga e i voti degli altri vanno a capo se non ci stanno, come
            pastiglie, invece di spingere via tutto il resto. */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 pl-[1.375rem]">
          {comandi ? (
            <Stelle
              voto={stagione.voto}
              alVoto={alVoto}
              disabilitato={azione === `voto-${stagione.id}`}
            />
          ) : (
            !puoiScrivere &&
            stagione.voto_medio && (
              <span className="font-numeric text-sm text-quaderno-blu">
                ★ {formattaVoto(stagione.voto_medio)}
              </span>
            )
          )}

          {stagione.comandi !== false && altrui.length > 1 && (
            <ul className="flex flex-wrap gap-1.5" aria-label="Voti degli altri">
              {altrui.map((v) => (
                <li
                  key={v.nickname}
                  className="rounded-full bg-quaderno-carta px-2 py-0.5 font-numeric text-micro text-quaderno-tenue"
                >
                  {v.nickname} <span className="text-quaderno-blu">★ {formattaVoto(v.voto)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {comandi && (
        <div className="flex flex-wrap gap-1.5 border-t border-quaderno-riga px-3 py-2">
          {Object.entries(NOMI_STATO).map(([chiave, etichetta]) => {
            const acceso = stagione.stato_visione === chiave;

            return (
              <button
                key={chiave}
                type="button"
                onClick={() => alStato(chiave)}
                disabled={azione === `stato-${stagione.id}`}
                aria-pressed={acceso}
                className={`rounded-full px-2.5 py-1 text-micro font-semibold transition-colors duration-quick
                  focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-quaderno-blu
                  ${
                    acceso
                      ? `border ${COLORI_STATO[chiave]?.pillola ?? NEUTRO}`
                      : "border border-quaderno-riga text-quaderno-tenue hover:text-quaderno-inchiostro"
                  }`}
              >
                {etichetta}
              </button>
            );
          })}

          {/* In fondo alla riga, staccato: capita di aggiungere un OAV
              per sbaglio, e finora l'unico modo di rimediare era
              togliere la serie intera e rifarla da capo. Sta con gli
              stati perché è la stessa cosa — cosa ne fai di questa
              parte — ma dall'altra parte della riga, perché è l'unico
              comando qui dentro che non si può disfare con un altro
              tocco. */}
          {alTogli && (
            <button
              type="button"
              onClick={alTogli}
              disabled={azione === `togli-${stagione.id}`}
              className="ml-auto rounded-full px-2.5 py-1 text-micro font-semibold text-quaderno-tenue transition-colors duration-quick
                hover:text-ember focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-quaderno-blu
                disabled:pointer-events-none disabled:opacity-50"
            >
              {azione === `togli-${stagione.id}` ? "Tolgo…" : "Togli questa parte"}
            </button>
          )}
        </div>
      )}

      {aperta && (
        <div className="border-t border-quaderno-riga px-4 py-1">
          <ListaEpisodi
            animeId={stagione.id}
            episodi={episodi}
            spuntati={spuntati}
            puoiScrivere={puoiScrivere}
            alCambio={alCambio}
          />
        </div>
      )}
    </Scheda>
  );
}
