import { SHADOW_ALLOWANCE } from "@clash/shared";
import type { PrismaClient } from "../generated/prisma/client.js";

/** gives a test account an empty bag; without this every new player starts with a wooden sword */
export const emptyBag = (prisma: PrismaClient, userId: string) =>
  prisma.inventoryContainer.create({ data: { userId, scope: "PUBLIC", scopeId: "public", shadow: SHADOW_ALLOWANCE } });
