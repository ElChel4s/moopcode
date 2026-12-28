import type { QuoterProposal } from "./quoterClient";

export const MOOPCODE_WHATSAPP_DISPLAY = "+591 75857759";
export const MOOPCODE_WHATSAPP_DIGITS = "59175857759";

export const PUBLIC_QUOTE_STATUSES = [
  "NUEVA",
  "REVISADA",
  "CONTACTADA",
  "CONVERTIDA",
  "DESCARTADA",
] as const;

export type PublicQuoteStatus = (typeof PUBLIC_QUOTE_STATUSES)[number];

export const PUBLIC_QUOTE_PACKAGES = [
  "BASICA",
  "RECOMENDADA",
  "COMPLETA",
] as const;

export type PublicQuotePackage = (typeof PUBLIC_QUOTE_PACKAGES)[number];

export interface PublicQuoteRecord {
  id: string;
  proposal_code: string;
  status: PublicQuoteStatus;
  company_name: string;
  contact_name: string;
  phone: string;
  email: string | null;
  notes: string | null;
  selected_package: PublicQuotePackage | null;
  total_bs: number | null;
  quote_data: QuoterProposal;
  created_at: string;
  updated_at: string;
}

export function normalizeWhatsAppDigits(rawPhone: string): string {
  const digits = rawPhone.replace(/\D/g, "");
  if (!digits) return "";
  if (digits.length === 8) {
    return `591${digits}`;
  }
  return digits;
}

export function buildWhatsAppUrl(rawPhone: string, message: string): string {
  const digits = normalizeWhatsAppDigits(rawPhone);
  if (!digits) return `https://wa.me/${MOOPCODE_WHATSAPP_DIGITS}`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}
