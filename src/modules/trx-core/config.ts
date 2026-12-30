import type { TrxConfig } from "./domain/types";

export const DEFAULT_TRX_CONFIG: TrxConfig = {
  allowPartialPayments: true,
  requireOpenSession: false,
  allowVoidAfterClose: false,
  enableSellerTracking: true,
  enableTax: false,
  defaultTaxRate: 0,
  defaultCurrency: "BOB",
  orderCodePrefix: "TRX",
};
