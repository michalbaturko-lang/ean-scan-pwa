# EAN Scan — mobilní PWA

Samostatná malá aplikace. Žádný účet, server ani cloudová databáze. Každý scan zůstává v IndexedDB tohoto prohlížeče / instalované PWA. CSV se stáhne na vyžádání; export ZIP obsahuje CSV a související JPEG soubory. Fotografie ani video se nikam neposílají. Od verze 0.3 se ke každému novému scanu automaticky ukládá lokální JPEG z běžící kamery; bez fotky se nový scan neuloží.

Veřejná aplikace: https://ean-scan-pwa.vercel.app

## Použití

1. Otevřít nasazenou HTTPS adresu na telefonu, poprvé s internetem. Počkat na „Připraveno i bez internetu“.
2. Volitelně přidat na plochu (iPhone: Safari → Sdílet → Přidat na plochu).
3. Spustit skenování a povolit kameru. Nasměrovat EAN do rámečku.
4. Zelené potvrzení a pípnutí přijdou po dokončení zápisu do úložiště. Kamera běží dál.
5. Jiný EAN se může načíst ihned. Držený stejný EAN se neopakuje; pro další kus se stejným EANem oddálit štítek aspoň na 0,7 s a znovu přiblížit. Jde o detekovanou nepřítomnost: rozostření kódu může mít stejný efekt. Aplikace neumí rozpoznat fyzickou identitu kusu.
6. Export CSV obsahuje každý scan jako samostatný řádek: scan_id, ean, scanned_at_utc, device_id, source. Čas je UTC podle hodin telefonu. Device ID identifikuje úložiště této instalace, nikoli konkrétní osobu. Při importu CSV nastavte sloupec EAN jako text, aby tabulkový program zachoval úvodní nuly.

Záznamy přetrvají obnovení stránky. Nejsou zálohované; smazání dat prohlížeče nebo odstranění PWA je může ztratit. Exportujte je pravidelně. Safari a instalovaná PWA mohou mít oddělené úložiště; pracujte stále ve stejné instalaci. Anonymní režim není vhodný pro trvalou evidenci.

## Lokální spuštění a vydání

- `npm ci`
- `npm run dev` — vývojový náhled
- `npm run build` — adresář `dist/`, kompletní statický web včetně dekodéru a service workeru
- `npm run preview -- --port 4173` — náhled sestavené verze na http://127.0.0.1:4173
- Nasadit obsah `dist/` na statický HTTPS hosting (kořen domény nebo vlastní podsložka se závěrečným lomítkem). Kamera na běžné HTTP adrese v síti nefunguje. `localhost` je výjimka pro místní testování.
- `sw.js` a `index.html` servírovat s `Cache-Control: no-cache`, soubory `/assets/` mohou mít dlouhou cache.
- Nová verze se aktivuje po zavření všech oken PWA; aktualizace nezastavuje rozběhnuté skenování. Aktualizace nemění data v IndexedDB.

## Čtečka a zdrojový projekt

Dne 9. 11. 2026 ověřen GitHub zdroj `uv-agency/marketingov-kopek-event-hub`, `src/components/QrCameraScanner.jsx`, blob SHA `501e49ff18fd2fe61627504caf192a1885d1e946`. Tam je `qr-scanner` 1.4.2 pro QR, zadní kamera, vybraná oblast obrazu, max. 25 pokusů/s a zpětná vazba.

QR dekodér nepokrývá EAN. Tato PWA přebírá způsob obsluhy, pro EAN-8/13 používá BarcodeDetector tam, kde podporuje oba formáty, a ZXing-C++ WASM 3.1.6 v samostatném workeru jako fallback. WASM se připravuje po načtení aplikace, nikoli až při prvním kódu. Smyčka se pokouší dekódovat nejvýše 25×/s; skutečná rychlost závisí na telefonu, ostření, světle a kvalitě štítku. Úspěšné dekódování ani uložení nečeká na síť.

## Ověření

- `npm test` — kontrolní číslice EAN, opakované detekce, CSV.
- `node tests/browser.mjs` — Chrome; na tomto Macu používá `/Applications/Google Chrome.app/Contents/MacOS/Google Chrome`. Vlastní instalace může upravit executablePath.
- Prošel skutečný WASM decode generovaného EAN přes simulovaný kamerový stream, ochrana před opakováním drženého štítku, další scan po oddálení, odmítnutí chybného EAN, ruční zápis, export, zachování dat po obnovení, offline otevření i offline kamerový decode a simulovaná chyba zápisu bez falešného potvrzení. Mobilní rozložení 390 px bylo vizuálně zkontrolováno.
- Neproběhlo měření rychlosti na fyzickém iPhonu/Androidu, test skutečného ostření ani instalace na telefon. Před ostrým použitím provést krátký test reálných štítků na cílovém telefonu. Nasazeno 9. 11. 2026 na https://ean-scan-pwa.vercel.app (Vercel, samostatný projekt ean-scan-pwa). Veřejná adresa vrací HTTP 200 bez přihlášení. Git automatické nasazování je odpojeno; vydání je ze sestaveného statického balíčku.

Externí dokumentace dekodéru: https://github.com/Sec-ant/zxing-wasm


## Verze 0.3 — orientační inventura a automatické fotky (9. 11. 2026)

### Zkušební mapa bez GPS

1. Rozbalit „Mapa garáže“. Rozměry 10 × 16 m a délka kroku 0,65 m jsou upravitelné příklady.
2. „Zapnout odhad pohybu“ vyžádá oprávnění k pohybu a orientaci. Po příchodu dat namířit telefon ve směru, který má být na mapě nahoru, a klepnout „Tento směr = nahoru ↑“. Start je x=0, y=0. Kladné y míří nahoru, kladné x doprava.
3. Při chůzi držet telefon před sebou ve směru chůze. Odhad detekuje impulsy svislého zrychlení jako kroky a násobí je nastavenou délkou kroku; orientaci odvozuje z orientace telefonu. Neintegruje zrychlení na přesnou metriku polohy. Rychlé otáčení telefonu se snaží vyřadit; falešné kroky při manipulaci jsou stále možné.
4. „Opravit polohu“ → klepnout na mapu. Změní se poloha pro další scany, minulá poloha již uložených scanů se nepřepisuje. Je-li odhad zapnutý, další kroky navazují na opravené místo. Při vypnutém odhadu se používá pevná ruční poloha pro další scany.
5. Na mapě lze filtrovat EAN a klepnout na bod pro jeho číslo, souřadnice a čas. Přerušované čáry jsou odhadnutá trasa. Při ruční opravě začíná nový úsek; nevykresluje se fiktivní chůze mezi starým a opraveným místem.
6. Při přepnutí aplikace, zastavení nebo zastarání senzorů se odhad přeruší. Scany bez platné polohy mají prázdné souřadnice. Po opětovném otevření se mapa a scany obnoví, ale stará poloha je označena jako poslední a bez nové kalibrace/ručního označení se dalším scanům nepřiřazuje.
7. První praktický test: obejít garáž a vrátit se na start, zhodnotit odchylku a případně opravit polohu. Přesnost ani použitelnost na fyzickém iPhonu nebyla měřena; odhad není GPS, přesná navigace ani detekce skutečného místa předmětu. Neumí rozlišovat podlaží. Mapa je místní souřadnicová síť, ne automaticky zjištěný půdorys.

### Fotky bez dalšího klepání

Při detekci EANu se okamžitě pořídí snímek aktuálního celého obrazu kamery (delší strana nejvýše 1600 px, JPEG kvalita 0,8). Je to fotka při scanu, nikoli automaticky vyříznutá produktová fotografie. Automatické ostření/ostrost fotky fyzického zboží nebyly otestovány na telefonu. Ke každému scanu včetně opakování stejného EANu se ukládá samostatná fotka; náhled v historii otevře velkou fotku.

Ruční EAN/HID čtečka rovněž vyžaduje spuštěnou kameru. Bez běžící kamery scan neuloží a vyzve k jejímu spuštění. Fotka a metadata se ukládají jedním zápisem do stejného záznamu IndexedDB. Pípnutí přichází až po potvrzení transakce. Chyba fotky nebo nedostatek místa znamená neuložený scan, který je potřeba zopakovat.

Staré scany bez fotek/poloh zůstávají zachované, nevytvářejí se k nim náhradní fotografie ani domyšlené souřadnice. Pro nové vlastnosti nebyla nutná změna verze databáze ani mazání dat.

CSV nyní navíc obsahuje map_id, x_m, y_m, location_method (`manual` nebo `step-estimate`), heading_deg (0 nahoru / 90 doprava), steps, anchor_at_utc a photo_file. Prázdná pole znamenají chybějící informaci. `photo_file` odkazuje do `fotky/<scan_id>.jpg` v exportu „CSV + fotky ZIP“. ZIP používá JPEG bez nové komprese; může být velký. Samostatný export CSV fotografie neobsahuje. Fotky zabírají místo v telefonu; pravidelně exportovat. Samotné stažení exportu data v aplikaci nemaže.

### Dodatečné ověření

- Šest jednotkových testů: EAN/CSV, relativní směr a obrat přes 360°, kroky/filtrace rychlého otáčení a výpadků, struktura ZIP a propojení fotek se scanem.
- Prohlížečové testy: reálné EAN dekódování pomocí WASM ze simulované kamery, automatické JPEG foto, ochrana drženého štítku, offline otevření/skenování/uchování dat a chyba zápisu.
- `node tests/map-browser.mjs`: simulovaná oprávnění, pohyb vpřed a otočení, souřadnice uložené u scanu, ruční oprava bez přepisu historie, chybějící poloha po pozastavení, povinná fotka, náhled fotografie, ZIP s navazujícím CSV, zachování starého záznamu, obnovení mapy/fotek offline, filtr EAN a zamítnutá oprávnění.
- Testovací senzory jsou syntetické. Skutečné iOS oprávnění, hardware, délka kroku, přesnost polohy a ostření musí uživatel ověřit na svém telefonu v garáži.
- Po nasazení zavřít všechna okna webu i PWA a znovu otevřít s internetem, aby se aktivovala aktualizace offline cache. Nová verze má v záhlaví `v0.3`. Data prohlížeče nemazat.


## Verze 0.4 — fotka celého regálu a zřetelné pípnutí (9. 11. 2026)

Nahrazuje okamžité focení při detekci EANu pro nové scany. Fotka se pořizuje až po odpočtu, aby obsluha mohla od EANu oddálit telefon a zabrat celý regál. Výchozí čas 3 s lze přepnout na 2 nebo 5 s; volba se pamatuje v místním úložišti. Aplikace sama nezjistí, jestli je regál skutečně celý v záběru, a neumí zpětně rozšířit dřívější detailní fotku.

Průběh: načtení EANu → jeden zřetelný tón a žlutý záblesk → výzva k celkovému záběru a velký odpočet → automatická fotografie z celého obrazu kamery bez ořezu → společné uložení fotky a scanu → dva vyšší tóny a zelené potvrzení. Volitelné tlačítko „Vyfotit regál teď“ zkrátí čekání, pro běžný postup není potřeba. Dokud není focení/zápis hotový, další kódy se nezpracovávají. Při pozastavení či přepnutí aplikace během odpočtu se rozpracovaný scan neuloží; aplikace to výslovně oznámí.

Čas a poloha scanu se snímají při načtení EANu, před oddálením telefonu. Pole photo_captured_at_utc v CSV obsahuje samostatný čas fotografie; photo_kind je pro nové snímky `shelf-delayed`. Staré scany/fotky zůstávají beze změny, nemají dodatečně vymyšlený typ ani čas fotografie.

Zvuk se odemyká při spuštění kamery nebo tlačítkem „Vyzkoušet pípnutí“. Kde je dostupné navigator.audioSession, nastavuje se playback pro iOS. Hlasitost je určena nastavením telefonu; aplikace neumí ověřit, zda obsluha zvuk skutečně slyší. navigator.vibrate se volá pouze tam, kde je dostupné; v Safari na iPhonu není programové vibraci při scanu zaručená. Bez mikrofonu, hlasové služby nebo externích přenosů.

Dodatečný prohlížečový test `node tests/shelf-browser.mjs` mění obraz simulované kamery mezi čtením EANu a focením: ověřil, že JPEG zachycuje pozdější celkový záběr po 3 s, nikoli dřívější štítek. Ověřeno plánování jednoho tónu při načtení a dvou po potvrzeném zápisu, vzory vibrace na podporovaném rozhraní, odpočet bez dalšího klikání, přerušení bez zápisu a volitelná předčasná spoušť. Skutečná slyšitelnost/vibrace iPhone hardwaru nebyla testována. Prošly také původní EAN/offline testy a mapové testy se zachováním starších dat.
