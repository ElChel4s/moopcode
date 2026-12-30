// =============================================================================
// MOOPCODE MODULE :: trx-core v1.0.0
// Capa de casos de uso (orquesta validators + calculations + TrxRepository).
// Nunca confía en totales ni arqueos calculados en cliente.
// =============================================================================

import type {
  AuditLogListFilters,
  CreateOrderRepositoryInput,
  DailyReportResult,
  OrderDetail,
  RefundPaymentInput,
  SessionListFilters,
  TrxRepository,
  UpdateAccountPatch,
  UpdateCategoryPatch,
  UpdateOrderPatch,
} from "../adapters/repository";
import {
  calculateCashArqueo,
  calculateCashSessionSummary,
  calculateOrderTotals,
  roundMoney,
  type CashArqueoResult,
  type CashSessionCalculationResult,
} from "../domain/calculations";
import type {
  CashSessionSummary,
  CategoryKind,
  CreateAccountInput,
  CreateCategoryInput,
  CreateOrderResult,
  LedgerSummaryReport,
  OpenCashSessionInput,
  OrderListFilters,
  PaginatedResult,
  PaymentListFilters,
  RegisterPaymentInput,
  RegisterPaymentResult,
  TransferBetweenAccountsInput,
  TransferBetweenAccountsResult,
  TrxAccount,
  TrxAuditLog,
  TrxCashSession,
  TrxCategory,
  TrxConfig,
  TrxConfigRecord,
  TrxOrder,
  TrxPayment,
  TrxTransfer,
  VoidPaymentResult,
} from "../domain/types";
import {
  validateCloseSessionInput,
  validateCreateOrderInput,
  validateRegisterPaymentInput,
  validateTransferInput,
  validateVoidPaymentInput,
} from "../domain/validators";

export type TrxServiceResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string };

export interface CloseSessionUseCaseInput {
  sessionId: string;
  actualBalance: number;
  notes?: string | null;
  actorId: string;
}

export interface CloseSessionUseCaseResult {
  session: TrxCashSession;
  summary: CashSessionCalculationResult;
  arqueo: CashArqueoResult;
}

function ok<T>(data: T): TrxServiceResult<T> {
  return { ok: true, data };
}

function fail<T>(code: string, message: string): TrxServiceResult<T> {
  return { ok: false, code, message };
}

function toServiceError<T>(err: unknown, fallbackCode = "REPOSITORY_ERROR"): TrxServiceResult<T> {
  const message =
    err instanceof Error && err.message.trim().length > 0
      ? err.message
      : "Ocurrió un error inesperado al procesar la operación.";
  return fail(fallbackCode, message);
}

export function createTrxService(repo: TrxRepository) {
  return {
    // -------------------------------------------------------------------------
    // Configuración
    // -------------------------------------------------------------------------
    async getConfig(orgId: string): Promise<TrxServiceResult<TrxConfigRecord>> {
      try {
        return ok(await repo.getConfig(orgId));
      } catch (err) {
        return toServiceError(err);
      }
    },

    async upsertConfig(
      orgId: string,
      patch: Partial<TrxConfig> & { actorId?: string }
    ): Promise<TrxServiceResult<TrxConfigRecord>> {
      if (
        patch.defaultTaxRate !== undefined &&
        (!Number.isFinite(patch.defaultTaxRate) ||
          patch.defaultTaxRate < 0 ||
          patch.defaultTaxRate > 100)
      ) {
        return fail(
          "INVALID_TAX_RATE",
          "La tasa de impuesto por defecto debe estar entre 0 y 100."
        );
      }
      if (
        patch.orderCodePrefix !== undefined &&
        (patch.orderCodePrefix.trim().length < 2 ||
          patch.orderCodePrefix.trim().length > 10)
      ) {
        return fail(
          "INVALID_ORDER_PREFIX",
          "El prefijo de numeración debe tener entre 2 y 10 caracteres."
        );
      }
      try {
        return ok(await repo.upsertConfig(orgId, patch));
      } catch (err) {
        return toServiceError(err);
      }
    },

    // -------------------------------------------------------------------------
    // Cuentas
    // -------------------------------------------------------------------------
    async listAccounts(
      orgId: string
    ): Promise<TrxServiceResult<readonly TrxAccount[]>> {
      try {
        return ok(await repo.listAccounts(orgId));
      } catch (err) {
        return toServiceError(err);
      }
    },

    async createAccount(
      orgId: string,
      input: Omit<CreateAccountInput, "orgId"> & { actorId?: string }
    ): Promise<TrxServiceResult<TrxAccount>> {
      if (!input.name || input.name.trim().length === 0) {
        return fail(
          "INVALID_ACCOUNT_NAME",
          "El nombre de la cuenta es obligatorio."
        );
      }
      if (
        input.openingBalance !== undefined &&
        !Number.isFinite(input.openingBalance)
      ) {
        return fail(
          "INVALID_OPENING_BALANCE",
          "El saldo inicial de la cuenta debe ser un número válido."
        );
      }
      try {
        return ok(await repo.createAccount(orgId, input));
      } catch (err) {
        return toServiceError(err);
      }
    },

    async updateAccount(
      orgId: string,
      id: string,
      patch: UpdateAccountPatch
    ): Promise<TrxServiceResult<TrxAccount>> {
      if (patch.name !== undefined && patch.name.trim().length === 0) {
        return fail(
          "INVALID_ACCOUNT_NAME",
          "El nombre de la cuenta no puede estar vacío."
        );
      }
      try {
        return ok(await repo.updateAccount(orgId, id, patch));
      } catch (err) {
        return toServiceError(err);
      }
    },

    // -------------------------------------------------------------------------
    // Categorías
    // -------------------------------------------------------------------------
    async listCategories(
      orgId: string,
      kind?: CategoryKind
    ): Promise<TrxServiceResult<readonly TrxCategory[]>> {
      try {
        return ok(await repo.listCategories(orgId, kind));
      } catch (err) {
        return toServiceError(err);
      }
    },

    async createCategory(
      orgId: string,
      input: Omit<CreateCategoryInput, "orgId"> & { actorId?: string }
    ): Promise<TrxServiceResult<TrxCategory>> {
      if (!input.name || input.name.trim().length === 0) {
        return fail(
          "INVALID_CATEGORY_NAME",
          "El nombre de la categoría es obligatorio."
        );
      }
      try {
        return ok(await repo.createCategory(orgId, input));
      } catch (err) {
        return toServiceError(err);
      }
    },

    async updateCategory(
      orgId: string,
      id: string,
      patch: UpdateCategoryPatch
    ): Promise<TrxServiceResult<TrxCategory>> {
      if (patch.name !== undefined && patch.name.trim().length === 0) {
        return fail(
          "INVALID_CATEGORY_NAME",
          "El nombre de la categoría no puede estar vacío."
        );
      }
      try {
        return ok(await repo.updateCategory(orgId, id, patch));
      } catch (err) {
        return toServiceError(err);
      }
    },

    // -------------------------------------------------------------------------
    // Sesiones de caja (apertura, resumen en vivo y cierre con arqueo)
    // -------------------------------------------------------------------------
    async openSession(
      orgId: string,
      input: Omit<OpenCashSessionInput, "orgId">
    ): Promise<TrxServiceResult<TrxCashSession>> {
      if (!input.accountId || input.accountId.trim().length === 0) {
        return fail(
          "MISSING_ACCOUNT_ID",
          "Debes seleccionar una cuenta para abrir la sesión de caja."
        );
      }
      if (!Number.isFinite(input.openingAmount) || roundMoney(input.openingAmount) < 0) {
        return fail(
          "INVALID_OPENING_AMOUNT",
          "El monto de apertura de caja no puede ser negativo."
        );
      }
      try {
        const existingOpen = await repo.getCurrentSession(orgId, input.accountId);
        if (existingOpen) {
          return fail(
            "SESSION_ALREADY_OPEN",
            "Esta cuenta ya tiene una sesión de caja abierta. Ciérrala antes de abrir un nuevo turno."
          );
        }
        return ok(await repo.openSession(orgId, input));
      } catch (err) {
        return toServiceError(err);
      }
    },

    async getCurrentSession(
      orgId: string,
      accountId: string
    ): Promise<TrxServiceResult<TrxCashSession | null>> {
      try {
        return ok(await repo.getCurrentSession(orgId, accountId));
      } catch (err) {
        return toServiceError(err);
      }
    },

    async getSessionSummary(
      orgId: string,
      sessionId: string
    ): Promise<TrxServiceResult<CashSessionSummary>> {
      try {
        const runtime = await repo.getSessionMovements(orgId, sessionId);
        if (!runtime) {
          return fail("SESSION_NOT_FOUND", "Sesión de caja no encontrada.");
        }
        const calc = calculateCashSessionSummary(
          runtime.session.openingAmount,
          runtime.payments,
          runtime.transfersIn,
          runtime.transfersOut
        );
        return ok({
          session: runtime.session,
          totalIn: calc.totalIn,
          totalOut: calc.totalOut,
          transfersIn: calc.transfersIn,
          transfersOut: calc.transfersOut,
          expectedAmount: calc.expectedBalance,
          byMethod: calc.byMethod,
        });
      } catch (err) {
        return toServiceError(err);
      }
    },

    async closeSession(
      orgId: string,
      input: CloseSessionUseCaseInput
    ): Promise<TrxServiceResult<CloseSessionUseCaseResult>> {
      const validation = validateCloseSessionInput({
        sessionId: input.sessionId,
        actualBalance: input.actualBalance,
      });
      if (!validation.ok) {
        return fail(validation.code, validation.message);
      }

      try {
        const runtime = await repo.getSessionMovements(orgId, input.sessionId);
        if (!runtime) {
          return fail("SESSION_NOT_FOUND", "Sesión de caja no encontrada.");
        }
        if (runtime.session.status === "CLOSED") {
          return fail(
            "SESSION_ALREADY_CLOSED",
            "Esta sesión de caja ya se encuentra cerrada."
          );
        }

        // Recálculo autoritativo en servidor (nunca confía en expectedBalance del cliente)
        const summary = calculateCashSessionSummary(
          runtime.session.openingAmount,
          runtime.payments,
          runtime.transfersIn,
          runtime.transfersOut
        );
        const arqueo = calculateCashArqueo(
          summary.expectedBalance,
          input.actualBalance
        );

        const closed = await repo.closeSession(orgId, {
          sessionId: input.sessionId,
          countedAmount: arqueo.actualBalance,
          expectedAmount: arqueo.expectedBalance,
          differenceAmount: arqueo.difference,
          notes: input.notes,
          actorId: input.actorId,
        });

        return ok({ session: closed, summary, arqueo });
      } catch (err) {
        return toServiceError(err);
      }
    },

    async listSessions(
      orgId: string,
      filters?: SessionListFilters
    ): Promise<TrxServiceResult<readonly TrxCashSession[]>> {
      try {
        return ok(await repo.listSessions(orgId, filters));
      } catch (err) {
        return toServiceError(err);
      }
    },

    // -------------------------------------------------------------------------
    // Órdenes con pagos iniciales mixtos
    // -------------------------------------------------------------------------
    async createOrderWithPayments(
      orgId: string,
      input: CreateOrderRepositoryInput
    ): Promise<TrxServiceResult<CreateOrderResult>> {
      try {
        const config = await repo.getConfig(orgId);
        const validation = validateCreateOrderInput(
          { ...input, orgId },
          config
        );
        if (!validation.ok) {
          return fail(validation.code, validation.message);
        }

        // Recálculo autoritativo de totales en servidor
        const authoritativeTotals = calculateOrderTotals(
          input.items,
          input.globalDiscount ?? 0,
          config
        );

        const result = await repo.createOrderWithPayments(
          orgId,
          input,
          authoritativeTotals
        );
        return ok(result);
      } catch (err) {
        return toServiceError(err);
      }
    },

    async listOrders(
      orgId: string,
      filters?: Omit<OrderListFilters, "orgId">
    ): Promise<TrxServiceResult<PaginatedResult<TrxOrder>>> {
      try {
        return ok(await repo.listOrders(orgId, filters));
      } catch (err) {
        return toServiceError(err);
      }
    },

    async getOrderById(
      orgId: string,
      id: string
    ): Promise<TrxServiceResult<OrderDetail>> {
      try {
        const detail = await repo.getOrderById(orgId, id);
        if (!detail) {
          return fail("ORDER_NOT_FOUND", "Orden no encontrada.");
        }
        return ok(detail);
      } catch (err) {
        return toServiceError(err);
      }
    },

    async updateOrder(
      orgId: string,
      id: string,
      patch: UpdateOrderPatch
    ): Promise<TrxServiceResult<TrxOrder>> {
      try {
        return ok(await repo.updateOrder(orgId, id, patch));
      } catch (err) {
        return toServiceError(err);
      }
    },

    // -------------------------------------------------------------------------
    // Pagos, anulaciones (soft-void) y reembolsos
    // -------------------------------------------------------------------------
    async listPayments(
      orgId: string,
      filters?: Omit<PaymentListFilters, "orgId">
    ): Promise<TrxServiceResult<PaginatedResult<TrxPayment>>> {
      try {
        return ok(await repo.listPayments(orgId, filters));
      } catch (err) {
        return toServiceError(err);
      }
    },

    async registerPayment(
      orgId: string,
      input: Omit<RegisterPaymentInput, "orgId">
    ): Promise<TrxServiceResult<RegisterPaymentResult>> {
      try {
        const config = await repo.getConfig(orgId);
        const orderDetail = input.orderId
          ? await repo.getOrderById(orgId, input.orderId)
          : null;

        if (input.orderId && !orderDetail) {
          return fail("ORDER_NOT_FOUND", "La orden asociada no existe.");
        }

        const validation = validateRegisterPaymentInput(
          { ...input, orgId },
          orderDetail?.order ?? null,
          config
        );
        if (!validation.ok) {
          return fail(validation.code, validation.message);
        }

        const result = await repo.registerPayment(orgId, {
          ...input,
          amount: roundMoney(input.amount),
        });
        return ok(result);
      } catch (err) {
        return toServiceError(err);
      }
    },

    async voidPayment(
      orgId: string,
      paymentId: string,
      reason: string,
      actorId: string
    ): Promise<TrxServiceResult<VoidPaymentResult>> {
      try {
        const payment = await repo.getPaymentById(orgId, paymentId);
        if (!payment) {
          return fail("PAYMENT_NOT_FOUND", "Pago no encontrado.");
        }

        const config = await repo.getConfig(orgId);
        const session = payment.sessionId
          ? await repo.getSessionById(orgId, payment.sessionId)
          : null;

        const validation = validateVoidPaymentInput(
          payment,
          reason,
          session?.status ?? null,
          config
        );
        if (!validation.ok) {
          return fail(validation.code, validation.message);
        }

        return ok(await repo.voidPayment(orgId, paymentId, reason, actorId));
      } catch (err) {
        return toServiceError(err);
      }
    },

    async refundPayment(
      orgId: string,
      paymentId: string,
      input: RefundPaymentInput
    ): Promise<TrxServiceResult<RegisterPaymentResult>> {
      try {
        const original = await repo.getPaymentById(orgId, paymentId);
        if (!original) {
          return fail("PAYMENT_NOT_FOUND", "Pago original no encontrado.");
        }
        if (original.status === "VOIDED") {
          return fail(
            "PAYMENT_ALREADY_VOIDED",
            "No se puede emitir un reembolso sobre un pago anulado."
          );
        }
        if (original.direction !== "IN") {
          return fail(
            "INVALID_REFUND_SOURCE",
            "Solo se pueden reembolsar pagos de ingreso (IN)."
          );
        }
        if (!Number.isFinite(input.amount) || roundMoney(input.amount) <= 0) {
          return fail(
            "INVALID_PAYMENT_AMOUNT",
            "El monto del reembolso debe ser mayor a 0."
          );
        }
        if (roundMoney(input.amount) > original.amount) {
          return fail(
            "REFUND_EXCEEDS_PAYMENT",
            `El monto del reembolso (${roundMoney(input.amount).toFixed(2)}) no puede exceder el pago original (${original.amount.toFixed(2)}).`
          );
        }

        const config = await repo.getConfig(orgId);
        const validation = validateRegisterPaymentInput(
          {
            orgId,
            orderId: original.orderId,
            accountId: input.accountId ?? original.accountId,
            sessionId: input.sessionId ?? null,
            categoryId: original.categoryId,
            referencePaymentId: original.id,
            direction: "OUT",
            method: input.method ?? original.method,
            amount: roundMoney(input.amount),
            currency: original.currency,
            referenceCode: input.referenceCode ?? null,
            notes: input.notes ?? null,
            idempotencyKey: input.idempotencyKey,
            actorId: input.actorId,
          },
          null,
          config
        );
        if (!validation.ok) {
          return fail(validation.code, validation.message);
        }

        return ok(
          await repo.refundPayment(orgId, paymentId, {
            ...input,
            amount: roundMoney(input.amount),
          })
        );
      } catch (err) {
        return toServiceError(err);
      }
    },

    // -------------------------------------------------------------------------
    // Transferencias internas entre cuentas
    // -------------------------------------------------------------------------
    async transferBetweenAccounts(
      orgId: string,
      input: Omit<TransferBetweenAccountsInput, "orgId">
    ): Promise<TrxServiceResult<TransferBetweenAccountsResult>> {
      const validation = validateTransferInput(input);
      if (!validation.ok) {
        return fail(validation.code, validation.message);
      }
      try {
        return ok(
          await repo.transferBetweenAccounts(orgId, {
            ...input,
            amount: roundMoney(input.amount),
          })
        );
      } catch (err) {
        return toServiceError(err);
      }
    },

    async listTransfers(
      orgId: string
    ): Promise<TrxServiceResult<readonly TrxTransfer[]>> {
      try {
        return ok(await repo.listTransfers(orgId));
      } catch (err) {
        return toServiceError(err);
      }
    },

    // -------------------------------------------------------------------------
    // Cuentas por cobrar, reportes y auditoría
    // -------------------------------------------------------------------------
    async listReceivables(
      orgId: string
    ): Promise<TrxServiceResult<readonly TrxOrder[]>> {
      try {
        return ok(await repo.listReceivables(orgId));
      } catch (err) {
        return toServiceError(err);
      }
    },

    async getDailyReport(
      orgId: string,
      date: string,
      accountId?: string
    ): Promise<TrxServiceResult<DailyReportResult>> {
      try {
        return ok(await repo.getDailyReport(orgId, date, accountId));
      } catch (err) {
        return toServiceError(err);
      }
    },

    async getSummaryReport(
      orgId: string,
      from: string,
      to: string,
      accountId?: string
    ): Promise<TrxServiceResult<LedgerSummaryReport>> {
      try {
        return ok(await repo.getSummaryReport(orgId, from, to, accountId));
      } catch (err) {
        return toServiceError(err);
      }
    },

    async listAuditLog(
      orgId: string,
      filters?: AuditLogListFilters
    ): Promise<TrxServiceResult<readonly TrxAuditLog[]>> {
      try {
        return ok(await repo.listAuditLog(orgId, filters));
      } catch (err) {
        return toServiceError(err);
      }
    },
  };
}

export type TrxService = ReturnType<typeof createTrxService>;
