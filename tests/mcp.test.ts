import http from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import dotenv from "dotenv";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { disconnectPrisma, getPrisma } from "../src/db/prisma.js";
import { verifyAuthToken } from "../src/domain/auth.js";

dotenv.config();

const hasDb = Boolean(process.env.DATABASE_URL);
const app = createApp();
let server: http.Server;
let baseUrl: string;
const createdUserIds: string[] = [];

beforeAll(async () => {
  if (!hasDb) return;
  await new Promise<void>((resolve) => {
    server = app.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      if (addr && typeof addr === "object") {
        baseUrl = `http://127.0.0.1:${addr.port}`;
      }
      resolve();
    });
  });
});

afterAll(async () => {
  if (server) {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
  if (hasDb && createdUserIds.length > 0) {
    await getPrisma().user.deleteMany({
      where: { id: { in: createdUserIds } },
    });
  }
  await disconnectPrisma();
});

describe.skipIf(!hasDb)("MCP Streamable HTTP server (/mcp)", () => {
  it("rejects unauthenticated /mcp requests", async () => {
    const res = await request(app).post("/mcp").send({});
    expect(res.status).toBe(401);
  });

  it("lists all 8 tools with input/output schemas and executes full ordering flow via real MCP Client", async () => {
    const tokenRes = await request(app).post("/api/eval/token").send({
      diet: "veg",
      allergens: ["peanut"],
      city: "Bengaluru",
      budget: 1000,
    });
    expect(tokenRes.status).toBe(201);
    const token = tokenRes.body.token as string;
    createdUserIds.push(verifyAuthToken(token).sub);

    const transport = new StreamableHTTPClientTransport(
      new URL(`${baseUrl}/mcp`),
      {
        requestInit: {
          headers: {
            Authorization: `Bearer ${token}`,
          },
        },
      }
    );

    const client = new Client({
      name: "twiggy-test-client",
      version: "1.0.0",
    });

    await client.connect(transport);

    try {
      const toolsList = await client.listTools();
      const names = toolsList.tools.map((t) => t.name).sort();
      expect(names).toEqual([
        "add_to_cart",
        "cancel_order",
        "get_menu",
        "place_order",
        "preview_order",
        "search_restaurants",
        "track_order",
        "view_cart",
      ]);

      for (const t of toolsList.tools) {
        expect(t.outputSchema).toBeDefined();
      }

      // 1. search_restaurants
      const searchRes = await client.callTool({
        name: "search_restaurants",
        arguments: { open_only: true, limit: 5 },
      });
      expect(searchRes.isError).toBeFalsy();
      const searchData = searchRes.structuredContent as {
        restaurants: Array<{ id: string }>;
      };
      expect(searchData.restaurants.length).toBeGreaterThan(0);

      // 2. get_menu on R001 (with blocked_reason check)
      const menuRes = await client.callTool({
        name: "get_menu",
        arguments: { restaurant_id: "R001", limit: 10 },
      });
      expect(menuRes.isError).toBeFalsy();
      const menuData = menuRes.structuredContent as {
        dishes: Array<{ id: string; safe: boolean; blocked_reason: string | null }>;
      };
      expect(menuData.dishes.some((d) => !d.safe && d.blocked_reason)).toBe(
        true
      );

      // 3. add_to_cart error shape check on nonveg D0002 -> isError: true with {code, message, suggestions}
      const errRes = await client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0002", quantity: 1 },
      });
      expect(errRes.isError).toBe(true);
      const errText = (errRes.content as Array<{ text: string }>)[0].text;
      const errPayload = JSON.parse(errText);
      expect(errPayload.code).toBe("DIET_VIOLATION");
      expect(Array.isArray(errPayload.suggestions)).toBe(true);

      // 3b. add_to_cart valid veg D0001
      const addRes = await client.callTool({
        name: "add_to_cart",
        arguments: { dish_id: "D0001", quantity: 1 },
      });
      expect(addRes.isError).toBeFalsy();

      // 4. view_cart
      const cartRes = await client.callTool({
        name: "view_cart",
        arguments: {},
      });
      expect(cartRes.isError).toBeFalsy();
      expect((cartRes.structuredContent as { total: number }).total).toBe(343);

      // 5. preview_order
      const prevRes = await client.callTool({
        name: "preview_order",
        arguments: {},
      });
      expect(prevRes.isError).toBeFalsy();
      const confirmationId = (
        prevRes.structuredContent as { confirmation_id: string }
      ).confirmation_id;
      expect(confirmationId).toBeTruthy();

      // 6. place_order
      const placeRes = await client.callTool({
        name: "place_order",
        arguments: { confirmation_id: confirmationId },
      });
      expect(placeRes.isError).toBeFalsy();
      const orderId = (placeRes.structuredContent as { order_id: string })
        .order_id;
      expect(orderId).toBeTruthy();

      // 7. track_order
      const trackRes = await client.callTool({
        name: "track_order",
        arguments: { order_id: orderId },
      });
      expect(trackRes.isError).toBeFalsy();
      expect((trackRes.structuredContent as { status: string }).status).toBe(
        "PLACED"
      );

      // 8. cancel_order
      const cancelRes = await client.callTool({
        name: "cancel_order",
        arguments: { order_id: orderId },
      });
      expect(cancelRes.isError).toBeFalsy();
      expect(
        (cancelRes.structuredContent as { cancelled: boolean }).cancelled
      ).toBe(true);
    } finally {
      await transport.terminateSession().catch(() => {});
      await client.close().catch(() => {});
    }
  });
});
