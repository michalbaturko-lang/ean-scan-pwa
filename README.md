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

## Orientační mapa bez GPS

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
```

Testy mají cestu k Chrome na macOS v `executablePath`; na jiném počítači je potřeba ji upravit. Ověřují dekódování EANu, pozdější celkový snímek regálu, plánování zvukových signálů, zápis/export, ruční korekce, obnovení/offline režim a zachování starších dat. Simulované testy neprokazují fyzickou přesnost mapy, ostrost fotek ani slyšitelnost na konkrétním telefonu.

## Ukládání dat

Data zůstávají místní. Pravidelně exportovat ZIP: smazání dat prohlížeče nebo odstranění PWA je může ztratit. Safari a instalovaná PWA mohou mít samostatné úložiště. Stažení exportu záznamy nemaže.

CSV obsahuje identifikátor scanu, EAN, čas načtení, identifikátor úložiště zařízení, zdroj, případnou mapovou polohu a odkaz na fotografii. Fotky jsou v ZIP pod `fotky/<scan_id>.jpg`. Čas a poloha scanu se zachycují při načtení EANu; fotografie má samostatný pozdější čas. Při importu CSV nastavit EAN jako text, aby zůstaly zachované úvodní nuly.

Podrobný původ a historie ověřování: [docs/IMPLEMENTATION-HISTORY.md](docs/IMPLEMENTATION-HISTORY.md). Starší postupy v tomto dokumentu jsou historické; pro aktuální použití platí tento README.
