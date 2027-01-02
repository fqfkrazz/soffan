# Soffan

Jellyfin (titta) och Seerr (önska) i samma app, för Samsung-TV, Google TV, telefoner och plattor med Android, Windows, Mac och Linux.

[In English](README.md), med mer om bryggan på en server och om att bygga och testa · [Hjälp till att översätta](TRANSLATING.md)

**Status:** ett hobbyprojekt, gjort för och provat på en Samsung S95B (2022, Tizen 6.5). Andra modeller är inte
provade, så berätta gärna hur det går. Allt utom appen för Samsung-TV är nytt. Programmet för Mac är bara provat av maskiner, för
ingen här har en Mac. Soffan har ingen koppling till Jellyfin, Seerr, TMDB, Samsung, Google eller Apple.

![Startsidan, med det du har börjat se och önskemålen som har kommit](docs/home.png)

*Filmerna på bilden, och deras affischer, är påhittade.*

## Det här kan den

- Letar upp Jellyfin och Seerr på hemnätet, och loggar in i båda med ditt Jellyfin-konto
- Startsida med Fortsätt titta, Nästa avsnitt, Önskat och klart att se, Min lista, Senast tillagt och trender
- Biblioteket med sortering och filter, och **Överraska mig** när du inte kan bestämma dig
- **Upptäck**: sök och bläddra bland trender, kommande titlar, topplistor och genrer, och önska filmer eller säsonger
- Betyg, medverkande och liknande titlar, både för det du har och det du inte har. För det du inte har även var det går att
  streama eller köpa i ditt land. Landet väljer du i Seerr, annars följer det TV:ns språk
- Hur lång tid som är kvar på allt du har börjat se, och när en film slutar om du startar den nu
- Hoppar över intro och återblick, fortsätter med nästa avsnitt, och frågar om du är kvar efter tre avsnitt i rad
- Säsongens andra avsnitt under tidslinjen, ljudspår, undertexter och teknisk information
- Trailers från YouTube
- Det du har börjat se vid appens ikon på TV:ns hemskärm, med avsnitt och tid kvar, på TV-apparater som tillåter det
- Egen bakgrund: bilder från biblioteket, färger som tonas, en egen bild, eller ingen
- Egen ordning på startsidans rader och på menyns knappar
- Flera språk. Appen följer TV:n, eller så väljer du själv under Inställningar
- Och något som gömmer sig i soffan

Inget behöver installeras på din server.

## Du behöver

- Jellyfin **10.9 eller nyare**
- **Seerr** eller Jellyseerr kopplad till Jellyfin, för önskemål, Upptäck och trailers. Resten fungerar utan
- Något av detta:
  - En Samsung-TV från 2018 eller senare, en dator med [Apps2Samsung](https://github.com/Apps2Samsung/Apps2Samsung) på samma
    nätverk, och ett Samsung-konto för certifikatet som TV:n kräver
  - En TV eller box med Google TV eller Android TV 8 eller senare
  - En telefon eller platta med Android 8 eller senare
  - En dator med Windows 10 eller 11, eller Linux, med 64-bitars processor från Intel eller AMD
  - En Mac med macOS 13 eller senare

## Installera på en Samsung-TV

1. På TV:n: öppna **Apps**, skriv `12345` med fjärrkontrollen, slå på **Developer mode** och skriv datorns IP-adress.
   Starta om TV:n.
2. I Apps2Samsung: välj din TV, leta upp **Soffan** i katalogen och installera. Du kan också hämta `Soffan.wgt` från den
   senaste versionen och installera den filen.
3. Spara en kopia av certifikatet som Apps2Samsung gör. Nya versioner måste signeras med samma, annars får du
   avinstallera appen först.

## Installera på Google TV, telefon eller platta

Det är samma fil överallt: `Soffan-…-Android.apk` från den senaste versionen. Den är provad på Android 11 till 16. Den är gjord för
Android 8 till 10 också, men där har ingen provat den än, så berätta gärna om något är fel.

**På en telefon eller platta** öppnar du filen och låter appen du öppnade den med installera andra. Stäng av det igen efteråt.
Någon gång under 2027 börjar Android fråga om mer innan det installerar appar som inte kommer från Google Play.

**På Google TV:**

1. Hämta filen.
2. För över filen till TV:n, till exempel med ett USB-minne eller en app som skickar filer, och öppna den där. TV:n frågar om
   den appen får installera andra. Stäng av det igen efteråt.
3. Sedan finns Soffan bland dina appar.

## Installera på en dator

- **Windows:** hämta `Soffan-…-Windows.exe` från den senaste versionen och öppna den. Programmet installeras bara för dig och
  kräver ingen administratör. Filen är inte signerad, så Windows varnar för en okänd utgivare: välj **Mer information** och
  **Kör ändå**. Gör det bara med en fil härifrån.
- **Ubuntu och Debian:** hämta `Soffan-…-Linux.deb` och installera med `sudo apt install ./Soffan-…-Linux.deb`.
- **Annan Linux:** hämta `Soffan-…-Linux.AppImage`, tillåt att filen körs som program och öppna den. Den startar inte där
  systemet nekar den en skyddad miljö (sandbox), som i Ubuntu.

- **Mac:** hämta `Soffan-…-Mac.dmg`, öppna den och dra Soffan till **Program**. Den fungerar både på Mac med Apples egna
  processorer och med Intel. Apple har inte granskat programmet, för det kostar pengar varje år, så macOS nekar det första
  gången. Öppna då **Systeminställningar**, **Integritet och säkerhet**, och välj **Öppna ändå** längst ned. Gör det bara med en
  fil härifrån. Låt den hitta enheter på nätverket, annars når den inte dina servrar.

Musen fungerar som du väntar dig: klicka för att välja, högerknappen går tillbaka och dubbelklick ger helskärm. Pilarna, Enter
och Esc fungerar som på en fjärrkontroll, och mellanslag pausar.

## Första starten

1. Vänta 10–15 sekunder medan appen letar efter Jellyfin, och **kontrollera att adressen är din**. Välj sedan **Logga in
   med Quick Connect** och godkänn koden i Jellyfin på mobilen eller datorn. Du skriver inget lösenord på TV:n.
2. Sedan kommer Seerr. **Kontrollera den adressen också**, och välj **Koppla Seerr**.

Finns servrarna på ett annat nät eller bakom ett domännamn skriver du adresserna själv, till exempel
`192.168.1.10:8096` för Jellyfin och `192.168.1.10:5055` för Seerr. Utanför hemnätet krävs `https`.

## Uppspelning

- **OK** pausar och spelar. **◀ ▶** spolar 10 sekunder bakåt eller 30 framåt.
- **▼** visar knapparna under tidslinjen, och en gång till säsongens avsnitt.
- **Tillbaka** stänger det som ligger ovanpå bilden, och sedan filmen.
- När en knapp som **Hoppa över introt** visas trycker **OK** på den, och **Tillbaka** tar bort den.

På en telefon eller platta visar ett tryck på bilden knapparna, och ett till tar bort dem. Två snabba tryck till höger går 30
sekunder framåt, och till vänster 10 bakåt. Dra i tidslinjen för att gå vart du vill, och svep uppåt för de andra avsnitten.

Knapparna för att hoppa över behöver veta var delarna är. Det kommer från kapitel i filen som heter till exempel Intro,
Recap eller Credits, eller från tillägget [Intro Skipper](https://github.com/intro-skipper/intro-skipper) i Jellyfin.
Det är gjort av tredje part, inte av Jellyfin.

## Säkerhet och integritet

- Lösenord sparas aldrig. TV:n sparar en inloggningstoken för Jellyfin och en session för Seerr.
- Servern på adressen du anger för Seerr får tillgång till ditt Jellyfin-konto när du kopplar den. Appen visar därför
  adressen först, kopplar aldrig på egen hand och väljer aldrig själv mellan flera servrar.
- Använd ett vanligt Jellyfin-konto på TV:n, inte en administratör.
- Ingen administratörsnyckel för Seerr används.
- Okrypterad `http` tillåts bara i hemnätet (och Tailscale). Där går trafiken okrypterat.
- Soffan samlar inte in något. Statistiken under **Om Soffan** stannar på TV:n. Omslagen i Upptäck kommer från TMDB och
  trailers från YouTube, så de ser att någon på din adress tittar.
- När du skickar en bild från mobilen öppnar TV:n en sida på hemnätet för den. Sidan tar emot en enda bild, bara med koden
  som TV:n visar, och stängs när bilden är framme, när du lämnar sidan på TV:n, och efter tio minuter. Bilden går okrypterat
  över hemnätet, stannar på TV:n och tas bort när du loggar ut.
- Det du har börjat se syns på TV:ns hemskärm för alla som använder TV:n.
- Logga ut under Inställningar och ta bort appen innan du lämnar bort TV:n.
- **Developer mode** låter datorn med adressen du skrev installera appar på TV:n. Skriv ingen adress som någon annan kan få.

Har du hittat ett säkerhetsproblem? Se [SECURITY.md](SECURITY.md).

## Om bryggan

TV:n behåller inte Seerrs sessionskaka. En liten brygga flyttar den till ett HTTP-huvud som appen kan spara. Den finns i
appen och startar själv när du anger Seerrs egen adress. Fungerar den inte på din TV kan samma brygga köras på en server,
se [README.md](README.md#the-bridge-to-seerr).

## Licens

Soffan är fri programvara under [GNU General Public License, version 3](LICENSE). Du får använda, ändra och dela den.
Delar du en ändrad version måste du också dela källkoden under samma licens. Ingen garanti lämnas.
Musiken i **Om Soffan** är gjord för appen och har samma licens.

## Uppgifter och bilder

Filmuppgifter och bilder i Upptäck kommer från [TMDB](https://www.themoviedb.org), och var titlar går att streama eller
köpa från [JustWatch](https://www.justwatch.com). This product uses the TMDB API but is
not endorsed or certified by TMDB.
