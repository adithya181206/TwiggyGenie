import { EventEmitter } from "node:events";
import { getPrisma } from "../db/prisma.js";

export type OrderStatus =
  | "PLACED"
  | "ACCEPTED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED";

const NEXT_STATUS: Record<string, OrderStatus | undefined> = {
  PLACED: "ACCEPTED",
  ACCEPTED: "PREPARING",
  PREPARING: "OUT_FOR_DELIVERY",
  OUT_FOR_DELIVERY: "DELIVERED",
};

const STATUS_NOTES: Record<OrderStatus, string> = {
  PLACED: "Order placed and sent to restaurant.",
  ACCEPTED: "Restaurant accepted your order.",
  PREPARING: "Chef is preparing your dishes.",
  OUT_FOR_DELIVERY: "Delivery partner picked up your order and is on the way.",
  DELIVERED: "Order delivered. Enjoy your meal!",
  CANCELLED: "Order cancelled by user.",
};

export interface OrderUpdateEventPayload {
  orderId: string;
  orderNumber: string;
  userId: string;
  status: OrderStatus;
  note: string;
  updatedAt: string;
}

class OrderSimulatorBus extends EventEmitter {
  emitOrderUpdate(payload: OrderUpdateEventPayload): void {
    this.emit(`user:${payload.userId}`, payload);
    if (payload.status === "PLACED") {
      this.emit("order_placed", payload);
    }
  }

  onUserOrderUpdate(
    userId: string,
    listener: (payload: OrderUpdateEventPayload) => void
  ): () => void {
    const channel = `user:${userId}`;
    this.on(channel, listener);
    return () => {
      this.off(channel, listener);
    };
  }
}

export const orderEventsBus = new OrderSimulatorBus();

export function getOrderStepDelayMs(): number {
  const raw = Number(process.env.ORDER_STEP_DELAY_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : 15000;
}

export function getSimulatorPollMs(): number {
  const raw = Number(process.env.SIMULATOR_POLL_MS);
  return Number.isFinite(raw) && raw > 0 ? raw : 2000;
}

/**
 * Advances any active orders whose nextTransitionAt <= now.
 * Loops step-by-step if multiple transitions elapsed while the server was down,
 * preserving full OrderEvent history and resuming seamlessly after restarts.
 */
export async function advanceDueOrders(
  nowOrOpts: Date | { now?: Date; orderId?: string } = new Date()
): Promise<number> {
  const now =
    nowOrOpts instanceof Date ? nowOrOpts : (nowOrOpts.now ?? new Date());
  const targetOrderId =
    nowOrOpts instanceof Date ? undefined : nowOrOpts.orderId;
  const prisma = getPrisma();
  const stepDelayMs = getOrderStepDelayMs();
  let transitions = 0;

  const dueIds = targetOrderId
    ? await prisma.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT "id" FROM "orders"
         WHERE "id" = $2::uuid
           AND "status" IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY')
           AND "next_transition_at" IS NOT NULL
           AND "next_transition_at" <= $1`,
        now,
        targetOrderId
      )
    : await prisma.$queryRawUnsafe<Array<{ id: string }>>(
        `SELECT "id" FROM "orders"
         WHERE "status" IN ('PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY')
           AND "next_transition_at" IS NOT NULL
           AND "next_transition_at" <= $1
         ORDER BY "next_transition_at" ASC
         LIMIT 50`,
        now
      );

  for (const row of dueIds) {
    const emitted: OrderUpdateEventPayload[] = [];

    await prisma.$transaction(
      async (tx) => {
        const locked = await tx.$queryRawUnsafe<
          Array<{
            id: string;
            order_number: string;
            user_id: string;
            status: string;
            next_transition_at: Date | null;
          }>
        >(
          `SELECT "id", "order_number", "user_id", "status", "next_transition_at"
           FROM "orders"
           WHERE "id" = $1::uuid
           FOR UPDATE SKIP LOCKED`,
          row.id
        );

        if (locked.length === 0) return;
        let current = locked[0];

        while (
          current.next_transition_at &&
          current.next_transition_at.getTime() <= now.getTime()
        ) {
          const nextStatus = NEXT_STATUS[current.status];
          if (!nextStatus) break;

          const eventTime = new Date(current.next_transition_at.getTime());
          const isTerminal = nextStatus === "DELIVERED";
          const nextAt = isTerminal
            ? null
            : new Date(eventTime.getTime() + stepDelayMs);
          const note = STATUS_NOTES[nextStatus];

          await tx.$executeRawUnsafe(
            `UPDATE "orders"
             SET "status" = $2,
                 "next_transition_at" = $3,
                 "delivered_at" = CASE WHEN $2 = 'DELIVERED' THEN $4 ELSE "delivered_at" END,
                 "updated_at" = $4
             WHERE "id" = $1::uuid`,
            current.id,
            nextStatus,
            nextAt,
            eventTime
          );

          await tx.orderEvent.create({
            data: {
              orderId: current.id,
              status: nextStatus,
              note,
              createdAt: eventTime,
            },
          });

          emitted.push({
            orderId: current.id,
            orderNumber: current.order_number,
            userId: current.user_id,
            status: nextStatus,
            note,
            updatedAt: eventTime.toISOString(),
          });

          transitions++;
          current = {
            ...current,
            status: nextStatus,
            next_transition_at: nextAt,
          };
        }
      },
      { maxWait: 10000, timeout: 20000 }
    );

    for (const payload of emitted) {
      orderEventsBus.emitOrderUpdate(payload);
    }
  }

  return transitions;
}

let timer: NodeJS.Timeout | null = null;
let runningTick = false;
let hasActiveOrders = true;
let lastIdleCheckAt = 0;
let placedListener: (() => void) | null = null;

const IDLE_POLL_MS = 60_000;

export function startOrderSimulator(): void {
  if (timer) return;
  const pollMs = getSimulatorPollMs();

  if (!placedListener) {
    placedListener = () => {
      hasActiveOrders = true;
    };
    orderEventsBus.on("order_placed", placedListener);
  }

  const tick = async () => {
    if (runningTick) return;
    const nowMs = Date.now();
    if (!hasActiveOrders && nowMs - lastIdleCheckAt < IDLE_POLL_MS) {
      return;
    }
    runningTick = true;
    try {
      await advanceDueOrders();
      // Check if any non-terminal orders still exist; if none, back off to IDLE_POLL_MS
      const activeCount = await getPrisma().order.count({
        where: {
          status: { in: ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY"] },
        },
      });
      hasActiveOrders = activeCount > 0;
      lastIdleCheckAt = Date.now();
    } catch (err) {
      lastIdleCheckAt = Date.now();
      console.error("Order simulator tick error:", err);
    } finally {
      runningTick = false;
    }
  };

  // Catch up immediately on startup in case orders matured while server was down
  void tick();
  timer = setInterval(() => {
    void tick();
  }, pollMs);
  timer.unref();
}

export function stopOrderSimulator(): void {
  if (timer) {
    clearInterval(timer);
    timer = null;
  }
  if (placedListener) {
    orderEventsBus.off("order_placed", placedListener);
    placedListener = null;
  }
}
