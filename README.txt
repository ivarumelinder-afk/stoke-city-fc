STOKE CITY FC – svensk supportersida med automatisk datauppdatering

VAD UPPDATERAS?
- EFL Championship-tabellen (alla lag och statistik)
- Stokes kommande matcher
- Stokes aktuella spelartrupp
- Senaste registrerade övergångar till/från Stoke, när datakällan har uppgifterna

VIKTIGT – AUTOMATIKEN KRÄVER INSTALLATION
Den här ZIP-filen innehåller ett färdigt uppdateringsskript och ett GitHub Actions-schema.
Det börjar INTE uppdatera en vanlig webbserver bara genom att ladda upp ZIP-filen.
Du behöver:
1. Ett GitHub-konto och ett repository där webbplatsfilerna ligger.
2. En API-nyckel från API-Football (API-Sports). Gratisnivån anges av leverantören som 100 anrop per dag och innehåller tabell, lag/trupp och spelarövergångar. Kontrollera själv att Championship 2026-säsongen ingår i täckningen.
3. Lägg nyckeln i repositoryts Settings → Secrets and variables → Actions → New repository secret.
   Namn: API_FOOTBALL_KEY
   Värde: din privata API-nyckel.
   Dela aldrig nyckeln i chatten eller lägg den direkt i HTML/JavaScript.
4. Lägg upp hela mappen i ett GitHub-repository. Behåll sökvägen .github/workflows/update.yml.
5. Under fliken Actions kan du välja arbetsflödet “Uppdatera Stoke-sidan” och köra det med “Run workflow”.
6. Om webbplatsen publiceras via GitHub Pages från samma repository kommer den nya index.html normalt att publiceras efter att arbetsflödet pushat ändringen.
   Om du använder ett vanligt webbhotell/domän (t.ex. ivar.nu) måste webbhotellet också kopplas till GitHub-deploy eller få filen uppladdad på nytt. En GitHub-uppdatering ändrar inte automatiskt filer som redan ligger separat på webbhotellet.

SCHEMA
- Automatiskt körschema: en gång per dag kl. 06:20 UTC.
- Du kan också starta uppdateringen manuellt från GitHub Actions.
- Om API-anropet misslyckas avbryts jobbet i stället för att skriva över sidan med tom data.
- API-Football uppger att tabell- och truppdata uppdateras med olika intervall och att övergångsdata normalt uppdateras flera gånger i veckan. Därför kan en övergång dröja innan den syns; ingen källa garanterar omedelbar rapportering.

KÄLLA OCH BEGRÄNSNINGAR
API-Football / API-Sports:
https://www.api-football.com/documentation-v3
https://www.api-football.com/pricing
Leverantörens dokumentation anger:
- Standings uppdateras ungefär varje timme.
- Trupper uppdateras flera gånger i veckan.
- Övergångar uppdateras flera gånger i veckan och rekommenderas hämtas en gång per dag.
Gratisnivån anges till 100 förfrågningar per dag. Kontrollera aktuellt pris, säsongstäckning och villkor innan användning.
Logotyper, foton och varumärken kan tillhöra klubbar/tredje part. Den här sidan använder initialer i tabellen och ska inte uppfattas som officiell.
Fristående supportersida; inte officiellt kopplad till Stoke City FC.

FILER
- index.html: webbplatsen, inklusive aktuella data som skrivs av skriptet.
- update_data.py: hämtar och skriver data i index.html.
- .github/workflows/update.yml: schemalagd daglig körning på GitHub Actions.
- data.js: ursprunglig statisk datakopia; används inte av uppdateringsjobbet.

TEKNISKT
- Kör lokalt (om du har Python 3.9+): sätt miljövariabeln API_FOOTBALL_KEY och kör python update_data.py.
- Säsongen är satt till 2026 i workflow-filen. Ändra SEASON i workflow om du senare vill byta säsong.

MATCHORDNING
Matchschemat sorteras kronologiskt: närmast kommande match visas först och senare matcher följer i datum-/tidsordning. Hemmalag och bortalag behåller datakällans ordning.


MATCHLAYOUT: Spelschemat visas i två kolumner. Vänster: matcher t.o.m. 6 februari 2027. Höger: matcher efter 6 februari. På smala skärmar staplas kolumnerna. update_data.py använder samma datumgräns när den hämtar nya matcher.
