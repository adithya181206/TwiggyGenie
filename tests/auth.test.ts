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

  it.skipIf(!hasDb)(
    "supports minimal name+password signup, name login, email completion, and multiple addresses",
    async () => {
      const uniqueName = `Diner-${crypto.randomUUID().slice(0, 8)}`;
      const minSignup = await request(app)
        .post("/api/auth/signup")
        .send({
          name: uniqueName,
          password: "Password123!",
        });
      expect(minSignup.status).toBe(201);
      expect(minSignup.body.token).toBeTruthy();
      expect(minSignup.body.user.user.name).toBe(uniqueName);
      createdUserIds.push(minSignup.body.user.user.id);

      // Login using name (not email)
      const nameLogin = await request(app)
        .post("/api/auth/login")
        .send({
          identifier: uniqueName,
          password: "Password123!",
        });
      expect(nameLogin.status).toBe(200);
      const token = nameLogin.body.token as string;

      // Later complete profile with real email + second address
      const realEmail = `completed-${crypto.randomUUID().slice(0, 8)}@twiggy.test`;
      const profileUpdate = await request(app)
        .patch("/api/profile")
        .set("Authorization", `Bearer ${token}`)
        .send({ email: realEmail, diet: "jain", allergens: ["milk"] });
      expect(profileUpdate.status).toBe(200);
      expect(profileUpdate.body.user.email).toBe(realEmail);
      expect(profileUpdate.body.profile.allergens).toEqual(["dairy"]);

      const addrRes = await request(app)
        .put("/api/profile/address")
        .set("Authorization", `Bearer ${token}`)
        .send({
          label: "Work",
          city: "Mumbai",
          addressLine: "BKC Tower 2, Bandra East",
        });
      expect(addrRes.status).toBe(200);
      expect(addrRes.body.addresses.length).toBe(2);
      expect(addrRes.body.defaultAddress.label).toBe("Work");

      const firstAddr = addrRes.body.addresses.find(
        (a: { label: string }) => a.label !== "Work"
      );
      const switchDefault = await request(app)
        .post(`/api/profile/address/${firstAddr.id}/default`)
        .set("Authorization", `Bearer ${token}`);
      expect(switchDefault.status).toBe(200);
      expect(switchDefault.body.defaultAddress.id).toBe(firstAddr.id);

      const delAddr = await request(app)
        .delete(`/api/profile/address/${firstAddr.id}`)
        .set("Authorization", `Bearer ${token}`);
      expect(delAddr.status).toBe(200);
      expect(delAddr.body.addresses.length).toBe(1);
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
