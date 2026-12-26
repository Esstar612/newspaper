# 📰 The Newspaper

> A full-stack news site that answers questions about the day's stories, with cited sources, alongside weather forecasts and market data. Built with Next.js 16, TypeScript, MongoDB, Pinecone and Claude, tested in CI with Vitest and Playwright, and monitored with Datadog and UptimeRobot.

![Next.js](https://img.shields.io/badge/Next.js-16.1.6-black?style=flat-square&logo=next.js)
![TypeScript](https://img.shields.io/badge/TypeScript-5.0-blue?style=flat-square&logo=typescript)
![MongoDB](https://img.shields.io/badge/MongoDB-Atlas-green?style=flat-square&logo=mongodb)
![Vercel](https://img.shields.io/badge/Deployed-Vercel-black?style=flat-square&logo=vercel)
![License](https://img.shields.io/badge/License-MIT-yellow?style=flat-square)

[Live Demo](https://newspaper-kohl.vercel.app) | [Report Bug](https://github.com/Esstar612/newspaper/issues) | [Request Feature](https://github.com/Esstar612/newspaper/issues)

---

## ✨ Features

### 💬 Ask the news
- **One box for search and questions.** Typing shows up to five matching headlines; Enter asks the question.
- **Answers cite their sources.** Claude answers only from the retrieved articles' headlines and summaries, using search-result citations. Every citation is checked in code against the articles actually sent, and each number links to its article.
- **Related stories by meaning.** The articles nearest the question (Pinecone, `llama-text-embed-v2`) replace the grid under the answer, cut at a match score measured on a labelled set (see [Measured, not guessed](#-measured-not-guessed)).
- **Follow-up questions.** A thread keeps the last two turns as context, and retrieval joins the previous question to the new one, so "Was anyone arrested?" still finds its story.
- **Bounded cost.** Ten questions per IP an hour and 200 a day site-wide, counted in MongoDB before any paid call. When Ask is unavailable or over the limit, the box falls back to keyword search.

### 📰 Multi-Source News Aggregation
- Headlines from **The New York Times** and the **BBC**, via their public RSS feeds: no API keys, no rate limits
- **11 per-section feeds** pulled daily; one fetch on 2026-12-26 gave 428 articles, 386 unique after deduplication
- Automatic daily ingestion via cron
- Keyword search and cursor-based pagination
- **Seven sections**, where the feed requested *is* the category:
  - Top Stories · World · Business · Technology · Science · Health · Sports

### 🎨 Editorial Interface
- Serif headlines (Newsreader) over a sans UI (Geist), with a real type scale
- Three article weights (lead, feature, and an "In brief" column set), so a page of stories reads as a front page rather than a grid
- **Light and dark themes**, following your OS by default and remembering your choice
- Every colour routed through CSS custom properties; all text clears **WCAG AA** contrast in both themes
- WCAG 2.1 A and AA checked by axe-core in the Playwright suite on every CI run: each page in light and dark, with the Ask and city lists open and closed, an answer shown, the Markets page signed in and out, and the error and warning banners. Text on the weather card's gradients, which axe cannot measure, is checked against every gradient stop by a unit test
- Keyboard-navigable tabs, visible focus rings, and `prefers-reduced-motion` support

### 🌤️ Weather Dashboard
- Real-time weather data from OpenWeatherMap
- 5-day forecast with hourly breakdowns
- Interactive visualizations using **Recharts**:
  - Temperature bar charts
  - Humidity line graphs
  - Weather condition pie charts
- Location autocomplete with geocoding
- Geolocation support for automatic location detection

### 📈 Markets
- A ten-symbol watchlist and an interactive price chart, both loading on arrival
- **Price history is served from MongoDB**, written once a day by a cron; the chart never calls a third-party API and so cannot be blocked by one
- Quotes cached client- and server-side: repeat visits render instantly and issue **no network request at all**
- Currency conversion into 30+ currencies via Frankfurter
- Prices are delayed, and the UI says so rather than claiming otherwise
- Optional reader accounts: sign in with GitHub and your watchlist follows you across devices (see Reader accounts below)

### 🤖 Automated Data Management
- **Four cron jobs**: news ingestion, article vectors for search, price-history refresh, and database cleanup
- URL-normalised deduplication that *merges* categories, so an article appearing in two feeds keeps both
- Cleanup that refuses to run when ingest has stopped, so a broken feed can never empty the site
- Compound MongoDB indexes on the fields actually queried

---

## 🚀 Demo

![Ask](docs/screenshots/ask.jpg)
*Ask: a cited answer, the article it came from, and the related stories under it*

![Front page](docs/screenshots/landing.png)
*Front page: masthead, markets ticker, lead story and headline grid*

![News](docs/screenshots/news.png)
*Seven sections, with a lead story above a feature grid*

![Markets](docs/screenshots/stocks.png)
*Watchlist and price chart, both loading on arrival*

![Weather](docs/screenshots/weather.png)
*Current conditions and a five-day forecast with Recharts visualisations*

---

## 🛠️ Tech Stack

### Frontend
- **Next.js 16** (App Router, React Server Components)
- **TypeScript** - Type-safe development
- **Tailwind CSS** - Utility-first styling
- **Recharts** - Data visualization library

### Backend
- **Next.js API Routes** - Serverless functions
- **MongoDB Atlas** - Cloud database
- **Mongoose** - ODM for MongoDB

### AI & Search
- **Claude Sonnet 5.5** (Anthropic API) - Cited answers from search results
- **Pinecone** - Vector index with integrated embeddings (`llama-text-embed-v2`)

### APIs & Services
- **NYT & BBC RSS** - News headlines (keyless, no rate limit)
- **OpenWeatherMap** - Weather, forecast, and both forward and reverse geocoding
- **Market Data** - Stock quotes and daily candles
- **Frankfurter** - Currency conversion
- **NewsAPI** - Optional, development only (its free tier rejects deployed origins)

### Testing & Operations
- **Vitest + React Testing Library + MSW** - Unit, component and route tests with no network access
- **Playwright** - End-to-end flows on Chromium, Firefox and WebKit, at desktop and phone sizes
- **GitHub Actions** - Type check, lint, unit tests and the Playwright matrix on every pull request
- **Claude Code hooks and Claude review** - Lint, type check and related tests run as code is written; every pull request gets an AI review against the project rules
- **Datadog** - Cron and Ask metrics, with monitors kept as code
- **UptimeRobot** - Alerts when `/api/health/crons` reports a late or failed cron job, a news feed that returned nothing, or more than 200 paid questions in a day
- **Amazon S3** - Archive of every article cleanup deletes (AWS SDK v3, optional)
- **Vercel** - Deployment, hosting and cron jobs

---

## 📋 Prerequisites

Before you begin, ensure you have:

- **Node.js** 24 (what CI runs)
- **npm** or **yarn**
- **MongoDB Atlas** account (free tier works!)
- API keys for:
  - [OpenWeatherMap](https://openweathermap.org/api): weather and geocoding
  - [Market Data](https://www.marketdata.app/): stock quotes and history

Optional:
  - [Anthropic](https://console.anthropic.com/) and [Pinecone](https://www.pinecone.io/) for Ask; without them the box is a headline search and Ask says it is not set up
  - [Datadog](https://www.datadoghq.com/) for metrics; without a key nothing is sent
  - A [GitHub OAuth app](https://github.com/settings/developers) for reader accounts; without it there is no sign-in and the watchlist is the fixed ten symbols

News needs **no key at all**: it reads public RSS feeds. `NEWS_API_KEY` and `NYT_API_KEY` are optional and used only by the development-only manual ingest.

---

## ⚡ Quick Start

### 1. Clone the repository

```bash
git clone https://github.com/Esstar612/newspaper.git
cd newspaper
```

### 2. Install dependencies

```bash
npm install
```

### 3. Set up environment variables

Copy the example file and fill in your keys:

```bash
cp .env.example .env.local
```

### 4. Run the development server

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### 5. Build for production

```bash
npm run build
npm start
```

---

## 🗄️ Database Schema

### Article Model

```typescript
{
  title: String,           // Article headline
  description: String,     // Article summary
  url: String,            // Article URL (unique)
  imageUrl: String,       // Featured image
  source: String,         // News source (NYT, NewsAPI, etc.)
  publishedAt: Date,      // Publication date
  providerId: String,     // Source-specific ID
  createdAt: Date,        // Auto-generated
  updatedAt: Date         // Auto-generated
}
```

Plus `tags: [String]`: the category or categories the article was ingested under. A story appearing in two feeds keeps both.

### CandleSeries Model

```typescript
{
  symbol: String,          // one document per symbol
  points: [{ t, close }],  // ~250 daily closes, epoch ms
  fetchedAt: Date          // surfaced in the UI as "as of"
}
```

One stored year serves every chart range, so 1M/3M/6M/1Y are slices of the same document rather than four separate lookups.

### ReaderWatchlist Model

```typescript
{
  userId: String,          // "github:<account id>", unique
  symbols: [String],       // tracked symbols, in the reader's order
}
```

Only used when reader accounts are on.

### Indexes
- `url`: unique, for deduplication
- `publishedAt`: sorted feed queries
- `source + publishedAt`: filtered sorted queries
- `tags + publishedAt`: category tabs, which would otherwise be a collection scan
- `symbol`: unique, on CandleSeries
- `userId`: unique, on ReaderWatchlist

---

## 🔄 Cron Jobs

Four scheduled jobs keep the data current. Vercel's Hobby plan allows one run per
day each, with up to ±59 minutes of scheduling jitter.

### News ingestion (`0 0 * * *`)
Fetches **11 per-section RSS feeds** in parallel (NYT world/business/technology/science/health,
BBC the same five, plus BBC Sport). The feed requested *is* the category, so no
guessing is involved. One fetch on 2026-12-26 pulled 428 articles, 386 unique after
URL-normalised deduplication that merges categories rather than overwriting them.

Per-feed counts are returned in the response, so a feed that dies is visible
rather than silently producing an empty section.

### Article vectors (`0 1 * * *`)
Embeds new or changed articles into a Pinecone index (`llama-text-embed-v2`), at most
576 a run, so search can find them. Does nothing until `PINECONE_API_KEY` and
`PINECONE_INDEX_HOST` are set. Cleanup deletes an article's vector with the article.

### Price history (`0 2 * * *`)
Fetches a year of daily closes for all ten symbols and upserts them into MongoDB.
Deliberately **sequential**: a single cron invocation runs in one serverless
function with one outbound IP, which is what the data provider's licence requires
(see [Architecture notes](#-architecture-notes)).

### Database cleanup (`0 3 * * *`)
Keeps a year of news, so Ask can answer about older stories, and deletes articles
past that (with their vectors), never more than 100,000 kept in total. At the
measured 121 to 208 new articles a day, a year is under a fifth of MongoDB Atlas's
0.5 GB free tier, and the ceiling caps it at about a quarter.

It never empties the site: it holds if nothing has been ingested for 48 hours, and
never drops below a 120-article floor. Cron delivery is best-effort with no
retries, so a naive age cutoff would empty the database one retention window after
ingest broke.

**Archive to S3.** When `ARCHIVE_S3_BUCKET` is set, each article's full record is
written to S3 as JSON (`<prefix>/YYYY/MM/DD/<id>.json`, by the date it was ingested)
before it is deleted, and an article is deleted only once its upload succeeded. A
failed upload keeps the article in MongoDB for the next night, answers
`status: "partial"` and reports the run as failed to Datadog. Every run also sends
`newspaper.cleanup.archive.run` tagged `ok`, `partial`, `failed` or `off`, and the
"article archive failed or is off" monitor fires on anything but `ok`; a run that
times out sends nothing, which "cleanup-old-news did not run" catches. With archiving on, a run archives and deletes at most
1,000 articles, in batches of 500. Without a bucket, cleanup deletes as before and
logs `Article archiving is off`. A bucket without `ARCHIVE_S3_REGION` fails the run
without deleting anything.

| Variable | Purpose |
|---|---|
| `ARCHIVE_S3_BUCKET` | Bucket to archive into; unset turns archiving off |
| `ARCHIVE_S3_REGION` | The bucket's region (required with a bucket) |
| `ARCHIVE_S3_PREFIX` | Key prefix, default `articles` |
| `ARCHIVE_AWS_ROLE_ARN` | IAM role assumed through Vercel OIDC (preferred, no stored keys) |
| `ARCHIVE_AWS_ACCESS_KEY_ID`, `ARCHIVE_AWS_SECRET_ACCESS_KEY` | A dedicated IAM user's keys, if not using a role |

With neither a role nor keys, the standard AWS credential chain is used, which suits
local runs; on Vercel that is refused, and the run fails without deleting. Vercel reserves `AWS_REGION` and the `AWS_*` key names, which is why these
have their own names. The credentials need only `s3:PutObject` on the prefix; listing
and restoring also need `s3:ListBucket` and `s3:GetObject`.

```bash
node --env-file=.env.local scripts/archive.mts list 2025/12/01   # keys archived for a day
node --env-file=.env.local scripts/archive.mts get <id>          # print an archived article
node --env-file=.env.local scripts/archive.mts restore <id>      # put it back in MongoDB
```

A restored article keeps its `_id` and dates, is re-embedded by the next vectors run,
and, being past retention, is archived and deleted again by the next cleanup.

## 📊 API Usage & Costs

| Service | Daily usage | Free limit | Notes |
|---|---|---|---|
| NYT / BBC RSS | 11 requests | none | Keyless, unmetered |
| Market Data quotes | ~288 max | 100 credits | Bulk quotes are **billed at zero** |
| Market Data candles | 10 | 100 credits | One per symbol, once daily |
| OpenWeatherMap | On demand | 1,000 | Weather, forecast, geocoding |
| Frankfurter | On demand | none | Keyless |
| Pinecone | 1 search per question, plus new articles nightly | Starter plan quotas | Integrated embeddings |
| Anthropic (Claude) | Up to 200 questions | Paid per token | The only paid service |
| Amazon S3 (optional) | One PUT per article cleanup deletes | Paid per request and per GB stored | Off until `ARCHIVE_S3_BUCKET` is set |

Quote requests are capped by a five-minute server-side cache, so traffic volume
does not change the upstream request count.

Everything except Claude, and S3 when archiving is on, runs on free tiers. One measured call (Sonnet 5, eight short test articles) cost about $0.005, and the 200-a-day cap bounds the total.

## 🎨 Features Breakdown

### News Page
- **Search and Ask**: one box; typing lists matching headlines, Enter asks (or filters by keyword when the query is too short to ask or Ask fails), scoped to the active section
- **Sections**: seven tabs, with the active one held in the URL so a refresh or a shared link lands in the same place
- **Pagination**: compound cursor over `publishedAt` + `_id`, so ties at a page boundary neither skip nor repeat articles
- **Hierarchy**: a lead story, a feature grid, then an "In brief" column set

### Weather Page
- **Current Weather**: Temperature, conditions, humidity
- **5-Day Forecast**: Detailed hourly predictions
- **Location Search**: Autocomplete city search
- **Geolocation**: Automatic location detection
- **Visualizations**:
  - Temperature trends (bar chart)
  - Humidity patterns (line chart)
  - Weather distribution (pie chart)

### Markets Page
- **Watchlist**: ten symbols in one bulk request, cached so revisits fetch nothing
- **Price chart**: 1M/3M/6M/1Y, served from MongoDB rather than a live API
- **Currency conversion**: 30+ currencies, applied to both the quote and the chart
- **Your watchlist** (with reader accounts on): remove or add any of the ten tracked symbols. Signed out, the choice is saved on this device. Signed in with GitHub, it is saved to your account; the first time a device signs in, the list it saved is merged into the account. An empty list stays empty; a device that never saved a list shows all ten. The front-page ticker always shows all ten.
- **Honest states**: when quotes are unavailable the page says so and offers a retry; the chart keeps working regardless, because its data is local

---

## 🚀 Deployment

### Deploy to Vercel

1. **Fork this repository**

2. **Import to Vercel**
  - Go to [vercel.com/new](https://vercel.com/new)
  - Import your forked repository
  - Vercel will auto-detect Next.js

3. **Add Environment Variables**
  - Go to Project Settings → Environment Variables
  - Add all keys from `.env.local`

4. **Deploy**
  - Click "Deploy"
  - Your app will be live in ~2 minutes!

5. **Verify Cron Jobs**
  - Go to Project Settings → Crons
  - You should see 4 cron jobs listed

6. **Populate price history**
  - The chart reads from MongoDB, which starts empty
  - Either wait for the 02:00 UTC cron, or trigger it once:
    ```bash
    curl -X POST -H "Authorization: Bearer $ADMIN_INGEST_TOKEN" \
      https://your-app.vercel.app/api/admin/backfill-candles
    ```

### Reader accounts (Optional)

Accounts turn on only when `AUTH_SECRET`, `AUTH_GITHUB_ID` and `AUTH_GITHUB_SECRET` are all set. With any of them missing, `/stocks` has no sign-in or edit controls and `/api/auth/*` and `/api/account/watchlist` answer 404.

1. Create a GitHub OAuth app at github.com/settings/developers. Homepage URL: your site. Callback URL: `https://your-app.vercel.app/api/auth/callback/github`. For local development, a second app with `http://localhost:3000/api/auth/callback/github`.
2. Set `AUTH_GITHUB_ID` and `AUTH_GITHUB_SECRET` from that app, and `AUTH_SECRET` from `npx auth secret` or `openssl rand -base64 32`.
3. Hosting outside Vercel, also set `AUTH_TRUST_HOST=true` (or `AUTH_URL`).

Sessions are signed JWT cookies (Auth.js, no auth tables). Each reader's list is one document in the `readerwatchlists` collection, keyed by GitHub account id. Signing in during development writes to whatever database `MONGODB_URI` points at.

### Custom Domain (Optional)

1. Go to Project Settings → Domains
2. Add your custom domain
3. Configure DNS records as instructed

---

## 🧪 Testing

- **480 unit tests** across 40 files (Vitest): helpers, hooks, components, pages and every API route. MSW stands in for every external API, so the suite never touches the network.
- **47 Playwright tests**, 22 of them axe accessibility checks, against a production build and a seeded MongoDB container. CI runs them on desktop Chromium, desktop Firefox and iPhone 15 (WebKit at phone size), which covers all three browser engines and the phone layout; desktop WebKit and Pixel 7 projects remain for local runs. Any request that leaves the origin, or an `/api/ask` call a test has not stubbed, fails the test.
- **GitHub Actions** runs the type check, lint, unit tests and the Playwright matrix on every pull request, and again on `main`.

```bash
npm test               # vitest
npx tsc --noEmit       # type check
npm run lint           # eslint
npx playwright test    # end to end (needs a local MongoDB; see playwright.config.ts)
```

## 🔁 Review workflow

Review is automatic at three points:

1. **While Claude Code writes code**, the project hooks in `.claude/settings.json` lint each edited file and flag new em dashes, block edits to `.env` files and keys, and type check and run the tests related to the changed files before a turn ends.
2. **Before a commit**, `scripts/review.sh` gets a second opinion from a non-Claude model against CLAUDE.md and the approved plan.
3. **On every pull request**, `.github/workflows/claude-review.yml` runs [`anthropics/claude-code-action`](https://github.com/anthropics/claude-code-action) with the same checklist: correctness, CLAUDE.md rules, test quality, TypeScript, missing tests and drift from the plan in `docs/plans/`. Findings arrive as inline comments plus one summary comment, and each new push is reviewed again. Draft PRs are skipped until they are marked ready.

The PR review needs an `ANTHROPIC_API_KEY` repository secret and the [Claude GitHub app](https://github.com/apps/claude) installed on the repository.

## 📏 Measured, not guessed

Ask was built against a labelled evaluation: a 1,027-article snapshot of production and 40 questions (32 answerable, with the articles that answer them; 8 the snapshot cannot answer). `scripts/eval-rag.mts` measures retrieval apart from answers, and a blind judge (Claude Opus 5.5) grades the answers.

**Retrieval** (top 8 from Pinecone): recall@5 **0.969**, MRR@8 **0.969**.

**Choosing the answer model:**

| Measure | Sonnet 5 | Sonnet 5.5 |
|---|---|---|
| Citation precision | 0.859 | **0.943** |
| Refusal accuracy (8 unanswerable) | 0.75 | **0.875** |
| Rubric (of 5) | 4.47 | **4.69** |
| Output tokens, 40 answers | 5,366 | **3,773** |

**Follow-up questions**, six labelled pairs such as "Who is taking over as chief executive of Mattel?" then "What is the outgoing chief going to do next?":

| Retrieval for the follow-up | Recall@5 | MRR@8 |
|---|---|---|
| Joined with the previous question | **0.917** | **0.611** |
| Follow-up alone | 0.417 | 0.375 |

**Related-stories cutoff.** Under an answer, only articles scoring at least 0.35 appear. From the eval's saved hits, that keeps all 47 labelled articles (they scored 0.365 to 0.749) and 40 of the 273 others (median 0.207). Before the cutoff, a question about Scott Bessent's IRS settlement showed eight related stories, seven of them unrelated; after it, one: the article the answer cites.

## 📡 Observability

Every cron run and every question sends metrics to Datadog (runs, failures, per-feed counts, archive outcomes, Ask outcomes and tokens). Eight monitors, kept in `datadog/monitors.json`, alert when a cron job does not run (a run that sends nothing counts as zero), when one fails, when the S3 archive fails, runs only partly or is off in production, when a news feed returns nothing, and when Ask passes its daily cap. `node scripts/datadog-monitors.mjs` creates or updates them by name, with `DD_BEARER_TOKEN` set and an optional `DD_NOTIFY` handle. The "a cron job failed" monitor has already caught a real failure: the price-history job refused by its data provider for all ten symbols. The job now logs the reason per symbol, and later runs recovered.

The Datadog org's Pro trial has since ended, which paused its monitors. The metric code still runs, and alerting now comes from UptimeRobot's free plan polling `GET /api/health/crons` every 5 minutes. Each production cron run records its outcome in the `cronruns` collection, and the endpoint answers 200 only when every job started within the last 25 hours with a status of `ok` or `skipped` and the last cleanup's archive was `ok`; otherwise 503. A job with no recorded run reads "no run recorded yet". The body lists each job's age in hours, status and health, with no article data or error detail.

The endpoint also covers the two Datadog monitors that had no other replacement:

- **A news feed returned nothing.** Each ingest run stores, per feed, when it last reported and when it last returned any articles. Ingest is unhealthy when a feed reported in the last 25 hours returned nothing on every one of those runs, the same rule as the Datadog monitor (the maximum item count over 25 hours below 1, per source and category). The ingest entry lists those feeds by source and category in `emptyFeeds`.
- **Paid questions above the daily cap.** Each production question that passes the rate limit, and so reaches Pinecone or Claude, adds one to an hourly `paid:` bucket in `AskUsage`, kept for 25 hours. The `ask` entry sums the current hour and the 23 before it (a 23 to 24 hour window) and is unhealthy above 200, the Datadog threshold. The limiter caps each UTC day at 200, so busy hours on both sides of midnight can trip it with a healthy limiter, as the Datadog monitor could. The body shows only the count, the limit and the window.

## 🔍 Smoke test

```bash

# Test news ingestion
curl http://localhost:3000/api/cron/ingest-news

# Test weather API
curl http://localhost:3000/api/weather?q=London

# Stock quotes (all ten symbols, one request)
curl http://localhost:3000/api/stocks/watchlist

# Price history, straight from MongoDB
curl "http://localhost:3000/api/stocks/AAPL/candles?range=3m"

# Populate price history immediately, rather than waiting for the 02:00 UTC cron
curl -X POST -H "Authorization: Bearer $ADMIN_INGEST_TOKEN" \
  http://localhost:3000/api/admin/backfill-candles

# Health check
curl http://localhost:3000/api/health

# Cron health, the URL UptimeRobot polls (200 or 503)
curl -i http://localhost:3000/api/health/crons
```

> **Note:** `.env.local` points at your production database. Running the app
> locally reads and writes live data.

---

## 📁 Project Structure

```
newspaper/
├── app/
│   ├── api/
│   │   ├── account/watchlist/      # A signed-in reader's watchlist
│   │   ├── ask/                    # Cited answers (rate-limited)
│   │   ├── auth/[...nextauth]/     # GitHub sign-in (Auth.js)
│   │   ├── admin/
│   │   │   ├── backfill-candles/   # One-off price-history populate
│   │   │   ├── backfill-tags/      # One-off category repair
│   │   │   └── ingest-news/        # Manual ingest (dev only)
│   │   ├── cron/
│   │   │   ├── ingest-news/        # Daily RSS ingestion
│   │   │   ├── refresh-candles/    # Daily price history -> MongoDB
│   │   │   ├── sync-vectors/       # Daily article vectors -> Pinecone
│   │   │   └── cleanup-old-news/   # Guarded retention cleanup
│   │   ├── currencies/             # Cached currency list
│   │   ├── forecast/               # 5-day forecast
│   │   ├── geocoding/              # Forward + reverse geocoding
│   │   ├── health/                 # DB connectivity + article count
│   │   ├── news/                   # Feed, search, cursor pagination
│   │   ├── stocks/
│   │   │   ├── watchlist/          # All symbols, one cached request
│   │   │   └── [symbol]/
│   │   │       ├── candles/        # History, read from MongoDB
│   │   │       └── route.ts        # Single quote
│   │   └── weather/                # Current conditions
│   ├── news/ · stocks/ · weather/  # Pages
│   ├── layout.tsx                  # Fonts, theme script
│   ├── globals.css                 # Design tokens, both themes
│   └── page.tsx                    # Front page
├── components/
│   ├── ui/                         # Card, Button, Field, Icon, states
│   ├── AnswerCard.tsx              # Cited answer, follow-up thread
│   ├── ArticleCard.tsx             # lead / feature / compact variants
│   ├── AskBox.tsx                  # Search and Ask combobox
│   ├── ArticleThumb.tsx            # Client island for image fallback
│   ├── Header.tsx · ThemeToggle.tsx
│   ├── MarketsStrip.tsx            # Front-page ticker
│   ├── PriceChart.tsx              # Recharts price history
│   └── *Graph.tsx / *Chart.tsx     # Weather visualisations
├── lib/
│   ├── answer.ts                   # Prompt, citations, follow-up join
│   ├── archive.ts                  # S3 archive before cleanup deletes
│   ├── ask.ts                      # /api/ask handler
│   ├── categories.ts               # Shared section definitions
│   ├── cleanup.ts                  # Pure retention decision (testable)
│   ├── db.ts                       # Cached Mongoose connection
│   ├── feeds.ts                    # RSS table, parsing, dedupe
│   ├── format.ts                   # Dates, money, truncation
│   ├── metrics.ts                  # Datadog series
│   ├── rate-limit.ts               # Per-IP and daily Ask buckets
│   ├── stocks.ts                   # Symbols, quotes, candles, ranges
│   ├── useAsk.ts                   # Ask and follow-up requests, thread state
│   ├── useQuotes.ts                # Cached-first quote hook
│   └── vectors.ts                  # Pinecone sync and search
├── models/
│   ├── Article.ts
│   ├── AskUsage.ts                 # Rate-limit counters
│   └── CandleSeries.ts
├── datadog/monitors.json           # Eight monitors, as code
├── e2e/                            # Playwright flows and seed
├── eval/                           # Golden questions and metrics
├── scripts/eval-rag.mts            # Retrieval and answer eval
├── scripts/archive.mts             # List, read and restore archived articles
├── tests/                          # Vitest: api, app, components, lib
├── vercel.json                     # Four cron schedules
└── tailwind.config.js              # Tokens, type scale, fonts
```

---

## 🏗 Architecture notes

A few decisions worth explaining, since they were driven by real constraints
rather than preference.

**News uses RSS, not a news API.** The original build used NewsAPI and the NYT
Top Stories API. NewsAPI's free tier rejects requests from deployed origins, so
it silently contributed nothing in production. The NYT API allows five requests
per minute and answers overflow with `HTTP 200` and a `{"fault": …}` body, so
failures looked like empty results. Per-section RSS has neither problem, needs no
key, and the feed requested *is* the category, the exact signal the API version
had to guess at.

**Price history lives in MongoDB.** The market data provider permits one active
IP per account and states that serverless platforms are unsupported, because
rotating outbound IPs look like multiple devices. Fetching history per request
meant forty upstream calls from scattered IPs. A daily cron makes ten sequential
calls from a single invocation (one IP), and every chart read is then a local
database query.

**Quotes are cached at three levels.** A five-minute server-side route cache
(matching the provider's block window), a `localStorage` cache shared by the
ticker and the watchlist, and a stale-payload fallback so a provider outage shows
the last known prices rather than an empty page.

**Ask answers only from what it retrieved.** Claude gets each article's headline
and summary as a search result with citations enabled, and is told to answer only
from them. A citation survives only if it quotes a result block exactly, and links
come only from the retrieved articles, so the model cannot add a source. The page
renders answers as text, never HTML.

**The thread lives in one hook.** `useAsk` starts every request from a submit
handler (never a mount effect, which runs twice in development and would double
paid calls), aborts the previous one, and drops any reply that a newer question or
a section change has replaced.

**Cleanup can refuse to run.** Retention and ingestion are separate jobs, and
cron delivery is best-effort. A plain age cutoff would empty the database one
retention window after ingest broke, so cleanup holds when nothing is arriving and
never drops below a floor.

---

## 🐛 Known Issues

- **Live quotes can be briefly unavailable.** The market data provider allows one
  active IP per account and does not support serverless platforms, so a Vercel
  deployment occasionally trips a five-minute block. Quotes degrade to the last
  known prices and say so; the chart is unaffected, since its data is local.
- **Cron timing is approximate.** Vercel's Hobby plan runs jobs once per day with
  up to ±59 minutes of jitter.
- **Prices are delayed**, not real-time: a free-tier limitation, stated in the UI.

See [open issues](https://github.com/Esstar612/newspaper/issues) for a full list of known issues.

---

## 🔮 Roadmap

- [x] Dark/light theme toggle
- [x] Ask the news, with cited answers and follow-ups
- [x] End-to-end tests in CI across three browser engines
- [ ] User authentication and personalization
- [ ] Bookmarking and reading lists
- [ ] Email notifications for breaking news
- [ ] Mobile app (React Native)
- [x] Keep a year of news, so Ask can search an archive
- [ ] Recency-aware retrieval for "what is the latest on X"
- [ ] Social sharing features
- [ ] RSS feed generation
- [ ] Multi-language support

---

## 📝 License

Distributed under the MIT License. See `LICENSE` for more information.

---

## 👤 Author

**Star Olaojo**

- GitHub: [@Esstar612](https://github.com/Esstar612)
- LinkedIn: [Star Olaojo](https://linkedin.com/in/star-olaojo/)
- Portfolio: [portfolio-three-rose-44.vercel.app](https://portfolio-three-rose-44.vercel.app)

---

## 🙏 Acknowledgments

- [Next.js Documentation](https://nextjs.org/docs)
- [Vercel Platform](https://vercel.com)
- [The New York Times](https://www.nytimes.com/) and [BBC News](https://www.bbc.co.uk/news) RSS feeds
- [OpenWeatherMap](https://openweathermap.org/)
- [Frankfurter](https://frankfurter.dev/)
- [Recharts](https://recharts.org/)
- [Tailwind CSS](https://tailwindcss.com/)

---

## ⭐ Show your support

Give a ⭐️ if this project helped you!

---

## 📧 Contact

Project Link: [https://github.com/Esstar612/newspaper](https://github.com/Esstar612/newspaper)

Live Demo: [https://newspaper-kohl.vercel.app](https://newspaper-kohl.vercel.app)

---

<div align="center">
  Made with ❤️ by <a href="https://github.com/Esstar612">Star Olaojo</a>
</div>