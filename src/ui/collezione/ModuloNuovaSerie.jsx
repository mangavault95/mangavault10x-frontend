import { useState } from "react";
import { useNavigate } from "react-router";
import { Bottone } from "../Controlli";
import Copertina from "../Copertina";
import Foglio from "../Foglio";
import { useAccessoProtetto } from "../../dati/accesso";
import { compilaDalTitolo, provenienza } from "../../dati/compila";
import { avvisa } from "../../dati/avvisi";
import { creaManga } from "../../services/api";

/* ==================================================
   NUOVA SERIE
   ================================================== */

const CAMPI_VUOTI = {
  titolo: "",
  autore: "",
  disegnatore: "",
  editore: "",
  genere: "",
  coverurl: "",
  edizione: "",
  collegamento: "",
  trama: "",
  costo: "",
  volumiposseduti: "0",
  volumitotali: "",
  // Non si vedono nel modulo: li porta «Compila dal titolo» e si salvano con
  // la serie. L'AnimeClickID la fa entrare nel controllo dei volumi italiani.
  statoSerie: "",
  categoria: "",
  prezzoCopertina: "",
  titoloOriginale: "",
  annoInizio: "",
  animeClickId: ""
};

/**
 * Aggiungere una serie che non è mai passata dalla wishlist.
 *
 * Prima l'unico modo era aprire Gestione — pensata per correggere
 * schede che esistono già, non per crearne di nuove da zero. Qui basta
 * il titolo: AnimeClick (edizione italiana) e AniList compilano il resto,
 * vedi `dati/compila.js`.
 */
export function ModuloNuovaSerie({ tutteLeSerie, titoloIniziale = "", onChiuso, onCreata }) {
  const eseguiProtetto = useAccessoProtetto();
  const navigate = useNavigate();

  const [campi, setCampi] = useState(() => ({ ...CAMPI_VUOTI, titolo: titoloIniziale }));
  const [compilando, setCompilando] = useState(false);
  const [salvando, setSalvando] = useState(false);
  const [errore, setErrore] = useState(null);
  const [nota, setNota] = useState(null);
  // Separato da `errore`: quello di «Compila» si legge in cima, accanto al
  // bottone; quello del salvataggio in fondo, accanto ad «Aggiungi».
  const [erroreCompila, setErroreCompila] = useState(null);
  // I volumi con cui nasce la serie sono acquisti di oggi e contano in «Il
  // vostro mese». Chi sta solo catalogando volumi che aveva già lo toglie.
  const [compratiOggi, setCompratiOggi] = useState(true);

  const cambia = (chiave) => (e) =>
    setCampi((p) => ({ ...p, [chiave]: e.target.value }));

  async function compila() {
    if (!campi.titolo.trim()) return;

    setCompilando(true);
    setErroreCompila(null);
    setNota(null);

    try {
      const dati = await compilaDalTitolo(campi.titolo, campi.autore, { edizione: campi.edizione });

      if (!dati) {
        setErroreCompila("Non ho trovato niente per questo titolo. Compila a mano.");
      } else {
        // Quello che hai già scritto tu non si tocca. I campi nascosti invece
        // seguono l'ultima ricerca: non li puoi correggere a mano.
        setCampi((p) => ({
          ...p,
          autore: p.autore || dati.autore || "",
          disegnatore: p.disegnatore || dati.disegnatore || "",
          editore: p.editore || dati.editore || "",
          genere: p.genere || dati.genere || "",
          coverurl: p.coverurl || dati.coverurl || "",
          trama: p.trama || dati.trama || "",
          volumitotali: p.volumitotali || dati.volumitotali || "",
          costo: p.costo || (dati.prezzoCopertina ? String(dati.prezzoCopertina) : ""),
          statoSerie: dati.statoSerie || "",
          categoria: dati.categoria || "",
          prezzoCopertina: dati.prezzoCopertina || "",
          titoloOriginale: dati.titoloOriginale || "",
          annoInizio: dati.annoInizio || "",
          animeClickId: dati.animeClickId || ""
        }));

        setNota(provenienza(dati));
      }
    } catch {
      setErroreCompila("Il servizio non ha risposto. Riprova fra poco.");
    } finally {
      setCompilando(false);
    }
  }

  async function salva(e) {
    e.preventDefault();

    if (!campi.titolo.trim()) return;

    setSalvando(true);
    setErrore(null);

    // Il gruppo di un'edizione è quello della bersaglio scelta (o il suo
    // stesso id, se la bersaglio non è ancora collegata a nessuno) —
    // stessa regola di Gestione, vedi AdminPage.jsx.
    const bersaglio = tutteLeSerie.find((s) => String(s.id) === campi.collegamento);
    const operaId = bersaglio ? (bersaglio.operaId ?? bersaglio.id) : null;

    const corpo = {
      titolo: campi.titolo.trim(),
      autore: campi.autore || null,
      disegnatore: campi.disegnatore || null,
      editore: campi.editore || null,
      genere: campi.genere || null,
      coverurl: campi.coverurl || null,
      edizione: campi.edizione || null,
      operaId,
      trama: campi.trama || null,
      costo: campi.costo === "" ? null : Number(campi.costo),
      volumiposseduti: campi.volumiposseduti === "" ? 0 : Number(campi.volumiposseduti),
      volumitotali: campi.volumitotali === "" ? null : Number(campi.volumitotali),
      // Solo se «Compila dal titolo» li ha trovati: un campo assente non si scrive.
      ...(campi.statoSerie && { statoSerie: campi.statoSerie }),
      ...(campi.categoria && { categoria: campi.categoria }),
      ...(campi.prezzoCopertina && { prezzoCopertina: Number(campi.prezzoCopertina) }),
      ...(campi.titoloOriginale && { titoloOriginale: campi.titoloOriginale }),
      ...(campi.annoInizio && { annoInizio: Number(campi.annoInizio) }),
      ...(campi.animeClickId && { animeClickId: Number(campi.animeClickId) }),
      ...(!compratiOggi && { senzaAcquisto: true })
    };

    try {
      const risposta = await eseguiProtetto(() => creaManga(corpo));

      // Gli acquisti entrano in «Il vostro mese»: si dice quanti, o si avvisa se
      // non sono entrati. Un server non ancora aggiornato non manda il campo, e
      // senza questa riga la serie sembrerebbe a posto con il mese vuoto.
      if (corpo.volumiposseduti > 0 && compratiOggi) {
        const registrati = risposta?.acquistiRegistrati;

        if (Array.isArray(registrati) && registrati.length > 0) {
          avvisa({
            testo: `${corpo.titolo}: ${registrati.length === 1 ? "1 volume registrato" : `${registrati.length} volumi registrati`} in «Il vostro mese»`,
            durata: 6000
          });
        } else {
          avvisa({
            testo: `${corpo.titolo} è stata aggiunta, ma i volumi NON sono entrati in «Il vostro mese»: il server non è aggiornato.`,
            tono: "errore",
            durata: 12000
          });
        }
      }

      onCreata();
      onChiuso();

      // Dritti sulla scheda appena creata: è quello che serve dopo
      // aver aggiunto una serie, non tornare a una griglia di 189.
      if (risposta?.creato?.ID) navigate(`/serie/${risposta.creato.ID}`);
    } catch (e2) {
      if (!e2?.annullato) {
        setErrore(e2?.message || "Il salvataggio non è andato a buon fine.");
      }
    } finally {
      setSalvando(false);
    }
  }

  return (
    <Foglio titolo="Nuova serie" titoloNascosto larghezza="sm:max-w-lg" onChiudere={onChiuso}>
      <form
        onSubmit={salva}
        className="space-y-5 pb-1"
      >
        <div className="flex items-start gap-4">
          {/* La copertina si vede da subito, non solo a scheda salvata:
              incollare un URL o premere "Compila dal titolo" altrimenti
              non dà nessun riscontro finché non si torna sulla scheda. */}
          <div className="w-20 shrink-0 sm:w-24">
            <Copertina src={campi.coverurl} alt={campi.titolo} inclina={false} />
          </div>

          <div className="flex flex-1 items-start justify-between gap-4">
            <div>
              <h2 className="font-display text-xl font-semibold text-ink-bright">
                Nuova serie
              </h2>
              <p className="mt-1 text-sm text-ink-muted">
                Scrivi il titolo e premi «Compila dal titolo»: il resto lo trovo io.
              </p>
            </div>

            <button
              type="button"
              onClick={onChiuso}
              aria-label="Chiudi"
              className="bersaglio grid h-9 w-9 shrink-0 place-items-center rounded-lg text-ink-muted transition-colors duration-quick hover:bg-glass-1 hover:text-ink-bright"
            >
              ✕
            </button>
          </div>
        </div>

        {/* Il titolo e «Compila dal titolo» stanno in cima, uno accanto
            all'altro: è la prima cosa da fare, e in fondo al modulo il
            bottone non lo trovava nessuno. Invio nel titolo compila,
            non salva una scheda fatta del solo titolo. */}
        <div className="space-y-2">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
            <CampoModulo
              etichetta="Titolo"
              valore={campi.titolo}
              onChange={cambia("titolo")}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  if (!compilando) compila();
                }
              }}
              required
              autoFocus
              className="flex-1"
            />

            <Bottone
              type="button"
              variante="secondario"
              onClick={compila}
              disabled={compilando || !campi.titolo.trim()}
              className="shrink-0"
            >
              {compilando ? "Cerco…" : "Compila dal titolo"}
            </Bottone>
          </div>

          {erroreCompila && (
            <p role="alert" className="text-sm text-ember">
              {erroreCompila}
            </p>
          )}

          {nota && !erroreCompila && (
            <p role="status" className="text-sm text-ink-muted">
              {nota}
            </p>
          )}
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <CampoModulo etichetta="Autore" valore={campi.autore} onChange={cambia("autore")} />
          <CampoModulo
            etichetta="Disegnatore"
            valore={campi.disegnatore}
            onChange={cambia("disegnatore")}
          />
          <CampoModulo etichetta="Editore" valore={campi.editore} onChange={cambia("editore")} />
          <CampoModulo
            etichetta="Edizione"
            valore={campi.edizione}
            onChange={cambia("edizione")}
            placeholder="es. Perfect Edition — vuoto se standard/unica"
          />
          {tutteLeSerie.length > 0 && (
            <label className="block sm:col-span-2">
              <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-muted">
                Stessa opera di
              </span>

              <select
                value={campi.collegamento}
                onChange={cambia("collegamento")}
                className="w-full rounded-card border border-hairline bg-glass-1 px-3.5 py-2.5 text-sm text-ink-bright outline-none transition-colors duration-quick hover:border-soft focus:border-brass-400/60"
              >
                <option value="" className="bg-alcove">Nessuna — edizione a sé</option>
                {tutteLeSerie.map((s) => (
                  <option key={s.id} value={s.id} className="bg-alcove">
                    {s.titolo}
                    {s.edizione ? ` (${s.edizione})` : ""}
                  </option>
                ))}
              </select>
            </label>
          )}
          <CampoModulo
            etichetta="Volumi posseduti"
            tipo="number"
            min="0"
            valore={campi.volumiposseduti}
            onChange={cambia("volumiposseduti")}
          />
          {Number(campi.volumiposseduti) > 0 && (
            <label className="flex items-center gap-2.5 text-sm text-ink-bright sm:col-span-2">
              <input
                type="checkbox"
                checked={compratiOggi}
                onChange={(e) => setCompratiOggi(e.target.checked)}
                className="h-5 w-5 accent-brass-400"
              />
              Li ho comprati oggi <span className="text-ink-muted">(contano in «Il vostro mese»)</span>
            </label>
          )}
          <CampoModulo
            etichetta="Volumi totali"
            tipo="number"
            min="0"
            valore={campi.volumitotali}
            onChange={cambia("volumitotali")}
          />
          <CampoModulo
            etichetta="Prezzo al volume"
            tipo="number"
            step="0.01"
            min="0"
            valore={campi.costo}
            onChange={cambia("costo")}
          />
          <CampoModulo etichetta="Generi" valore={campi.genere} onChange={cambia("genere")} />
          <CampoModulo
            etichetta="URL copertina"
            valore={campi.coverurl}
            onChange={cambia("coverurl")}
            className="sm:col-span-2"
          />
        </div>

        <label className="block">
          <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-muted">
            Trama
          </span>

          <textarea
            value={campi.trama}
            onChange={cambia("trama")}
            rows={4}
            className="w-full rounded-card border border-hairline bg-glass-1 px-3.5 py-2.5 text-sm text-ink-bright outline-none transition-colors duration-quick hover:border-soft focus:border-brass-400/60"
          />
        </label>

        {errore && (
          <p role="alert" className="text-sm text-ember">
            {errore}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <Bottone type="submit" disabled={salvando || !campi.titolo.trim()}>
            {salvando ? "Salvo…" : "Aggiungi alla collezione"}
          </Bottone>

          <Bottone type="button" variante="fantasma" onClick={onChiuso}>
            Annulla
          </Bottone>
        </div>
      </form>
    </Foglio>
  );
}

function CampoModulo({ etichetta, tipo = "text", valore, onChange, className = "", ...resto }) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-xs font-medium uppercase tracking-wider text-ink-muted">
        {etichetta}
      </span>

      <input
        type={tipo}
        value={valore ?? ""}
        onChange={onChange}
        className="w-full rounded-card border border-hairline bg-glass-1 px-3.5 py-2.5 text-sm text-ink-bright outline-none transition-colors duration-quick hover:border-soft focus:border-brass-400/60"
        {...resto}
      />
    </label>
  );
}
