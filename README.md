# WorldPulse News — *The World. In Focus.*

A production-ready international digital newspaper platform built with **Node.js (Express + EJS)**, **PostgreSQL / MySQL**, **Bootstrap 5**, and a dual **Light / Dark Editorial Design System**, ready for **1-click Vercel deployment**.

---

## Features

- **100% API-Driven Live News**: Automatically aggregates photo-rich international reporting across **International**, **Sports** (Football, Basketball, Tennis, Cricket, Formula 1), **Technology** (AI, Smartphones, Software, Cybersecurity, Startups, Innovation), and **General** (Business, Economy, Science, Education, Health) from **BBC News, Sky News, Sky Sports, France 24, The New York Times, Spaceflight News API**, plus **GNews**, **NewsAPI**, and **GDELT** when configured.
- **Live Search + Autocomplete**: Searches local articles across headlines, summaries, categories, subcategories, and authors — and queries live global news APIs automatically for any topic.
- **Mandatory Light & Dark Themes**: Independently crafted light and dark CSS variable palettes, zero-FOUC inline `<head>` theme detection, `localStorage` persistence, OS preference detection, and keyboard-accessible Sun/Moon toggle.
- **AI-Assisted Editorial Desk (`/admin`)**: Role-based access (`Admin`, `Editor`, `Author`), article CRUD, scheduling, category/subcategory management, 7 zero-CLS ad slots + Google AdSense settings, comment moderation, newsletter management, and grounded AI drafting (OpenAI / Gemini / Anthropic).
- **SEO & Google News Readiness**: Clean URLs, canonical tags, Open Graph & Twitter/X cards, JSON-LD (`NewsMediaOrganization`, `WebSite`, `NewsArticle`, `BreadcrumbList`), `/sitemap.xml`, `/news-sitemap.xml`, and `/robots.txt`.

---

## Local Development

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure `.env` (copy `.env.example` to `.env`):
   - Set `DB_HOST`, `DB_PORT` (`3307` for XAMPP MariaDB, `3306` default), `DB_DATABASE=worldpulse_news`, or set `POSTGRES_URL` for PostgreSQL.
3. Run database schema & seed:
   ```bash
   npm run seed
   ```
4. Start the Node.js server:
   ```bash
   npm start
   ```
5. Open `http://127.0.0.1:8080` (Admin Desk: `http://127.0.0.1:8080/admin/login`).

### Default Editorial Accounts (Change Passwords After First Login!)

| Role | Email | Password |
| :--- | :--- | :--- |
| Administrator | `admin@worldpulsenews.com` | `WorldPulse#Admin2026` |
| Editor | `editor@worldpulsenews.com` | `WorldPulse#Editor2026` |
| Author | `clara.chen@worldpulsenews.com` | `WorldPulse#Author2026` |

---

## Deploying to Vercel

This project includes [vercel.json](vercel.json) and the serverless entry point [api/index.js](api/index.js).

1. **Push to GitHub** (or deploy directly with Vercel CLI: `npx vercel --prod`).
2. **Attach a Database (Recommended for persistent Admin edits, comments & subscribers)**:
   - Add **Neon Postgres** or **Supabase** from the Vercel Marketplace (sets `POSTGRES_URL` / `DATABASE_URL` automatically; schema and seed run automatically on first request!), **or** set `MYSQL_URL` to a cloud MySQL database (PlanetScale, Railway, Aiven).
   - *(Even without a database attached yet, the app automatically activates Serverless Live-Wire Mode on Vercel so all public pages and live news feeds work immediately without crashing.)*
3. **Set Environment Variables in Vercel Project Settings**:
   - `APP_KEY` — random 32+ char secret (used to sign stateless `HttpOnly` session cookies across serverless functions)
   - `CRON_SECRET` — secret bearer token for Vercel Cron (`/api/cron/fetch-news`)
   - Optional: `GNEWS_API_KEY`, `NEWSAPI_KEY`, `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`
4. **Vercel Cron**: `vercel.json` schedules `/api/cron/fetch-news` hourly to refresh live API coverage automatically.
