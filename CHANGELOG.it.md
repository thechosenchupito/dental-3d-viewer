# Changelog

Versione inglese: [CHANGELOG.md](./CHANGELOG.md)

## Aggiunto
- Modelli dentali di test (31 file STL) in `test/testfiles/dental/`.
- Asset della griglia di riferimento: `grid_reference.svg`, `.stl`, `.obj`, `.mtl`.
- Engine: `DetectCusps` (rilevamento delle cuspidi tramite persistenza topologica dei massimi locali lungo la direzione occlusale), `SegmentTeeth` (separazione dei denti dai solchi concavi) e `GetWeldedMesh` (saldatura dei vertici e grafo dei vertici), con relativi test.
- Website: nuovo pulsante nella toolbar che, in un unico passaggio:
  - divide il modello in due mesh selezionabili separatamente, "Lower arch" e "Upper arch" (una volta per modello caricato);
  - rileva le cuspidi di ogni dente e le mostra come piccoli punti rossi;
  - allinea una griglia di riferimento nera a ciascuna arcata, usando il vettore "up" corrente come direzione occlusale.
- Punti e griglie sono visibili solo quando è selezionata l'arcata corrispondente.
- Pulsante toggle "Show/hide cusps": visibile solo con la griglia attiva e attivo di default ogni volta che si abilita la griglia. Nasconde solo i punti, la griglia resta.
- Viewer: `RemoveExtraObject` / `ViewerModel.RemoveObject` per rimuovere un singolo oggetto extra.
- Commenti esplicativi sulle nuove funzioni e sulle modifiche.
- Viste del cubo: il pannello Details ha sei pulsanti (Top, Bottom, Front, Back, Left, Right), disposti come un cubo aperto, che inquadrano le mesh visibili da ciascuna faccia di un cubo allineato al vettore "up" corrente.
- Viewer: `FitSphereToWindowFromDirection` e `GetUpVectorDirection`.
- Vista dell'arcata al caricamento: se il modello è una singola arcata dentale, il vettore "up" viene impostato sull'asse dell'arcata e la camera guarda le superfici masticatorie (dove si trova la griglia) con gli incisivi in alto, come nella griglia di riferimento: vista Top per l'arcata inferiore, Bottom per quella superiore. Le viste del cubo sono allineate alla linea mediana dell'arcata (Front guarda gli incisivi).
- Website: `DetectArchOrientation` (arcata singola, superiore o inferiore, asse up, direzione degli incisivi).
- Pulsanti delle viste del cubo: il pulsante della vista attuale è evidenziato (finché la camera non viene ruotata a mano o non cambia il vettore "up"); mentre la camera si sposta verso una vista i pulsanti sono disabilitati e rotazione, pan e zoom con mouse e touch sono ignorati.
- Viewer/navigazione: `IsCameraAnimating`, `SetUserOrbitHandler` e un callback opzionale `onFinished` per `MoveCamera` / `FitSphereToWindowFromDirection`; una nuova animazione della camera ora sostituisce quella in corso invece di sovrapporsi.
- Base virtuale del modello per l'arcata superiore, secondo il procedimento "Virtual Base" di 3Shape Ortho Analyzer (base ABO max): quando si carica una singola arcata superiore, la gengiva esterna (vestibolare) viene tagliata 2 mm oltre il bordo gengivale dei denti, mentre il palato viene conservato fino alla linea degli ultimi denti; la base mascellare standard `MAX.stl` (`website/assets/dental/`) prende il posto della gengiva tagliata. Il suo contorno è scalato in larghezza e profondità per contenere tutta la scansione mantenuta con 2 mm di margine, centrato sulla linea mediana del palato con la punta anteriore verso gli incisivi; la sua faccia verso i denti sta all'altezza del taglio intorno ai denti e ha un foro per il palato, e la base è abbastanza spessa da contenere il palato. Il taglio nasconde solo triangoli del modello visualizzato (non vengono né disegnati né selezionati): dati del modello, cuspidi e griglia non cambiano. La base ha un colore gesso (beige), così si distingue dalla scansione, ed è inclusa nell'inquadratura delle viste del cubo. Anche `MAN.stl` (base mandibolare) è copiata, ma non ancora usata.
- Rotazione del modello: sotto le viste del cubo, il pannello Details ha pulsanti che ruotano il modello rispetto allo schermo, inclinazione avanti/indietro (↑ ↓), inclinazione sinistra/destra (← →) e rotazione nel piano dello schermo (↺ ↻), del passo scelto (1°, 5°, 15° o 90°, 5° all'avvio), e un pulsante "Reset rotation" che riporta l'orientamento del file. La rotazione cambia i dati del modello (trasformazione del nodo radice): riconoscimento dell'arcata, cuspidi, griglia, base virtuale ed esportazione usano il modello ruotato. Dopo una rotazione la misura, la base con il suo taglio, i punti e le griglie vengono rimossi subito e ricalcolati sul modello ruotato dopo una breve pausa (anche la divisione in arcate, se la griglia è attiva e il modello non è ancora diviso); la camera non si muove.
- Viewer: `UpdateMainObject`, da chiamare dopo aver cambiato la trasformazione o la geometria dell'oggetto principale (gli spigoli vengono rigenerati).

## Modificato
- Per il momento il pannello Details non mostra più le proprietà della mesh o del materiale selezionato: contiene solo i pulsanti delle viste del cubo e della rotazione del modello.
- Il test di segmentazione della scansione densa di una singola arcata legge la scansione locale da una cartella anonimizzata (`092226-P01`) e viene saltato se le scansioni locali mancano (nuovo clone, CI).
- Il rilevamento delle cuspidi non è più un pulsante separato: fa parte del caricamento della griglia.
- I punti delle cuspidi sono più piccoli (raggio pari allo 0,4% della diagonale del modello).
- La scala della griglia considera anche la profondità dell'arcata, così le arcate profonde ci stanno dentro.

## Corretto

- Il lato frontale dell'arcata (incisivi) è rilevato dalla larghezza dell'arcata (stretta sugli incisivi, larga sui molari) invece che dall'asimmetria dei centri dei denti, che su alcune arcate inferiori sceglieva il lato sbagliato.
- L'asse centrale della griglia è allineato alla linea mediana del palato: è l'asse di simmetria speculare dell'intera arcata (palato compreso) vista dal lato occlusale, invece dell'asse principale dei centri dei denti, che i frammenti del palato scambiati per denti potevano ruotare di circa 20°. La griglia è centrata su quell'asse.
- Filtro dimensione denti ampliato (fino a 2,5x la mediana): i molari grandi non vengono più scartati.
- I molari distali uniti alla gengiva ora ricevono le cuspidi (vengono recuperate quelle della gengiva all'altezza delle corone).
- Misura e griglia non interferiscono più: ogni strumento rimuove solo i propri oggetti extra invece di cancellarli tutti.
- Rotazione dei marker e precisione delle cuspidi (l'arcata superiore non mostra più cuspidi sulle radici).
- Segmentazione dei denti su scansioni dense: la concavità è misurata su un raggio proporzionale alle dimensioni del modello (`relativeRadius`), così le scansioni reali di singole arcate vengono separate nei denti.
- La divisione in arcate non si attiva più su una singola arcata con frammenti isolati rilevati male (ogni arcata richiede almeno 3 denti).
- Una singola arcata superiore ottiene automaticamente la direzione occlusale invertita, così le cuspidi sono rilevate sulle corone e non sulle radici.
- Con gli spigoli visibili, gli spigoli della gengiva nascosta dal taglio della base virtuale non vengono più disegnati (gli spigoli vengono rigenerati dopo il taglio).
