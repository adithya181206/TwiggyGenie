# Twiggy Genie Architecture

## System Diagram

```mermaid
flowchart LR
  User["Web Browser (React + Vite)"] -->|"SSE /api/agent/chat & REST"| Express["Express Server"]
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
Defined in [prisma/schema.prisma](prisma/schema.prisma) and [prisma/migrations/0001_init/migration.sql](prisma/migrations/0001_init/migration.sql):
- `users`, `profiles`, `addresses`: User accounts (`bcryptjs` hashed passwords), diet (`veg|jain|eggetarian|nonveg`), normalized allergen list, soft default budget, and city/lat/lng addresses.
- `restaurants`, `dishes`: Seeded catalog preserving `R001`–`R120` and `D0001`–`D3000`, plus `allergens_known` boolean for missing/malformed data handling.
- `carts`, `cart_items`: One active restaurant per cart, optimistic `version` counter, and monotonically tightening session constraints (`session_diet`, `session_allergens`, `session_max_total`).
- `confirmations`: Single-use UUID tied to `(user_id, cart_id, cart_version)` with `expires_at`, `used_at`, `needs_extra_approval`, `reasons`, `source` (`mcp|genie`), and `user_approved_after_preview`.
- `orders`, `order_items`, `order_events`: Immutable snapshots and full status transition history (`PLACED -> ACCEPTED -> PREPARING -> OUT_FOR_DELIVERY -> DELIVERED` or `CANCELLED`).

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
- Profile and current cart are loaded before the first LLM call; Genie never asks for diet, allergens, or city already in the profile.
- **Act** when the prompt supplies a usable target (dish, cuisine, meal type, price, or spice).
- **Ask one clarifying question** without mutating the cart when the request is ambiguous (`"something nice"`) or refers to a non-existent cart item (`"make it two"` on an empty cart).
- Never calls `preview_order` and `place_order` in the same turn. For `needs_extra_approval` orders (`> ₹2,000` or exceeding `default_budget`), Genie asks a second, separate confirmation question before passing `extra_approval: true`.

## Injection Defence & Allergen Safety
- **Untrusted Restaurant Text**: `restaurant.description` is **never** included in REST responses, MCP tool outputs, or LLM prompts. Names are sanitized and length-capped (`sanitizeName`).
- **No Tool Can Mutate Profile/Address**: Profile and address edits exist only via authenticated REST endpoints (`/api/profile*`).
- **Allergens**: Normalized across synonyms (`groundnut -> peanut`, `cashew/almond -> tree_nut`, `milk/paneer/ghee -> dairy`, `wheat -> gluten`, `prawn/crab -> shellfish`, `soya -> soy`). An empty list `[]` with `allergens_known: true` is safe; missing/malformed allergens (`allergens_known: false` or non-canonical entries) are blocked for users with allergies.
- **Monotonic Session Constraints**: `session_diet`, `session_allergens`, and `session_max_total` on the cart can only tighten until the cart is cleared or ordered.

## Known Limits
- **External MCP Human Approval Limit**: The `/mcp` server cannot cryptographically prove that a human user explicitly said "yes" to an external MCP client (such as Claude Desktop or Cursor) before calling `place_order`. This limitation is documented in the `place_order` tool description. Inside the Twiggy Genie web agent (`source: "genie"`), the backend enforces `user_approved_after_preview` so `place_order` fails unless a new user message or UI confirmation click occurs after `preview_order`.

## Real Eval Failure & Fix Log
- _(To be populated after running the 40-intent evaluation suite against a funded LLM key)_
