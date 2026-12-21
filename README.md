# Twiggy Genie — AI Food Ordering over Remote MCP

Twiggy Genie is an AI food-ordering commerce platform, remote Streamable HTTP MCP server (`/mcp`), and streaming web agent built with TypeScript, Express, Prisma, PostgreSQL (Supabase), React, Vite, and Tailwind CSS.

## Live URLs
- **App / Commerce API / Remote MCP**: _(Pending Render deployment)_
- **Frontend (optional separate Vercel host)**: _(Pending Vercel deployment)_

## Architecture Overview
One Express service serves:
- **REST Commerce & Auth API** (`/api/*`)
- **Authenticated Remote MCP Server** (`/mcp` via Streamable HTTP)
- **Built React SPA** (`web/dist` served on non-API routes, also deployable standalone on Vercel via `VITE_API_URL`)

All REST routes and MCP tools call the exact same `src/domain/*` and `src/safety/*` functions—business and safety rules live in one place.

## Setup & Environment

1. **Install dependencies**:
   ```bash
   npm install
   npm --prefix web install
   ```

2. **Configure `.env`** (copy from [.env.example](.env.example)):
   ```env
   PORT=3000
   NODE_ENV=development
   DATABASE_URL="postgresql://user:password@host:5432/postgres"
   JWT_SECRET="your-random-secret-at-least-32-chars"
   JWT_EXPIRES_IN=7d
   CONFIRMATION_TTL_SECONDS=300
   ENFORCE_HOURS=false
   TRAVEL_SPEED_KMH=24
   LLM_PROVIDER=openai
   LLM_MODEL=gpt-4o-mini
   OPENAI_API_KEY=sk-...
   ```
   > **Note on `ENFORCE_HOURS`**: Defaults to `false` so automated tests and evaluations work at any hour. Set `ENFORCE_HOURS=true` to enforce `open_hours` (including overnight windows like `18:00-02:00`) in IST.

3. **Run Prisma migrations & idempotent dataset seed**:
   ```bash
   npm run db:generate
   npm run db:migrate
   npm run seed
   ```
   The seeder validates and upserts all **120 restaurants** (`R001`–`R120`) and **3,000 dishes** (`D0001`–`D3000`) while preserving every original ID.

4. **Build & Run**:
   ```bash
   npm run build
   npm start
   ```
   For local development, run `npm run dev` (API on `:3000`) and `npm --prefix web run dev` (Vite on `:5173`).

## Running Tests & Evals

- **Automated Test Suite** (Vitest):
  ```bash
  npm test
  ```
- **End-to-End 40-Intent Evaluation**:
  ```bash
  npm run eval
  ```
  Reports are written to `evals/reports/latest.json` and `evals/reports/latest.md`.

### Evaluation Summary
_(Pending funded LLM API key / Gemini key to execute the 40-intent suite)_

## Getting an Eval / MCP Token (`curl`)

```bash
curl -s -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

Response:
```json
{"token":"<jwt-bearer-token>"}
```

## Connecting to `/mcp`

### MCP Inspector
```bash
npx @modelcontextprotocol/inspector
```
1. Select **Streamable HTTP** transport.
2. URL: `http://localhost:3000/mcp` (or `https://<your-render-url>/mcp`).
3. Add header `Authorization: Bearer <your-token>`.
4. Connect and invoke any of the 8 tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

### Claude Desktop / Cursor
Add to your MCP config (`claude_desktop_config.json` or `.cursor/mcp.json`), or copy it directly from the **Connect MCP** tab in the web app:
```json
{
  "mcpServers": {
    "twiggy-genie": {
      "type": "http",
      "url": "https://<your-service-url>/mcp",
      "headers": {
        "Authorization": "Bearer <your-token>"
      }
    }
  }
}
```
