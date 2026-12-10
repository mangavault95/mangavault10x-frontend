// Dove eri sulla pagina, per tornarci con «Indietro».
//
// Ogni voce della cronologia del browser ha una chiave (`location.key`):
// si ricorda lo scorrimento sotto quella chiave mentre si guarda la pagina, e
// tornando indietro (navigazione `POP`) si rimette. Un link nuovo, anche verso
// la stessa pagina, ha un'altra chiave e riparte dall'alto, come sempre.
//
// Prima la pagina di un anime, chiusa, riportava all'inizio dell'elenco:
// `Shell` scorreva in cima a ogni cambio di indirizzo, e solo la Collezione
// (che resta montata sotto le schede, vedi `routes.jsx`) si ricordava il posto.
//
// La pagina può non essere ancora alta abbastanza quando si torna (l'elenco sta
// ancora arrivando): si riprova a ogni fotogramma finché si arriva al punto o
// passano due secondi. Chi tocca lo schermo nel frattempo ha la precedenza.

const posizioni = new Map();
const MASSIMO = 100;

let chiaveAttuale = null;
let inRipristino = false;

/** La voce della cronologia in cui si è adesso. Da chiamare a ogni cambio di indirizzo. */
export function impostaChiave(chiave) {
  chiaveAttuale = chiave;
}

/** Va chiamato dallo scroll della finestra. */
export function ricordaScorrimento(y) {
  if (inRipristino || chiaveAttuale == null) return;

  posizioni.set(chiaveAttuale, Math.round(y));

  // Le voci più vecchie escono per prime (la Map ricorda l'ordine d'inserimento).
  if (posizioni.size > MASSIMO) posizioni.delete(posizioni.keys().next().value);
}

/** Il punto in cui eri su quella voce, se c'è un punto utile. */
export function scorrimentoDi(chiave) {
  const y = posizioni.get(chiave);

  return y > 0 ? y : null;
}

/** Torna a `y`, riprovando finché la pagina non è abbastanza alta. */
export function ripristinaScorrimento(y) {
  const inizio = performance.now();
  let id = 0;

  inRipristino = true;

  const fine = () => {
    inRipristino = false;
    cancelAnimationFrame(id);
    window.removeEventListener("touchstart", fine);
    window.removeEventListener("wheel", fine);
    window.removeEventListener("keydown", fine);
  };

  const prova = () => {
    window.scrollTo({ top: y, behavior: "instant" });

    if (Math.abs(window.scrollY - y) <= 2 || performance.now() - inizio > 2000) {
      // Quello che si vede adesso è il posto: si riprende a ricordarlo.
      fine();
      posizioni.set(chiaveAttuale, Math.round(window.scrollY));

      return;
    }

    id = requestAnimationFrame(prova);
  };

  window.addEventListener("touchstart", fine, { passive: true });
  window.addEventListener("wheel", fine, { passive: true });
  window.addEventListener("keydown", fine);

  prova();

  return fine;
}
