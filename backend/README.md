# CRM - Zgody — Backend API

Backend REST API dla systemu zarządzania działkami i pozyskiwania zgód właścicieli (**CRM-Zgody**), wspólny dla aplikacji webowej i mobilnej.

## Wymagania
- Node.js 20+ (testowane na Node 26)
- npm

## Szybki start lokalny (SQLite)

1. Skopiuj `.env.example` do `.env` (domyślnie używa SQLite `file:./dev.db`).
2. Zainstaluj zależności i przygotuj bazę:
   ```bash
   npm install
   npx prisma generate
   npx prisma db push
   npm run prisma:seed
   ```
3. Uruchom serwer deweloperski:
   ```bash
   npm run dev
   ```
   API działa pod adresem `http://localhost:4000/api/health`.

## Konto Root Admin IT (seed)
- **E-mail:** `admin@example.com`
- **Hasło startowe:** pobierane z `ADMIN_INIT_PASSWORD` w `.env` (domyślny fallback w `.env.example`: `DemoAdmin!2026`). Po pierwszym logowaniu zmień hasło przez `POST /api/auth/change-password`.
- Konto ma flagę `isProtected: true` (brak możliwości usunięcia ani degradacji roli).

## Przełączenie na PostgreSQL
1. Uruchom bazę np. przez `docker compose up -d postgres`.
2. Zmień `provider = "postgresql"` w `prisma/schema.prisma` oraz ustaw `DATABASE_URL` w `.env` na connection string PostgreSQL.
3. Wykonaj `npx prisma generate && npx prisma db push && npm run prisma:seed`.
