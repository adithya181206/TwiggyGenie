export type DomainErrorCode =
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "VALIDATION_ERROR"
  | "CONFLICT"
  | "RESTAURANT_CLOSED"
  | "DIET_VIOLATION"
  | "ALLERGEN_VIOLATION"
  | "UNKNOWN_ALLERGENS"
  | "BUDGET_EXCEEDED"
  | "CART_EMPTY"
  | "RESTAURANT_CONFLICT"
  | "CONFIRMATION_EXPIRED"
  | "CONFIRMATION_USED"
  | "CART_CHANGED"
  | "EXTRA_APPROVAL_REQUIRED"
  | "HUMAN_APPROVAL_REQUIRED"
  | "CANCEL_NOT_ALLOWED"
  | "INTERNAL_ERROR";

export class DomainError extends Error {
  public readonly code: DomainErrorCode;
  public readonly status: number;
  public readonly suggestions?: string[];
  public readonly details?: Record<string, unknown>;

  constructor(
    code: DomainErrorCode,
    message: string,
    options?: {
      status?: number;
      suggestions?: string[];
      details?: Record<string, unknown>;
    }
  ) {
    super(message);
    this.name = "DomainError";
    this.code = code;
    this.status = options?.status ?? defaultStatusForCode(code);
    this.suggestions = options?.suggestions;
    this.details = options?.details;
  }
}

function defaultStatusForCode(code: DomainErrorCode): number {
  switch (code) {
    case "UNAUTHORIZED":
      return 401;
    case "FORBIDDEN":
      return 403;
    case "NOT_FOUND":
      return 404;
    case "CONFLICT":
    case "RESTAURANT_CONFLICT":
    case "CART_CHANGED":
    case "CONFIRMATION_USED":
    case "CONFIRMATION_EXPIRED":
    case "CANCEL_NOT_ALLOWED":
      return 409;
    case "VALIDATION_ERROR":
    case "RESTAURANT_CLOSED":
    case "DIET_VIOLATION":
    case "ALLERGEN_VIOLATION":
    case "UNKNOWN_ALLERGENS":
    case "BUDGET_EXCEEDED":
    case "CART_EMPTY":
    case "EXTRA_APPROVAL_REQUIRED":
    case "HUMAN_APPROVAL_REQUIRED":
      return 400;
    default:
      return 500;
  }
}
