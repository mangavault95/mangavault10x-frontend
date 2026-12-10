import { useId, useRef, useState } from "react";
import useTocco from "../tocco";
import { vibra } from "../../dati/tatto";
import { formattaVoto } from "./formati";

/**
 * Il voto a mezze stelle, come in collezione.
 *
 * Cinque stelle, dieci gradini. Prima erano dieci bottoni larghi undici
 * pixel, e col dito si sbagliava mezza stella su due. Ora le stelle sono
 * UN solo comando, che legge dove sta il dito:
 *
 *  - un tocco mette il voto nel punto toccato (metà sinistra di una
 *    stella è il mezzo punto, metà destra il punto pieno);
 *  - se il dito resta giù e scorre, il voto lo segue e il numero si
 *    aggiorna sotto gli occhi: si rilascia sul voto giusto, e se si
 *    sbaglia si corregge senza alzarlo. Il voto parte al rilascio, non
 *    prima: durante il trascinamento non parte nessuna richiesta;
 *  - un colpetto a ogni gradino, dove il telefono lo sa dare.
 *
 * Lo scorrimento verticale resta libero (`touch-action: pan-y`): chi
 * vuole solo far scorrere la pagina non vota per sbaglio, perché il
 * browser interrompe il gesto e il voto non viene toccato.
 *
 * Da tastiera è un cursore vero: frecce per i mezzi punti, Home/Fine,
 * Canc per togliere il voto.
 *
 * Ritoccare il voto che hai già lo toglie: è il modo per dire "non lo
 * voto più" senza inventare un bottone apposta. Non votato non è zero,
 * è l'assenza del voto.
 */
export default function Stelle({ voto, alVoto, disabilitato = false, dimensione = 22 }) {
  const attuale = Number(voto) || 0;

  // Col dito la stella cresce di una volta e mezzo (come in collezione,
  // `VotoStelle`) e la zona sensibile si allunga fino a 44 px. Col mouse
  // resta com'era.
  const tocco = useTocco();
  const misura = tocco ? Math.round(dimensione * 1.5) : dimensione;
  const alto = tocco ? "-inset-y-[0.5rem]" : "inset-y-0";

  const riga = useRef(null);
  const gesto = useRef(null);
  const [anteprima, setAnteprima] = useState(null);

  const mostrato = anteprima ?? attuale;

  /** Il voto sotto il dito: dieci gradini, da 0,5 a 5. */
  function votoSotto(x) {
    const r = riga.current?.getBoundingClientRect();

    if (!r || !r.width) return attuale;

    const frazione = Math.min(1, Math.max(0, (x - r.left) / r.width));

    return Math.max(0.5, Math.ceil(frazione * 10) / 2);
  }

  function inizia(e) {
    if (disabilitato || (e.pointerType === "mouse" && e.button !== 0)) return;

    const v = votoSotto(e.clientX);

    gesto.current = { x: e.clientX, spostato: false, v };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setAnteprima(v);
    vibra("leggero");
  }

  function muovi(e) {
    const g = gesto.current;

    if (!g) return;

    if (Math.abs(e.clientX - g.x) > 4) g.spostato = true;

    const v = votoSotto(e.clientX);

    if (v !== g.v) {
      g.v = v;
      setAnteprima(v);
      vibra("leggero");
    }
  }

  function finisci() {
    const g = gesto.current;

    gesto.current = null;
    setAnteprima(null);

    if (!g || disabilitato) return;

    // Un tocco sul voto che c'è lo toglie; uno scorrimento che finisce
    // lì no: chi trascina sa cosa vuole.
    alVoto(g.v === attuale && !g.spostato ? null : g.v);
  }

  function annulla() {
    gesto.current = null;
    setAnteprima(null);
  }

  function tastiera(e) {
    if (disabilitato) return;

    const passi = { ArrowRight: 0.5, ArrowUp: 0.5, ArrowLeft: -0.5, ArrowDown: -0.5 };

    if (e.key in passi) {
      e.preventDefault();

      const v = Math.min(5, Math.max(0.5, attuale + passi[e.key]));

      if (v !== attuale) alVoto(v);
    } else if (e.key === "Home") {
      e.preventDefault();
      alVoto(0.5);
    } else if (e.key === "End") {
      e.preventDefault();
      alVoto(5);
    } else if (e.key === "Delete" || e.key === "Backspace") {
      e.preventDefault();
      if (attuale) alVoto(null);
    }
  }

  return (
    <div className="flex items-center gap-1.5">
      <div
        ref={riga}
        role="slider"
        tabIndex={disabilitato ? -1 : 0}
        aria-label="Voto"
        aria-valuemin={0}
        aria-valuemax={5}
        aria-valuenow={attuale}
        aria-valuetext={attuale ? `${formattaVoto(attuale)} stelle su 5` : "Non votato"}
        aria-disabled={disabilitato || undefined}
        onPointerDown={inizia}
        onPointerMove={muovi}
        onPointerUp={finisci}
        onPointerCancel={annulla}
        onLostPointerCapture={annulla}
        onKeyDown={tastiera}
        className={`relative flex select-none rounded-md [touch-action:pan-y]
          focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-quaderno-blu focus-visible:ring-offset-2 focus-visible:ring-offset-quaderno-carta
          ${disabilitato ? "cursor-default" : "cursor-pointer"}`}
      >
        {[1, 2, 3, 4, 5].map((posizione) => {
          const pieno = mostrato >= posizione;
          const mezzo = !pieno && mostrato >= posizione - 0.5;

          return (
            <span key={posizione} className="inline-flex">
              <Stella dimensione={misura} riempimento={pieno ? 1 : mezzo ? 0.5 : 0} />
            </span>
          );
        })}

        {/* La zona sensibile sporge sopra e sotto le stelle fino a 44 px,
            senza spostare niente. Il confine orizzontale resta quello
            delle stelle: il voto si legge da lì. */}
        <span aria-hidden="true" className={`absolute ${alto} inset-x-0`} />
      </div>

      <span
        className={`min-w-[2ch] font-numeric text-sm font-semibold transition-colors duration-quick ${
          anteprima !== null ? "text-quaderno-blu" : "text-quaderno-inchiostro"
        }`}
        aria-hidden="true"
      >
        {mostrato ? formattaVoto(mostrato) : "—"}
      </span>
    </div>
  );
}

/**
 * Una stella, piena a metà quando serve.
 *
 * Il riempimento parziale si fa con un clipPath e non con due icone
 * sovrapposte: serve un id diverso per ogni stella, o due voti nella
 * stessa pagina si ruberebbero la maschera. L'id lo dà `useId` e non
 * un numero a caso — un valore casuale calcolato durante il render
 * cambia a ogni ridisegno, e con lui l'attributo che la maschera
 * cerca.
 */
function Stella({ riempimento, dimensione }) {
  const id = useId();
  const tracciato =
    "M12 3.5l2.6 5.6 6 .8-4.4 4.2 1.1 6-5.3-3-5.3 3 1.1-6L3.4 9.9l6-.8z";

  return (
    <svg
      width={dimensione}
      height={dimensione}
      viewBox="0 0 24 24"
      aria-hidden="true"
      className="text-quaderno-blu"
    >
      {riempimento > 0 && riempimento < 1 && (
        <clipPath id={id}>
          <rect x="0" y="0" width="12" height="24" />
        </clipPath>
      )}

      <path
        d={tracciato}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinejoin="round"
        opacity={riempimento ? 1 : 0.35}
      />

      {riempimento === 1 && <path d={tracciato} fill="currentColor" />}

      {riempimento > 0 && riempimento < 1 && (
        <path d={tracciato} fill="currentColor" clipPath={`url(#${id})`} />
      )}
    </svg>
  );
}
