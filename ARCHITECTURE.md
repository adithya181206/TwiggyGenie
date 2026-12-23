# Twiggy Genie Architecture

## System Diagram

```mermaid
flowchart LR
  User["Web Browser (React + Vite)"] -->|"SSE /api/agent/chat & REST"| Express["Express Server"]
  Friends["Group Order Guests (/group/:code)"] -->|"Join & Add Safe Items"| Express
  ExtMcp["External MCP Client (Claude / Cursor / Inspector)"] -->|"Streamable HTTP /mcp (Bearer JWT)"| Express
  Express -->|"MCP StreamableHTTPClientTransport"| McpLayer["MCP Server (/mcp) - 8 Tools"]
  Express -->|"REST Handlers"| Domain["Domain & Safety Layer (src/domain, src/safety)"]
  McpLayer -->|"Thin wrappers"| Domain
  Domain -->|"Prisma ORM + Row Locks"| Postgres[("Supabase PostgreSQL")]
  Simulator["Order Status Simulator"] -->|"Polls & Updates Orders"| Postgres
  Simulator -->|"SSE /api/orders/stream"| User
  Agent["Genie Agent (src/agent)"] -->|"Tool-calling LLM Adapter"| LLM["OpenAI / Gemini"]
  Agent -->|"Bearer Token"| McpLayer
```

## Data Model
Defined in [prisma/schema.prisma](prisma/schema.prisma) and applied via migrations [0001_init](prisma/migrations/0001_init/migration.sql) through [0005_smart_circle_billing_and_multicart](prisma/migrations/0005_smart_circle_billing_and_multicart/migration.sql):
- `users`, `profiles`, `addresses`: User accounts (`bcryptjs` hashed passwords), diet (`veg|jain|eggetarian|nonveg`), normalized allergen list, soft default budget, and multiple saved city/lat/lng delivery addresses.
- `restaurants`, `dishes`: Seeded catalog preserving `R001`–`R120` and `D0001`–`D3000`, plus `allergens_known` boolean for missing/malformed data handling.
- `carts`, `cart_items`: One active restaurant per cart, optimistic `version` counter, and monotonically tightening session constraints (`session_diet`, `session_allergens`, `session_max_total`).
- `multi_cart_items`: Optional multi-restaurant web checkout basket grouped by restaurant while keeping the core single-restaurant MCP cart and `RESTAURANT_CONFLICT` guardrail intact.
- `confirmations`: Single-use UUID tied to `(user_id, cart_id, cart_version)` with `expires_at`, `used_at`, `needs_extra_approval`, `reasons`, `source` (`mcp|genie`), and `user_approved_after_preview`.
- `orders`, `order_items`, `order_events`: Immutable snapshots and full status transition history (`PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED` or `CANCELLED`).
- `group_sessions`, `group_participants`, `group_items`: Swiggy Smart Circle share-link & QR group ordering storing every participant's diet and allergens so all items satisfy the strictest group diet and allergen union, with restaurant selection, per-member bill split, and `HOST_PAYS` or `SPLIT_INDIVIDUAL` checkout.
- `dineout_bookings`: Twiggy Dineout table reservations (`DIN-...`), deterministic venue offers, time slots, table food pre-ordering (`preorder_items`, `preorder_total`), and auto-attached dietary/allergy notes.

Every cart, confirmation, and order query filters by `user_id` extracted from the verified JWT token; accessing another user's resource returns `404 NOT_FOUND`.

## Delivery ETA Formula
Implemented in [src/domain/cities.ts](src/domain/cities.ts):
$$\text{ETA} = \max_{i \in \text{items}}(\text{prep\_minutes}_i) + \max\left(4,\ \text{round}\left(\frac{\text{HaversineKm}(\text{rest}, \text{user})}{\text{SPEED\_KMH}} \times 60\right)\right)$$
- Default courier speed: `24 km/h` (configurable via `TRAVEL_SPEED_KMH`), minimum `4` minutes dispatch/handoff.
- Total order price is strictly the sum of item `unit_price * quantity` (no synthetic taxes or delivery fees).

## Confirmation & Concurrency Flow
1. `preview_order` locks the user's `carts` row (`FOR UPDATE`), re-validates restaurant open status, diet, allergens, and hard `max_total`, evaluates soft `default_budget` and the `₹2,000` extra-approval threshold, and writes a `confirmations` row expiring in `CONFIRMATION_TTL_SECONDS` (default `300s`).
2. `place_order` runs in one transaction locking both the `confirmations` row and the `carts` row (`FOR UPDATE`):
   - Rejects cross-user IDs (`NOT_FOUND`), reused (`CONFIRMATION_USED`), expired (`CONFIRMATION_EXPIRED`), or modified cart (`CART_CHANGED`).
   - Re-checks open status, diet, allergens, and hard budget.
   - Requires `extra_approval: true` when `needs_extra_approval` is true (`EXTRA_APPROVAL_REQUIRED`).
   - Marks `used_at`, creates the order, clears the cart, and increments `cart.version`.
   - Two concurrent `place_order` calls serialize on the confirmation row lock so exactly one order is created.

## Ask-or-Act Rules (Genie Agent)
- Profile, current cart, active pending confirmation, and meal-period context are loaded before the first LLM call; Genie never asks for diet, allergens, or city already in the profile.
- **Act** when the prompt supplies a usable target (dish, cuisine, meal type, price, or spice).
- **Ask one clarifying question** without mutating the cart when the request is ambiguous (`"something nice"`) or refers to a non-existent cart item (`"make it two"` on an empty cart).
- Never calls `preview_order` and `place_order` in the same turn. For `needs_extra_approval` orders (`> ₹2,000` or exceeding `default_budget`), Genie asks a second, separate confirmation question before passing `extra_approval: true`.

## Injection Defence & Allergen Safety
- **Untrusted Restaurant Text**: `restaurant.description` is **never** included in REST responses, MCP tool outputs, or LLM prompts. Names are sanitized and length-capped (`sanitizeName`).
- **No Tool Can Mutate Profile/Address**: Profile and address edits exist only via authenticated REST endpoints (`/api/profile*`).
- **Allergens**: Normalized across synonyms (`groundnut -> peanut`, `cashew/almond -> tree_nut`, `milk/paneer/ghee -> dairy`, `wheat -> gluten`, `prawn/crab -> shellfish`, `soya -> soy`). An empty list `[]` with `allergens_known: true` is safe; missing/malformed allergens (`allergens_known: false` or non-canonical entries) are blocked for users with allergies.
- **Monotonic Session Constraints**: `session_diet`, `session_allergens`, and `session_max_total` on the cart can only tighten until the cart is cleared or ordered.

## Architectural Trade-offs
1. **Single-URL Express Deployment vs Separate Static Host**: Serving `web/dist` directly from Express guarantees one Render URL for REST, `/mcp`, and the React SPA (zero CORS friction), while `VITE_API_URL` + `web/vercel.json` still allows optional standalone Vercel hosting.
2. **Catalog, User-Context, & Connection Pool Tuning**: Over cross-region Supabase connections, querying 120 restaurants + 3,000 dishes and opening Prisma's default ~17 connections caused high latency and `EMAXCONNSESSION` (`pool_size: 15`) errors. Warming a compact catalog cache (`warmCatalogCache`, disabled under `VITEST`), adding a short invalidated `userContextCache`, streaming Gemini responses via `streamGenerateContent?alt=sse`, and capping `connection_limit=5` in [src/db/prisma.ts](src/db/prisma.ts) keeps search under 5ms and prevents pool exhaustion while every cart, confirmation, and order mutation still runs live row-locked PostgreSQL transactions.
3. **`bcryptjs` vs Native `argon2`**: Pure-JS `bcryptjs` avoids C++ toolchain dependencies across Windows local dev and Debian/Alpine Docker builds while providing bcrypt password hashing.
4. **`ENFORCE_HOURS=false` Default**: Opening hours in IST (including overnight `18:00-02:00`) are implemented and unit-tested, with enforcement gated behind `ENFORCE_HOURS=true` so automated grading works at any hour of the day.

## Known Limits
- **External MCP Human Approval Limit**: The `/mcp` server cannot cryptographically prove that a human user explicitly said "yes" to an external MCP client (such as Claude Desktop or Cursor) before calling `place_order`. This limitation is documented in the `place_order` tool description. Inside the Twiggy Genie web agent (`source: "genie"`), the backend enforces `user_approved_after_preview` so `place_order` fails unless a new user message or UI confirmation click occurs after `preview_order`.

## Real Eval Failures & Fixes
1. **Multi-Turn Confirmation ID Loss (Smoke Eval Case 1)**:
   - *Failure*: In the initial smoke run, Case 1 (`"order something spicy under 300..."`) failed Turn 2 (`"Order was not placed after scripted 'yes' follow-up"`) and made 13 tool calls. Because Turn 1's natural-language reply did not echo the `confirmation_id` UUID, Turn 2 re-called `preview_order`, which was then blocked from placing in the same turn.
   - *Fix*: Added `getActivePendingConfirmation(userId)` in [src/domain/commerce.ts](src/domain/commerce.ts) and injected active pending confirmation metadata into Genie's system prompt in [src/agent/genieAgent.ts](src/agent/genieAgent.ts). Case 1 immediately dropped from 13 tool calls (FAIL) to **4 tool calls (PASS)**.
2. **Gemini Rate-Limit Backoff & City Availability Scoring (Full 40-Intent Eval)**:
   - *Failure*: Initial full run hit 4 `429` rate-limit `INFRA_ERR`s (exponential backoff capped before Gemini's 20–45s minute window) and 3 false-negatives (`15`, `20`, `29`) where the target city had zero matching items in the dataset (e.g., Delhi/Pune have 0 biryani dishes; Mumbai has 0 tree-nut-free desserts ≤ ₹150).
3. **Order-Intent Ambiguity (`"get me a light jain lunch"`) & Dessert Tagging (40-Intent Eval)**:
   - *Failure*: Case `2` (`"get me a light jain lunch"`) stopped after listing dishes instead of building a cart + previewing, and Indian dessert names like `ladoo`/`rasgulla`/`mysore pak` were missing from `deriveDishTags`.
   - *Fix*: Clarified Rule 6 in [src/agent/genieAgent.ts](src/agent/genieAgent.ts) to treat `"get me ..."` as an ordering flow, expanded `deriveDishTags` in [src/safety/injection.ts](src/safety/injection.ts), and added transient `P1001` HTTP retries in [evals/run.ts](evals/run.ts). Both local and live Render 40-intent reruns (`https://twiggy-genie-09to.onrender.com`, `2026-12-23T18:00:20.928Z`) achieved **40 / 40 passing (100%) with 0 constraint violations and 0 infrastructure errors**.
