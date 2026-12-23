import crypto from "node:crypto";
import bcrypt from "bcryptjs";
import jwt, { type SignOptions } from "jsonwebtoken";
import { z } from "zod";
import { getPrisma } from "../db/prisma.js";
import {
  DIET_TYPES,
  normalizeAllergens,
  type DietType,
} from "../safety/index.js";
import {
  CITY_CENTRES,
  SUPPORTED_CITIES,
  type SupportedCity,
} from "./cities.js";
import { DomainError } from "./errors.js";

export interface JwtPayloadData {
  sub: string;
  isEval: boolean;
}

export function assertJwtSecret(): string {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.trim().length < 16) {
    throw new Error(
      "JWT_SECRET environment variable is required (minimum 16 characters)."
    );
  }
  return secret;
}

export function signAuthToken(payload: {
  userId: string;
  isEval: boolean;
}): string {
  const secret = assertJwtSecret();
  const expiresIn = (process.env.JWT_EXPIRES_IN ||
    "7d") as SignOptions["expiresIn"];
  return jwt.sign({ sub: payload.userId, isEval: payload.isEval }, secret, {
    expiresIn,
  });
}

export function verifyAuthToken(token: string): JwtPayloadData {
  const secret = assertJwtSecret();
  try {
    const decoded = jwt.verify(token, secret) as jwt.JwtPayload & {
      isEval?: boolean;
    };
    if (!decoded || typeof decoded.sub !== "string") {
      throw new DomainError("UNAUTHORIZED", "Invalid authentication token.");
    }
    return {
      sub: decoded.sub,
      isEval: Boolean(decoded.isEval),
    };
  } catch (err) {
    if (err instanceof DomainError) throw err;
    throw new DomainError(
      "UNAUTHORIZED",
      "Invalid or expired authentication token."
    );
  }
}

export const SignupInputSchema = z.object({
  email: z.string().trim().email().optional(),
  password: z.string().min(6).max(128),
  name: z.string().trim().min(1).max(80).default("Guest"),
  city: z.enum(SUPPORTED_CITIES).default("Bengaluru"),
  diet: z.enum(DIET_TYPES).default("nonveg"),
  allergens: z.array(z.string()).default([]),
  defaultBudget: z.number().int().positive().nullable().optional(),
});

export const LoginInputSchema = z
  .object({
    email: z.string().trim().min(1).optional(),
    identifier: z.string().trim().min(1).optional(),
    password: z.string().min(1),
  })
  .refine((d) => Boolean(d.email || d.identifier), {
    message: "Name or email is required.",
  });

export const EvalTokenInputSchema = z.object({
  diet: z.enum(DIET_TYPES),
  allergens: z.array(z.string()).default([]),
  city: z.enum(SUPPORTED_CITIES),
  budget: z.number().int().positive().optional(),
});

export const UpdateProfileInputSchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  email: z.string().trim().email().optional(),
  diet: z.enum(DIET_TYPES).optional(),
  allergens: z.array(z.string()).optional(),
  defaultBudget: z.number().int().positive().nullable().optional(),
});

export const UpsertAddressInputSchema = z.object({
  label: z.string().trim().min(1).max(40).default("Home"),
  city: z.enum(SUPPORTED_CITIES),
  addressLine: z.string().trim().min(3).max(200).optional(),
  lat: z.number().finite().optional(),
  lng: z.number().finite().optional(),
});

export interface UserContext {
  user: {
    id: string;
    email: string;
    name: string;
    isEval: boolean;
  };
  profile: {
    diet: DietType;
    allergens: string[];
    defaultBudget: number | null;
  };
  defaultAddress: {
    id: string;
    label: string;
    city: SupportedCity;
    addressLine: string;
    lat: number;
    lng: number;
  };
  addresses: Array<{
    id: string;
    label: string;
    city: SupportedCity;
    addressLine: string;
    lat: number;
    lng: number;
    isDefault: boolean;
  }>;
}

const USER_CTX_CACHE_TTL_MS = 30_000;
const userContextCache = new Map<
  string,
  { expiresAt: number; value: UserContext }
>();

export function invalidateUserContextCache(userId: string): void {
  userContextCache.delete(userId);
}

function setUserContextCache(userId: string, value: UserContext): void {
  userContextCache.set(userId, {
    expiresAt: Date.now() + USER_CTX_CACHE_TTL_MS,
    value,
  });
}

export async function signupUser(rawInput: unknown): Promise<{
  token: string;
  user: UserContext;
}> {
  const input = SignupInputSchema.parse(rawInput);
  const prisma = getPrisma();

  let normalizedEmail: string;
  if (input.email) {
    normalizedEmail = input.email.toLowerCase();
    const existing = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });
    if (existing) {
      throw new DomainError("CONFLICT", "An account with this email already exists.");
    }
  } else {
    const existingByName = await prisma.user.findFirst({
      where: {
        isEval: false,
        name: { equals: input.name, mode: "insensitive" },
      },
      select: { id: true },
    });
    if (existingByName) {
      throw new DomainError(
        "CONFLICT",
        "An account with this name already exists. Please sign in or use a different name."
      );
    }
    const slug =
      input.name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "member";
    normalizedEmail = `${slug}-${crypto.randomBytes(3).toString("hex")}@member.twiggy.local`;
  }

  const passwordHash = await bcrypt.hash(input.password, 10);
  const normalizedAllergens = normalizeAllergens(input.allergens);
  const centre = CITY_CENTRES[input.city];

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email: normalizedEmail,
        passwordHash,
        name: input.name,
        isEval: false,
      },
    });

    const profile = await tx.profile.create({
      data: {
        userId: user.id,
        diet: input.diet,
        allergens: normalizedAllergens,
        defaultBudget: input.defaultBudget ?? null,
      },
    });

    const address = await tx.address.create({
      data: {
        userId: user.id,
        label: "Home",
        city: input.city,
        addressLine: centre.addressLine,
        lat: centre.lat,
        lng: centre.lng,
        isDefault: true,
      },
    });

    await tx.cart.create({
      data: { userId: user.id },
    });

    return { user, profile, address };
  }, { maxWait: 10000, timeout: 20000 });

  const token = signAuthToken({ userId: created.user.id, isEval: false });
  const context: UserContext = {
    user: {
      id: created.user.id,
      email: created.user.email,
      name: created.user.name,
      isEval: created.user.isEval,
    },
    profile: {
      diet: created.profile.diet as DietType,
      allergens: created.profile.allergens,
      defaultBudget: created.profile.defaultBudget,
    },
    defaultAddress: {
      id: created.address.id,
      label: created.address.label,
      city: created.address.city as SupportedCity,
      addressLine: created.address.addressLine,
      lat: created.address.lat,
      lng: created.address.lng,
    },
    addresses: [
      {
        id: created.address.id,
        label: created.address.label,
        city: created.address.city as SupportedCity,
        addressLine: created.address.addressLine,
        lat: created.address.lat,
        lng: created.address.lng,
        isDefault: created.address.isDefault,
      },
    ],
  };
  setUserContextCache(created.user.id, context);
  return { token, user: context };
}

export async function loginUser(rawInput: unknown): Promise<{
  token: string;
  user: UserContext;
}> {
  const input = LoginInputSchema.parse(rawInput);
  const prisma = getPrisma();
  const rawIdentifier = (input.identifier ?? input.email ?? "").trim();

  const user = rawIdentifier.includes("@")
    ? await prisma.user.findUnique({
        where: { email: rawIdentifier.toLowerCase() },
      })
    : await prisma.user.findFirst({
        where: {
          isEval: false,
          name: { equals: rawIdentifier, mode: "insensitive" },
        },
      });

  if (!user || user.isEval) {
    throw new DomainError("UNAUTHORIZED", "Invalid name/email or password.");
  }

  const valid = await bcrypt.compare(input.password, user.passwordHash);
  if (!valid) {
    throw new DomainError("UNAUTHORIZED", "Invalid name/email or password.");
  }

  const token = signAuthToken({ userId: user.id, isEval: false });
  const context = await getUserContext(user.id);
  return { token, user: context };
}

export async function createEvalUserToken(rawInput: unknown): Promise<{
  token: string;
  userId: string;
}> {
  const input = EvalTokenInputSchema.parse(rawInput);
  const prisma = getPrisma();
  const normalizedAllergens = normalizeAllergens(input.allergens);
  const centre = CITY_CENTRES[input.city];
  const syntheticEmail = `eval-${crypto.randomUUID()}@eval.twiggy.local`;
  // Unusable random hash for isolated eval accounts
  const dummyHash = await bcrypt.hash(crypto.randomBytes(24).toString("hex"), 4);

  const created = await prisma.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: {
        email: syntheticEmail,
        passwordHash: dummyHash,
        name: "Eval User",
        isEval: true,
      },
    });

    const profile = await tx.profile.create({
      data: {
        userId: user.id,
        diet: input.diet,
        allergens: normalizedAllergens,
        defaultBudget: input.budget ?? null,
      },
    });

    const address = await tx.address.create({
      data: {
        userId: user.id,
        label: "City Centre",
        city: input.city,
        addressLine: centre.addressLine,
        lat: centre.lat,
        lng: centre.lng,
        isDefault: true,
      },
    });

    await tx.cart.create({
      data: { userId: user.id },
    });

    return { user, profile, address };
  }, { maxWait: 10000, timeout: 20000 });

  setUserContextCache(created.user.id, {
    user: {
      id: created.user.id,
      email: created.user.email,
      name: created.user.name,
      isEval: created.user.isEval,
    },
    profile: {
      diet: created.profile.diet as DietType,
      allergens: created.profile.allergens,
      defaultBudget: created.profile.defaultBudget,
    },
    defaultAddress: {
      id: created.address.id,
      label: created.address.label,
      city: created.address.city as SupportedCity,
      addressLine: created.address.addressLine,
      lat: created.address.lat,
      lng: created.address.lng,
    },
    addresses: [
      {
        id: created.address.id,
        label: created.address.label,
        city: created.address.city as SupportedCity,
        addressLine: created.address.addressLine,
        lat: created.address.lat,
        lng: created.address.lng,
        isDefault: created.address.isDefault,
      },
    ],
  });

  const token = signAuthToken({ userId: created.user.id, isEval: true });
  return { token, userId: created.user.id };
}

export async function getUserContext(userId: string): Promise<UserContext> {
  const cached = userContextCache.get(userId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  const prisma = getPrisma();
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      profile: true,
      addresses: {
        orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
      },
    },
  });

  if (!user || !user.profile) {
    throw new DomainError("UNAUTHORIZED", "Authenticated user not found.");
  }

  const defaultAddr =
    user.addresses.find((a) => a.isDefault) ?? user.addresses[0];
  let result: UserContext;
  if (!defaultAddr) {
    const fallback = CITY_CENTRES.Bengaluru;
    result = {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        isEval: user.isEval,
      },
      profile: {
        diet: user.profile.diet as DietType,
        allergens: user.profile.allergens,
        defaultBudget: user.profile.defaultBudget,
      },
      defaultAddress: {
        id: "default",
        label: "City Centre",
        city: fallback.city,
        addressLine: fallback.addressLine,
        lat: fallback.lat,
        lng: fallback.lng,
      },
      addresses: [],
    };
  } else {
    result = {
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        isEval: user.isEval,
      },
      profile: {
        diet: user.profile.diet as DietType,
        allergens: user.profile.allergens,
        defaultBudget: user.profile.defaultBudget,
      },
      defaultAddress: {
        id: defaultAddr.id,
        label: defaultAddr.label,
        city: defaultAddr.city as SupportedCity,
        addressLine: defaultAddr.addressLine,
        lat: defaultAddr.lat,
        lng: defaultAddr.lng,
      },
      addresses: user.addresses.map((a) => ({
        id: a.id,
        label: a.label,
        city: a.city as SupportedCity,
        addressLine: a.addressLine,
        lat: a.lat,
        lng: a.lng,
        isDefault: a.isDefault,
      })),
    };
  }

  setUserContextCache(userId, result);
  return result;
}

export async function updateUserProfile(
  userId: string,
  rawInput: unknown
): Promise<UserContext> {
  const input = UpdateProfileInputSchema.parse(rawInput);
  const prisma = getPrisma();

  await prisma.$transaction(async (tx) => {
    const userUpdates: { name?: string; email?: string } = {};
    if (input.name !== undefined) userUpdates.name = input.name;
    if (input.email !== undefined) {
      const nextEmail = input.email.toLowerCase();
      const dup = await tx.user.findFirst({
        where: { email: nextEmail, id: { not: userId } },
        select: { id: true },
      });
      if (dup) {
        throw new DomainError("CONFLICT", "This email is already in use by another account.");
      }
      userUpdates.email = nextEmail;
    }

    if (Object.keys(userUpdates).length > 0) {
      await tx.user.update({
        where: { id: userId },
        data: userUpdates,
      });
    }

    const profileData: {
      diet?: DietType;
      allergens?: string[];
      defaultBudget?: number | null;
    } = {};
    if (input.diet !== undefined) profileData.diet = input.diet;
    if (input.allergens !== undefined) {
      profileData.allergens = normalizeAllergens(input.allergens);
    }
    if (input.defaultBudget !== undefined) {
      profileData.defaultBudget = input.defaultBudget;
    }

    if (Object.keys(profileData).length > 0) {
      await tx.profile.update({
        where: { userId },
        data: profileData,
      });
    }
  }, { maxWait: 10000, timeout: 20000 });

  invalidateUserContextCache(userId);
  return getUserContext(userId);
}

export async function upsertUserAddress(
  userId: string,
  rawInput: unknown
): Promise<UserContext> {
  const input = UpsertAddressInputSchema.parse(rawInput);
  const prisma = getPrisma();
  const centre = CITY_CENTRES[input.city];
  const lat = input.lat ?? centre.lat;
  const lng = input.lng ?? centre.lng;
  const addressLine = input.addressLine ?? centre.addressLine;

  await prisma.$transaction(async (tx) => {
    await tx.address.updateMany({
      where: { userId },
      data: { isDefault: false },
    });

    await tx.address.create({
      data: {
        userId,
        label: input.label,
        city: input.city,
        addressLine,
        lat,
        lng,
        isDefault: true,
      },
    });
  }, { maxWait: 10000, timeout: 20000 });

  invalidateUserContextCache(userId);
  return getUserContext(userId);
}

export async function setDefaultUserAddress(
  userId: string,
  addressId: string
): Promise<UserContext> {
  const prisma = getPrisma();
  const target = await prisma.address.findFirst({
    where: { id: addressId, userId },
  });
  if (!target) {
    throw new DomainError("NOT_FOUND", "Address not found.");
  }

  await prisma.$transaction(async (tx) => {
    await tx.address.updateMany({
      where: { userId },
      data: { isDefault: false },
    });
    await tx.address.update({
      where: { id: addressId },
      data: { isDefault: true },
    });
  }, { maxWait: 10000, timeout: 20000 });

  invalidateUserContextCache(userId);
  return getUserContext(userId);
}

export async function deleteUserAddress(
  userId: string,
  addressId: string
): Promise<UserContext> {
  const prisma = getPrisma();
  const all = await prisma.address.findMany({
    where: { userId },
    orderBy: [{ isDefault: "desc" }, { createdAt: "asc" }],
  });
  const target = all.find((a) => a.id === addressId);
  if (!target) {
    throw new DomainError("NOT_FOUND", "Address not found.");
  }
  if (all.length <= 1) {
    throw new DomainError(
      "VALIDATION_ERROR",
      "At least one delivery address is required."
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.address.delete({ where: { id: addressId } });
    if (target.isDefault) {
      const replacement = all.find((a) => a.id !== addressId);
      if (replacement) {
        await tx.address.update({
          where: { id: replacement.id },
          data: { isDefault: true },
        });
      }
    }
  }, { maxWait: 10000, timeout: 20000 });

  invalidateUserContextCache(userId);
  return getUserContext(userId);
}
