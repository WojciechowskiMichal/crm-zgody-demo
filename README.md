# CRM - Zgody (Wersja Demo)

System webowy i mobilny (PWA) do zarządzania działkami ewidencyjnymi, właścicielami, wyjazdami w teren oraz pozyskiwaniem zgód na inwestycje liniowe.

> **Licencja i zastrzeżenie:** Projekt jest udostępniany **wyłącznie do użytku osobistego i niekomercyjnego** (szczegóły w pliku [LICENSE](./LICENSE)). Wykorzystanie komercyjne lub firmowe wymaga pisemnej zgody autora.

---

## Główne funkcje

- **Zarządzanie projektami i działkami:** obsługa numerów działek, TERYT, priorytetów, blokad, wielu właścicieli oraz statusów zgód i wysyłek listownych.
- **Mapa interaktywna (Leaflet + ULDK):** automatyczne pobieranie geometrii działek z usługi GUGiK ULDK oraz nakładanie warstw trasy z plików `GeoJSON` i `KML` (z wykrywaniem kolizji).
- **Wyjazdy w teren i tryb offline (PWA):** planowanie wyjazdów, rejestracja wyników wizyt, kolejka zmian offline z synchronizacją po odzyskaniu zasięgu oraz podgląd pogody.
- **Generowanie oświadczeń i komunikacji:** szablony wiadomości (SMS/e-mail/list) oraz generowanie oświadczeń zgód dla właścicieli.
- **Bezpieczeństwo i kontrola dostępu:** uwierzytelnianie JWT + cookie `HttpOnly` (`SameSite`), obowiązkowe 2FA (TOTP) dla ról administracyjnych, szyfrowane sekrety 2FA (AES-256-GCM), kontrola ról (RBAC), rate-limiting oraz pełny rejestr zdarzeń (**Audit Log**).
- **Eksport i raportowanie:** statystyki zespołu, monitor SLA oraz bezpieczny eksport danych do CSV (z ochroną przed CSV Formula Injection).

---

## Architektura

```mermaid
flowchart LR
  U["Przeglądarka / PWA (React + Vite + Leaflet)"] -->|HTTPS / REST API| API["Backend API (Express + TypeScript + Prisma)"]
  API --> DB["PostgreSQL (lub Supabase)"]
  API --> ST["Magazyn plików (Lokalny dysk / Supabase Storage)"]
  U -->|Geometria działek| ULDK["GUGiK ULDK API"]
```

### Stos technologiczny

| Warstwa | Technologie |
| :--- | :--- |
| **Frontend** | React 18, TypeScript, Vite, Tailwind CSS, Leaflet, Lucide Icons, PWA (`sw.js`) |
| **Backend** | Node.js 20+, Express, TypeScript, Prisma ORM, Zod, Multer, Speakeasy (2FA), Helmet |
| **Baza danych** | PostgreSQL 16 (lokalnie przez Docker lub chmura Supabase) |
| **Pliki i załączniki** | Prywatny magazyn `uploads` lub Supabase Storage (walidacja magic bytes, UUID) |

---

## Role w systemie (RBAC)

| Rola | Zakres uprawnień |
| :--- | :--- |
| **IT** | Pełna konfiguracja aplikacji (nazwa, logo, etykiety ról, opcjonalna domena), zarządzanie użytkownikami, reset 2FA, Audit Log |
| **PMO** | Zarządzanie projektami, działkami, właścicielami, wysyłkami i wyjazdami, eksport CSV, statystyki zespołu |
| **ASYSTENT** | Wsparcie operacyjne projektów, edycja wybranych danych właścicieli i przesyłek (bez usuwania i zmiany pól krytycznych) |
| **TEREN** | Przegląd przypisanych działek, praca w terenie (PWA / offline), rejestracja kontaktów, skanów i wyjazdów |
| **PROJEKTANT** | Podgląd postępów projektu, warstw trasy i statusów zgód (bez edycji danych właścicieli i wyjazdów) |

---

## Struktura repozytorium

```text
crm-zgody-demo/
├── backend/
│   ├── prisma/
│   │   ├── schema.prisma       # Schemat bazy PostgreSQL (User, Project, Plot, Owner, Trip, AuditLog, AppSettings)
│   │   └── seed.ts             # Skrypt inicjalizujący konto Admin IT i domyślne ustawienia
│   ├── src/
│   │   ├── config/env.ts       # Walidacja zmiennych środowiskowych
│   │   ├── lib/                # Bezpieczeństwo, szyfrowanie 2FA, mailer, storage (lokalny / Supabase)
│   │   ├── middleware/         # Auth JWT, RBAC, rate-limiting
│   │   ├── routes/             # Endpointy: auth, users, projects, plots, trips, settings, audit
│   │   ├── app.ts              # Konfiguracja Express, Helmet CSP, CORS
│   │   └── server.ts           # Punkt startowy serwera HTTP
│   ├── .env.example            # Szablon zmiennych środowiskowych backendu
│   ├── Dockerfile              # Produkcyjny obraz Docker (multi-stage Node 20 Alpine)
│   ├── docker-compose.yml      # Zestaw PostgreSQL 16 + Backend
│   └── README.md               # Dokumentacja backendu
├── frontend/
│   ├── public/                 # Manifest PWA i Service Worker (sw.js)
│   ├── src/
│   │   ├── api/client.ts       # Klient HTTP z odświeżaniem sesji przez HttpOnly cookie
│   │   ├── components/         # Widoki: AuthScreen, ITConsole, PlotsMapView, MobileFieldView, TripsCalendarView itp.
│   │   ├── types/crm.ts        # Typy domenowe i domyślne ustawienia
│   │   └── utils/              # Parsery GeoJSON/KML, szablony wiadomości, ULDK
│   └── .env.example            # Szablon zmiennych frontendu (VITE_API_URL)
├── LICENSE                     # Licencja wyłącznie do użytku osobistego i niekomercyjnego
├── README.md                   # Główna dokumentacja projektu
└── start-app.bat               # Skrypt uruchomienia dev na Windows
```

---

## Szybkie uruchomienie

### Opcja 1: Docker Compose (PostgreSQL + Backend) + Frontend lokalnie

1. **Uruchom bazę i backend:**
   ```bash
   cd backend
   docker compose up -d
   ```
   *(Przed uruchomieniem zmień domyślne hasła i sekrety JWT w `backend/docker-compose.yml`.)*

2. **Zainicjalizuj dane startowe (opcjonalnie przy pierwszym starcie):**
   ```bash
   docker compose exec backend npx tsx prisma/seed.ts
   ```

3. **Uruchom frontend:**
   ```bash
   cd ../frontend
   npm install
   npm run dev
   ```
   Aplikacja będzie dostępna pod adresem `http://localhost:5173`.

### Opcja 2: Lokalne uruchomienie bez Dockera (Windows / Linux)

Wymagany Node.js 20+ oraz działająca baza PostgreSQL.

1. Skonfiguruj zmienne środowiskowe:
   - skopiuj `backend/.env.example` do `backend/.env` i uzupełnij `DATABASE_URL`, `DIRECT_URL` oraz sekrety JWT (`min. 32 znaki`),
   - dla osobnego hosta API skopiuj `frontend/.env.example` do `frontend/.env` i ustaw `VITE_API_URL`.
2. Zainstaluj zależności i przygotuj bazę:
   ```bash
   cd backend
   npm install
   npx prisma generate
   npx prisma db push
   npm run prisma:seed
   npm run dev
   ```
3. W drugim terminalu uruchom frontend:
   ```bash
   cd frontend
   npm install
   npm run dev
   ```
   Na Windows możesz użyć także skryptu `start-app.bat` (po wcześniejszej konfiguracji `.env` i bazy).

### Opcja 3: Wdrożenie w chmurze (Supabase + Render/Koyeb + Cloudflare Pages)

- **Baza i pliki:** utwórz projekt PostgreSQL w Supabase oraz prywatny bucket `crm-files` w Supabase Storage; ustaw `DATABASE_URL`, `DIRECT_URL`, `SUPABASE_URL` i `SUPABASE_SERVICE_ROLE_KEY`.
- **Backend:** wdróż folder `backend/` z pliku `backend/Dockerfile` na porcie `4000`, ustaw `NODE_ENV=production`, `COOKIE_SAME_SITE=none` oraz `CORS_ORIGINS` wskazujące na adres frontendu.
- **Frontend:** opublikuj folder `frontend/` (`npm run build`, katalog wyjściowy `dist`) na Cloudflare Pages lub Vercel ze zmienną `VITE_API_URL` wskazującą na URL backendu.

---

## Konto startowe demo i rejestracja

- **E-mail administratora (`IT`):** `admin@example.com`
- **Hasło startowe:** wartość `ADMIN_INIT_PASSWORD` z `.env` (domyślnie `DemoAdmin!2026`).
- **Brak ograniczenia domeny:** w wersji demo pole `allowedDomain` jest domyślnie puste, więc rejestracja przyjmuje dowolne adresy e-mail (opcjonalnie można włączyć filtr domeny w **Konsoli IT**).
- Nowe konta trafiają ze statusem `PENDING` do **Konsoli IT**, gdzie Administrator IT zatwierdza je i przypisuje rolę.

---

## Najważniejsze zmienne środowiskowe (`backend/.env`)

| Zmienna | Opis |
| :--- | :--- |
| `PORT` | Port serwera API (domyślnie `4000`) |
| `NODE_ENV` | `development` lub `production` |
| `DATABASE_URL` | Połączenie PostgreSQL (lub Transaction Pooler Supabase) |
| `DIRECT_URL` | Bezpośrednie połączenie PostgreSQL dla Prisma |
| `JWT_ACCESS_SECRET` | Tajny klucz tokenów dostępu (min. 32 znaki w produkcji) |
| `JWT_REFRESH_SECRET` | Tajny klucz tokenów odświeżania (min. 32 znaki w produkcji) |
| `CORS_ORIGINS` | Dozwolone adresy frontendu rozdzielone przecinkami |
| `COOKIE_SAME_SITE` | `strict` (ta sama domena) lub `none` (frontend i backend na różnych domenach) |
| `ADMIN_INIT_PASSWORD` | Hasło startowe konta administratora tworzonego przez `seed.ts` |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` / `SUPABASE_BUCKET` | Opcjonalna konfiguracja Supabase Storage (w przypadku braku pliki trafiają do `UPLOAD_DIR`) |

---

## Przegląd endpointów API

- `GET /api/health` — status działania serwera
- `POST /api/auth/login`, `/refresh`, `/logout`, `/register`, `/2fa/*`, `/change-password` — uwierzytelnianie, sesje i 2FA
- `GET/PUT /api/settings/public`, `/api/settings`, `POST /api/settings/logo` — konfiguracja aplikacji i branding
- `GET/POST/PATCH/DELETE /api/projects`, `/api/plots`, `/api/trips` — dane projektowe, działki, właściciele, załączniki i wyjazdy
- `GET/PATCH /api/users` — zarządzanie kontami w Konsoli IT
- `GET /api/audit-logs` — rejestr zdarzeń i eksport CSV
