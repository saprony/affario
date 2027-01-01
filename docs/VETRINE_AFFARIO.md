# Vetrine AFFARIO — Strategia V2.2

28 dicembre 2026 · V1 post-lancio · Nessuna attivazione

La [Product Bible, DD-005](PRODUCT_BIBLE.md) definisce le regole approvate.
Lo [stato progetto, §§2 e 10](AFFARIO_PROJECT_STATE.md) registra la baseline
tecnica. Il [disegno del database](VETRINE_DATABASE_DESIGN.md) consolida le
specifiche tecniche e le decisioni 2C.1–2C.8. Le vetrine sono ancora da
implementare. Resta in vigore la
modalità **FULL con ALERT OFF**.

## Selezione approvata

La ricerca libera resta centrale. Subito sotto, la sezione
**«I 5 migliori affari di oggi»** sceglie fino a 5 prodotti esclusivamente
fra quelli pubblicati nelle sette categorie. La priorità va al record assoluto,
poi al record a 365 e a 180 giorni. Un record soltanto trimestrale resta
nella categoria.

La selezione riguarda prodotti consumer di fascia medio-alta. Sono esclusi
hardware enterprise e industriale e workstation prevalentemente B2B. I notebook
professionali si valutano singolarmente. Al momento non si applica un prezzo massimo.

1. Applicare le soglie inclusive della DD-005 alla media Buy Box degli
   ultimi 90 giorni della variante esatta. Servono almeno 300 € per
   Smartphone, Casa & Elettrodomestici e Smart TV & Home Cinema e almeno
   50 € per le altre quattro categorie. Senza media valida il prodotto
   è escluso. Il prezzo attuale può scendere sotto la soglia.
2. Confrontare la Buy Box attuale dello stesso ASIN con il precedente
   minimo, escludendo dal calcolo di quel minimo **l'intero periodo
   continuo dell’offerta corrente** e mantenendo le sue eventuali occorrenze
   distinte nel passato. Il miglioramento percentuale è
   `100 × (minimo precedente − Buy Box attuale) / minimo precedente`
   e deve raggiungere almeno il 3% prima di ogni arrotondamento.
3. Assegnare la migliore classe dimostrabile che supera o eguaglia la soglia,
   nell’ordine assoluto, 365, 180 e 90 giorni. Per ogni candidato servono
   almeno 63 giorni di Buy Box valida negli ultimi 90 (70% in durata) e
   dati sufficienti a dimostrare il minimo sulla specifica finestra.
4. Selezionare una sola variante per famiglia e al massimo 2 prodotti
   dello stesso marchio per categoria. Il limite è di **5 prodotti per
   ciascuna delle 7 categorie** e **35 prodotti distinti complessivi**.
   La sezione principale riutilizza gli stessi ASIN.
5. Qualsiasi sezione può restare parzialmente o interamente vuota.

Score AFFARIO, verdetto, highlight e Risparmio Potenziale restano invariati.
Uno Score di 100 da solo non dimostra un nuovo record.

## Anteprime approvate il 28 dicembre 2026

I due HTML autonomi sono riferimenti di progetto esterni al repository.
Le impronte SHA-256 identificano le versioni approvate.

| File | SHA-256 |
| --- | --- |
| `AFFARIO-Homepage-V22.html` | `97e8cbbeb38b4cab2afaca0947af4e5ccd34963ced8eccd3574bfd5d8063c007` |
| `AFFARIO-Admin-V22.html` | `2cabf84264b167a3dc201c2194bd50a776ff2ee991a89c804883fc744c037622` |

Prezzi, stati e controlli locali sono dimostrativi. Il confronto offline
dei 10 prodotti comuni conferma URL identici nelle due anteprime.
Restano da verificare destinazioni effettive, prezzi e disponibilità.
Evitare di trasferire dati di esempio o associazioni per posizione in produzione.

### Homepage

Chi ha già in mente un prodotto continua a usare la ricerca libera. Chi
vuole scoprire opportunità trova una selezione sotto la ricerca. Ogni
scheda identifica modello e variante. Il dettaglio mostra immagine,
classe del record, miglioramento percentuale, ultimo prezzo rilevato,
minimo precedente e differenza in euro. Seguono «Vedi su Amazon»,
informativa di affiliazione e «Chiudi». Nessuna data, ora, riga
«Simulazione … Prezzi inclusi di spedizione» o voce «Come li scegliamo».
La spedizione resta inclusa nel confronto.

### Area amministrativa e verifica dell’offerta

Le viste **Vetrine**, **Top 5** e **Programmazione** consentono di
esaminare la selezione, ordinare le offerte e consultare orari e budget.
In Vetrine si filtra per categoria e stato e si cerca per nome o ASIN.
Il dettaglio confronta ASIN analizzato e ASIN di destinazione.

Prima di pubblicare o approvare una riserva, l’amministratore può aprire
«Vedi su Amazon» in una nuova scheda e confrontare modello, configurazione,
immagine, prezzo totale e disponibilità. Il pulsante «Verifica offerta»
ricontrolla i dati ed è distinto dal link manuale. Nessun clic automatico.
Le anomalie economiche rilevanti conservano la conferma supplementare.

Un redirect segnalato rende incerta la destinazione e blocca il link,
la pubblicazione e la promozione da riserva in base al vincolo di identità.
Un flag sconosciuto non certifica la destinazione. Applicare il controllo
editoriale prima di ammettere il prodotto. Il parent ASIN serve al
raggruppamento e non può sostituire l'ASIN verificato.

La dicitura «Immagine indicativa. Il colore può variare.» segnala una
possibile differenza di colore quando c'è una foto e la famiglia ha
colori distinti. Controllare comunque la coerenza di modello e variante.
Un'immagine nota come appartenente a un altro modello è discordante e
non supera il controllo editoriale.

### Criteri di accettazione per l’implementazione

| Caso | Esito atteso |
| --- | --- |
| Ricerca per ASIN esatto (047B-007) | Preselezionare l’ASIN richiesto. Se assente, segnalare l’indisponibilità senza scegliere un’altra variante. |
| Ricerca testuale o cambio esplicito di variante | Usare l’ASIN della variante scelta. Scartare eventuali risposte tardive della selezione precedente. |
| Identità della scheda | Legare modello, colore, capacità, taglia, immagine, storico e prezzo allo stesso ASIN. Il codice della famiglia serve solo a raggruppare. |
| Link pubblico e amministrativo | Generare entrambi dallo stesso ASIN con lo stesso costruttore. Confrontare gli URL completi con `https://www.amazon.it/dp/{ASIN}?tag=affario-21`, anche dopo un riordino. |
| ASIN mancante, fittizio, non valido o discordante | Bloccare link, pubblicazione e promozione da riserva. Se già visibile, ritirare anche dalla Top 5. |
| Offerta economicamente invalida, indisponibile o record perso | Sospendere la pubblicazione e ritirare l’offerta anche dalla Top 5. Applicare le regole sulle riserve e sulla pausa notturna. |
| Scadenza editoriale | Applicare durata, tolleranza e procedura di riconferma della sezione secondo le decisioni 2B.3–2B.4. |

L’identità del prodotto va ricontrollata anche dopo un aggiornamento.
Il prezzo Amazon può cambiare dopo la rilevazione. Un’offerta diversa
della stessa famiglia richiede una nuova analisi della variante esatta.

## Marchi e linee candidati da validare

Le priorità A (ricerca frequente) e B (selettiva) sono ipotesi editoriali.
Non rappresentano una classifica di vendite italiane e non conferiscono
punti. Validare la presenza su Amazon.it e la riconoscibilità nel commercio
italiano. Un marchio è ammesso solo per i prodotti pertinenti alla riga.
Per esempio, una custodia «compatibile con iPhone» non è uno smartphone Apple.

| Categoria o segmento | A | B |
|---|---|---|
| Smartphone | Apple iPhone, Samsung Galaxy S/Z/FE e A superiori, Xiaomi serie numeriche/T/Pro/Ultra, Motorola Edge/Razr/Signature, Google Pixel, Honor Magic e numeriche superiori, OPPO Find/Reno superiori | OnePlus e Nord superiori, Realme GT, Nothing Phone, Redmi Note Pro/Pro+, POCO F |
| Gaming & Informatica · computer e tablet | Apple, Lenovo, ASUS, HP, Dell, Samsung | Acer, MSI, Microsoft Surface, Xiaomi Pad |
| Gaming & Informatica · console e periferiche | Sony PlayStation, Nintendo, Microsoft Xbox, Logitech G, Razer | Thrustmaster, SteelSeries, Corsair, HyperX, Turtle Beach |
| Gaming & Informatica · monitor, componenti e memoria | Samsung, LG, ASUS, NVIDIA, AMD, Intel, Western Digital, SanDisk | Crucial, Kingston, Seagate, BenQ, AOC, Gigabyte, MSI |
| Gaming & Informatica · videogiochi | EA Sports / Electronic Arts, Nintendo, Rockstar Games, Sony Interactive Entertainment, Activision Blizzard, Ubisoft, Take-Two / 2K, Warner Bros. Games | Capcom, Bandai Namco, Square Enix, SEGA, Konami, Xbox Game Studios, CD Projekt |
| Audio & Wearable · auricolari Bluetooth, cuffie e diffusori | Apple, Samsung, Sony, JBL, Bose, Xiaomi, Huawei, Sennheiser, Beats, Marshall, Sonos | Shokz, Soundcore by Anker, Bang & Olufsen, Bowers & Wilkins, Audio-Technica, Nothing, Technics |
| Audio & Wearable · smartwatch e smartband | Apple, Samsung, Garmin, Huawei, Xiaomi, Google, Amazfit | Fitbit, Suunto, Polar, Coros, OPPO, OnePlus |
| Beauty & Cura persona | Dyson, ghd, Philips, Braun, Oral-B, Shark | Remington, Panasonic, BaByliss, Bellissima Imetec, Rowenta, Foreo, Beurer, Wahl |
| Pet & Cura animale | PETKIT, Whisker / Litter-Robot, Tractive, PetSafe, Furbo, Catlink, Ferplast | Sure Petcare, Petlibro, Weenect, Garmin, Moser, Wahl, Trixie, Ruffwear |
| Casa & Elettrodomestici · pulizia | Dyson, Dreame, Roborock, MOVA, Ecovacs, Tineco, Shark, Samsung | iRobot, Narwal, Miele, Bosch, Rowenta, Kärcher, Bissell |
| Casa & Elettrodomestici · cucina e caffè | De'Longhi, KitchenAid, Kenwood, Ninja, Philips, Sage, Jura, Smeg | Gaggia, Siemens, Bosch, Krups, Moulinex, Ariete |
| Casa & Elettrodomestici · grandi elettrodomestici | Bosch, Samsung, LG, Miele, Haier, Electrolux, AEG, Siemens | Whirlpool, Smeg, Hisense, Neff, Liebherr, Hotpoint |
| Casa & Elettrodomestici · climatizzazione e aria | Dyson, Daikin, Mitsubishi Electric, Samsung, LG, De'Longhi | Olimpia Splendid, Panasonic, Philips, Argo |
| Smart TV & Home Cinema | Samsung, LG, Sony, Philips, TCL, Hisense | Panasonic, Epson, BenQ, XGIMI |

Per i giochi verificare titolo, piattaforma, edizione e formato. Escludere
carte, crediti e contenuti aggiuntivi. Per Beauty privilegiare dispositivi
completi, senza testine o ricambi. Per Pet dare priorità a tecnologia,
grooming e accessori durevoli, escludendo mangimi e consumabili. Segnalare
gli abbonamenti obbligatori o escludere il dispositivo se il costo è incerto.
Per i televisori distinguere diagonale e codice modello. Evitare doppioni
fra audio e home cinema. Verificare eventuali costi di consegna o installazione
prima di confrontare grandi elettrodomestici.

## Prima prova Keepa — evidenza storica

La prova ha consumato **449 token**. Su **1.575 ASIN distinti**, ne sono
stati analizzati **124**. Di questi, **83** risultavano idonei secondo i
criteri precedenti. Tutti i 20 prodotti nelle prime posizioni avevano
**Score 100**. Lo Score non permetteva di distinguerli tra loro.

La prova non certifica l'idoneità secondo i nuovi criteri. Le precedenti
ipotesi sullo Score minimo e sul vantaggio rispetto alla media non sono
requisiti V2. Restano valide le soglie economiche della DD-005.

## Seconda prova Keepa e simulazione V2.2

Il 27 dicembre 2026, subito dopo le festività natalizie, la seconda prova Keepa
ha analizzato 60 ASIN con 180 token: 3 per ASIN con storico completo e Buy Box,
senza aggiornamento forzato. Prima della soglia del 3% risultavano 38 record
dimostrabili. La successiva simulazione offline ha consumato zero token aggiuntivi.
Nello scenario consumer con copertura del 70% sono risultati 22 idonei,
18 pubblicabili e 4 riserve. Tutti e cinque i posti della Top 5 sono stati
coperti da record annuali. Il filtro consumer riflette le scelte editoriali
della prova, inclusa la selezione dei notebook professionali.

Il campione post-natalizio non rappresenta l’intero anno. Un possibile aumento
delle opportunità commerciali a gennaio è un’ipotesi da verificare. Gli obiettivi
progettuali restano quelli approvati in attesa di osservazioni su più periodi.

## Ricerca diversificata — ipotesi storica precedente alla 2B.15.7

La ricerca delle occasioni sarà diversificata, con priorità dinamica alle categorie
con meno candidati idonei. La ripartizione iniziale è sperimentale: 60% delle
ricerche su minimi e ribassi percentuali, 25% su prodotti popolari e più venduti,
15% su marchi e sottocategorie mirati. Fattibilità e costi andranno verificati
entro il tetto Keepa del 20%, rivalutando la stima V2.1 di 4.492 token medi al giorno.

## Ipotesi da validare

- Frequenze operative e consumi dello scenario V2.1 riportato sotto.
- Soglie sperimentali delle segnalazioni economiche descritte sotto.
- Criteri di ordinamento a parità di record.

Per una futura prova, deduplicare gli ASIN prima delle richieste a
pagamento. Verificare categoria, marca, modello, disponibilità del nuovo
e Buy Box comprensiva di spedizione. Riutilizzare cache e analisi della
variante esatta. Sospendere la scheda se l'offerta scade, manca il prezzo
o l'analisi perde validità, anche quando la riserva impedisce un ricontrollo.

## Gestione editoriale vigente — decisioni 2B.1–2B.13

Specifiche approvate per la futura implementazione. L'area amministrativa
è privata e autenticata. Le protezioni sull'ASIN esatto, sui redirect e
sull'identità della variante si applicano anche nella gestione editoriale.

### 2B.1–2B.2 — Selezione, capacità e azioni

La sezione amministrativa **Nuove opportunità** raccoglie le candidature.
Una candidatura migliore può sostituirne automaticamente un'altra nella
stessa sezione. La selezione editoriale resta all'amministratore. Le nuove
opportunità non sostituiscono automaticamente pubblicati o riserve approvate.

| Sezione | Massimo per categoria | Massimo su sette categorie |
| --- | ---: | ---: |
| Pubblicati | 5 | 35 |
| Riserve approvate | 5 | 35 |
| Nuove opportunità | 5 | 35 |
| Totale simultaneo | 15 | 105 |

La Top 5 generale riusa esclusivamente i pubblicati e non aggiunge
posizioni. Ogni ASIN può occupare una sola delle 105 posizioni.
Le azioni amministrative sono **Verifica offerta**, **Pubblica**,
**Metti in riserva**, **Sostituisci** ed **Escludi**.

### 2B.3–2B.4 — Scadenze, tolleranza e ferie

| Sezione | Durata editoriale iniziale | Tolleranza |
| --- | ---: | ---: |
| Top 5 generale | 24 ore | Nessuna |
| Pubblicati nelle categorie | 72 ore | 24 ore |
| Riserve approvate | 72 ore | 24 ore |
| Nuove opportunità | 24 ore | Nessuna |

La scadenza editoriale e la validità economica sono indipendenti.
La tolleranza è editoriale e non prolunga la validità dell'offerta.
La sezione **Da riconfermare** consente la riconferma anche multipla,
previa verifica aggiornata dei requisiti.

Durante le 24 ore di tolleranza, i pubblicati restano visibili se
economicamente validi e le riserve restano utilizzabili previa verifica
completa dei requisiti. Al termine decade la pubblicazione o la riserva.
Le riserve scadute non possono essere promosse. Se decade la pubblicazione
nella categoria, il prodotto esce anche dalla Top 5.

La scadenza editoriale della Top 5 è indipendente da quella della
categoria. Il rinnovo in categoria lascia invariata la scadenza della Top 5.

La futura modalità ferie sospende le scadenze editoriali e le tolleranze,
compresa la scadenza della Top 5. Alla disattivazione riprende il conteggio
dei tempi residui. Proseguono i controlli economici programmati e le
protezioni di disponibilità e identità. Le offerte non più valide sono
rimosse e nelle categorie restano attive le sostituzioni automatiche
tramite riserve approvate e verificate. La Top 5 resta manuale e la
sezione è nascosta quando è priva di prodotti validi. Restano in vigore
la pausa notturna e il budget Keepa.

### 2B.5 — Sostituzioni

Alla perdita dei requisiti, sospendere la pubblicazione, verificare
le riserve approvate in ordine di priorità e promuovere soltanto riserve
ancora idonee. Registrare le sostituzioni e lasciare posti vuoti se
necessario. AFFARIO propone la priorità economica delle riserve e
l'amministratore può modificarne liberamente l'ordine.

La composizione e le sostituzioni della Top 5 generale sono esclusivamente
manuali. La rimozione di un'offerta invalida non comporta un rimpiazzo
automatico nella Top 5.

### 2B.6 — Variazioni di prezzo e rinnovo

| Variazione | Esito |
| --- | --- |
| Prezzo invariato | Mantenere l'offerta se idonea |
| Ribasso | Aggiornare e rivalutare |
| Ribasso di almeno il 3% rispetto al prezzo di riferimento | Rinnovo editoriale automatico se tutti i requisiti restano soddisfatti |
| Qualsiasi aumento, anche di un centesimo | Sospendere e rivalutare |
| Prezzo indisponibile | Sospendere immediatamente |

Il riferimento iniziale è il prezzo di pubblicazione. Dopo ogni rinnovo
editoriale diventa il prezzo registrato al momento dell'ultimo rinnovo.
Il ribasso cumulativo di almeno il 3% rispetto a quel riferimento consente
un nuovo rinnovo automatico, subordinato a tutti i criteri economici e
di ammissione. I ribassi inferiori al 3% lasciano invariato il riferimento.
Il 3% del record si misura separatamente sul precedente minimo della classe.
L'episodio prosegue con prezzi invariati o in ribasso, se disponibilità e
continuità sono dimostrabili. Il primo aumento, anche di un centesimo, o
l'indisponibilità lo chiude e sospende l'offerta. Le lacune impongono
sospensione prudenziale. Ogni nuovo episodio richiede una nuova ammissione.

### 2B.7 — Ripresentazione e classi di record

Tornare a un minimo già raggiunto non costituisce un nuovo record.
Confermare il miglioramento di almeno il 3% rispetto al precedente minimo
della classe, prima degli arrotondamenti ed escludendo l'intero periodo
continuo dell'offerta corrente. La cascata è assoluto, 365, 180 e 90 giorni.
Solo le prime tre classi accedono alla Top 5.

### 2B.8 — Gestione notturna

In Europe/Rome, dalle 00:00 alle 06:00 sono sospese tutte le attività
automatiche delle vetrine. Controlli ordinari ogni 60 minuti, validità
economica diurna massima di 90 minuti. La deroga fino alle 07:00 vale
solo per offerte con esito positivo nell'ultimo ciclo serale (23:00–23:59).
Scadenze note, indisponibilità, invalidità e problemi di identità prevalgono.
Mostrare un avviso comune alle vetrine.

> I prezzi potrebbero essere cambiati.
> Verifica l'offerta su Amazon.

Una scadenza effettiva nella fascia notturna, compresa la fine della
tolleranza se prevista, nasconde il prodotto tramite valutazione temporale
in fase di visualizzazione, senza chiamate Keepa né attività automatiche
notturne. L'eventuale sostituzione avviene dalle 06:00, dopo la ripresa e la
verifica della riserva.

Tra le 06:00 e le 07:00 ricontrollare con priorità i pubblicati. Alle
07:00 nascondere le offerte non riconfermate. La Top 5 riusa le verifiche
dei pubblicati. Rimuovere l'avviso al completamento delle verifiche
pertinenti. Ricerca libera e analisi su richiesta restano disponibili.

### 2B.9 — Esclusioni editoriali

- **Escludi offerta** permette una nuova proposta soltanto dopo un ulteriore
  ribasso di almeno il 3% rispetto al prezzo escluso e la conferma dei requisiti.
- **Escludi prodotto** esclude l'ASIN fino a riabilitazione manuale.
- **Escludi famiglia** esclude tutte le varianti attuali e future della famiglia
  identificata con certezza, fino a riabilitazione manuale.

L'amministratore gestisce le esclusioni in **Prodotti esclusi**. Le
esclusioni riguardano le vetrine e lasciano disponibile la ricerca libera.

### 2B.10 — Marchi e priorità

L'amministratore può inserire, disattivare e riattivare i marchi,
associarli a più categorie e assegnare priorità **Alta**, **Normale**
o **Ridotta**. I pesi indicativi 3/2/1 sono da simulare. La priorità
influenza la frequenza della ricerca. Score e convenienza restano invariati.

### 2B.11–2B.12 — Categorie, soglie e sottocategorie

Le soglie inclusive iniziali si applicano alla media Buy Box valida a
90 giorni dell'ASIN esatto e sono modificabili dall'amministratore.

| Categoria | Soglia iniziale |
| --- | ---: |
| Smartphone | 300 € |
| Gaming & Informatica | 50 € |
| Audio & Wearable | 50 € |
| Beauty & Cura persona | 50 € |
| Pet & Cura animale | 50 € |
| Casa & Elettrodomestici | 300 € |
| Smart TV & Home Cinema | 300 € |

Prevedere gestione delle categorie, attivazione, disattivazione,
statistiche, ripristino delle impostazioni iniziali e registro modifiche.
Le sottocategorie sono interne e restano invisibili nella navigazione
pubblica iniziale. L'amministratore le gestisce autonomamente. Ereditano
la soglia della categoria principale salvo personalizzazione esplicita.
Esempi di sottocategorie o soglie restano illustrativi.

### 2B.13 — Diversificazione flessibile

Nelle categorie sufficientemente diversificate, preferire al massimo due
prodotti per sottocategoria, con deroga editoriale. Smartphone è esclusa
da questa preferenza. Restano vincolanti il massimo di due prodotti
dello stesso marchio per categoria e una sola variante per famiglia tra i
pubblicati. In riserve e nuove opportunità sono ammesse più varianti della
stessa famiglia, senza una quota specifica per marchio. Ogni promozione o
sostituzione deve rispettare tutti i limiti pubblici.
La convenienza economica guida la selezione. Nessuna quota va completata
obbligatoriamente.

### Configurabilità e verifiche aperte

Sono configurabili marchi e priorità, soglie economiche, sottocategorie,
diversificazione, durate editoriali, tolleranze, frequenze entro il
budget e quantità entro i massimi approvati. Tracciare le modifiche
amministrative. Richiedono una decisione progettuale esplicita le
modifiche ai parametri protetti: miglioramento del record del 3%,
copertura Buy Box di 63 giorni su 90, soglie Score e Risparmio Potenziale,
algoritmi economici, identità ASIN e budget massimo Keepa del 20%.

Il massimo storico di 70 prodotti è superato dalle 105 posizioni.
Le stime Keepa precedenti sono riferimenti storici. Rivalutare costi
e frequenze includendo le nuove opportunità. La sostenibilità economica
della configurazione a 105 posizioni resta da verificare.

Per decorrenza delle modifiche amministrative, anteprima dell'impatto,
soglie sperimentali con conferma supplementare e ipotesi di conservazione
valgono le [decisioni 2C consolidate](VETRINE_DATABASE_DESIGN.md).

## Gestione editoriale V2.1 — riferimento storico

La capacità di 70 prodotti appartiene alla V2.1. Per la configurazione
vigente valgono le 105 posizioni e le regole 2B.1–2B.13 sopra riportate.

L'area amministrativa privata e autenticata consentirà selezione e
ordinamento manuali. Per le 7 categorie si gestiranno fino a 10 candidati
per categoria, 70 complessivi. Gli stati sono **candidato da valutare**,
**pubblicato**, **riserva approvata**, **escluso**. Per categoria potranno
esserci fino a 5 pubblicati e fino a 5 riserve approvate. L'amministratore
sceglierà fino a cinque migliori affari tra i prodotti già pubblicati secondo la cascata della Top 5.

L’area amministrativa segnalerà ribassi eccezionali, spedizioni elevate,
scostamenti anomali fra media e mediana, famiglie prodotto incerte, prodotti
potenzialmente professionali e storico insufficiente. Le anomalie economiche
rilevanti richiederanno una conferma editoriale supplementare. Sono da validare
due soglie di segnalazione: ribasso sul precedente record superiore al 30%
e spedizione superiore al 10% del totale comprensivo di spedizione.

Un pulsante amministrativo dedicato consentirà la verifica manuale di
un'offerta. Le offerte non più valide saranno rimosse automaticamente.
Potrà subentrare solo una riserva approvata, previa nuova verifica di
prezzo, disponibilità, record e requisiti di ammissione, inclusi i limiti
di famiglia e marchio. Senza una riserva idonea il posto resterà libero.

## Programmazione V2.1 — riferimento storico

Gli orari seguono Europe/Rome anche nei cambi di ora legale. Le frequenze
sono obiettivi operativi da validare.

| Ora locale | Attività prevista |
|---|---|
| Dalle 00:00 fino alle 06:00 escluse | Sospensione di tutte le attività automatiche delle vetrine, comprese le sostituzioni. |
| 06:00, 12:00 e 18:00 | Ricerca di nuove occasioni e verifica delle riserve. Alle 06:00 verificare i pubblicati prima di cercare nuovi candidati. |
| 06:00–23:59 | Verifica di ciascun pubblicato ogni 60 minuti, distribuendo i controlli durante l'ora. |

Ricerca libera e analisi richieste dagli utenti restano sempre disponibili.
La homepage caricherà dati già preparati senza chiamare Keepa per le vetrine.
Conservare internamente l’istante di rilevazione per valutare la
freschezza del prezzo. Resta da validare
come gestire la scadenza dei dati durante la notte e quali offerte mantenere
visibili in attesa del ricontrollo.

La fascia notturna potrà in futuro ospitare il monitoraggio degli alert.
L'attivazione richiede una decisione separata. La modalità operativa è
**FULL con ALERT OFF**, con monitoring OFF e Cron alert inattivo. Le richieste
interattive hanno priorità e la riserva Keepa va preservata.

## Simulazione operativa V2.1 — riferimento storico

Stima V2.1, mantenuta come riferimento storico. La simulazione 2D.1
è nel [dimensionamento economico](VETRINE_DIMENSIONAMENTO.md).

| Voce | Calcolo giornaliero | Token |
|---|---:|---:|
| Deals | 7 × 2 × 3 × 5 | 210 |
| Analisi candidati | 650 × 3 | 1.950 |
| Verifiche pubblicati | 35 × 18 × 3 | 1.890 |
| Verifiche riserve | 35 × 3 × 3 | 315 |
| Product Finder | 7 × 11 | 77 |
| Best Sellers, media giornaliera | 7 × 50 / 7 | 50 |
| **Totale medio stimato** | | **4.492** |

Su 28.800 token di capacità teorica giornaliera, il tetto approvato del
20% equivale a 5.760 token. Il consumo medio stimato usa circa il 15,60%
della capacità e lascia 1.268 token di margine sul tetto.
Con le sette richieste settimanali Best Sellers concentrate in un giorno,
la voce sale da 50 a 350 token. Quel giorno il totale stimato è 4.792 e
il margine è 968 token. Verifiche manuali, sostituzioni e operazioni
accessorie devono rientrare nello stesso budget e rispettare la riserva.
I costi effettivi dello storico completo e dei refresh restano da verificare.

## Direzione per la progettazione dei dati

Valorizzare le informazioni economiche già acquisite anche per i candidati
scartati. Mantenere distinguibili evidenze economiche, dati originali del
fornitore e decisioni editoriali. Applicare separazione delle fonti,
conservazione controllata e cancellazione selettiva secondo la
[Product Bible](PRODUCT_BIBLE.md). Nessuna nuova raccolta è autorizzata.

Rinviare le ottimizzazioni secondarie su immagini e metadati commerciali,
salvo regressioni rilevanti. Preservare exact ASIN, assenza di sostituzione
automatica, protezioni redirect e identità della variante. Il controllo
editoriale resta obbligatorio prima della pubblicazione. Escludere dalle
vetrine i prodotti con identità incerta.

## Strategia dati e gestione amministrativa — Fase 2B.16

Le decisioni concettuali seguenti riguardano funzionalità da implementare.
Non autorizzano nuove acquisizioni o l'attivazione di processi.

### 2B.15.1 — Conservazione analitica

Conservare le evidenze economiche dei prodotti valutati e poi scartati,
ove disponibili e consentite. Includere ASIN esatto, categoria e
sottocategoria, provenienza, prezzo corrente e spedizione, minimo
precedente, classe del record, miglioramento percentuale, media Buy Box,
copertura dello storico, Affario Score, Risparmio Potenziale, anomalie,
esito e motivo dello scarto e versione delle regole. Conservare i riferimenti
temporali necessari per ricostruire le osservazioni. Riutilizzare gli storici
esistenti ed evitare copie sistematiche delle risposte JSON integrali.
Durata e granularità restano da definire in base a costi e licenze.

### 2B.15.2 — Aggiornamento ibrido

| Classe | Strategia futura |
| --- | --- |
| Attivi | Pubblicati e riserve, alle frequenze operative delle vetrine |
| Interessanti | Prodotti prossimi ai requisiti, ricontrollati selettivamente entro il budget residuo |
| Archiviati | Aggiornamento alla successiva acquisizione spontanea, riusando ove possibile lo storico restituito dal fornitore |

Simulare le frequenze supplementari. Evitare il monitoraggio indiscriminato
del catalogo e distinguere i dati disponibili all'epoca da quelli recuperati
retrospettivamente.

### 2B.15.7 — Ricerca orientata alla domanda

Ripartizione sperimentale a regime — **60%** ricerca generale di opportunità
Keepa, **25%** domanda aggregata dei prodotti maggiormente analizzati dagli
utenti AFFARIO, **15%** ricerca mirata per marchi e sottocategorie. L'ipotesi
di partenza è **80% / 0% / 20%**, in attesa di contatori disponibili,
autorizzati e rappresentativi. Con traffico insufficiente, redistribuire
la quota inutilizzata sulle altre fonti. La domanda aggregata influenza la
frequenza di ricerca e lascia invariati Score, convenienza e requisiti
di ammissione. Una sezione pubblica dei prodotti più cercati resta
un'ipotesi, soggetta ad autorizzazione per l'implementazione.

### 2B.15.8 — Budget dinamico Keepa

Riferimenti di pianificazione: capacità di 20 token/minuto, capacità
teorica di 28.800 token/giorno, tetto aggregato delle vetrine del 20%
(massimo teorico di 5.760 token/giorno) e riserva operativa di riferimento
di 120 token. Capacità teorica, saldo istantaneo, budget e riserva sono
grandezze distinte. La sostenibilità delle 105 posizioni e delle nuove
strategie resta da verificare.

Ordine di priorità approvato:

1. Ricerche e analisi richieste dagli utenti.
2. Verifica delle offerte pubblicate.
3. Futuri alert, quando autorizzati.
4. Riserve necessarie alle sostituzioni.
5. Altre riserve.
6. Ricerca di nuove opportunità.
7. Monitoraggio dei prodotti interessanti.
8. Acquisizioni statistiche supplementari, previa autorizzazione.

In caso di scarsità, preservare le richieste interattive e ridurre o
sospendere progressivamente le attività meno prioritarie. Nascondere le
offerte non riconfermabili entro i limiti di validità, rispettando la
pausa notturna, e ripristinare progressivamente le attività quando le
risorse tornano sufficienti.

Il futuro pannello amministrativo mostrerà token disponibili, consumo
effettivo giornaliero, budget utilizzato e residuo, consumi per attività e
categoria, costo medio per opportunità idonea e stato operativo.

### 2B.15.9 — Registri e notifiche

Predisporre registro delle attività automatiche, registro delle operazioni
editoriali, centro notifiche amministrative e sezione **Richiede attenzione**.
Filtri per data, categoria, prodotto, tipologia e gravità. Livelli:
**Informativo**, **Attenzione** e **Critico**.

Segnalazioni previste: offerte da riconfermare, nuovi minimi assoluti,
categorie prive di pubblicazioni, anomalie economiche, identità ASIN
incerta, riserve insufficienti, errori persistenti dei fornitori e budget
insufficiente. La conservazione temporanea dei registri tecnici è distinta
da quella degli archivi editoriali e statistici. Le email automatiche
amministrative sono fuori dal perimetro autorizzato.

### 2B.15.10 — Sicurezza amministrativa

La prima versione prevede un solo amministratore, Supabase Auth con
secondo fattore tramite applicazione Authenticator, accesso da desktop
e smartphone, controlli autorizzativi lato server, scadenza delle sessioni,
registro delle operazioni e conferme supplementari per le azioni delicate.
L'accesso amministrativo è privo di registrazione pubblica.

| Profilo | Perimetro previsto |
| --- | --- |
| Amministratore | Gestione completa di editoria, configurazioni, esclusioni, consumi e autorizzazioni |
| Redattore | Gestione editoriale, pubblicazioni, Top 5, riserve ed esclusioni di singoli prodotti. Configurazioni, autorizzazioni, esclusioni di famiglie e ferie restano riservate all'amministratore |
| Osservatore | Consultazione autorizzata in sola lettura di statistiche e candidature, senza modifiche o verifiche operative |

Redattore e Osservatore sono disabilitati nella V1 e mantengono le
autorizzazioni future indicate sopra, senza accesso implicito ai consumi.
Le regole di autenticazione, sessione e revoca dell'unico amministratore
attivo sono nel [consolidamento 2E.1](VETRINE_SICUREZZA.md).
La tracciabilità delle operazioni degli amministratori autenticati è
separata dall'archivio statistico anonimo degli utenti.

## Roadmap post-lancio

Anteprime approvate. Il percorso ASIN esatto collaudato è stato verificato
in Production come riportato nello [Stato progetto](AFFARIO_PROJECT_STATE.md).
La Fase 2D.1 ha consolidato il [dimensionamento economico](VETRINE_DIMENSIONAMENTO.md)
con esito favorevole in simulazione e mantenimento degli abbonamenti attuali.
La Fase 2E.1 ha consolidato [sicurezza e autorizzazioni](VETRINE_SICUREZZA.md).
La Fase 2G è conclusa a livello progettuale. La priorità assoluta è il
lancio delle Vetrine con offerte verificabili. Ogni offerta richiede ASIN
e variante esatti, Buy Box coerente con il prezzo mostrato, disponibilità,
convenienza storica dimostrabile e controllo editoriale del collegamento
Amazon. Una discrepanza tra prezzo Amazon e Keepa sospende anche CTA e
Top 5 fino a nuova verifica positiva. Le offerte non più valide vengono
ritirate. Le Vetrine possono restare parzialmente o interamente vuote.

Il prossimo passo è **2H.1 — Verifiche tecniche pre-implementazione e
chiusura dei gate di sicurezza**. Le ottimizzazioni avanzate seguono il
lancio e si basano sui dati operativi reali. Vedere lo
[schema approvato](VETRINE_DATABASE_DESIGN.md).
## Simulazione V2 precedente — riferimento storico

La tabella e la ripartizione delle 800 analisi qui sotto documentano lo
scenario precedente. Anche la simulazione V2.1 è storica. I consumi della
fase 2D.1 sono stimati nel [dimensionamento economico](VETRINE_DIMENSIONAMENTO.md).

Il tetto approvato è il **20% della capacità giornaliera Keepa** per tutte
le vetrine insieme. Le richieste degli utenti hanno la precedenza.

Scenario con 20 token/minuto costanti. Capacità teorica 28.800 al giorno,
tetto complessivo **5.760 token/giorno**. Con un piano diverso ricalcolare
il 20% sulla capacità effettiva. Il saldo istantaneo resta vincolante.
Il tetto non è un obiettivo di spesa.

| Operazione proposta | Calcolo | Token |
|---|---:|---:|
| Deals, quattro cicli al giorno | 7 × 2 × 4 × 5 | 280 |
| Analisi candidati | 800 × 3 | 2.400 |
| Ricontrolli ogni 60 minuti, fino a 35 ASIN distinti | 35 × 24 × 3 | 2.520 |
| Product Finder, fino a 100 ASIN per richiesta | 7 × 11 | 77 |
| Best Sellers, una richiesta per categoria a settimana | 7 × 50 / 7 | 50 |
| **Media giornaliera stimata** | | **5.327** |

Se si concentrano le sette richieste Best Sellers nello stesso giorno,
il totale stimato sale a 5.627 token quel giorno. Distribuirle nel tempo.
I 3 token per analisi sono una stima senza aggiornamento forzato. Il
ricontrollo orario non garantisce che Keepa abbia rilevato un nuovo
prezzo. Verificare separatamente scadenza dello snapshot, ora del prezzo
osservato, costo di refresh e durata reale delle offerte.

Ripartizione iniziale proposta delle 800 analisi: Smartphone 160, Gaming &
Informatica 140, Casa & Elettrodomestici 140, Audio & Wearable 120,
Smart TV & Home Cinema 100, Beauty & Cura persona 80, Pet & Cura animale 60.
Provare 75% A e 25% B. Misurare qualità e varietà prima di estendere il
consumo. Nessuna quota minima di prodotti da pubblicare.

Un futuro processo dedicato dovrà privilegiare le richieste interattive,
rispettare la riserva, evitare duplicazioni e non alimentare i contatori
utente `search` e `analysis`. La homepage dovrà leggere la selezione già
preparata senza chiamare Keepa per ogni visita. Restano **FULL con ALERT
OFF**, monitoraggio alert e Cron inattivi. Nessun processo è autorizzato
da questo piano.

Riferimenti per la verifica: [piano e token](https://keepa.com/api-docs/plans-tokens.html),
[Deals](https://keepa.com/api-docs/deals.html), [Product Finder](https://keepa.com/api-docs/product-finder.html),
[Product](https://keepa.com/api-docs/product.html) e [Best Sellers](https://keepa.com/api-docs/best-sellers.html).
