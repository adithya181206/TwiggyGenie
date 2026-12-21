import crypto from "node:crypto";
import dotenv from "dotenv";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { disconnectPrisma, getPrisma } from "../src/db/prisma.js";
import { assertJwtSecret } from "../src/domain/auth.js";

dotenv.config();

const hasDb = Boolean(process.env.DATABASE_URL);
const app = createApp();
const createdUserIds: string[] = [];

describe("Auth, eval token, and profile contract", () => {
  it("refuses startup when JWT_SECRET is missing or too short", () => {
    const prev = process.env.JWT_SECRET;
    try {
      delete process.env.JWT_SECRET;
      expect(() => assertJwtSecret()).toThrow();
      process.env.JWT_SECRET = "short";
      expect(() => assertJwtSecret()).toThrow();
    } finally {
      process.env.JWT_SECRET = prev;
    }
  });

  it("rejects unauthenticated profile access", async () => {
    const res = await request(app).get("/api/profile");
    expect(res.status).toBe(401);
  });

  it.skipIf(!hasDb)(
    "creates isolated eval user token with optional budget and city-centre address",
    async () => {
      const resNoBudget = await request(app).post("/api/eval/token").send({
        diet: "veg",
        allergens: ["peanut", "cashew"],
        city: "Bengaluru",
      });
      expect(resNoBudget.status).toBe(201);
      expect(typeof resNoBudget.body.token).toBe("string");

      const profileRes = await request(app)
        .get("/api/profile")
        .set("Authorization", `Bearer ${resNoBudget.body.token}`);
      expect(profileRes.status).toBe(200);
      expect(profileRes.body.profile.diet).toBe("veg");
      expect(profileRes.body.profile.allergens).toEqual(["peanut", "tree_nut"]);
      expect(profileRes.body.profile.defaultBudget).toBeNull();
      expect(profileRes.body.defaultAddress.city).toBe("Bengaluru");
      createdUserIds.push(profileRes.body.user.id);

      const resWithBudget = await request(app).post("/api/eval/token").send({
        diet: "jain",
        allergens: [],
        city: "Mumbai",
        budget: 500,
      });
      expect(resWithBudget.status).toBe(201);
      const profile2 = await request(app)
        .get("/api/profile")
        .set("Authorization", `Bearer ${resWithBudget.body.token}`);
      expect(profile2.status).toBe(200);
      expect(profile2.body.profile.defaultBudget).toBe(500);
      expect(profile2.body.defaultAddress.city).toBe("Mumbai");
      createdUserIds.push(profile2.body.user.id);
    }
  );

  it.skipIf(!hasDb)(
    "supports signup, login, duplicate email rejection, and profile editing",
    async () => {
      const email = `test-${crypto.randomUUID()}@twiggy.test`;
      const signupRes = await request(app)
        .post("/api/auth/signup")
        .send({
          email,
          password: "Password123!",
          name: "Asha",
          city: "Pune",
          diet: "eggetarian",
          allergens: ["milk", "groundnut"],
          defaultBudget: 600,
        });
      expect(signupRes.status).toBe(201);
      expect(signupRes.body.token).toBeTruthy();
      expect(signupRes.body.user.profile.allergens).toEqual([
        "dairy",
        "peanut",
      ]);
      createdUserIds.push(signupRes.body.user.user.id);

      const dupRes = await request(app).post("/api/auth/signup").send({
        email,
        password: "Password123!",
      });
      expect(dupRes.status).toBe(409);

      const badLogin = await request(app).post("/api/auth/login").send({
        email,
        password: "WrongPassword",
      });
      expect(badLogin.status).toBe(401);

      const loginRes = await request(app).post("/api/auth/login").send({
        email,
        password: "Password123!",
      });
      expect(loginRes.status).toBe(200);
      expect(loginRes.body.token).toBeTruthy();

      const patchRes = await request(app)
        .patch("/api/profile")
        .set("Authorization", `Bearer ${loginRes.body.token}`)
        .send({
          diet: "veg",
          allergens: ["prawn"],
          defaultBudget: 800,
        });
      expect(patchRes.status).toBe(200);
      expect(patchRes.body.profile.diet).toBe("veg");
      expect(patchRes.body.profile.allergens).toEqual(["shellfish"]);
      expect(patchRes.body.profile.defaultBudget).toBe(800);
    }
  );
});

afterAll(async () => {
  if (hasDb && createdUserIds.length > 0) {
    await getPrisma().user.deleteMany({
      where: { id: { in: createdUserIds } },
    });
  }
  await disconnectPrisma();
});
