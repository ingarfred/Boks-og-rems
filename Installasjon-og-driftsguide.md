# Installasjon og drift av "Boks og rems"

Denne guiden forklarer to ting:

1. Hvordan du får appen til å kjøre på **din egen datamaskin** (nok for å teste, og faktisk nok for å spille sammen med venner om dere er på samme WiFi).
2. Hvordan du får den til å kjøre på en **server**, slik at alle kan bruke den når som helst, uansett hvor de er.

Du trenger ikke gjøre del 2 for å komme i gang — del 1 er nok for en spillekveld.

## Del 1: Kjøre appen på din egen datamaskin

### Steg 1 — Installer Node.js

Appen er bygget med Node.js. Dette er et gratis program du installerer én gang:

1. Gå til [nodejs.org](https://nodejs.org)
2. Last ned versjonen som heter **LTS** (den anbefalte, stabile versjonen)
3. Installer den som du ville installert et vanlig program (dobbeltklikk, "Next, Next, Finish")

### Steg 2 — Pakk ut appen

Pakk ut `boks-og-rems.zip`-filen jeg sendte deg til en mappe du finner igjen, f.eks. skrivebordet.

### Steg 3 — Åpne en terminal

Dette er et tekstvindu hvor du skriver kommandoer i stedet for å klikke:

- **Windows:** trykk Start, skriv "PowerShell", trykk Enter
- **Mac:** trykk Cmd+Mellomrom, skriv "Terminal", trykk Enter

### Steg 4 — Naviger til mappen

I terminalvinduet skriver du `cd ` (med et mellomrom etter), og drar deretter mappen `cardscore` inn i terminalvinduet — det fyller automatisk inn hele filstien. Trykk Enter. Du kan sjekke at du er på rett sted ved å skrive `dir` (Windows) eller `ls` (Mac) — du skal se filer som `server.js` og `package.json`.

### Steg 5 — Installer appens avhengigheter

Skriv denne kommandoen og trykk Enter:

```
npm install
```

Dette laster ned noen småbiter appen trenger for å fungere (tar under et minutt). Du gjør dette **kun én gang**.

### Steg 6 — Start appen

```
npm start
```

Du skal se noe sånt som:

```
Card Score app listening on http://localhost:3000
```

Terminalvinduet må stå åpent og kjøre så lenge appen skal være tilgjengelig — lukker du det, stopper appen.

### Steg 7 — Åpne appen

Åpne en nettleser og gå til:

```
http://localhost:3000
```

Nå kan du registrere din egen bruker og prøve appen.

## Del 2: Spille sammen på samme WiFi (uten server)

Siden dette er et spill dere spiller sammen, kan alle rundt bordet bruke appen fra sin egen telefon **uten noen server** — så lenge alle er på samme WiFi-nettverk som datamaskinen som kjører `npm start`.

1. Finn den lokale IP-adressen til datamaskinen som kjører appen:
   - **Windows:** skriv `ipconfig` i terminalen, se etter "IPv4-adresse" (f.eks. `192.168.1.23`)
   - **Mac:** skriv `ipconfig getifaddr en0` i terminalen (eller se under Wi-Fi-innstillinger → Detaljer)
2. På telefonene (som må være på samme WiFi), gå til `http://` + den adressen + `:3000`, f.eks.:
   ```
   http://192.168.1.23:3000
   ```
3. Alle registrerer sin egen bruker og spiller derfra.

Dette er den enkleste måten å komme i gang på, og krever ingenting utover det du allerede har gjort i Del 1.

## Del 3: Gjøre appen tilgjengelig for alle, alltid (ekte hosting)

Hvis du vil at folk skal kunne bruke appen hjemmefra, uten at din datamaskin må stå på og alle må være på samme WiFi, må appen kjøre på en **server** som alltid er på og har en offentlig adresse. Denne guiden bruker **Render.com**, som er gratis å komme i gang med og kjører Node.js-apper direkte.

### A — Legg koden i et GitHub-repository

Render henter koden sin fra GitHub (det finnes ikke noe "last opp en zip-fil"-alternativ), men du slipper å installere eller bruke git på kommandolinjen — GitHubs nettside lar deg dra filer rett inn i nettleseren.

1. Pakk ut en **fersk kopi** av zip-filen jeg sendte, til en ny, egen mappe. Bruk *ikke* mappen du allerede kjører appen fra lokalt — den har fått en `node_modules`-mappe (fra `npm install`) og en `data`-mappe som vi ikke skal laste opp.
2. Gå til [github.com](https://github.com) og logg inn.
3. Klikk **+** oppe til høyre → **New repository**. Gi det et navn, f.eks. `boks-og-rems`. Privat eller offentlig spiller ingen rolle for Render. La feltet for README stå tomt/uhuket. Klikk **Create repository**.
4. På den tomme repository-siden ser du en lenke som sier **"uploading an existing file"** — klikk den.
5. Åpne den ferske, utpakkede mappen i filutforskeren, marker *alt innholdet i den* (filene og undermappene som ligger inni, ikke den ytre mappen selv — altså `server.js`, `db.js`, `package.json`, `public`, `routes`, `middleware`, `test`, osv.), og dra dem inn i opplastingsboksen på GitHub-siden.
6. Skriv en kort commit-melding nederst (f.eks. "Første opplasting") og klikk **Commit changes**.

### B — Lag Web Service på Render

1. Logg inn på [render.com](https://render.com) → **Dashboard** → **New** → **Web Service**.
2. Velg **Build and deploy from a Git repository**, koble til GitHub-kontoen din (du blir bedt om å godkjenne tilgang), og velg `boks-og-rems`-repositoryet.
3. Fyll ut skjemaet:
   - **Name**: f.eks. `boks-og-rems` — dette blir del av adressen, typisk `https://boks-og-rems.onrender.com`
   - **Region**: velg et sted i Europa (f.eks. Frankfurt) for lavest ventetid fra Norge
   - **Branch**: `main`
   - **Build Command**: `npm install`
   - **Start Command**: `npm start`
4. Klikk **Advanced** for å utvide flere valg, og legg til en miljøvariabel:
   - Key: `SESSION_SECRET`
   - Value: en lang, tilfeldig tekststreng (skriv 20-30 vilkårlige tegn selv, eller be en passordgenerator om ett) — dette gjør at alle blir logget ut hver gang tjenesten restarter *hvis* du ikke setter denne, siden appen da faller tilbake til en forhåndsdefinert utviklerverdi.

### C — Viktig valg: Free eller Starter (bestemmer om dataene overlever)

Dette er noe jeg fikk bekreftet fra Renders egen dokumentasjon nå, og det er verdt å vite før du velger:

- **Free** (0 kr/mnd): helt gratis, fungerer fint for en rask test i dag. Render kan derimot restarte en gratis tjeneste når som helst, og **gratis-nivået kan ikke ha en permanent disk koblet til seg** — SQLite-databasefilen (alle spill, brukere og score) lever da kun i et midlertidig filsystem som kan bli nullstilt uten varsel, f.eks. ved neste restart eller neste gang du oppdaterer koden.
- **Starter** (7 USD/mnd, ca. 70-75 kr) + en liten disk (0,25 USD per GB/mnd — 1 GB holder mer enn nok, altså rundt 2-3 kr ekstra i måneden): her overlever dataene restarter og oppdateringer, fordi disken er permanent lagringsplass som følger tjenesten.

**Anbefaling:** velg **Free** for selve testen i dag — helt uforpliktende. Når du og gjengen er fornøyde og vil bruke appen skikkelig over tid, bytt til **Starter** og legg til en disk (steg D under) — da unngår du å tape spilldata du bryr deg om.

### D — Hvis du velger Starter: legg til en disk

1. I samme "Advanced"-del av oppsettet (eller senere via tjenestens **Settings → Disks**, hvis du oppgraderer etterpå): klikk **Add Disk**.
2. **Mount Path**: skriv nøyaktig `/opt/render/project/src/data` — dette er mappen appen allerede prøver å lagre databasen sin i, og må stemme eksakt for at disken faktisk skal brukes.
3. **Size**: 1 GB er mer enn nok.
4. Klikk **Add**.

### E — Deploy

1. Klikk **Create Web Service** (eller **Deploy Web Service**) nederst i skjemaet.
2. Render bygger og starter appen — dette tar typisk 1-3 minutter første gang. Du følger fremdriften i en logg på skjermen.
3. Når statusen viser **"Live"**, får du en lenke øverst (f.eks. `https://boks-og-rems.onrender.com`). Det er denne du deler med de andre spillerne — de går bare til den adressen fra sin egen telefon og registrerer seg, akkurat som lokalt.

### F — Fremtidige oppdateringer

Når du får en ny versjon av appen fra meg senere: pakk ut den nye zip-filen, gå til GitHub-repositoryet ditt, **Add file → Upload files**, dra inn de nye/endrede filene (dette overskriver de gamle versjonene av samme filnavn), og commit. Render oppdager endringen automatisk (auto-deploy er på som standard) og ruller ut den nye versjonen i løpet av kort tid — uten at du trenger å gjøre noe i Render selv.
