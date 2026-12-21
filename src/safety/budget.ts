export const EXTRA_APPROVAL_THRESHOLD_INR = 2000;

export function tightenMaxTotal(
  existingMax: number | null | undefined,
  requestedMax: number | null | undefined
): number | null {
  const validExisting =
    typeof existingMax === "number" && Number.isFinite(existingMax) && existingMax > 0
      ? existingMax
      : null;
  const validRequested =
    typeof requestedMax === "number" &&
    Number.isFinite(requestedMax) &&
    requestedMax > 0
      ? requestedMax
      : null;

  if (validExisting !== null && validRequested !== null) {
    return Math.min(validExisting, validRequested);
  }
  return validExisting ?? validRequested;
}

export interface BudgetEvaluation {
  hardExceeded: boolean;
  hardReason: string | null;
  needsExtraApproval: boolean;
  approvalReasons: string[];
}

export function evaluateBudgetAndApproval(params: {
  totalAmount: number;
  hardMaxTotal?: number | null;
  defaultBudget?: number | null;
}): BudgetEvaluation {
  const { totalAmount, hardMaxTotal, defaultBudget } = params;
  const approvalReasons: string[] = [];

  if (
    typeof hardMaxTotal === "number" &&
    Number.isFinite(hardMaxTotal) &&
    totalAmount > hardMaxTotal
  ) {
    return {
      hardExceeded: true,
      hardReason: `Cart total ₹${totalAmount} exceeds hard budget cap of ₹${hardMaxTotal}`,
      needsExtraApproval: true,
      approvalReasons: [
        `Cart total ₹${totalAmount} exceeds hard budget cap of ₹${hardMaxTotal}`,
      ],
    };
  }

  if (
    typeof defaultBudget === "number" &&
    Number.isFinite(defaultBudget) &&
    totalAmount > defaultBudget
  ) {
    approvalReasons.push(
      `Order total ₹${totalAmount} exceeds your default profile budget of ₹${defaultBudget}`
    );
  }

  if (totalAmount > EXTRA_APPROVAL_THRESHOLD_INR) {
    approvalReasons.push(
      `Order total ₹${totalAmount} exceeds ₹${EXTRA_APPROVAL_THRESHOLD_INR} and requires extra approval`
    );
  }

  return {
    hardExceeded: false,
    hardReason: null,
    needsExtraApproval: approvalReasons.length > 0,
    approvalReasons,
  };
}
