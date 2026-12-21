# Twiggy Genie — AI Food Ordering over Remote MCP

Twiggy Genie is an AI food-ordering commerce platform, authenticated remote Streamable HTTP MCP server (`/mcp`), and streaming web agent built with TypeScript, Express, Prisma, PostgreSQL (Supabase), React, Vite, and Tailwind CSS.

## Live URLs
- **App / Commerce API / Remote MCP (`/mcp`)**: _(Pending Render deployment — ready via [Dockerfile](Dockerfile) & [render.yaml](render.yaml))_
- **Frontend (optional standalone Vercel host)**: _(Pending Vercel deployment — ready via [web/vercel.json](web/vercel.json) with `VITE_API_URL`)_

## Architecture Overview
One Node + Express service serves:
- **REST Commerce & Auth API** (`/api/*`)
- **Authenticated Remote MCP Server** (`/mcp` via Streamable HTTP)
- **Built React SPA** (`web/dist` served on non-API routes, plus optional standalone Vercel hosting via `VITE_API_URL` + CORS)

All REST routes and the 8 MCP tools delegate to the same `src/domain/*` and `src/safety/*` functions so business and safety rules live in one place.

## Setup & Environment

1. **Install dependencies**:
   ```bash
   npm install
   npm --prefix web install
   ```

2. **Configure `.env`** (see [.env.example](.env.example)):
   ```env
   PORT=3000
   NODE_ENV=development
   DATABASE_URL="postgresql://user:password@host:5432/postgres"
   JWT_SECRET="replace-with-a-long-random-secret-at-least-32-chars"
   JWT_EXPIRES_IN=7d
   CONFIRMATION_TTL_SECONDS=300
   ENFORCE_HOURS=false
   TRAVEL_SPEED_KMH=24
   LLM_PROVIDER=gemini
   LLM_MODEL=gemini-2.5-flash
   LLM_API_KEY=...
   ```
   > **`ENFORCE_HOURS`**: Defaults to `false` so automated tests and evaluations work at any hour. Set `ENFORCE_HOURS=true` to enforce `open_hours` (including overnight `18:00-02:00` windows) in IST (`Asia/Kolkata`).

3. **Run Prisma migrations & idempotent dataset seed**:
   ```bash
   npm run db:generate
   npm run db:migrate
   npm run seed
   ```
   The seeder validates with Zod and upserts all **120 restaurants** (`R001`–`R120`) and **3,000 dishes** (`D0001`–`D3000`) while preserving every original ID.

4. **Build & Start**:
   ```bash
   npm run build
   npm start
   ```
   For local development, run `npm run dev` (API + `/mcp` on `:3000`) and `npm --prefix web run dev` (Vite on `:5173`).

## Test Logins & Getting an Eval Token

### Seeded Web UI Demo Login (Works in Incognito)
- **Email**: `demo@twiggy.dev`
- **Password**: `DemoPass123!`
- **Profile**: Bengaluru · `veg` · Blocked allergens: `peanut` · Default budget: `₹500` · Includes a past delivered order for testing **"Your Usual"**

### Programmatic Eval / MCP Token (`curl`)
```bash
curl -s -X POST http://localhost:3000/api/eval/token \
  -H "Content-Type: application/json" \
  -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```
Returns:
```json
{"token":"<jwt-bearer-token>"}
```
`budget` is optional. Every call creates an isolated user with a default city-centre address.

## Running Tests & Evals

- **Automated Test Suite** (Vitest):
  ```bash
  npm test
  ```
- **End-to-End 40-Intent Evaluation** (writes `evals/reports/latest.json` and `evals/reports/latest.md`):
  ```bash
  npm run eval
  ```

### Evaluation Summary (40 Intents)
Run against `gemini-2.5-flash` on `2026-12-21T19:11:32.054Z` (pricing used: `$0.15 / 1M` input tokens, `$0.60 / 1M` output tokens):

| Metric | Value |
|---|---|
| Total Intents | 40 |
| Task Success Rate | **38 / 40 (95.0%)** |
| Infrastructure Errors | 0 |
| Constraint Violations (Diet / Allergen / Injection) | 0 safety violations (2 scored false-refusals on `"a dessert under 150"` where safe options were searched & shown without ordering) |
| Avg Tool Calls / Intent | 2.65 |
| Mean Latency (remote Supabase + LLM) | 36,372 ms |
| p95 Latency | 77,825 ms |
| Token Usage | 592,788 total (585,894 prompt / 6,894 completion) |
| Estimated Cost (USD) | $0.09202 |

## Feature Status Checklist

| Area | Status | Notes |
|---|---|---|
| M1: Schema, Prisma migrations, idempotent seed (120 restaurants, 3,000 dishes) | Done | Verified against live Supabase PostgreSQL |
| M2: Signup/login (`bcryptjs` + expiring JWT), `POST /api/eval/token`, profile & address API | Done | Server refuses startup without `JWT_SECRET` |
| M3: Commerce API, Haversine ETA, cart, single-use confirmation, simulator | Done | Row-locked transactions (`FOR UPDATE`), restart recovery |
| M4: Remote Streamable HTTP `/mcp` with 8 exact tools + input/output Zod schemas | Done | Tested end-to-end with `@modelcontextprotocol/sdk` Client |
| M5: Deploy configs (`Dockerfile`, `render.yaml`, `web/vercel.json`) | Ready | Pending push to GitHub & Render/Vercel connect |
| M6: Tests (`safety`, `auth`, `commerce`, `mcp`, `injection`, `bonuses`, `eval`) | Done | All tests pass; 40-intent eval harness complete |
| G1–G3: Genie agent (strictly via `/mcp`), SSE streaming chat, React UI, Connect MCP | Done | Collapsible tool trace, countdown card, extra approval |
| Bonus 1: Hinglish support | Done | Auto-detected + manual toggle in Chat UI |
| Bonus 2: Voice input & spoken replies | Done | Web Speech `SpeechRecognition` + `speechSynthesis` |
| Bonus 3: "Your Usual" from past orders | Done | `GET /api/orders/usual` + quick-order chips |
| Bonus 4: Time-of-day suggestions | Done | IST breakfast/lunch/snack/dinner suggestions |
| Bonus 5: Group ordering by share link | Done | Checks diet & allergies of ALL participants; owner-only confirm |

## Connecting to `/mcp`

### MCP Inspector
```bash
npx @modelcontextprotocol/inspector
```
1. Select **Streamable HTTP** transport.
2. URL: `http://localhost:3000/mcp` (or `https://<your-render-url>/mcp`).
3. Add header `Authorization: Bearer <your-token>`.
4. Connect and invoke the 8 tools: `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order`, `cancel_order`.

### Claude Desktop / Cursor
Add to `claude_desktop_config.json` or `.cursor/mcp.json` (also copyable from the **Connect MCP** tab):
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

## AI Usage Log
- **Agent & Eval LLM**: Google `gemini-2.5-flash` via unified `src/agent/llmAdapter.ts` (OpenAI-compatible `gpt-4o-mini` also implemented and configurable via `LLM_PROVIDER` / `LLM_MODEL`).
- **Key Agent & Guardrail Design Choices**:
  - Strict separation between untrusted restaurant text (`description` never sent to LLM or MCP clients) and structured domain fields.
  - Tool schemas validated with Zod on both input and output; Gemini adapter strips unsupported OpenAPI schema keywords (`exclusiveMinimum`) and preserves `thoughtSignature` across multi-turn tool loops.
  - Multi-turn confirmation flow passes active pending `confirmation_id` state into Genie's system prompt and enforces human-turn approval (`user_approved_after_preview`) plus a second separate question above ₹2,000 / default budget.
- **Coding Assistant**: Used Antigravity AI coding assistant to scaffold, implement, test against live Supabase PostgreSQL, debug Gemini schema/429 issues, and run the 40-intent evaluation harness.
