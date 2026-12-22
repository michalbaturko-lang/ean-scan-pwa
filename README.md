# EAN Scan — mobilní PWA pro inventuru

**Aplikace:** [ean-scan-pwa.vercel.app](https://ean-scan-pwa.vercel.app/)

Aktuální zdrojová verze: **0.4.0**. Samostatný statický web, bez účtu nebo cloudové databáze. EANy, fotky a orientační mapa se ukládají do IndexedDB v konkrétním telefonu/prohlížeči. GitHub obsahuje zdrojový kód, nikoli inventurní záznamy uživatele.

## Jak se používá

1. Otevřít aplikaci poprvé s internetem a počkat na „Připraveno i bez internetu“. Volitelně přidat na plochu.
2. Spustit skenování a povolit kameru. Tlačítkem „Vyzkoušet pípnutí“ ověřit hlasitost.
3. Namířit na EAN-8 nebo EAN-13. Jedno pípnutí znamená načtený kód.
4. Oddálit telefon a zabrat **celý regál**. Po 3 sekundách se automaticky pořídí fotka; lze vybrat 2 nebo 5 sekund nebo použít „Vyfotit regál teď“.
5. Dvojité pípnutí a zelené potvrzení znamenají dokončený zápis scanu i fotografie. Během pořizování fotky se další EANy nečtou. Přerušený odpočet se neuloží.
6. „Export CSV“ stáhne tabulku. „CSV + fotky ZIP“ stáhne tabulku a propojené JPEG fotografie.

Stejný držený EAN se průběžně neopakuje. Další kus se stejným EANem vyžaduje oddálení štítku a opětovné přiblížení. Ruční zadání i externí čtečka rovněž vyžadují spuštěnou kameru pro fotku regálu.

## Zóny garáže (v0.5)

Poloha bez GPS: sklad (47,6 × 44,1 m s výřezem 5,6 × 22,1 m v jihozápadním rohu, podle přibližného výkresu `sklad cca blue print.dxf` z 24. 11. 2026) je podle náčrtu uživatele z 25. 11. 2026 rozdělený na 4 oblasti: **A** (západní část nad úrovní výřezu, od 22,07 m na sever), **B** (jih: pruh u vchodu mezi výřezem a zdí x 16,06 m a střed jižně od příčné zdi), **D** (střed severně od příčné zdi) a **C** (celý východní pruh). Hranice vedou středem vnitřních zdí (x 16,06 m, x 33,23 m, y 20,6 m) a tam, kde zeď končí, pokračují rovně. Každá oblast se dělí na zóny přibližně 5 m (velikost lze změnit: 3–10 m), Mřížka je jedna pro celý sklad (zarovnaná: svislé i vodorovné čáry procházejí všemi oblastmi, vedou i přes zdi x 5,59 / 16,06 / 33,23 m a y 20,6 m); u 5 m je to 77 zón (A1–A15, B1–B20, C1–C27, D1–D15). Hranice mezi A a B vede i v pruhu u vchodu po čáře příčné zdi (20,6 m), takže všechny zóny B jsou stejně vysoké; jen A1 u západní stěny je kvůli výřezu nižší (22,07–25,3 m). **Zóny se v každé oblasti číslují po sloupcích:** jako had zleva doprava: 1 je dole v nejlevějším sloupci, první sloupec nahoru, druhý dolů, třetí nahoru a tak dál (např. B1–B4 nahoru, B5–B8 dolů, …, B17–B20 nahoru). Vchod je v jižní stěně vlevo, v oblasti B mezi B1 a B8. Půdorys má id `nacrt-2026-11-25g`; mapy a sdílené polohy ze starší mřížky (`dxf-2026-11-24c`) se archivují a do nové mapy se nepočítají.

1. „Listy zón k tisku“ (`zony.html?bunka=5`) vytvoří přehled a jeden list A4 s QR kódem na každou zónu. Listy nalepit na stěnu nebo sloup uvnitř zóny.
2. Při práci nejdřív naskenovat list zóny (trojité pípnutí). Další EANy se uloží do této zóny, dokud se nenaskenuje jiná. QR zóny sám scan nevytváří.
3. Bez listu: „Jsem tady“ a klepnout do mapy. Zóna se dopočítá z místa.
4. „Kde je EAN“ ukáže všechna místa, kde se EAN skenoval, s počtem a časem posledního scanu v každé zóně (jeden druh regálu bývá na více místech). Po přestěhování krabice ji naskenujte znovu; starší záznamy zůstávají a jsou poznat podle času.

Zóna platí do dalšího listu i při přepnutí aplikace. Po znovunačtení stránky se musí potvrdit znovu. Po 20 minutách se odznak zóny zbarví a zeptá se, zda je obsluha stále na místě. CSV má nový poslední sloupec `zone` a `location_method` může být `zone`. List pro jinou velikost mřížky aplikace odmítne. Předchozí zkušební mapa se při prvním spuštění archivuje v úložišti (`garageMapArchive:<id>`), nemaže se; staré scany si nechávají své souřadnice.

Odhad z kroků zůstává jako experiment; v garáži s kovovými regály je nepřesný a každý list zóny polohu zpřesní.

## Orientační mapa bez GPS (experiment, původní popis)

V „Mapa garáže“ zapnout senzory pohybu, namířit telefon ve směru, který má být na mapě nahoru, a potvrdit směr. Odhad kombinuje detekované kroky, nastavitelnou délku kroku a směr telefonu. „Opravit polohu“ a klepnutí do mapy nastaví polohu pro další scany; starší záznamy se nemění. Při vypnutém odhadu lze používat pevnou ruční polohu.

Jde o experiment, nikoli přesnou navigaci. Otáčení telefonu při skenování může vytvářet chyby. Po přerušení senzorů či návratu do aplikace je potřeba znovu určit směr nebo ruční polohu. Chybějící poloha zůstává prázdná. Přesnost na skutečném iPhonu nebyla změřena.

## Spuštění pro vývojáře

Použít aktuální podporovanou verzi Node.js kompatibilní s Vite 6.

```sh
npm ci
npm run dev
```

Vývojový server otevřít na adrese, kterou vypíše Vite. Pro test kamery na telefonu je potřeba HTTPS; obyčejná HTTP adresa v místní síti nestačí.

```sh
npm test
npm run build
npm run preview -- --port 4173
```

Výstup `dist/` je kompletní statický web včetně workeru, WASM dekodéru a service workeru. Žádné proměnné prostředí ani přístupové klíče nejsou potřeba.

## Nasazení

Produkce je samostatný projekt Vercel `ean-scan-pwa`. Konfigurace je ve `vercel.json`. `sw.js` a HTML mají `Cache-Control: no-cache`; sestavení generuje verzovanou offline cache. Aktualizace se aktivuje po zavření všech oken webu/PWA a opětovném otevření s internetem.

Produkce byla nasazena přímo ze statického sestavení. Založení tohoto repozitáře samo o sobě nezapíná automatické nasazování. Složka `.vercel` s místním propojením projektu není součástí repozitáře.

## Testy a jejich omezení

`npm test` ověřuje EAN, potlačení duplicit, CSV, výpočty pohybu a ZIP s fotografiemi.

Prohlížečové testy používají Playwright a simulovanou kameru/senzory:

```sh
# V jiném terminálu musí běžet náhled sestavení.
EAN_TEST_URL=http://127.0.0.1:4173 node tests/browser.mjs
EAN_TEST_URL=http://127.0.0.1:4173 node tests/map-browser.mjs
EAN_TEST_URL=http://127.0.0.1:4173 node tests/shelf-browser.mjs
EAN_TEST_URL=http://127.0.0.1:4173 node tests/zones-browser.mjs
```

Testy mají cestu k Chrome na macOS v `executablePath`; na jiném počítači je potřeba ji upravit. Ověřují dekódování EANu, pozdější celkový snímek regálu, plánování zvukových signálů, zápis/export, ruční korekce, obnovení/offline režim a zachování starších dat. Simulované testy neprokazují fyzickou přesnost mapy, ostrost fotek ani slyšitelnost na konkrétním telefonu.

## Ukládání dat

Data zůstávají místní. Pravidelně exportovat ZIP: smazání dat prohlížeče nebo odstranění PWA je může ztratit. Safari a instalovaná PWA mohou mít samostatné úložiště. Stažení exportu záznamy nemaže.

CSV obsahuje identifikátor scanu, EAN, čas načtení, identifikátor úložiště zařízení, zdroj, případnou mapovou polohu a odkaz na fotografii. Fotky jsou v ZIP pod `fotky/<scan_id>.jpg`. Čas a poloha scanu se zachycují při načtení EANu; fotografie má samostatný pozdější čas. Při importu CSV nastavit EAN jako text, aby zůstaly zachované úvodní nuly.

Podrobný původ a historie ověřování: [docs/IMPLEMENTATION-HISTORY.md](docs/IMPLEMENTATION-HISTORY.md). Starší postupy v tomto dokumentu jsou historické; pro aktuální použití platí tento README.

## Najdi regál (pro skladníky)

Najdi regál se otevírá **uvnitř skenovací aplikace** (žluté tlačítko „Najdi regál“ nebo QR „Najdi regál“ naskenovaný čtečkou aplikace) jako panel se stejným úložištěm jako skenování, takže nový scan je vidět hned při dalším otevření. Na iPhonu má aplikace z plochy a Safari každá vlastní úložiště; hlavička ukazuje, kde aplikace běží. Samostatná stránka `regaly.html` (QR přes fotoaparát telefonu) ukazuje všechny druhy regálů z katalogu (kusové položky s EAN). Filtruje se podle výšky, šířky, hloubky, řady, provedení a textu (název, kód, EAN, např. `180x90x40`). Po klepnutí na regál se na mapě skladu vyznačí zóny, kde byl naposledy naskenovaný (každá zóna jen jednou, nejnovější první).

Data jsou dva soubory ve `public/data/`, sestavené na počítači:

```bash
node tools/data.mjs katalog ../data/nase-produkty.csv ../data/produkty-ean-2026-11-24.csv   # public/data/regaly.json, bez cen; všechny EAN z krabic, produkty mimo e-shop s rozměry z kódu SKU
node tools/data.mjs polohy export-ze-skeneru.xlsx        # public/data/polohy.json (Excel, CSV i ZIP), jen nejnovější mapa; ukládá jen EAN, zónu a čas;
                                                         # navrch použije ruční úpravy z tools/polohy-upravy.csv
```

Ruční opravy poloh (např. podle papíru ze skladu) se píšou do `tools/polohy-upravy.csv` (sloupce `kod;pridat;odebrat;datum;poznamka`, kód produktu nebo EAN; `odebrat` vezme zónu všem EAN produktu, tak se zapisuje i přesun). Nástroj je použije při každém sestavení, takže je nový export nepřepíše; neznámý kód nebo zóna sestavení zastaví. Po nasazení je uvidí všichni stejně, hned po otevření Najdi a bez kódu skladu (soubor je veřejně čitelný na adrese aplikace). Telefon, který skenoval, k nim navíc přidá své vlastní scany. Polohy jsou aktuální jen k datu posledního exportu. Když se regál přestěhuje, stará zóna zůstane v seznamu, dokud se nevytvoří nový export (zobrazuje se datum posledního scanu).

### Skenovat EAN v Najdi

Vedle hledání je tlačítko **Skenovat EAN**. Otevře zadní kameru, přečte EAN z krabice (EAN-13 nebo EAN-8 ve žlutém rámečku) a kameru hned vypne. Do hledání doplní EAN, vybere regál a na mapě vyznačí všechny zóny, kde leží (nejnovější první). EAN, který není v katalogu a nikdo ho nenaskenoval v zóně, aplikace ohlásí. Funguje na samostatné stránce `regaly.html` i v panelu Najdi uvnitř skenovací aplikace (iframe má `allow="camera"`). Čte stejná čtečka jako skener (`src/ean-camera.js`, BarcodeDetector nebo zxing worker). Test: `npm run test:najdi-sken`.

## Import regálů ze souboru

V aplikaci je panel „Import regálů ze souboru · Excel, CSV“. Přijme:

- **Excel (.xlsx):** první list, první řádek jsou názvy sloupců.
- **CSV:** oddělovač `;` nebo `,`, kódování UTF-8 i windows-1250.
- **Export z EAN Scan:** CSV nebo ZIP s fotkami. Berou se jen scany se zónou a zachová se jejich id i čas, takže se na serveru nezdvojí.

Sloupce se poznají podle názvu (velikost písmen a diakritika nevadí):

| Údaj | Názvy sloupců |
|---|---|
| EAN (povinné) | EAN, GTIN, Čárový kód |
| Zóna | Zóna, Zóny, Poloha, Umístění, Místo, Pozice (víc zón v buňce oddělte čárkou, např. „C21, C22“) |
| Název | Název, Název produktu, Produkt, Popis |
| Kód | Kód produktu, SKU, Kód |

Jak import probíhá:

- **Náhled:** nejdřív se ukáže, kolik poloh a nových produktů soubor obsahuje a které řádky jsou chybné (neplatný EAN, zóna, která na mapě není). Zapisuje se až po „Importovat“.
- **Polohy:** každá dvojice EAN + zóna se uloží jako scan v zóně (zdroj `import`, bez fotky) a se sdílením se odešle na server jako běžný scan.
- **Nové produkty:** EAN mimo katalog s názvem nebo kódem se uloží jako produkt. Na serveru (`/api/produkty`) je pak vidí všechny telefony v Najdi i se jménem; rozměry se doplní z kódu produktu.
- **Excel a nuly na začátku:** EAN, kterému Excel smazal úvodní nulu, se opraví, pokud pak sedí kontrolní číslice.
- **Limity:** nejvýš 20 MB a 20 000 řádků (požadavek: aspoň 15 000). Telefon ukládá import po dávkách 2000 v jedné transakci, na server se posílá po 500 a server zapisuje i čte po dávkách (Upstash pipeline / HMGET). Test `npm run test:import-large` (15 000 řádků, s `THROTTLE=6` i se zpomaleným procesorem). Seznam v Najdi kreslí prvních 200 výsledků, mapa ukazuje všechny. Starý formát .xls je potřeba uložit jako .xlsx nebo CSV.

## Sdílení poloh mezi telefony (Vercel)

Všechny telefony vidí v Najdi regál totožné polohy ze serveru. Každý telefon ukládá scany nejdřív u sebe a kopie scanů se zónou (ze štítku zóny i z „Jsem tady“ na mapě; odhad z kroků se nesdílí) posílá na server (`POST /api/scany`): hned po scanu, každých 30 s a po návratu signálu. Najdi regál čte `GET /api/polohy` každých 20 s. Neodeslané scany vidí jen telefon, který je naskenoval, s označením „čeká na odeslání“. Na server jde jen EAN, zóna, čas, id scanu a id telefonu, fotky zůstávají v telefonu. Server scany jen připisuje (každý scan se zapíše jednou, opakované odeslání nic nezdvojí).

Kód: `server/sync.js` (logika a ověření), `server/redis-store.js` (úložiště Upstash Redis), `api/scany.js`, `api/polohy.js`, `api/produkty.js` (Vercel Functions), `src/share.js` (telefon).

Nastavení na Vercelu (jednou, dělá správce projektu):
1. Projekt `ean-scan-pwa` → Storage / Marketplace → **Upstash Redis** → připojit k projektu (přidá proměnné `KV_REST_API_URL` a `KV_REST_API_TOKEN`). Před potvrzením zkontrolujte tarif a limity.
2. Settings → Environment Variables → `SKLAD_KOD` = kód skladu (aspoň 6 znaků) pro Production.
3. Nasadit novou verzi (z GitHubu).
4. Na každém telefonu: „Sdílení se skladem · kód skladu“ → zadat kód. Na telefonu, který jen hledá, se kód zadává dole na stránce Najdi regál.

Lokální test bez Vercelu: `npm run build && node tests/share-server.mjs 4180 kod-skladu`, pak `npm run test:share` (tři simulované telefony včetně výpadku signálu).
