import { randomUUID } from "node:crypto";
import type { PrismaClient } from "../../generated/prisma/client.js";
import {
  BASE_INVENTORY_SLOTS,
  CONTENT_VERSION,
  CRAFTING_RECIPES,
  INVENTORY_SLOTS,
  ITEM_DEFINITIONS,
  NPC_TRADE_COOLDOWN_MS,
  SHADOW_ALLOWANCE, SHOP_STOCK_LIMIT, WORLD_SHOPS,
  canEquipInSlot,
  deriveLoadoutStats,
  loadoutVitalLimits,
  getRecipeIngredients,
  matchCraftingGrid,
  upgradeStepForItem,
  type EquipmentSlotName,
  type EquippedItems,
  type InventoryScope,
  type InventorySlotItem,
  type InventorySnapshot,
  type ItemId,
  type ResourceNodeDef,
} from "@clash/shared";
import { HttpError } from "../http-error.js";

type TxClient = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];
export type StockChange = { shopId: string; itemId: ItemId; delta: number; minimum?: number };
export type StockRow = { shopId: string; itemId: string; quantity: number; revision: number };

function assertScope(scope: InventoryScope, scopeId: string) {
  if (
    scope === "PUBLIC" &&
    scopeId !== "public" &&
    scopeId !== "storage"
  )
    throw new HttpError(
      403,
      "SCOPE_MISMATCH",
      "Public inventory requires the public or storage scope identifier.",
    );
  if (
    scope === "MATCH" &&
    (!scopeId || scopeId === "public" || scopeId === "storage")
  )
    throw new HttpError(
      403,
      "SCOPE_MISMATCH",
      "Match inventory requires an isolated match identifier.",
    );
}

export class InventoryService {
  private legendaryCache = new Map<string, { until: number; value: Promise<string[]> }>();
  legendaryClaims(scopeId: string) {
    const previous = this.legendaryCache.get(scopeId);
    if (previous && previous.until > Date.now()) return previous.value;
    const value = this.prisma.resourceNodeClaim.findMany({ where: { worldId: `legendary:${scopeId}`, claimEpoch: 1 }, select: { nodeId: true } }).then((rows) => rows.map((r) => r.nodeId));
    this.legendaryCache.set(scopeId, { until: Date.now() + 500, value });
    return value;
  }
  async spendThrownPotion(userId: string, scope: InventoryScope, scopeId: string, stackId: string, requestId: string, expectedRevision: number) {
    return this.runSerializable(async (tx) => {
      const existing = await tx.inventoryOperation.findUnique({ where: { userId_scopeId_requestId: { userId, scopeId, requestId } } });
      if (existing) return { snapshot: await this.loadSnapshotTx(tx, userId, scope, scopeId), replayed: true };
      const container = await this.ensureContainerTx(tx, userId, scope, scopeId);
      if (container.locked || container.revision !== expectedRevision) throw new HttpError(409, "INVENTORY_CHANGED", "Your inventory changed. Try again.");
      const stack = container.stacks.find((s) => s.id === stackId);
      if (!stack || ITEM_DEFINITIONS[stack.definitionId as ItemId].category !== "consumable" || !container.equipment.some((e) => e.slot === "offhand" && e.itemStackId === stackId)) throw new HttpError(409, "NOT_HELD", "Hold a potion in your left hand first.");
      if (stack.quantity === 1) await tx.itemStack.delete({ where: { id: stackId } });
      else await tx.itemStack.update({ where: { id: stackId }, data: { quantity: { decrement: 1 } } });
      await tx.inventoryContainer.update({ where: { id: container.id }, data: { revision: { increment: 1 } } });
      await tx.inventoryOperation.create({ data: { userId, scope, scopeId, requestId, operation: "potion.throw", resultingRevision: container.revision + 1, outcome: { stackId } } });
      return { snapshot: await this.loadSnapshotTx(tx, userId, scope, scopeId), replayed: false };
    });
  }
  async nextCivicTradeAt(userId: string, npcId: string) {
    const last = await this.prisma.inventoryOperation.findFirst({
      where: { userId, operation: `civic.job.${npcId}` }, orderBy: { createdAt: "desc" }, select: { createdAt: true },
    });
    return last ? last.createdAt.getTime() + NPC_TRADE_COOLDOWN_MS : 0;
  }
  async openMarket(shard: number) {
    await this.prisma.marketStock.createMany({
      data: WORLD_SHOPS.flatMap((shop) => shop.offers.map((offer) => ({ shard, shopId: shop.id, itemId: offer.item, quantity: offer.openingStock }))),
      skipDuplicates: true,
    });
    return this.prisma.marketStock.findMany({ where: { shard } });
  }

  private async changeStock(tx: TxClient, shard: number, change: StockChange) {
    const { shopId, itemId, delta, minimum = 0 } = change;
    const row = await tx.marketStock.updateManyAndReturn({
      where: { shard, shopId, itemId, quantity: { gte: Math.max(0, minimum - delta), lte: Math.min(SHOP_STOCK_LIMIT, SHOP_STOCK_LIMIT - delta) } },
      data: { quantity: { increment: delta }, revision: { increment: 1 } },
    });
    if (!row[0]) throw new HttpError(409, "STOCK_CHANGED", delta < 0 ? "This item is out of stock." : "The shop has no room for more of this item.");
    return row[0];
  }

  async supplyMarket(shard: number, changes: readonly StockChange[]): Promise<StockRow[] | null> {
    try {
      return await this.runSerializable(async (tx) => {
        const rows = [];
        for (const change of changes) rows.push(await this.changeStock(tx, shard, change));
        return rows;
      });
    } catch (error) {
      if (error instanceof HttpError && error.code === "STOCK_CHANGED") return null;
      throw error;
    }
  }

  async civicExchange(params: {
    userId: string; scope: InventoryScope; scopeId: string; requestId: string;
    npcId: string; expectedRevision: number; item: ItemId; quantity: number;
    reward: ItemId; rewardQuantity: number; now: number; cooldownMs: number;
    claimId?: string;
    market?: { shard: number; buy: boolean; price: number };
  }) {
    return this.runSerializable(async (tx) => {
      const existing = await tx.inventoryOperation.findUnique({ where: {
        userId_scopeId_requestId: { userId: params.userId, scopeId: params.scopeId, requestId: params.requestId },
      } });
      if (existing) return { snapshot: await this.loadSnapshotTx(tx, params.userId, params.scope, params.scopeId), replayed: true };
      const market = params.market;
      const operation = params.claimId ? `civic.loot.${params.claimId}` : market ? `market.${market.buy ? "buy" : "sell"}.${params.npcId}` : `civic.job.${params.npcId}`;
      const recent = market && !params.claimId ? null : await tx.inventoryOperation.findFirst({ where: {
        userId: params.userId, operation,
        ...(params.claimId ? {} : { createdAt: { gte: new Date(params.now - Math.max(params.cooldownMs, NPC_TRADE_COOLDOWN_MS)) } }),
      } });
      if (recent && params.claimId) return { snapshot: await this.loadSnapshotTx(tx, params.userId, params.scope, params.scopeId), replayed: true };
      if (recent) throw new HttpError(409, "JOB_COOLDOWN", "You can trade with this person once every 24 hours. Try another trader.");
      const container = await this.ensureContainerTx(tx, params.userId, params.scope, params.scopeId);
      if (container.locked || container.revision !== params.expectedRevision)
        throw new HttpError(409, "INVENTORY_CHANGED", "Your inventory changed. Try again.");
      const shadowChange = market ? market.price * (market.buy ? -1 : 1) : 0;
      if (container.shadow + shadowChange < 0) throw new HttpError(409, "INSUFFICIENT_SHADOW", `You need ${market!.price} Shadow.`);
      const stock = market ? await this.changeStock(tx, market.shard, {
        shopId: params.npcId, itemId: market.buy ? params.reward : params.item,
        delta: market.buy ? -params.rewardQuantity : params.quantity,
      }) : undefined;
      const snapshot = this.formatSnapshot(container);
      const equipped = new Set(container.equipment.map((e) => e.itemStackId));
      const stacks = container.stacks.map((s) => ({ ...s }));
      let needed = params.quantity;
      for (const stack of stacks) {
        if (stack.definitionId !== params.item || equipped.has(stack.id) || (market && (stack.upgradeLevel ?? 1) > 1)) continue;
        const take = Math.min(needed, stack.quantity);
        stack.quantity -= take; needed -= take;
      }
      if (needed) throw new HttpError(409, params.claimId ? "TREASURE_LOCKED" : "MISSING_SUPPLIES", params.claimId ? "This chest needs its own key." : `Bring ${params.quantity} ${ITEM_DEFINITIONS[params.item].name}.`);
      for (const stack of stacks) {
        const original = container.stacks.find((s) => s.id === stack.id)!;
        if (!stack.quantity) await tx.itemStack.delete({ where: { id: stack.id } });
        else if (original.quantity !== stack.quantity) await tx.itemStack.update({ where: { id: stack.id }, data: { quantity: stack.quantity } });
      }
      let remaining = params.rewardQuantity;
      const max = ITEM_DEFINITIONS[params.reward].maxStack;
      for (const stack of stacks) {
        if (!stack.quantity || stack.definitionId !== params.reward || equipped.has(stack.id)) continue;
        const add = Math.min(remaining, max - stack.quantity);
        if (add) await tx.itemStack.update({ where: { id: stack.id }, data: { quantity: stack.quantity + add } });
        remaining -= add;
      }
      const occupied = new Set(stacks.filter((s) => s.quantity).map((s) => s.slot));
      for (let slot = 0; remaining && slot < snapshot.capacity; slot++) {
        if (occupied.has(slot)) continue;
        const add = Math.min(remaining, max);
        await tx.itemStack.create({ data: { containerId: container.id, slot, definitionId: params.reward, quantity: add } });
        remaining -= add;
      }
      if (remaining) throw new HttpError(409, "BAG_FULL", "Make room for the trade reward first.");
      await tx.inventoryContainer.update({ where: { id: container.id }, data: { revision: { increment: 1 }, ...(market ? { shadow: { increment: shadowChange } } : {}) } });
      await tx.inventoryOperation.create({ data: {
        userId: params.userId, scope: params.scope, scopeId: params.scopeId, requestId: params.requestId,
        operation, resultingRevision: container.revision + 1,
        outcome: { npcId: params.npcId, completedAt: params.now },
      } });
      return { snapshot: await this.loadSnapshotTx(tx, params.userId, params.scope, params.scopeId), replayed: false, stock };
    });
  }
  private seeded = false;
  constructor(readonly prisma: PrismaClient) {}

  async ensureCatalog() {
    if (this.seeded) return;
    for (const def of Object.values(ITEM_DEFINITIONS)) {
      await this.prisma.itemDefinition.upsert({
        where: { id: def.id },
        create: {
          id: def.id,
          contentVersion: CONTENT_VERSION,
          name: def.name,
          category: def.category,
          rarity: def.rarity,
          maxStack: def.maxStack,
          equipmentSlot: def.equipmentSlot,
          stats: { ...def.stats },
        },
        update: {
          contentVersion: CONTENT_VERSION,
          name: def.name,
          category: def.category,
          rarity: def.rarity,
          maxStack: def.maxStack,
          equipmentSlot: def.equipmentSlot,
          stats: { ...def.stats },
        },
      });
    }
    this.seeded = true;
  }

  /** clothes last seen on each player, so a match, whose bag starts empty, does not undress them */
  private readonly worn = new Map<string, ItemId | null>();
  private formatSnapshot(container: {
    id: string;
    userId: string;
    scope: string;
    scopeId: string;
    revision: number;
    locked: boolean;
    shadow?: number;
    stacks: { id: string; slot: number; definitionId: string; quantity: number; upgradeLevel?: number }[];
    equipment: { slot: string; itemStackId: string }[];
  }): InventorySnapshot {
    const items: InventorySlotItem[] = container.stacks
      .filter((s) => s.slot >= 0 && s.slot < INVENTORY_SLOTS)
      .sort((a, b) => a.slot - b.slot)
      .map((s) => ({
        id: s.id,
        slot: s.slot,
        definitionId: s.definitionId as ItemId,
        quantity: s.quantity,
        upgradeLevel: s.upgradeLevel ?? 1,
      }));
    const equipment: EquippedItems = {
      weapon:
        container.equipment.find((e) => e.slot === "weapon")?.itemStackId ??
        null,
      offhand:
        container.equipment.find((e) => e.slot === "offhand")?.itemStackId ??
        null,
      helmet:
        container.equipment.find((e) => e.slot === "helmet")?.itemStackId ??
        null,
      chest:
        container.equipment.find((e) => e.slot === "chest")?.itemStackId ??
        null,
      pants:
        container.equipment.find((e) => e.slot === "pants")?.itemStackId ??
        null,
      bag:
        container.equipment.find((e) => e.slot === "bag")?.itemStackId ?? null,
      outfit:
        container.equipment.find((e) => e.slot === "outfit")?.itemStackId ?? null,
    };
    const { publicEquipment, stats, capacity } = deriveLoadoutStats(
      items,
      equipment,
    );
    if (container.scope === "MATCH") publicEquipment.outfit ??= this.worn.get(container.userId) ?? null;
    else if (container.scopeId === "public") this.worn.set(container.userId, publicEquipment.outfit);
    return {
      containerId: container.id,
      scope: container.scope as InventoryScope,
      scopeId: container.scopeId,
      revision: container.revision,
      capacity,
      locked: container.locked,
      ...(container.scope === "PUBLIC" ? { shadow: container.shadow ?? 0 } : {}),
      items,
      equipment,
      publicEquipment,
      stats,
    };
  }

  private async ensureContainerTx(
    tx: TxClient,
    userId: string,
    scope: InventoryScope,
    scopeId: string,
  ) {
    assertScope(scope, scopeId);
    const first = scope === "PUBLIC" && scopeId === "public", sword = randomUUID();
    return tx.inventoryContainer.upsert({
      where: {
        userId_scope_scopeId: { userId, scope, scopeId },
      },
      create: {
        userId,
        scope,
        scopeId,
        revision: 0,
        locked: false,
        shadow: scope === "PUBLIC" ? SHADOW_ALLOWANCE : 0,
        // everybody sets out with a wooden sword in hand
        ...(first ? {
          stacks: { create: { id: sword, slot: 0, definitionId: "wooden_sword", quantity: 1 } },
          equipment: { create: { slot: "weapon", itemStackId: sword } },
        } : {}),
      },
      update: {},
      include: {
        stacks: { orderBy: { slot: "asc" } },
        equipment: true,
      },
    });
  }

  private async loadSnapshotTx(
    tx: TxClient,
    userId: string,
    scope: InventoryScope,
    scopeId: string,
  ): Promise<InventorySnapshot> {
    const container = await this.ensureContainerTx(tx, userId, scope, scopeId);
    return this.formatSnapshot(container);
  }

  private async runSerializable<T>(fn: (tx: TxClient) => Promise<T>): Promise<T> {
    await this.ensureCatalog();
    for (let attempt = 0; attempt < 6; attempt++) {
      try {
        return await this.prisma.$transaction(fn, {
          isolationLevel: "Serializable",
        });
      } catch (error) {
        if (error instanceof HttpError) throw error;
        const code =
          error && typeof error === "object" && "code" in error
            ? String(error.code)
            : "";
        if ((code === "P2034" || code === "40001") && attempt < 5) {
          await new Promise((resolve) => setTimeout(resolve, 25 * 2 ** attempt));
          continue;
        }
        throw error;
      }
    }
    throw new HttpError(
      409,
      "TRANSACTION_CONFLICT",
      "Inventory is busy. Please try again.",
    );
  }

  async getOrCreateSnapshot(
    userId: string,
    scope: InventoryScope = "PUBLIC",
    scopeId = "public",
  ): Promise<InventorySnapshot> {
    await this.ensureCatalog();
    return this.loadSnapshotTx(this.prisma, userId, scope, scopeId);
  }

  /**
   * Phase 5 preparation: allocates an isolated empty MATCH container for a survival match.
   * Never imports public gear or stacks into a match container.
   */
  async createIsolatedMatchContainer(
    userId: string,
    matchId: string,
  ): Promise<InventorySnapshot> {
    assertScope("MATCH", matchId);
    return this.getOrCreateSnapshot(userId, "MATCH", matchId);
  }

  async gatherNode(params: {
    userId: string;
    worldId: string;
    scope?: InventoryScope;
    scopeId?: string;
    node: ResourceNodeDef;
    claimEpoch: number;
    requestId: string;
    expectedInventoryRevision: number;
    respawnAt: number;
  }): Promise<{
    snapshot: InventorySnapshot;
    resultingRevision: number;
    replayed: boolean;
  }> {
    const {
      userId,
      worldId,
      scope = "PUBLIC",
      scopeId = "public",
      node,
      claimEpoch,
      requestId,
      expectedInventoryRevision,
      respawnAt,
    } = params;
    assertScope(scope, scopeId);
    return this.runSerializable(async (tx) => {
      const existing = await tx.inventoryOperation.findUnique({
        where: {
          userId_scopeId_requestId: { userId, scopeId, requestId },
        },
      });
      if (existing) {
        return {
          snapshot: await this.loadSnapshotTx(tx, userId, scope, scopeId),
          resultingRevision: existing.resultingRevision,
          replayed: true,
        };
      }
      const alreadyClaimed = await tx.resourceNodeClaim.findUnique({
        where: {
          worldId_nodeId_claimEpoch: {
            worldId,
            nodeId: node.id,
            claimEpoch,
          },
        },
      });
      if (alreadyClaimed)
        throw new HttpError(
          409,
          "NODE_UNAVAILABLE",
          "That resource was already collected.",
        );

      const container = await this.ensureContainerTx(
        tx,
        userId,
        scope,
        scopeId,
      );
      if (container.locked)
        throw new HttpError(
          409,
          "INVENTORY_LOCKED",
          "Inventory is locked during transfer.",
        );
      if (container.revision !== expectedInventoryRevision)
        throw new HttpError(
          409,
          "STALE_REVISION",
          "Inventory changed. Try collecting again.",
        );

      const loot = node.loot ?? [{ definitionId: node.definitionId, quantity: node.quantity }];
      for (const [index, reward] of loot.entries()) {
        const lootContainer = index === 0 ? container : await this.ensureContainerTx(tx, userId, scope, scopeId);
        const def = ITEM_DEFINITIONS[reward.definitionId];
        if (!def)
          throw new HttpError(422, "UNKNOWN_ITEM", "Unknown item definition.");

        let remaining = reward.quantity;
        const stackUpdates: { id: string; nextQuantity: number }[] = [];
        for (const stack of lootContainer.stacks) {
          if (remaining <= 0) break;
          if (
            stack.definitionId === def.id &&
            stack.slot >= 0 &&
            stack.quantity < def.maxStack
          ) {
            const add = Math.min(remaining, def.maxStack - stack.quantity);
            stackUpdates.push({ id: stack.id, nextQuantity: stack.quantity + add });
            remaining -= add;
          }
        }

        const capacity = this.formatSnapshot(lootContainer).capacity;
        const occupied = new Set(lootContainer.stacks.map((s) => s.slot));
        const newStacks: { slot: number; quantity: number }[] = [];
        for (let slot = 0; slot < capacity && remaining > 0; slot++) {
          if (occupied.has(slot)) continue;
          const add = Math.min(remaining, def.maxStack);
          newStacks.push({ slot, quantity: add });
          remaining -= add;
        }

        if (remaining > 0)
          throw new HttpError(
            409,
            "INVENTORY_FULL",
            "Your inventory is full. Free a slot before collecting.",
          );

        for (const u of stackUpdates)
          await tx.itemStack.update({
            where: { id: u.id },
            data: { quantity: u.nextQuantity },
          });
        for (const n of newStacks)
          await tx.itemStack.create({
            data: {
              containerId: container.id,
              slot: n.slot,
              definitionId: def.id,
              quantity: n.quantity,
            },
          });

      }

      const def = ITEM_DEFINITIONS[node.definitionId];
      const nextRevision = container.revision + 1;
      await tx.inventoryContainer.update({
        where: { id: container.id },
        data: { revision: nextRevision },
      });
      if (scope === "PUBLIC")
        await tx.worldSave.updateMany({
          where: { userId },
          data: { inventoryRevision: nextRevision },
        });
      const op = await tx.inventoryOperation.create({
        data: {
          userId,
          scope,
          scopeId,
          requestId,
          operation: "world.interact",
          resultingRevision: nextRevision,
          outcome: {
            nodeId: node.id,
            definitionId: def.id,
            quantity: node.quantity,
            respawnAt,
          },
        },
      });
      await tx.resourceNodeClaim.create({
        data: {
          worldId,
          nodeId: node.id,
          claimEpoch,
          userId,
          operationId: op.id,
          definitionId: def.id,
          quantity: node.quantity,
          respawnAt: new Date(respawnAt),
        },
      });

      return {
        snapshot: await this.loadSnapshotTx(tx, userId, scope, scopeId),
        resultingRevision: nextRevision,
        replayed: false,
      };
    }).finally(() => { if (node.legendary) this.legendaryCache.delete(scopeId); });
  }

  async moveItem(params: {
    userId: string;
    scope?: InventoryScope;
    scopeId?: string;
    requestId: string;
    fromSlot: number;
    toSlot: number;
    quantity: number;
    expectedRevision: number;
  }): Promise<{
    snapshot: InventorySnapshot;
    resultingRevision: number;
    replayed: boolean;
  }> {
    const {
      userId,
      scope = "PUBLIC",
      scopeId = "public",
      requestId,
      fromSlot,
      toSlot,
      quantity,
      expectedRevision,
    } = params;
    assertScope(scope, scopeId);
    return this.runSerializable(async (tx) => {
      const existing = await tx.inventoryOperation.findUnique({
        where: { userId_scopeId_requestId: { userId, scopeId, requestId } },
      });
      if (existing) {
        return {
          snapshot: await this.loadSnapshotTx(tx, userId, scope, scopeId),
          resultingRevision: existing.resultingRevision,
          replayed: true,
        };
      }
      const container = await this.ensureContainerTx(
        tx,
        userId,
        scope,
        scopeId,
      );
      const capacity = this.formatSnapshot(container).capacity;
      if (
        fromSlot < 0 ||
        fromSlot >= capacity ||
        toSlot < 0 ||
        toSlot >= capacity ||
        fromSlot === toSlot
      )
        throw new HttpError(
          422,
          "INVALID_MOVE",
          "Choose two distinct valid inventory slots.",
        );
      if (container.locked)
        throw new HttpError(
          409,
          "INVENTORY_LOCKED",
          "Inventory is locked during transfer.",
        );
      if (container.revision !== expectedRevision)
        throw new HttpError(
          409,
          "STALE_REVISION",
          "Inventory changed. Please try that move again.",
        );

      const source = container.stacks.find((s) => s.slot === fromSlot);
      if (!source)
        throw new HttpError(404, "SLOT_EMPTY", "That source slot is empty.");
      if (quantity < 1 || quantity > source.quantity)
        throw new HttpError(
          422,
          "INVALID_QUANTITY",
          "Invalid item transfer quantity.",
        );

      const target = container.stacks.find((s) => s.slot === toSlot);
      const sourceDef = ITEM_DEFINITIONS[source.definitionId as ItemId];

      if (!target) {
        if (quantity === source.quantity) {
          await tx.itemStack.update({
            where: { id: source.id },
            data: { slot: toSlot },
          });
        } else {
          await tx.itemStack.update({
            where: { id: source.id },
            data: { quantity: source.quantity - quantity },
          });
          await tx.itemStack.create({
            data: {
              containerId: container.id,
              slot: toSlot,
              definitionId: source.definitionId,
              quantity,
            },
          });
        }
      } else if (
        target.definitionId === source.definitionId &&
        sourceDef.maxStack > 1
      ) {
        if (target.quantity + quantity > sourceDef.maxStack)
          throw new HttpError(
            409,
            "STACK_FULL",
            `That stack cannot exceed ${sourceDef.maxStack}.`,
          );
        await tx.itemStack.update({
          where: { id: target.id },
          data: { quantity: target.quantity + quantity },
        });
        if (quantity === source.quantity) {
          await tx.itemStack.delete({ where: { id: source.id } });
        } else {
          await tx.itemStack.update({
            where: { id: source.id },
            data: { quantity: source.quantity - quantity },
          });
        }
      } else {
        if (quantity !== source.quantity)
          throw new HttpError(
            409,
            "SLOT_OCCUPIED",
            "Cannot split a stack onto an occupied slot.",
          );
        await tx.itemStack.update({
          where: { id: source.id },
          data: { slot: -1 },
        });
        await tx.itemStack.update({
          where: { id: target.id },
          data: { slot: fromSlot },
        });
        await tx.itemStack.update({
          where: { id: source.id },
          data: { slot: toSlot },
        });
      }

      const nextRevision = container.revision + 1;
      await tx.inventoryContainer.update({
        where: { id: container.id },
        data: { revision: nextRevision },
      });
      if (scope === "PUBLIC")
        await tx.worldSave.updateMany({
          where: { userId },
          data: { inventoryRevision: nextRevision },
        });
      await tx.inventoryOperation.create({
        data: {
          userId,
          scope,
          scopeId,
          requestId,
          operation: "inventory.move",
          resultingRevision: nextRevision,
          outcome: { fromSlot, toSlot, quantity },
        },
      });
      return {
        snapshot: await this.loadSnapshotTx(tx, userId, scope, scopeId),
        resultingRevision: nextRevision,
        replayed: false,
      };
    });
  }

  async setEquipment(params: {
    userId: string;
    scope?: InventoryScope;
    scopeId?: string;
    requestId: string;
    equipmentSlot: EquipmentSlotName;
    itemInstanceId: string | null;
    expectedRevision: number;
  }): Promise<{
    snapshot: InventorySnapshot;
    resultingRevision: number;
    replayed: boolean;
  }> {
    const {
      userId,
      scope = "PUBLIC",
      scopeId = "public",
      requestId,
      equipmentSlot,
      itemInstanceId,
      expectedRevision,
    } = params;
    assertScope(scope, scopeId);
    return this.runSerializable(async (tx) => {
      const existing = await tx.inventoryOperation.findUnique({
        where: { userId_scopeId_requestId: { userId, scopeId, requestId } },
      });
      if (existing) {
        return {
          snapshot: await this.loadSnapshotTx(tx, userId, scope, scopeId),
          resultingRevision: existing.resultingRevision,
          replayed: true,
        };
      }
      const container = await this.ensureContainerTx(
        tx,
        userId,
        scope,
        scopeId,
      );
      if (container.locked)
        throw new HttpError(
          409,
          "INVENTORY_LOCKED",
          "Loadout is locked during transfer.",
        );
      if (container.revision !== expectedRevision)
        throw new HttpError(
          409,
          "STALE_REVISION",
          "Inventory changed. Please try equipping again.",
        );

      if (itemInstanceId !== null) {
        const stack = container.stacks.find((s) => s.id === itemInstanceId);
        if (!stack)
          throw new HttpError(
            403,
            "ITEM_NOT_OWNED",
            "That equipment does not belong to this inventory.",
          );
        const def = ITEM_DEFINITIONS[stack.definitionId as ItemId];
        if (!def || !canEquipInSlot(def, equipmentSlot))
          throw new HttpError(
            422,
            "INVALID_EQUIPMENT_SLOT",
            "That item cannot be equipped in that slot.",
          );
        if (equipmentSlot === "bag") {
          const nextCapacity = def.stats.bagSlots ?? BASE_INVENTORY_SLOTS;
          if (container.stacks.some((s) => s.slot >= nextCapacity))
            throw new HttpError(
              409,
              "BAG_IN_USE",
              "Move items out of extra slots before equipping a smaller bag.",
            );
        }
        const source = container.equipment.find((e) => e.itemStackId === stack.id);
        const occupied = container.equipment.find((e) => e.slot === equipmentSlot);
        if (source && source.slot !== equipmentSlot) {
          await tx.equipmentSlot.deleteMany({ where: { containerId: container.id, slot: { in: [source.slot, equipmentSlot] } } });
          if (occupied) {
            const other = container.stacks.find((s) => s.id === occupied.itemStackId)!;
            if (canEquipInSlot(ITEM_DEFINITIONS[other.definitionId as ItemId], source.slot as EquipmentSlotName))
              await tx.equipmentSlot.create({ data: { containerId: container.id, slot: source.slot, itemStackId: occupied.itemStackId } });
          }
        }
        await tx.equipmentSlot.upsert({
          where: {
            containerId_slot: {
              containerId: container.id,
              slot: equipmentSlot,
            },
          },
          create: {
            containerId: container.id,
            slot: equipmentSlot,
            itemStackId: stack.id,
          },
          update: {
            itemStackId: stack.id,
          },
        });
      } else {
        if (
          equipmentSlot === "bag" &&
          container.stacks.some((s) => s.slot >= BASE_INVENTORY_SLOTS)
        )
          throw new HttpError(
            409,
            "BAG_IN_USE",
            "Move items out of extra slots before unequipping your bag.",
          );
        await tx.equipmentSlot.deleteMany({
          where: { containerId: container.id, slot: equipmentSlot },
        });
      }

      const nextRevision = container.revision + 1;
      await tx.inventoryContainer.update({
        where: { id: container.id },
        data: { revision: nextRevision },
      });
      if (scope === "PUBLIC")
        await tx.worldSave.updateMany({
          where: { userId },
          data: { inventoryRevision: nextRevision },
        });
      await tx.inventoryOperation.create({
        data: {
          userId,
          scope,
          scopeId,
          requestId,
          operation: "equipment.set",
          resultingRevision: nextRevision,
          outcome: { equipmentSlot, itemInstanceId },
        },
      });
      return {
        snapshot: await this.loadSnapshotTx(tx, userId, scope, scopeId),
        resultingRevision: nextRevision,
        replayed: false,
      };
    });
  }

  async consumeItem(params: {
    userId: string;
    scope?: InventoryScope;
    scopeId?: string;
    requestId: string;
    stackId: string;
    expectedRevision: number;
    currentHp: number;
  }): Promise<{
    snapshot: InventorySnapshot;
    resultingRevision: number;
    hp: number;
    healHp: number;
    replayed: boolean;
  }> {
    const {
      userId,
      scope = "PUBLIC",
      scopeId = "public",
      requestId,
      stackId,
      expectedRevision,
      currentHp,
    } = params;
    assertScope(scope, scopeId);
    return this.runSerializable(async (tx) => {
      const existing = await tx.inventoryOperation.findUnique({
        where: { userId_scopeId_requestId: { userId, scopeId, requestId } },
      });
      if (existing) {
        const outcome = existing.outcome as { hp?: number; healHp?: number };
        return {
          snapshot: await this.loadSnapshotTx(tx, userId, scope, scopeId),
          resultingRevision: existing.resultingRevision,
          hp: typeof outcome?.hp === "number" ? outcome.hp : currentHp,
          healHp: typeof outcome?.healHp === "number" ? outcome.healHp : 0,
          replayed: true,
        };
      }
      if (currentHp <= 0)
        throw new HttpError(
          409,
          "PLAYER_DEFEATED",
          "Cannot use consumables while defeated.",
        );
      const container = await this.ensureContainerTx(
        tx,
        userId,
        scope,
        scopeId,
      );
      if (container.locked)
        throw new HttpError(
          409,
          "INVENTORY_LOCKED",
          "Consumables are disabled during transfer.",
        );
      if (container.revision !== expectedRevision)
        throw new HttpError(
          409,
          "STALE_REVISION",
          "Inventory changed. Please try using that item again.",
        );

      const stack = container.stacks.find((s) => s.id === stackId);
      if (!stack)
        throw new HttpError(
          404,
          "ITEM_NOT_FOUND",
          "That consumable is no longer in your inventory.",
        );
      const def = ITEM_DEFINITIONS[stack.definitionId as ItemId];
      if (!def || def.category !== "consumable" || def.stats.healHp <= 0)
        throw new HttpError(
          422,
          "NOT_CONSUMABLE",
          "That item cannot be consumed.",
        );

      if (stack.quantity === 1) {
        await tx.itemStack.delete({ where: { id: stack.id } });
      } else {
        await tx.itemStack.update({
          where: { id: stack.id },
          data: { quantity: stack.quantity - 1 },
        });
      }

      const nextHp = Math.min(
        loadoutVitalLimits(this.formatSnapshot(container).stats).maxHp,
        Math.max(1, Math.round(currentHp + def.stats.healHp)),
      );
      const nextRevision = container.revision + 1;
      await tx.inventoryContainer.update({
        where: { id: container.id },
        data: { revision: nextRevision },
      });
      if (scope === "PUBLIC")
        await tx.worldSave.updateMany({
          where: { userId },
          data: { inventoryRevision: nextRevision },
        });
      await tx.inventoryOperation.create({
        data: {
          userId,
          scope,
          scopeId,
          requestId,
          operation: "item.consume",
          resultingRevision: nextRevision,
          outcome: {
            stackId,
            definitionId: def.id,
            healHp: def.stats.healHp,
            hp: nextHp,
          },
        },
      });
      return {
        snapshot: await this.loadSnapshotTx(tx, userId, scope, scopeId),
        resultingRevision: nextRevision,
        hp: nextHp,
        healHp: def.stats.healHp,
        replayed: false,
      };
    });
  }

  async craftItem(params: {
    userId: string;
    scope?: InventoryScope;
    scopeId?: string;
    requestId: string;
    cells: readonly (ItemId | null)[];
    expectedRevision: number;
  }): Promise<{
    snapshot: InventorySnapshot;
    resultingRevision: number;
    craftedId: ItemId;
    replayed: boolean;
  }> {
    const {
      userId,
      scope = "PUBLIC",
      scopeId = "public",
      requestId,
      cells,
      expectedRevision,
    } = params;
    assertScope(scope, scopeId);
    const recipe = matchCraftingGrid(cells);
    if (!recipe) {
      throw new HttpError(
        422,
        "INVALID_RECIPE",
        "No crafting recipe matches that 8x8 pattern.",
      );
    }
    const ingredients = getRecipeIngredients(recipe);
    const outputDef = ITEM_DEFINITIONS[recipe.outputId];

    return this.runSerializable(async (tx) => {
      const existing = await tx.inventoryOperation.findUnique({
        where: { userId_scopeId_requestId: { userId, scopeId, requestId } },
      });
      if (existing) {
        return {
          snapshot: await this.loadSnapshotTx(tx, userId, scope, scopeId),
          resultingRevision: existing.resultingRevision,
          craftedId: recipe.outputId,
          replayed: true,
        };
      }
      const container = await this.ensureContainerTx(
        tx,
        userId,
        scope,
        scopeId,
      );
      if (container.locked) {
        throw new HttpError(
          409,
          "INVENTORY_LOCKED",
          "Inventory is locked during transfer.",
        );
      }
      if (container.revision !== expectedRevision) {
        throw new HttpError(
          409,
          "STALE_REVISION",
          "Inventory changed. Please try crafting again.",
        );
      }

      const capacity = this.formatSnapshot(container).capacity;
      const workingStacks = container.stacks.map((s) => ({ ...s }));
      const deletes = new Set<string>();

      for (const [reqId, reqQty] of Object.entries(ingredients) as [
        ItemId,
        number,
      ][]) {
        let needed = reqQty;
        for (const stack of workingStacks) {
          if (needed <= 0) break;
          if (stack.definitionId !== reqId || stack.quantity <= 0) continue;
          const take = Math.min(stack.quantity, needed);
          stack.quantity -= take;
          needed -= take;
          if (stack.quantity === 0) deletes.add(stack.id);
        }
        if (needed > 0) {
          throw new HttpError(
            409,
            "MISSING_MATERIALS",
            `Need ${reqQty}x ${ITEM_DEFINITIONS[reqId].name} to craft ${recipe.name}.`,
          );
        }
      }

      // Apply ingredient deductions first so freed slots can hold the crafted item
      for (const id of deletes) {
        await tx.itemStack.delete({ where: { id } });
      }
      for (const stack of workingStacks) {
        if (deletes.has(stack.id)) continue;
        const original = container.stacks.find((s) => s.id === stack.id);
        if (original && original.quantity !== stack.quantity) {
          await tx.itemStack.update({
            where: { id: stack.id },
            data: { quantity: stack.quantity },
          });
        }
      }

      // Add crafted output
      let remaining = recipe.outputQuantity;
      for (const stack of workingStacks) {
        if (deletes.has(stack.id) || remaining <= 0) continue;
        if (
          stack.definitionId === outputDef.id &&
          stack.quantity < outputDef.maxStack
        ) {
          const add = Math.min(remaining, outputDef.maxStack - stack.quantity);
          await tx.itemStack.update({
            where: { id: stack.id },
            data: { quantity: stack.quantity + add },
          });
          remaining -= add;
        }
      }
      const occupied = new Set(
        workingStacks.filter((s) => !deletes.has(s.id)).map((s) => s.slot),
      );
      for (let slot = 0; slot < capacity && remaining > 0; slot++) {
        if (occupied.has(slot)) continue;
        const add = Math.min(remaining, outputDef.maxStack);
        await tx.itemStack.create({
          data: {
            containerId: container.id,
            slot,
            definitionId: outputDef.id,
            quantity: add,
          },
        });
        occupied.add(slot);
        remaining -= add;
      }
      if (remaining > 0) {
        throw new HttpError(
          409,
          "INVENTORY_FULL",
          "Your backpack is full. Free a slot before crafting.",
        );
      }

      const nextRevision = container.revision + 1;
      await tx.inventoryContainer.update({
        where: { id: container.id },
        data: { revision: nextRevision },
      });
      if (scope === "PUBLIC") {
        await tx.worldSave.updateMany({
          where: { userId },
          data: { inventoryRevision: nextRevision },
        });
      }
      await tx.inventoryOperation.create({
        data: {
          userId,
          scope,
          scopeId,
          requestId,
          operation: "inventory.craft",
          resultingRevision: nextRevision,
          outcome: {
            recipeId: recipe.id,
            outputId: recipe.outputId,
            outputQuantity: recipe.outputQuantity,
          },
        },
      });
      return {
        snapshot: await this.loadSnapshotTx(tx, userId, scope, scopeId),
        resultingRevision: nextRevision,
        craftedId: recipe.outputId,
        replayed: false,
      };
    });
  }

  /**
   * Removes 20% of the defeated player's item units on public lobby defeat.
   */
  async applyDefeatItemLoss(
    userId: string,
    scope: InventoryScope = "PUBLIC",
    scopeId = "public",
  ): Promise<InventorySnapshot> {
    assertScope(scope, scopeId);
    return this.runSerializable(async (tx) => {
      const container = await this.ensureContainerTx(
        tx,
        userId,
        scope,
        scopeId,
      );
      const totalUnits = container.stacks.reduce(
        (sum, s) => sum + s.quantity,
        0,
      );
      if (totalUnits <= 0) {
        return this.formatSnapshot(container);
      }
      let remaining = Math.max(1, Math.ceil(totalUnits * 0.2));
      const equippedIds = new Set(container.equipment.map((e) => e.itemStackId));
      // Prefer taking from non-equipped stacks first, then equipped stacks if needed
      const ordered = [...container.stacks].sort((a, b) => {
        const aEq = equippedIds.has(a.id) ? 1 : 0;
        const bEq = equippedIds.has(b.id) ? 1 : 0;
        if (aEq !== bEq) return aEq - bEq;
        return b.quantity - a.quantity;
      });
      for (const stack of ordered) {
        if (remaining <= 0) break;
        const take = Math.min(stack.quantity, remaining);
        remaining -= take;
        if (take >= stack.quantity) {
          await tx.itemStack.delete({ where: { id: stack.id } });
        } else {
          await tx.itemStack.update({
            where: { id: stack.id },
            data: { quantity: stack.quantity - take },
          });
        }
      }
      const nextRevision = container.revision + 1;
      await tx.inventoryContainer.update({
        where: { id: container.id },
        data: { revision: nextRevision },
      });
      if (scope === "PUBLIC") {
        await tx.worldSave.updateMany({
          where: { userId },
          data: { inventoryRevision: nextRevision },
        });
      }
      return this.loadSnapshotTx(tx, userId, scope, scopeId);
    });
  }

  async applyDeathPenaltyLossWithDrops(
    userId: string,
    scope: InventoryScope = "PUBLIC",
    scopeId = "public",
  ): Promise<{
    snapshot: InventorySnapshot;
    droppedItems: { definitionId: ItemId; quantity: number; upgradeLevel: number }[];
  }> {
    assertScope(scope, scopeId);
    return this.runSerializable(async (tx) => {
      const container = await this.ensureContainerTx(tx, userId, scope, scopeId);
      const totalUnits = container.stacks.reduce((sum, s) => sum + s.quantity, 0);
      if (totalUnits <= 0) {
        return { snapshot: this.formatSnapshot(container), droppedItems: [] };
      }
      let remaining = Math.max(1, Math.ceil(totalUnits * 0.2));
      const equippedIds = new Set(container.equipment.map((e) => e.itemStackId));
      const ordered = [...container.stacks].sort((a, b) => {
        const aEq = equippedIds.has(a.id) ? 1 : 0;
        const bEq = equippedIds.has(b.id) ? 1 : 0;
        if (aEq !== bEq) return aEq - bEq;
        return b.quantity - a.quantity;
      });
      const droppedItems: { definitionId: ItemId; quantity: number; upgradeLevel: number }[] = [];
      for (const stack of ordered) {
        if (remaining <= 0) break;
        const take = Math.min(stack.quantity, remaining);
        remaining -= take;
        droppedItems.push({
          definitionId: stack.definitionId as ItemId,
          quantity: take,
          upgradeLevel: stack.upgradeLevel ?? 1,
        });
        if (take >= stack.quantity) {
          await tx.itemStack.delete({ where: { id: stack.id } });
        } else {
          await tx.itemStack.update({
            where: { id: stack.id },
            data: { quantity: stack.quantity - take },
          });
        }
      }
      const nextRevision = container.revision + 1;
      await tx.inventoryContainer.update({
        where: { id: container.id },
        data: { revision: nextRevision },
      });
      if (scope === "PUBLIC") {
        await tx.worldSave.updateMany({
          where: { userId },
          data: { inventoryRevision: nextRevision },
        });
      }
      return {
        snapshot: await this.loadSnapshotTx(tx, userId, scope, scopeId),
        droppedItems,
      };
    });
  }

  async grantItem(
    userId: string,
    scope: InventoryScope,
    scopeId: string,
    definitionId: ItemId,
    quantity: number,
    upgradeLevel = 1,
  ): Promise<InventorySnapshot> {
    assertScope(scope, scopeId);
    const def = ITEM_DEFINITIONS[definitionId];
    return this.runSerializable(async (tx) => {
      const container = await this.ensureContainerTx(tx, userId, scope, scopeId);
      const capacity = this.formatSnapshot(container).capacity;
      let remaining = quantity;
      for (const stack of container.stacks) {
        if (remaining <= 0) break;
        if (stack.definitionId === def.id && stack.quantity < def.maxStack && (stack.upgradeLevel ?? 1) === upgradeLevel) {
          const add = Math.min(remaining, def.maxStack - stack.quantity);
          await tx.itemStack.update({
            where: { id: stack.id },
            data: { quantity: stack.quantity + add },
          });
          remaining -= add;
        }
      }
      const occupied = new Set(container.stacks.map((s) => s.slot));
      for (let slot = 0; slot < capacity && remaining > 0; slot++) {
        if (occupied.has(slot)) continue;
        const add = Math.min(remaining, def.maxStack);
        await tx.itemStack.create({
          data: {
            containerId: container.id,
            slot,
            definitionId: def.id,
            quantity: add,
            upgradeLevel,
          },
        });
        occupied.add(slot);
        remaining -= add;
      }
      if (remaining > 0) {
        throw new HttpError(409, "INVENTORY_FULL", "Your backpack is full.");
      }
      const nextRevision = container.revision + 1;
      await tx.inventoryContainer.update({
        where: { id: container.id },
        data: { revision: nextRevision },
      });
      if (scope === "PUBLIC") {
        await tx.worldSave.updateMany({
          where: { userId },
          data: { inventoryRevision: nextRevision },
        });
      }
      return this.loadSnapshotTx(tx, userId, scope, scopeId);
    });
  }

  async removeGuardDisguise(
    userId: string,
    scope: InventoryScope = "PUBLIC",
    scopeId = "public",
  ): Promise<InventorySnapshot> {
    return this.removeItems(userId, scope, scopeId, ["guard_uniform"]);
  }

  /** Deletes the given items; `limit` caps how many units go (default: every unit). */
  async removeItems(
    userId: string,
    scope: InventoryScope,
    scopeId: string,
    definitionIds: readonly ItemId[],
    limit = Infinity,
  ): Promise<InventorySnapshot> {
    assertScope(scope, scopeId);
    return this.runSerializable(async (tx) => {
      const container = await this.ensureContainerTx(tx, userId, scope, scopeId);
      let remaining = limit;
      let changed = false;
      for (const stack of container.stacks) {
        if (remaining <= 0) break;
        if (!definitionIds.includes(stack.definitionId as ItemId)) continue;
        if (stack.quantity <= remaining) await tx.itemStack.delete({ where: { id: stack.id } });
        else await tx.itemStack.update({ where: { id: stack.id }, data: { quantity: stack.quantity - remaining } });
        remaining -= stack.quantity;
        changed = true;
      }
      if (!changed) return this.formatSnapshot(container);
      const nextRevision = container.revision + 1;
      await tx.inventoryContainer.update({
        where: { id: container.id },
        data: { revision: nextRevision },
      });
      if (scope === "PUBLIC") {
        await tx.worldSave.updateMany({
          where: { userId },
          data: { inventoryRevision: nextRevision },
        });
      }
      return this.loadSnapshotTx(tx, userId, scope, scopeId);
    });
  }

  async combineItems(params: {
    userId: string;
    scope?: InventoryScope;
    scopeId?: string;
    targetStackId: string;
    sourceStackId: string;
    expectedRevision: number;
    requestId: string;
  }): Promise<{ snapshot: InventorySnapshot; resultingRevision: number }> {
    const scope = params.scope ?? "PUBLIC";
    const scopeId = params.scopeId ?? "public";
    return this.runSerializable(async (tx) => {
      const existingOp = await tx.inventoryOperation.findUnique({
        where: {
          userId_scopeId_requestId: {
            userId: params.userId,
            scopeId,
            requestId: params.requestId,
          },
        },
      });
      if (existingOp) {
        return {
          snapshot: await this.loadSnapshotTx(tx, params.userId, scope, scopeId),
          resultingRevision: existingOp.resultingRevision,
        };
      }
      const container = await this.ensureContainerTx(tx, params.userId, scope, scopeId);
      if (container.locked || container.revision !== params.expectedRevision) {
        throw new HttpError(409, "INVENTORY_CHANGED", "Your inventory changed. Try again.");
      }
      if (params.targetStackId === params.sourceStackId) {
        throw new HttpError(400, "INVALID_COMBINE", "Select two separate items to combine.");
      }
      const target = container.stacks.find((s) => s.id === params.targetStackId);
      const source = container.stacks.find((s) => s.id === params.sourceStackId);
      if (!target || !source) {
        throw new HttpError(404, "ITEM_NOT_FOUND", "One of the items to combine was not found.");
      }
      if (target.definitionId !== source.definitionId) {
        throw new HttpError(400, "INVALID_COMBINE", "Only identical items can be combined.");
      }
      const targetLv = target.upgradeLevel ?? 1;
      const sourceLv = source.upgradeLevel ?? 1;
      if (targetLv !== sourceLv) {
        throw new HttpError(400, "INVALID_COMBINE", `Both items must be the same level (Lv.${targetLv}) to combine.`);
      }
      const def = ITEM_DEFINITIONS[target.definitionId as ItemId];
      if (!def || upgradeStepForItem(def) <= 0) {
        throw new HttpError(400, "INVALID_COMBINE", "This item cannot be combined to upgrade.");
      }
      const sourceEquipped = container.equipment.find((e) => e.itemStackId === source.id);
      const targetEquipped = container.equipment.find((e) => e.itemStackId === target.id);
      if (sourceEquipped && !targetEquipped) {
        await tx.equipmentSlot.update({
          where: { id: sourceEquipped.id },
          data: { itemStackId: target.id },
        });
      }
      await tx.itemStack.delete({ where: { id: source.id } });
      await tx.itemStack.update({
        where: { id: target.id },
        data: { upgradeLevel: targetLv + 1 },
      });
      const nextRevision = container.revision + 1;
      await tx.inventoryContainer.update({
        where: { id: container.id },
        data: { revision: nextRevision },
      });
      if (scope === "PUBLIC") {
        await tx.worldSave.updateMany({
          where: { userId: params.userId },
          data: { inventoryRevision: nextRevision },
        });
      }
      await tx.inventoryOperation.create({
        data: {
          userId: params.userId,
          scope,
          scopeId,
          requestId: params.requestId,
          operation: "inventory.combine",
          resultingRevision: nextRevision,
          outcome: {
            definitionId: target.definitionId,
            newLevel: targetLv + 1,
          },
        },
      });
      const snapshot = await this.loadSnapshotTx(tx, params.userId, scope, scopeId);
      return { snapshot, resultingRevision: nextRevision };
    });
  }

  async dropItem(params: {
    userId: string;
    scope?: InventoryScope;
    scopeId?: string;
    stackId: string;
    quantity: number;
    expectedRevision: number;
    requestId: string;
  }): Promise<{
    snapshot: InventorySnapshot;
    resultingRevision: number;
    dropped: { definitionId: ItemId; quantity: number; upgradeLevel: number };
    /** items that no longer fit after a bag was dropped; they go on the ground too */
    spilled: { definitionId: ItemId; quantity: number; upgradeLevel: number }[];
  }> {
    const scope = params.scope ?? "PUBLIC";
    const scopeId = params.scopeId ?? "public";
    return this.runSerializable(async (tx) => {
      const existingOp = await tx.inventoryOperation.findUnique({
        where: {
          userId_scopeId_requestId: {
            userId: params.userId,
            scopeId,
            requestId: params.requestId,
          },
        },
      });
      if (existingOp) {
        const outcome = existingOp.outcome as {
          definitionId: ItemId;
          quantity: number;
          upgradeLevel: number;
        };
        return {
          snapshot: await this.loadSnapshotTx(tx, params.userId, scope, scopeId),
          resultingRevision: existingOp.resultingRevision,
          dropped: outcome,
          spilled: [] as { definitionId: ItemId; quantity: number; upgradeLevel: number }[], // already placed on the first run
        };
      }
      const container = await this.ensureContainerTx(tx, params.userId, scope, scopeId);
      if (container.locked || container.revision !== params.expectedRevision) {
        throw new HttpError(409, "INVENTORY_CHANGED", "Your inventory changed. Try again.");
      }
      const stack = container.stacks.find((s) => s.id === params.stackId);
      if (!stack) {
        throw new HttpError(404, "ITEM_NOT_FOUND", "Item not found in backpack.");
      }
      const dropQty = Math.min(stack.quantity, Math.max(1, params.quantity));
      const dropped = {
        definitionId: stack.definitionId as ItemId,
        quantity: dropQty,
        upgradeLevel: stack.upgradeLevel ?? 1,
      };
      if (dropQty >= stack.quantity) {
        await tx.itemStack.delete({ where: { id: stack.id } });
      } else {
        await tx.itemStack.update({
          where: { id: stack.id },
          data: { quantity: stack.quantity - dropQty },
        });
      }
      // Dropping a bag shrinks capacity: items past the new limit move into free slots, the rest spill onto the ground.
      const spilled: { definitionId: ItemId; quantity: number; upgradeLevel: number }[] = [];
      if (dropQty >= stack.quantity) {
        const remaining = container.stacks.filter((s) => s.id !== stack.id);
        const capacity = this.formatSnapshot({ ...container, stacks: remaining, equipment: container.equipment.filter((e) => e.itemStackId !== stack.id) }).capacity;
        const used = new Set(remaining.filter((s) => s.slot < capacity).map((s) => s.slot));
        let free = 0;
        for (const extra of remaining.filter((s) => s.slot >= capacity).sort((a, b) => a.slot - b.slot)) {
          while (free < capacity && used.has(free)) free++;
          if (free < capacity) {
            await tx.itemStack.update({ where: { id: extra.id }, data: { slot: free } });
            used.add(free);
          } else {
            await tx.itemStack.delete({ where: { id: extra.id } });
            spilled.push({ definitionId: extra.definitionId as ItemId, quantity: extra.quantity, upgradeLevel: extra.upgradeLevel ?? 1 });
          }
        }
      }
      const nextRevision = container.revision + 1;
      await tx.inventoryContainer.update({
        where: { id: container.id },
        data: { revision: nextRevision },
      });
      if (scope === "PUBLIC") {
        await tx.worldSave.updateMany({
          where: { userId: params.userId },
          data: { inventoryRevision: nextRevision },
        });
      }
      await tx.inventoryOperation.create({
        data: {
          userId: params.userId,
          scope,
          scopeId,
          requestId: params.requestId,
          operation: "inventory.drop",
          resultingRevision: nextRevision,
          outcome: dropped,
        },
      });
      const snapshot = await this.loadSnapshotTx(tx, params.userId, scope, scopeId);
      return { snapshot, resultingRevision: nextRevision, dropped, spilled };
    });
  }

  /**
   * Phase 6 Task 2: Transfer items between public backpack ("public") and personal storage ("storage")
   * within the PUBLIC scope only. Never permits cross-mode transfers between MATCH and PUBLIC/storage.
   */
  async transferBetweenContainers(params: {
    userId: string;
    fromContainerId: string;
    toContainerId: string;
    fromSlot: number;
    toSlot: number;
    quantity: number;
    expectedFromRevision: number;
    expectedToRevision?: number;
    requestId: string;
  }): Promise<{
    backpack: InventorySnapshot;
    storage: InventorySnapshot;
    resultingRevision: number;
    replayed: boolean;
  }> {
    return this.runSerializable(async (tx) => {
      const existing = await tx.inventoryOperation.findUnique({
        where: {
          userId_scopeId_requestId: {
            userId: params.userId,
            scopeId: "public",
            requestId: params.requestId,
          },
        },
      });
      if (existing) {
        return {
          backpack: await this.loadSnapshotTx(
            tx,
            params.userId,
            "PUBLIC",
            "public",
          ),
          storage: await this.loadSnapshotTx(
            tx,
            params.userId,
            "PUBLIC",
            "storage",
          ),
          resultingRevision: existing.resultingRevision,
          replayed: true,
        };
      }

      const [fromC, toC] = await Promise.all([
        tx.inventoryContainer.findUnique({
          where: { id: params.fromContainerId },
          include: { stacks: true, equipment: true },
        }),
        tx.inventoryContainer.findUnique({
          where: { id: params.toContainerId },
          include: { stacks: true, equipment: true },
        }),
      ]);
      if (
        !fromC ||
        !toC ||
        fromC.userId !== params.userId ||
        toC.userId !== params.userId
      ) {
        throw new HttpError(
          403,
          "FORBIDDEN_CONTAINER",
          "Both containers must belong to your account.",
        );
      }
      if (fromC.scope !== "PUBLIC" || toC.scope !== "PUBLIC") {
        throw new HttpError(
          403,
          "CROSS_MODE_TRANSFER_DENIED",
          "Cannot transfer items between private match containers and public storage.",
        );
      }
      if (fromC.id === toC.id) {
        const moved = await this.moveItem({
          userId: params.userId,
          scope: "PUBLIC",
          scopeId: fromC.scopeId,
          requestId: params.requestId,
          fromSlot: params.fromSlot,
          toSlot: params.toSlot,
          quantity: params.quantity,
          expectedRevision: params.expectedFromRevision,
        });
        return {
          backpack:
            fromC.scopeId === "public"
              ? moved.snapshot
              : await this.loadSnapshotTx(tx, params.userId, "PUBLIC", "public"),
          storage:
            fromC.scopeId === "storage"
              ? moved.snapshot
              : await this.loadSnapshotTx(tx, params.userId, "PUBLIC", "storage"),
          resultingRevision: moved.resultingRevision,
          replayed: moved.replayed,
        };
      }
      if (fromC.locked || toC.locked) {
        throw new HttpError(
          409,
          "INVENTORY_LOCKED",
          "Containers are locked during an active transfer.",
        );
      }
      if (
        fromC.revision !== params.expectedFromRevision ||
        (params.expectedToRevision !== undefined &&
          toC.revision !== params.expectedToRevision)
      ) {
        throw new HttpError(
          409,
          "STALE_REVISION",
          "Container revision changed. Refresh and try again.",
        );
      }
      const source = fromC.stacks.find((s) => s.slot === params.fromSlot);
      if (!source) {
        throw new HttpError(404, "SLOT_EMPTY", "Source slot is empty.");
      }
      if (fromC.equipment.some((e) => e.itemStackId === source.id)) {
        throw new HttpError(
          409,
          "ITEM_EQUIPPED",
          "Unequip that item before moving it to storage.",
        );
      }
      if (params.quantity < 1 || params.quantity > source.quantity) {
        throw new HttpError(422, "INVALID_QUANTITY", "Invalid transfer quantity.");
      }
      const toCap =
        toC.scopeId === "storage"
          ? INVENTORY_SLOTS
          : this.formatSnapshot(toC).capacity;
      if (params.toSlot < 0 || params.toSlot >= toCap) {
        throw new HttpError(422, "INVALID_SLOT", "Target slot is out of bounds.");
      }

      const target = toC.stacks.find((s) => s.slot === params.toSlot);
      const def = ITEM_DEFINITIONS[source.definitionId as ItemId];
      if (!target) {
        if (params.quantity === source.quantity) {
          await tx.itemStack.delete({ where: { id: source.id } });
        } else {
          await tx.itemStack.update({
            where: { id: source.id },
            data: { quantity: source.quantity - params.quantity },
          });
        }
        await tx.itemStack.create({
          data: {
            containerId: toC.id,
            slot: params.toSlot,
            definitionId: source.definitionId,
            quantity: params.quantity,
            upgradeLevel: source.upgradeLevel,
          },
        });
      } else if (
        target.definitionId === source.definitionId &&
        (target.upgradeLevel ?? 1) === (source.upgradeLevel ?? 1) &&
        def.maxStack > 1
      ) {
        if (target.quantity + params.quantity > def.maxStack) {
          throw new HttpError(
            409,
            "STACK_FULL",
            `Cannot exceed stack limit of ${def.maxStack}.`,
          );
        }
        await tx.itemStack.update({
          where: { id: target.id },
          data: { quantity: target.quantity + params.quantity },
        });
        if (params.quantity === source.quantity) {
          await tx.itemStack.delete({ where: { id: source.id } });
        } else {
          await tx.itemStack.update({
            where: { id: source.id },
            data: { quantity: source.quantity - params.quantity },
          });
        }
      } else {
        throw new HttpError(
          409,
          "SLOT_OCCUPIED",
          "Target storage slot is already occupied.",
        );
      }

      const nextFromRev = fromC.revision + 1;
      const nextToRev = toC.revision + 1;
      await tx.inventoryContainer.update({
        where: { id: fromC.id },
        data: { revision: nextFromRev },
      });
      await tx.inventoryContainer.update({
        where: { id: toC.id },
        data: { revision: nextToRev },
      });
      await tx.inventoryOperation.create({
        data: {
          userId: params.userId,
          scope: "PUBLIC",
          scopeId: "public",
          requestId: params.requestId,
          operation: "inventory.storage_transfer",
          resultingRevision: nextFromRev,
          outcome: {
            fromContainerId: fromC.id,
            toContainerId: toC.id,
            fromSlot: params.fromSlot,
            toSlot: params.toSlot,
            quantity: params.quantity,
          },
        },
      });
      return {
        backpack: await this.loadSnapshotTx(tx, params.userId, "PUBLIC", "public"),
        storage: await this.loadSnapshotTx(tx, params.userId, "PUBLIC", "storage"),
        resultingRevision: nextFromRev,
        replayed: false,
      };
    });
  }

  /**
   * Phase 6 `craft.request` contract handler: supports recipe crafting by `recipeId` + `count`
   * OR equipment upgrade when `targetItemInstanceId` is provided (`count === 1`).
   */
  async craftByRecipeId(params: {
    userId: string;
    scope?: InventoryScope;
    scopeId?: string;
    requestId: string;
    recipeId: string;
    count: number;
    expectedRevision: number;
    targetItemInstanceId?: string;
    sourceItemInstanceId?: string;
  }): Promise<{
    snapshot: InventorySnapshot;
    resultingRevision: number;
    craftedId: ItemId;
    replayed: boolean;
  }> {
    const scope = params.scope ?? "PUBLIC";
    const scopeId = params.scopeId ?? "public";
    assertScope(scope, scopeId);

    // Upgrade recipe path requires owned targetItemInstanceId and count === 1
    if (params.targetItemInstanceId) {
      if (params.count !== 1) {
        throw new HttpError(
          422,
          "INVALID_UPGRADE_COUNT",
          "Equipment upgrade recipes require count = 1.",
        );
      }
      const snap = await this.getOrCreateSnapshot(params.userId, scope, scopeId);
      const targetStack = snap.items.find(
        (i) => i.id === params.targetItemInstanceId,
      );
      if (!targetStack) {
        throw new HttpError(
          404,
          "TARGET_NOT_OWNED",
          "Upgrade target item does not exist in your inventory.",
        );
      }
      const sourceStack = params.sourceItemInstanceId
        ? snap.items.find((i) => i.id === params.sourceItemInstanceId)
        : snap.items.find(
            (i) =>
              i.id !== targetStack.id &&
              i.definitionId === targetStack.definitionId &&
              (i.upgradeLevel ?? 1) === (targetStack.upgradeLevel ?? 1),
          );
      if (!sourceStack) {
        throw new HttpError(
          409,
          "MISSING_UPGRADE_MATERIAL",
          "A second matching item of the same level is required to upgrade.",
        );
      }
      const combined = await this.combineItems({
        userId: params.userId,
        scope,
        scopeId,
        targetStackId: targetStack.id,
        sourceStackId: sourceStack.id,
        expectedRevision: params.expectedRevision,
        requestId: params.requestId,
      });
      return {
        snapshot: combined.snapshot,
        resultingRevision: combined.resultingRevision,
        craftedId: targetStack.definitionId,
        replayed: false,
      };
    }

    const recipe = CRAFTING_RECIPES.find(
      (r) => r.id === params.recipeId || r.outputId === params.recipeId,
    );
    if (!recipe) {
      throw new HttpError(
        422,
        "UNKNOWN_RECIPE",
        "Unknown crafting recipe identifier.",
      );
    }
    const baseIngredients = getRecipeIngredients(recipe);
    const outputDef = ITEM_DEFINITIONS[recipe.outputId];

    return this.runSerializable(async (tx) => {
      const existing = await tx.inventoryOperation.findUnique({
        where: {
          userId_scopeId_requestId: {
            userId: params.userId,
            scopeId,
            requestId: params.requestId,
          },
        },
      });
      if (existing) {
        return {
          snapshot: await this.loadSnapshotTx(tx, params.userId, scope, scopeId),
          resultingRevision: existing.resultingRevision,
          craftedId: recipe.outputId,
          replayed: true,
        };
      }
      const container = await this.ensureContainerTx(
        tx,
        params.userId,
        scope,
        scopeId,
      );
      if (container.locked) {
        throw new HttpError(
          409,
          "INVENTORY_LOCKED",
          "Inventory is locked during transfer.",
        );
      }
      if (container.revision !== params.expectedRevision) {
        throw new HttpError(
          409,
          "STALE_REVISION",
          "Inventory changed. Please try crafting again.",
        );
      }

      const capacity = this.formatSnapshot(container).capacity;
      const workingStacks = container.stacks.map((s) => ({ ...s }));
      const deletes = new Set<string>();

      for (const [reqId, singleQty] of Object.entries(baseIngredients) as [
        ItemId,
        number,
      ][]) {
        let needed = singleQty * params.count;
        for (const stack of workingStacks) {
          if (needed <= 0) break;
          if (stack.definitionId !== reqId || stack.quantity <= 0) continue;
          const take = Math.min(stack.quantity, needed);
          stack.quantity -= take;
          needed -= take;
          if (stack.quantity === 0) deletes.add(stack.id);
        }
        if (needed > 0) {
          throw new HttpError(
            409,
            "MISSING_MATERIALS",
            `Need ${singleQty * params.count}x ${ITEM_DEFINITIONS[reqId].name} to craft ${recipe.name}.`,
          );
        }
      }

      // Verify output fits before mutating (overflow must reject the whole craft and preserve ingredients)
      let remaining = recipe.outputQuantity * params.count;
      const stackableAdditions: { id: string; nextQty: number }[] = [];
      for (const stack of workingStacks) {
        if (deletes.has(stack.id) || remaining <= 0) continue;
        if (
          stack.definitionId === outputDef.id &&
          stack.quantity < outputDef.maxStack
        ) {
          const add = Math.min(remaining, outputDef.maxStack - stack.quantity);
          stackableAdditions.push({
            id: stack.id,
            nextQty: stack.quantity + add,
          });
          remaining -= add;
        }
      }
      const occupied = new Set(
        workingStacks.filter((s) => !deletes.has(s.id)).map((s) => s.slot),
      );
      const newOutputs: { slot: number; qty: number }[] = [];
      for (let slot = 0; slot < capacity && remaining > 0; slot++) {
        if (occupied.has(slot)) continue;
        const add = Math.min(remaining, outputDef.maxStack);
        newOutputs.push({ slot, qty: add });
        occupied.add(slot);
        remaining -= add;
      }
      if (remaining > 0) {
        throw new HttpError(
          409,
          "INVENTORY_FULL",
          "Your backpack does not have enough free slots for the crafted items.",
        );
      }

      for (const id of deletes) {
        await tx.itemStack.delete({ where: { id } });
      }
      for (const stack of workingStacks) {
        if (deletes.has(stack.id)) continue;
        const original = container.stacks.find((s) => s.id === stack.id);
        if (original && original.quantity !== stack.quantity) {
          await tx.itemStack.update({
            where: { id: stack.id },
            data: { quantity: stack.quantity },
          });
        }
      }
      for (const add of stackableAdditions) {
        await tx.itemStack.update({
          where: { id: add.id },
          data: { quantity: add.nextQty },
        });
      }
      for (const out of newOutputs) {
        await tx.itemStack.create({
          data: {
            containerId: container.id,
            slot: out.slot,
            definitionId: outputDef.id,
            quantity: out.qty,
          },
        });
      }

      const nextRevision = container.revision + 1;
      await tx.inventoryContainer.update({
        where: { id: container.id },
        data: { revision: nextRevision },
      });
      if (scope === "PUBLIC") {
        await tx.worldSave.updateMany({
          where: { userId: params.userId },
          data: { inventoryRevision: nextRevision },
        });
      }
      await tx.inventoryOperation.create({
        data: {
          userId: params.userId,
          scope,
          scopeId,
          requestId: params.requestId,
          operation: "craft.request",
          resultingRevision: nextRevision,
          outcome: {
            recipeId: recipe.id,
            count: params.count,
            outputId: recipe.outputId,
          },
        },
      });
      return {
        snapshot: await this.loadSnapshotTx(tx, params.userId, scope, scopeId),
        resultingRevision: nextRevision,
        craftedId: recipe.outputId,
        replayed: false,
      };
    });
  }
}
