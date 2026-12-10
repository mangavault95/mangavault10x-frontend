import { Pillola, Scheda } from "./Foglio";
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
  // la stessa cosa a un passo l'uno dall'altro. Sta in fondo alla
  // stagione aperta: è l'unico comando che non si disfa con un tocco, e
  // non deve stare a portata di dito mentre si scorre.
  alTogli = null,
  // È la stagione che stai guardando: il bordo lampeggia una volta
  // sola, quando la pagina si apre, per dire «eri qui».
  lampeggia = false,
  // Questa scheda è tagliata in più stagioni: voto e stato sono della
  // scheda e non del pezzo, quindi cambiarli qui li cambia anche nelle
  // altre. Va detto, altrimenti sembrerebbero due voti diversi.
  condivisa = false
}) {
  const episodi = stagione.episodi || [];
  const spuntati = new Set(episodi.filter((e) => e.visto).map((e) => e.numero));

  // Ogni stagione mostra SEMPRE voto e stato, anche quando non sono
  // ancora stati dati: una riga che sparisce non si può compilare, e due
  // stagioni di altezza diversa sembrano una sana e una rotta.
  const comandi = puoiScrivere;

  const disponibili = episodi.filter((e) => e.numero > 0).length;
  const su = disponibili || Number(stagione.episodi_totali) || null;
  const percento = su ? Math.min(100, Math.round((spuntati.size / su) * 100)) : null;

  const nome = etichettaStagione(stagione, indice, tutte);
  const altrui = (stagione.voti || []).filter((v) => Number(v.voto) > 0);

  return (
    <Scheda className={`relative overflow-hidden ${lampeggia ? "bordo-lampeggia" : ""}`}>
      {/* Un filo di colore sul bordo: lo stato di questa stagione si
          legge anche a pannello chiuso, scorrendo. */}
      {COLORI_STATO[stagione.stato_visione]?.barra && (
        <span
          aria-hidden="true"
          className={`absolute inset-y-0 left-0 w-[3px] ${COLORI_STATO[stagione.stato_visione].barra}`}
        />
      )}

      <div className="space-y-2 px-3 py-2.5">
        <button
          type="button"
          onClick={apri}
          aria-expanded={aperta}
          // Il nome scritto a parte: dentro il bottone ci sono un titolo,
          // una barra e delle percentuali, e messi in fila fanno
          // un'etichetta che nessuno vorrebbe sentirsi leggere.
          aria-label={sola ? "Gli episodi" : `${nome}: ${stagione.sottotitolo || stagione.titolo}`}
          className="block w-full min-w-0 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-quaderno-blu"
        >
          {/* Una riga sola: nome, tratto di puntate e conto. La barra
              sotto è sottile e a tutta larghezza. */}
          <span className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className={`w-3 shrink-0 text-quaderno-tenue transition-transform duration-quick ${aperta ? "rotate-90" : ""}`}
            >
              ›
            </span>

            {!sola && (
              <span className="shrink-0 whitespace-nowrap text-sm font-semibold text-quaderno-inchiostro">{nome}</span>
            )}

            <span
              className={
                sola
                  ? "min-w-0 flex-1 truncate text-sm font-semibold text-quaderno-inchiostro"
                  : "min-w-0 flex-1 truncate text-xs text-quaderno-tenue"
              }
            >
              {sola ? "Episodi" : stagione.sottotitolo || stagione.titolo}
            </span>

            {stagione.tipo && stagione.tipo !== "serie_tv" && (
              <Pillola tono="contorno" className="shrink-0">{NOMI_TIPO[stagione.tipo] || stagione.tipo}</Pillola>
            )}

            <span
              className={`shrink-0 font-numeric text-micro ${percento === 100 ? "text-jade" : "text-quaderno-tenue"}`}
            >
              {spuntati.size}
              {su ? ` / ${su}` : " visti"}
              {percento !== null && ` · ${percento}%`}
            </span>
          </span>

          <span className="mt-1.5 block pl-5">
            <Barra percento={percento} />
          </span>
        </button>

        {/* Voto e stato: stesse due righe su ogni stagione, piene o
            vuote. Il voto a sinistra, quelli degli altri a destra sulla
            stessa riga (si accorciano se non ci stanno, non vanno a
            capo e non allungano la scheda). */}
        {comandi ? (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-3">
              <Stelle
                voto={stagione.voto}
                alVoto={alVoto}
                disabilitato={azione === `voto-${stagione.id}`}
                dimensione={20}
              />

              {altrui.length > 1 && (
                <span
                  className="min-w-0 truncate font-numeric text-micro text-quaderno-tenue"
                  aria-label="Voti degli altri"
                >
                  {altrui.map((v) => `${v.nickname} ★${formattaVoto(v.voto)}`).join(" · ")}
                </span>
              )}
            </div>

            <div className="flex flex-wrap gap-1">
              {Object.entries(NOMI_STATO).map(([chiave, etichetta]) => {
                const acceso = stagione.stato_visione === chiave;

                return (
                  <button
                    key={chiave}
                    type="button"
                    onClick={() => alStato(chiave)}
                    disabled={azione === `stato-${stagione.id}`}
                    aria-pressed={acceso}
                    className={`rounded-full px-1.5 py-0.5 text-micro font-semibold transition-colors duration-quick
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
            </div>
          </div>
        ) : (
          !puoiScrivere &&
          stagione.voto_medio && (
            <p className="pl-5 font-numeric text-sm text-quaderno-blu">★ {formattaVoto(stagione.voto_medio)}</p>
          )
        )}
      </div>

      {aperta && (
        <div className="border-t border-quaderno-riga px-4 py-1">
          {comandi && condivisa && (
            <p className="py-2 text-micro text-quaderno-tenue">
              Voto e stato valgono per tutta la scheda: cambiarli qui li cambia anche nelle altre stagioni.
            </p>
          )}

          <ListaEpisodi
            animeId={stagione.id}
            episodi={episodi}
            spuntati={spuntati}
            puoiScrivere={puoiScrivere}
            alCambio={alCambio}
          />

          {alTogli && (
            <div className="flex justify-end border-t border-quaderno-riga py-1.5">
              <button
                type="button"
                onClick={alTogli}
                disabled={azione === `togli-${stagione.id}`}
                className="bersaglio rounded-full px-2.5 py-1 text-micro font-semibold text-quaderno-tenue transition-colors duration-quick
                  hover:text-ember focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-quaderno-blu
                  disabled:pointer-events-none disabled:opacity-50"
              >
                {azione === `togli-${stagione.id}` ? "Tolgo…" : "Togli questa parte"}
              </button>
            </div>
          )}
        </div>
      )}
    </Scheda>
  );
}

/** La barra sottile della stagione: viola finché si guarda, verde a fine corsa. */
function Barra({ percento }) {
  if (percento === null) return <div aria-hidden="true" className="h-[3px]" />;

  return (
    <div className="h-[3px] overflow-hidden rounded-full bg-quaderno-riga">
      <div
        className={`h-full transition-[width] duration-base ${percento >= 100 ? "bg-jade" : "bg-quaderno-blu"}`}
        style={{ width: `${percento}%` }}
      />
    </div>
  );
}
