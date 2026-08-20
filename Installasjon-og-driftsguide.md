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

Hvis du vil at folk skal kunne bruke appen hjemmefra, uten at din datamaskin må stå på og alle må være på samme WiFi, må appen kjøre på en **server** som alltid er på og har en offentlig adresse. De vanligste, enkleste og billigste (ofte gratis for et lite prosjekt som dette) alternativene er:

- **Render.com** eller **Railway.app** — begge kjører Node.js-apper direkte, og har gratis nivåer som passer for dette.
- En liten VPS (f.eks. Hetzner, DigitalOcean) hvis du vil ha full kontroll — krever litt mer teknisk oppsett.

### Kort om Render.com-veien (den enkleste)

1. Lag en gratis konto på [github.com](https://github.com) og legg kodefilene mine i et nytt repository der (jeg kan hjelpe deg klargjøre filene til dette når du er klar — å opprette selve GitHub- og Render-kontoen må du gjøre selv).
2. Lag en gratis konto på [render.com](https://render.com) og koble den til GitHub-repositoryet.
3. Render oppdager automatisk at det er en Node.js-app og kjører `npm install` og `npm start` for deg.
4. Legg til en **"disk"** (permanent lagringsplass) koblet til `/data`-mappen — dette er viktig, ellers forsvinner alle spill og brukere hver gang appen restarter.
5. Sett miljøvariabelen `SESSION_SECRET` til en tilfeldig tekststreng (så innlogginger ikke nullstilles ved hver driftsoppdatering).
6. Trykk deploy — Render gir deg en offentlig lenke (f.eks. `https://boks-og-rems.onrender.com`) som du kan dele med venner.

Si gjerne til meg når du er klar for dette — jeg kan forberede alt som skal inn i GitHub-repositoryet og gi deg nøyaktige klikk-for-klikk-instruksjoner for Render, men selve kontoopprettelsen på GitHub/Render må du gjøre selv i din nettleser.
