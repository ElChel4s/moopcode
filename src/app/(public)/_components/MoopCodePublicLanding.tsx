"use client";

import React, { useEffect, useRef, useState } from "react";
import {
  AI_CONSUMPTION_PLANS,
  cleanPlainPrice,
  hasSelectedAiModule,
} from "@/lib/proposalTemplates";
import {
  computePublicTiers,
  printProposalPdf,
} from "@/lib/publicQuotePdf";
import {
  buildWhatsAppUrl,
  MOOPCODE_WHATSAPP_DISPLAY,
  type PublicQuotePackage,
} from "@/lib/publicQuotesTypes";
import {
  compactProposalForRequest,
  EMPTY_CONVERSATION_MEMORY,
  sendQuoterMessage,
  type ConversationMemory,
  type QuoterInlineSnapshot,
  type QuoterMessage,
  type QuoterModule,
  type QuoterProposal,
  type QuoterReply,
  type QuoterRequestPayload,
} from "@/lib/quoterClient";

export type {
  ConversationMemory,
  QuoterInlineSnapshot,
  QuoterMessage,
  QuoterModule,
  QuoterProposal,
  QuoterReply,
  QuoterRequestPayload,
};

const PUBLIC_QUOTER_STORAGE_KEY = "moopcode_public_quoter_v1";

// =============================================================================
// UTILIDADES DE INTERPOLACIÓN (100% GPU: transform, opacity, clip-path, dashoffset)
// =============================================================================
const clamp01 = (v: number): number => {
  if (!Number.isFinite(v)) return 0;
  return Math.min(1, Math.max(0, v));
};

const rangeProgress = (p: number, start: number, end: number): number => {
  if (end === start) return 0;
  return clamp01((p - start) / (end - start));
};

const easeOutCubic = (t: number): number => 1 - Math.pow(1 - t, 3);

const easeInOutCubic = (t: number): number =>
  t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

let publicMsgSeq = 0;
function nextPublicMsgId(prefix: "u" | "s"): string {
  publicMsgSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${publicMsgSeq}`;
}

function createPublicSessionId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `pub-${crypto.randomUUID().replace(/-/g, "").slice(0, 16)}`;
  }
  publicMsgSeq += 1;
  return `pub-session-${publicMsgSeq}`;
}

function formatLocalTime(): string {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, "0")}:${String(
    d.getMinutes()
  ).padStart(2, "0")}`;
}

// =============================================================================
// TIPOS Y DATOS EDITORIALES
// =============================================================================
interface WorldAct {
  index: number;
  code: string;
  tag: string;
  headline: string;
  description: string;
  targetProgress: number;
}

interface ChaosCardPose {
  id: string;
  paperTitle: string;
  paperMeta: string;
  paperNote: string;
  digitalCode: string;
  digitalTitle: string;
  digitalMetric: string;
  digitalSub: string;
  x: number;
  y: number;
  z: number;
  rotZ: number;
  rotX: number;
  rotY: number;
  flipDelay: number;
}

interface ProcessStage {
  number: string;
  title: string;
  summary: string;
  deliverable: string;
}

interface CapabilityItem {
  code: string;
  title: string;
  detail: string;
  examples: string[];
  accentTag: string;
}

interface FaqItem {
  id: string;
  question: string;
  answer: string;
}

interface NavSectionItem {
  id: string;
  number: string;
  label: string;
  shortLabel: string;
  previewTitle: string;
  previewDesc: string;
  accent: string;
}

export interface MoopCodeLandingProps {
  onSendMessage?: (payload: QuoterRequestPayload) => Promise<QuoterReply | null>;
}

const NAV_SECTIONS: NavSectionItem[] = [
  {
    id: "inicio",
    number: "01",
    label: "Inicio",
    shortLabel: "Inicio",
    previewTitle: "Arquitectura abierta",
    previewDesc:
      "Software a medida, páginas web editoriales e ideas personales hechas código.",
    accent: "#1B4D6E",
  },
  {
    id: "mundos",
    number: "02",
    label: "Los 3 Mundos",
    shortLabel: "01 · Mundos",
    previewTitle: "Scrollytelling 3D",
    previewDesc:
      "Del caos en papel a sistemas de control, webs propias y proyectos creativos.",
    accent: "#1E6F5C",
  },
  {
    id: "ejemplos",
    number: "03",
    label: "Ejemplos en vivo",
    shortLabel: "Ejemplos",
    previewTitle: "Vitrina interactiva",
    previewDesc:
      "Mockups reales de control de caja, landings con ritmo y apps personales.",
    accent: "#1B4D6E",
  },
  {
    id: "proceso",
    number: "04",
    label: "Cómo trabajamos",
    shortLabel: "Proceso",
    previewTitle: "4 etapas claras",
    previewDesc:
      "Desde conversar tu idea hasta el prototipo vivo, desarrollo y respaldo.",
    accent: "#1E6F5C",
  },
  {
    id: "preguntas",
    number: "05",
    label: "Preguntas frecuentes",
    shortLabel: "Preguntas",
    previewTitle: "Dudas comunes",
    previewDesc:
      "Tiempos reales, propiedad del código, proyectos creativos y soporte.",
    accent: "#832158",
  },
];

const QUOTER_STARTERS: string[] = [
  "Ordenar mi negocio",
  "Hacer una página web",
  "Tengo una idea personal",
];

const WORLD_ACTS: WorldAct[] = [
  {
    index: 0,
    code: "01",
    tag: "01 — Sistemas a medida",
    headline: "Ordenamos operaciones reales con software simple y tuyo.",
    description:
      "Transformamos cuadernos, hojas sueltas y cuentas dispersas en módulos digitales limpios para pedidos, caja, roles y reportes.",
    targetProgress: 0.18,
  },
  {
    index: 1,
    code: "02",
    tag: "02 — Páginas web",
    headline: "Presencia digital rápida, única y diseñada para destacar.",
    description:
      "Construimos sitios editoriales y landings con dirección de arte propia, carga veloz y animaciones fluidas en GPU.",
    targetProgress: 0.52,
  },
  {
    index: 2,
    code: "03",
    tag: "03 — Ideas creativas y personales",
    headline: "Porque el código no solo sirve para empresas.",
    description:
      "Apps personales, herramientas experimentales con IA y regalos o experiencias interactivas hechas fuera de molde.",
    targetProgress: 0.9,
  },
];

const BUSINESS_CARDS: ChaosCardPose[] = [
  {
    id: "pedidos",
    paperTitle: "Pedido urgente (tallas? dorsal?)",
    paperMeta: "Cuaderno #12",
    paperNote: "* Revisar en WhatsApp",
    digitalCode: "Módulo 01",
    digitalTitle: "Pedidos y tallas",
    digitalMetric: "18 órdenes",
    digitalSub: "Estado validado",
    x: -26,
    y: -18,
    z: 36,
    rotZ: -10,
    rotX: 6,
    rotY: -6,
    flipDelay: 0.0,
  },
  {
    id: "caja",
    paperTitle: "Adelanto 50% en servilleta",
    paperMeta: "Nota de caja",
    paperNote: "¿Falta sumar saldo?",
    digitalCode: "Módulo 02",
    digitalTitle: "Caja y saldos",
    digitalMetric: "Bs. 3,420",
    digitalSub: "Cuadre automático",
    x: 28,
    y: -14,
    z: -14,
    rotZ: 11,
    rotX: -5,
    rotY: 7,
    flipDelay: 0.025,
  },
  {
    id: "roles",
    paperTitle: "¿Quién cambió el precio ayer?",
    paperMeta: "Turno tarde",
    paperNote: "Sin control de acceso",
    digitalCode: "Módulo 03",
    digitalTitle: "Roles y permisos",
    digitalMetric: "4 cargos",
    digitalSub: "Bitácora activa",
    x: -22,
    y: 22,
    z: 48,
    rotZ: 8,
    rotX: -7,
    rotY: -5,
    flipDelay: 0.05,
  },
  {
    id: "reportes",
    paperTitle: "Recibo a mano con copia borrosa",
    paperMeta: "Talonario #04",
    paperNote: "Difícil de reenviar",
    digitalCode: "Módulo 04",
    digitalTitle: "Reportes WhatsApp",
    digitalMetric: "1 clic",
    digitalSub: "PDF y respaldo nube",
    x: 24,
    y: 18,
    z: 16,
    rotZ: -11,
    rotX: 5,
    rotY: 6,
    flipDelay: 0.075,
  },
];

const PROCESS_STAGES: ProcessStage[] = [
  {
    number: "01",
    title: "Conversamos tu idea",
    summary:
      "Escuchamos qué quieres ordenar o construir sin formularios eternos ni palabras técnicas innecesarias.",
    deliverable: "Alcance claro y presupuesto",
  },
  {
    number: "02",
    title: "Prototipo vivo",
    summary:
      "Antes de escribir la lógica final, ves y pruebas las pantallas reales en tu computadora o celular.",
    deliverable: "Vista interactiva navegable",
  },
  {
    number: "03",
    title: "Desarrollo a medida",
    summary:
      "Programamos cada módulo con código limpio, base de datos privada y entregas parciales verificables.",
    deliverable: "Sistema funcional por fases",
  },
  {
    number: "04",
    title: "Entrega y respaldo",
    summary:
      "Publicamos en línea, capacitamos a tu equipo y dejamos 3 meses de garantía directa sobre lo entregado.",
    deliverable: "Despliegue + garantía 3 meses",
  },
];

const CAPABILITIES: CapabilityItem[] = [
  {
    code: "01",
    title: "Sistemas de control y gestión",
    detail:
      "Plataformas privadas para llevar pedidos, inventario, caja, clientes y reportes diarios sin depender de planillas frágiles.",
    examples: [
      "Pedidos y entregas",
      "Control de caja",
      "Inventario",
      "Roles de equipo",
    ],
    accentTag: "Negocios",
  },
  {
    code: "02",
    title: "Páginas web y lanzamientos",
    detail:
      "Sitios editoriales, portafolios y landings con identidad propia, carga instantánea y animaciones cuidadas.",
    examples: [
      "Web editorial",
      "Landing de marca",
      "Catálogo en línea",
      "SEO técnico",
    ],
    accentTag: "Presencia web",
  },
  {
    code: "03",
    title: "Ideas creativas y personales",
    detail:
      "No todo tiene que ser un ERP. Construimos apps personales, scrapbooks animados, regalos digitales y herramientas únicas.",
    examples: [
      "Apps personales",
      "Scrapbooks vivos",
      "Regalos digitales",
      "Mini-juegos web",
    ],
    accentTag: "Fuera de molde",
  },
  {
    code: "04",
    title: "Integraciones e IA aplicada",
    detail:
      "Conectamos asistentes útiles, generación automática de PDFs y flujos con WhatsApp que ahorran horas cada semana.",
    examples: [
      "Asistentes IA",
      "Flujos WhatsApp",
      "PDFs automáticos",
      "Automatizaciones",
    ],
    accentTag: "Automatización",
  },
];

const FAQ_ITEMS: FaqItem[] = [
  {
    id: "faq-1",
    question: "¿Necesito saber de tecnología para pedir un proyecto?",
    answer:
      "Para nada. Solo cuéntanos qué problema quieres resolver o qué idea tienes en mente en tus propias palabras. Nosotros lo traducimos a pantallas claras, módulos y un presupuesto fácil de entender.",
  },
  {
    id: "faq-2",
    question: "¿Cuánto tiempo tarda un sistema o una página web?",
    answer:
      "Una página web editorial o una idea personal suele estar lista en 1 a 2 semanas. Un sistema de control a medida para negocio normalmente toma entre 2 y 4 semanas con entregas parciales desde los primeros días.",
  },
  {
    id: "faq-3",
    question: "¿También hacen ideas personales, experimentales o creativas?",
    answer:
      "Sí. Disfrutamos tanto ordenar la operación de una empresa como construir un scrapbook interactivo, un regalo digital con audio o una herramienta personal que no existe en ninguna tienda de apps.",
  },
  {
    id: "faq-4",
    question: "¿Me quedo con el control y el respaldo de lo que se construye?",
    answer:
      "Totalmente. Trabajamos con pago único por desarrollo sin licencias obligatorias por usuario. Tu información queda respaldada en la nube y puedes elegir entre hospedaje gestionado por MoopCode o tu propio servidor.",
  },
];

// =============================================================================
// MODAL PARA ENVIAR COTIZACIÓN A MOOPCODE (SOLO JSON ESTRUCTURADO)
// =============================================================================
function SendQuoteModal({
  open,
  onClose,
  proposal,
}: {
  open: boolean;
  onClose: () => void;
  proposal: QuoterProposal;
}) {
  const tiers = computePublicTiers(proposal.modules);
  const [selectedPackage, setSelectedPackage] =
    useState<PublicQuotePackage>("RECOMENDADA");
  const [companyName, setCompanyName] = useState("");
  const [contactName, setContactName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submittedCode, setSubmittedCode] = useState<string | null>(null);

  if (!open) return null;

  const packageTotal =
    selectedPackage === "BASICA"
      ? tiers.basicTotal
      : selectedPackage === "COMPLETA"
      ? tiers.completeTotal
      : tiers.recommendedTotal;

  const handleClose = () => {
    setErrorMsg(null);
    setSubmittedCode(null);
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setErrorMsg(null);

    if (companyName.trim().length < 2) {
      setErrorMsg("Ingresa el nombre de tu empresa o negocio.");
      return;
    }
    if (contactName.trim().length < 2) {
      setErrorMsg("Ingresa tu nombre de contacto.");
      return;
    }
    if (phone.trim().length < 6) {
      setErrorMsg("Ingresa tu número de WhatsApp o celular.");
      return;
    }

    setSubmitting(true);
    try {
      const response = await fetch("/api/public/quotes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          company_name: companyName.trim(),
          contact_name: contactName.trim(),
          phone: phone.trim(),
          email: email.trim() || null,
          notes: notes.trim() || null,
          selected_package: selectedPackage,
          total_bs: packageTotal,
          quote_data: proposal,
        }),
      });

      const payload = (await response.json()) as {
        ok?: boolean;
        proposal_code?: string;
        error?: string;
      };

      if (!response.ok || !payload.ok || !payload.proposal_code) {
        setErrorMsg(
          payload.error ||
            "No pudimos enviar tu cotización en este momento. Inténtalo de nuevo o confírmala por WhatsApp."
        );
        return;
      }

      setSubmittedCode(payload.proposal_code);
    } catch {
      setErrorMsg(
        "Hubo un problema de conexión. Verifica tu internet e inténtalo nuevamente."
      );
    } finally {
      setSubmitting(false);
    }
  };

  const whatsappMessage = submittedCode
    ? `Hola MoopCode, envié la cotización ${submittedCode} para "${companyName.trim()}" (${proposal.projectTitle} — Opción ${selectedPackage}: ${packageTotal.toLocaleString("es-BO")} Bs.). Me gustaría confirmar los detalles.`
    : "";

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Enviar cotización a MoopCode"
      className="fixed inset-0 z-[95] flex items-center justify-center bg-[#13191B]/45 backdrop-blur-sm p-4"
      onClick={handleClose}
    >
      <div
        className="w-full max-w-lg bg-[#F2F4F5] border border-[#13191B]/18 rounded-tl-[26px] rounded-tr-[8px] rounded-br-[26px] rounded-bl-[8px] shadow-2xl overflow-hidden max-h-[92dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="shrink-0 px-6 py-4 border-b border-[#13191B]/12 bg-white/80 flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-lg font-semibold text-[#13191B]">
              {submittedCode
                ? "Cotización enviada"
                : "Enviar cotización a MoopCode"}
            </h3>
            <p className="text-xs text-[#4A5559] truncate">
              {proposal.projectTitle}
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Cerrar ventana"
            className="h-9 w-9 rounded-full border border-[#13191B]/15 bg-[#E6E8E9]/60 text-[#13191B] hover:border-[#832158] hover:text-[#832158] transition-colors flex items-center justify-center cursor-pointer"
          >
            ✕
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-6 py-5">
          {submittedCode ? (
            <div className="space-y-4 text-center py-3">
              <div className="mx-auto h-12 w-12 rounded-2xl bg-[#1E6F5C]/12 border border-[#1E6F5C]/25 flex items-center justify-center text-[#1E6F5C] text-xl font-bold">
                ✓
              </div>
              <div className="space-y-1">
                <p className="text-sm text-[#4A5559]">
                  Recibimos tu solicitud correctamente. Tu código de referencia
                  es:
                </p>
                <div className="font-display text-2xl font-bold text-[#13191B] tabular-nums tracking-tight">
                  {submittedCode}
                </div>
                <p className="text-xs text-[#4A5559] pt-1">
                  Opción <strong>{selectedPackage}</strong> ·{" "}
                  <span className="tabular-nums font-semibold">
                    {packageTotal.toLocaleString("es-BO")} Bs.
                  </span>
                </p>
              </div>
              <div className="flex flex-col sm:flex-row gap-2.5 pt-2">
                <a
                  href={buildWhatsAppUrl(
                    MOOPCODE_WHATSAPP_DISPLAY,
                    whatsappMessage
                  )}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 min-h-[44px] px-4 inline-flex items-center justify-center bg-[#1E6F5C] text-white text-xs sm:text-sm font-semibold rounded-tl-[18px] rounded-tr-[6px] rounded-br-[18px] rounded-bl-[6px] hover:opacity-95 transition-opacity"
                >
                  Confirmar por WhatsApp
                </a>
                <button
                  type="button"
                  onClick={handleClose}
                  className="min-h-[44px] px-5 bg-white border border-[#13191B]/18 text-[#13191B] text-xs sm:text-sm font-semibold rounded-xl hover:border-[#1B4D6E] transition-colors cursor-pointer"
                >
                  Cerrar
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3.5">
              {/* Selector de paquete */}
              <div className="space-y-1.5">
                <span className="block text-xs font-semibold text-[#13191B]">
                  Opción de interés
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {(
                    [
                      {
                        key: "BASICA",
                        label: "Básica",
                        amount: tiers.basicTotal,
                      },
                      {
                        key: "RECOMENDADA",
                        label: "Recomendada",
                        amount: tiers.recommendedTotal,
                      },
                      {
                        key: "COMPLETA",
                        label: "Completa",
                        amount: tiers.completeTotal,
                      },
                    ] as const
                  ).map((pkg) => {
                    const active = selectedPackage === pkg.key;
                    return (
                      <button
                        key={pkg.key}
                        type="button"
                        onClick={() => setSelectedPackage(pkg.key)}
                        className={`p-2.5 rounded-xl border text-left transition-colors cursor-pointer ${
                          active
                            ? "bg-[#832158]/[0.07] border-[#832158] text-[#832158]"
                            : "bg-white border-[#13191B]/12 text-[#13191B] hover:border-[#1B4D6E]"
                        }`}
                      >
                        <span className="block text-[10px] font-semibold">
                          {pkg.label}
                        </span>
                        <span className="font-display text-xs font-bold tabular-nums">
                          {pkg.amount.toLocaleString("es-BO")} Bs.
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#13191B]">
                    Nombre de la empresa / negocio *
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={companyName}
                    onChange={(e) => setCompanyName(e.target.value)}
                    placeholder="Ej. Taller Central"
                    className="w-full min-h-[42px] px-3 rounded-xl bg-white border border-[#13191B]/16 text-sm text-[#13191B] focus:outline-none focus:border-[#832158]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#13191B]">
                    Nombre de contacto *
                  </span>
                  <input
                    type="text"
                    required
                    maxLength={120}
                    value={contactName}
                    onChange={(e) => setContactName(e.target.value)}
                    placeholder="Tu nombre completo"
                    className="w-full min-h-[42px] px-3 rounded-xl bg-white border border-[#13191B]/16 text-sm text-[#13191B] focus:outline-none focus:border-[#832158]"
                  />
                </label>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#13191B]">
                    Número de WhatsApp / Celular *
                  </span>
                  <input
                    type="tel"
                    required
                    maxLength={32}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+591 7XXXXXXX"
                    className="w-full min-h-[42px] px-3 rounded-xl bg-white border border-[#13191B]/16 text-sm text-[#13191B] tabular-nums focus:outline-none focus:border-[#832158]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-semibold text-[#13191B]">
                    Correo electrónico (opcional)
                  </span>
                  <input
                    type="email"
                    maxLength={160}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="correo@negocio.com"
                    className="w-full min-h-[42px] px-3 rounded-xl bg-white border border-[#13191B]/16 text-sm text-[#13191B] focus:outline-none focus:border-[#832158]"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-[#13191B]">
                  Comentario / consulta adicional (opcional)
                </span>
                <textarea
                  rows={2}
                  maxLength={1000}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Cuéntanos si tienes alguna fecha objetivo o duda específica..."
                  className="w-full px-3 py-2.5 rounded-xl bg-white border border-[#13191B]/16 text-sm text-[#13191B] resize-none focus:outline-none focus:border-[#832158]"
                />
              </label>

              {errorMsg && (
                <p className="text-xs font-medium text-[#832158] bg-[#832158]/[0.08] border border-[#832158]/25 rounded-xl px-3 py-2">
                  {errorMsg}
                </p>
              )}

              <div className="flex flex-col-reverse sm:flex-row gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={handleClose}
                  className="min-h-[44px] px-5 bg-white border border-[#13191B]/16 text-[#13191B] text-xs sm:text-sm font-semibold rounded-xl hover:border-[#1B4D6E] transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="flex-1 min-h-[44px] px-5 bg-[#832158] text-[#F2F4F5] text-xs sm:text-sm font-semibold rounded-tl-[20px] rounded-tr-[6px] rounded-br-[20px] rounded-bl-[6px] hover:opacity-95 disabled:opacity-55 transition-opacity cursor-pointer"
                >
                  {submitting ? "Enviando..." : "Enviar cotización a MoopCode"}
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

// =============================================================================
// SECCIÓN 1: NAVEGACIÓN EDITORIAL ESTILO AWWWARDS + OVERLAY + MÓVIL FLOTANTE
// =============================================================================
function EditorialNavigation({
  activeSectionIndex,
  scrollProgress,
  menuOpen,
  setMenuOpen,
  onOpenQuoter,
  reducedMotion,
}: {
  activeSectionIndex: number;
  scrollProgress: number;
  menuOpen: boolean;
  setMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  onOpenQuoter: () => void;
  reducedMotion: boolean;
}) {
  const [hoveredNav, setHoveredNav] = useState<NavSectionItem>(NAV_SECTIONS[0]);
  const ctaRef = useRef<HTMLButtonElement>(null);

  const handleCtaMove = (e: React.MouseEvent<HTMLButtonElement>) => {
    if (reducedMotion) return;
    if (
      typeof window !== "undefined" &&
      !window.matchMedia("(hover: hover)").matches
    )
      return;
    const el = ctaRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = (e.clientX - (rect.left + rect.width / 2)) * 0.14;
    const y = (e.clientY - (rect.top + rect.height / 2)) * 0.14;
    el.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  };

  const handleCtaLeave = () => {
    if (ctaRef.current) {
      ctaRef.current.style.transform = "translate3d(0px, 0px, 0)";
    }
  };

  const handleNavClick = (id: string) => {
    setMenuOpen(false);
    const target = document.getElementById(id);
    if (target) {
      target.scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth" });
    }
  };

  return (
    <>
      {/* Barra superior ultra fina de 2px: progreso continuo de scroll (GPU scaleX) */}
      <div
        aria-hidden="true"
        className="fixed top-0 left-0 right-0 z-[70] h-[2px] bg-[#13191B]/8 pointer-events-none"
      >
        <div
          className="h-full origin-left"
          style={{
            background: "linear-gradient(90deg, #1B4D6E 0%, #1E6F5C 100%)",
            transform: `scaleX(${clamp01(scrollProgress)})`,
          }}
        />
      </div>

      {/* ESQUINAS EDITORIALES SUPERIORES */}
      <header className="fixed top-0 left-0 right-0 z-[60] pointer-events-none px-4 sm:px-8 lg:px-12 pt-4 sm:pt-5">
        <div className="max-w-7xl mx-auto flex items-center justify-between gap-4">
          {/* Esquina Superior Izquierda: Sello MOOPCODE + Indicador de sección vivo */}
          <div className="pointer-events-auto inline-flex items-center gap-3 px-4 py-2 bg-[#F2F4F5]/90 backdrop-blur-md border border-[#13191B]/10 rounded-tl-[20px] rounded-tr-[6px] rounded-br-[20px] rounded-bl-[6px] min-h-[44px]">
            <a
              href="#inicio"
              onClick={(e) => {
                e.preventDefault();
                handleNavClick("inicio");
              }}
              className="font-display text-sm sm:text-base font-bold tracking-[0.06em] text-[#13191B]"
            >
              MOOPCODE
            </a>

            {/* Indicador vivo de sección actual en Desktop con translateY */}
            <div className="hidden md:flex items-center gap-2.5 pl-3 border-l border-[#13191B]/14">
              <div className="h-[18px] overflow-hidden">
                <div
                  className="section-ticker-track"
                  style={{
                    transform: `translate3d(0, ${-activeSectionIndex * 18}px, 0)`,
                  }}
                >
                  {NAV_SECTIONS.map((sec) => (
                    <div
                      key={sec.id}
                      className="h-[18px] flex items-center text-xs font-medium text-[#4A5559] tabular-nums whitespace-nowrap"
                    >
                      {sec.shortLabel}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Esquina Superior Derecha: Cotizador (Desktop) + Botón Menú (2 líneas -> X) */}
          <div className="pointer-events-auto flex items-center gap-2.5">
            <button
              ref={ctaRef}
              type="button"
              onClick={onOpenQuoter}
              onMouseMove={handleCtaMove}
              onMouseLeave={handleCtaLeave}
              className="hidden md:inline-flex cta-magnetic min-h-[44px] px-4 sm:px-5 items-center gap-2 bg-[#1B4D6E] text-[#F2F4F5] text-xs sm:text-sm font-semibold rounded-tl-[22px] rounded-tr-[6px] rounded-br-[22px] rounded-bl-[6px] hover:bg-[#1E6F5C] transition-colors cursor-pointer shadow-sm"
            >
              <svg
                width="15"
                height="15"
                viewBox="0 0 18 18"
                fill="none"
                aria-hidden="true"
              >
                <rect
                  x="2.5"
                  y="2.5"
                  width="13"
                  height="13"
                  rx="2.5"
                  stroke="currentColor"
                  strokeWidth="1.25"
                />
                <path
                  d="M5.5 7H12.5M5.5 10.5H10"
                  stroke="currentColor"
                  strokeWidth="1.25"
                  strokeLinecap="round"
                />
                <circle cx="12.5" cy="10.5" r="1" fill="currentColor" />
              </svg>
              <span>Cotizador</span>
            </button>

            <button
              type="button"
              aria-label={menuOpen ? "Cerrar menú" : "Abrir menú"}
              aria-expanded={menuOpen}
              onClick={() => setMenuOpen((o) => !o)}
              className="min-w-[44px] min-h-[44px] px-3.5 bg-[#F2F4F5]/95 backdrop-blur-md border border-[#13191B]/12 rounded-tl-[20px] rounded-tr-[6px] rounded-br-[20px] rounded-bl-[6px] inline-flex items-center justify-center gap-2.5 text-xs font-semibold text-[#13191B] hover:border-[#1B4D6E] transition-colors cursor-pointer"
            >
              <span className="hidden sm:inline">
                {menuOpen ? "Cerrar" : "Menú"}
              </span>
              <span className="relative w-4 h-3 flex flex-col justify-between">
                <span
                  className={`block h-[1.5px] w-4 bg-[#13191B] origin-center transition-transform duration-300 ${
                    menuOpen ? "translate-y-[5.25px] rotate-45" : ""
                  }`}
                />
                <span
                  className={`block h-[1.5px] w-4 bg-[#13191B] origin-center transition-transform duration-300 ${
                    menuOpen ? "-translate-y-[5.25px] -rotate-45" : ""
                  }`}
                />
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* OVERLAY EDITORIAL DE PANTALLA COMPLETA (clip-path GPU) */}
      <div
        aria-hidden={!menuOpen}
        className={`menu-overlay fixed inset-0 z-[55] bg-[#E6E8E9] text-[#13191B] flex flex-col justify-between px-5 sm:px-10 lg:px-16 pt-24 pb-8 overflow-y-auto ${
          menuOpen ? "is-open pointer-events-auto" : "pointer-events-none"
        }`}
      >
        <div className="max-w-7xl w-full mx-auto flex-1 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center py-4">
          <nav
            aria-label="Menú editorial"
            className="lg:col-span-7 space-y-2 sm:space-y-3"
          >
            {NAV_SECTIONS.map((item) => {
              const isHovered = hoveredNav.id === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onMouseEnter={() => setHoveredNav(item)}
                  onFocus={() => setHoveredNav(item)}
                  onClick={() => handleNavClick(item.id)}
                  className="group w-full text-left py-2.5 sm:py-3 border-b border-[#13191B]/10 flex items-baseline justify-between gap-4 cursor-pointer"
                >
                  <div className="flex items-baseline gap-4 sm:gap-6">
                    <span
                      className="text-xs sm:text-sm font-semibold tabular-nums transition-colors"
                      style={{ color: isHovered ? item.accent : "#4A5559" }}
                    >
                      {item.number}
                    </span>
                    <span className="font-display text-2xl sm:text-4xl lg:text-[46px] font-semibold text-[#13191B] group-hover:translate-x-2 transition-transform duration-300 inline-block">
                      {item.label}
                    </span>
                  </div>
                  <span className="text-xs font-medium text-[#4A5559] opacity-0 group-hover:opacity-100 transition-opacity hidden sm:inline">
                    Ir →
                  </span>
                </button>
              );
            })}
          </nav>

          {/* Vista previa sutil al pasar el mouse (Desktop) */}
          <div className="hidden lg:flex lg:col-span-5 flex-col gap-5">
            <div className="bg-[#F2F4F5] border border-[#13191B]/10 rounded-tl-[26px] rounded-tr-[6px] rounded-br-[26px] rounded-bl-[6px] p-7 space-y-4">
              <div className="flex items-center justify-between text-xs">
                <span
                  className="font-semibold tabular-nums"
                  style={{ color: hoveredNav.accent }}
                >
                  Sección {hoveredNav.number}
                </span>
                <span className="text-[#4A5559]">Vista previa</span>
              </div>
              <h3 className="font-display text-2xl font-semibold text-[#13191B]">
                {hoveredNav.previewTitle}
              </h3>
              <p className="text-sm text-[#4A5559] leading-relaxed">
                {hoveredNav.previewDesc}
              </p>
              <div className="pt-3 border-t border-[#13191B]/10">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    onOpenQuoter();
                  }}
                  className="min-h-[44px] px-5 bg-[#1B4D6E] text-[#F2F4F5] text-xs font-semibold rounded-tl-[20px] rounded-tr-[6px] rounded-br-[20px] rounded-bl-[6px] hover:bg-[#1E6F5C] transition-colors cursor-pointer"
                >
                  Abrir Cotizador →
                </button>
              </div>
            </div>
          </div>
        </div>

        <div className="max-w-7xl w-full mx-auto pt-4 border-t border-[#13191B]/10 flex flex-wrap items-center justify-between gap-3 text-xs text-[#4A5559]">
          <span className="font-semibold text-[#13191B]">MOOPCODE</span>
          <span>Software a medida · Web · Ideas en código</span>
        </div>
      </div>

      {/* CÁPSULA FLOTANTE INFERIOR EN MÓVIL (respeta safe-area-inset-bottom) */}
      <div
        className="md:hidden fixed bottom-0 left-0 right-0 z-[50] flex justify-center pointer-events-none px-4"
        style={{ paddingBottom: "calc(14px + env(safe-area-inset-bottom))" }}
      >
        <div className="pointer-events-auto inline-flex items-center gap-1.5 p-1.5 bg-[#F2F4F5]/95 backdrop-blur-md border border-[#13191B]/14 rounded-full shadow-lg">
          <button
            type="button"
            onClick={onOpenQuoter}
            className="min-h-[44px] px-5 inline-flex items-center gap-2 bg-[#1B4D6E] text-[#F2F4F5] text-xs font-semibold rounded-full active:scale-98 transition-transform"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 18 18"
              fill="none"
              aria-hidden="true"
            >
              <rect
                x="2.5"
                y="2.5"
                width="13"
                height="13"
                rx="2.5"
                stroke="currentColor"
                strokeWidth="1.25"
              />
              <path
                d="M5.5 7H12.5M5.5 10.5H10"
                stroke="currentColor"
                strokeWidth="1.25"
                strokeLinecap="round"
              />
            </svg>
            <span>Cotizador</span>
          </button>
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            className="min-h-[44px] px-4 inline-flex items-center justify-center text-xs font-semibold text-[#13191B] rounded-full hover:bg-[#E6E8E9] transition-colors"
          >
            {menuOpen ? "Cerrar" : "Menú"}
          </button>
        </div>
      </div>
    </>
  );
}

// =============================================================================
// VISTA DEDICADA DE PANTALLA COMPLETA: COTIZADOR PÚBLICO MOOPCODE (100dvh)
// =============================================================================
function CotizadorView({
  open,
  onClose,
  onSendMessage,
}: {
  open: boolean;
  onClose: () => void;
  onSendMessage?: MoopCodeLandingProps["onSendMessage"];
}) {
  const sessionIdRef = useRef<string>("");
  const [messages, setMessages] = useState<QuoterMessage[]>([]);
  const [proposal, setProposal] = useState<QuoterProposal | null>(null);
  const [memory, setMemory] = useState<ConversationMemory>(
    EMPTY_CONVERSATION_MEMORY
  );
  const [hasHydrated, setHasHydrated] = useState<boolean>(false);
  const [input, setInput] = useState<string>("");
  const [isSending, setIsSending] = useState<boolean>(false);
  const [mobileTab, setMobileTab] = useState<"chat" | "proposal">("chat");
  const [sendModalOpen, setSendModalOpen] = useState<boolean>(false);

  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  // Hidratación segura desde localStorage al montar (sin mismatch SSR)
  useEffect(() => {
    let storedSessionId = "";
    let storedMessages: QuoterMessage[] = [];
    let storedProposal: QuoterProposal | null = null;
    let storedMemory: ConversationMemory = EMPTY_CONVERSATION_MEMORY;

    try {
      const raw = window.localStorage.getItem(PUBLIC_QUOTER_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          sessionId?: unknown;
          messages?: unknown;
          proposal?: unknown;
          memory?: unknown;
        };
        if (typeof parsed.sessionId === "string" && parsed.sessionId.trim()) {
          storedSessionId = parsed.sessionId.trim().slice(0, 64);
        }
        if (Array.isArray(parsed.messages)) {
          storedMessages = parsed.messages.filter(
            (m): m is QuoterMessage =>
              Boolean(m) &&
              typeof m === "object" &&
              typeof (m as QuoterMessage).id === "string" &&
              ((m as QuoterMessage).role === "user" ||
                (m as QuoterMessage).role === "studio") &&
              typeof (m as QuoterMessage).text === "string" &&
              typeof (m as QuoterMessage).time === "string"
          );
        }
        if (
          parsed.proposal &&
          typeof parsed.proposal === "object" &&
          typeof (parsed.proposal as QuoterProposal).projectTitle ===
            "string" &&
          Array.isArray((parsed.proposal as QuoterProposal).modules)
        ) {
          storedProposal = parsed.proposal as QuoterProposal;
        }
        if (parsed.memory && typeof parsed.memory === "object") {
          const m = parsed.memory as Partial<ConversationMemory>;
          const cat =
            m.category === "web" ||
            m.category === "sistema" ||
            m.category === "idea"
              ? m.category
              : null;
          storedMemory = {
            client: typeof m.client === "string" ? m.client.slice(0, 60) : "",
            category: cat,
            facts: Array.isArray(m.facts)
              ? m.facts
                  .filter((x): x is string => typeof x === "string")
                  .slice(0, 8)
              : [],
            exclusions: Array.isArray(m.exclusions)
              ? m.exclusions
                  .filter((x): x is string => typeof x === "string")
                  .slice(0, 8)
              : [],
          };
        }
      }
    } catch {
      // Ignorar datos corruptos o almacenamiento bloqueado
    }

    if (storedSessionId) {
      sessionIdRef.current = storedSessionId;
    }

    const rafId = requestAnimationFrame(() => {
      if (storedMessages.length > 0) {
        setMessages(storedMessages);
      }
      if (storedProposal) {
        setProposal(storedProposal);
      }
      if (
        storedMemory.client ||
        storedMemory.category ||
        storedMemory.facts.length > 0 ||
        storedMemory.exclusions.length > 0
      ) {
        setMemory(storedMemory);
      }
      setHasHydrated(true);
    });

    return () => cancelAnimationFrame(rafId);
  }, []);

  // Persistencia automática en localStorage tras hidratación
  useEffect(() => {
    if (!hasHydrated) return;
    try {
      if (messages.length === 0 && !proposal) {
        window.localStorage.removeItem(PUBLIC_QUOTER_STORAGE_KEY);
        return;
      }
      window.localStorage.setItem(
        PUBLIC_QUOTER_STORAGE_KEY,
        JSON.stringify({
          sessionId: sessionIdRef.current,
          messages,
          proposal,
          memory,
        })
      );
    } catch {
      // Ignorar cuota llena o modo privado restrictivo
    }
  }, [messages, proposal, memory, hasHydrated]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages.length, isSending]);

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 160)}px`;
  }, [input]);

  const handleResetQuoter = () => {
    if (isSending) return;
    sessionIdRef.current = "";
    setMessages([]);
    setProposal(null);
    setMemory(EMPTY_CONVERSATION_MEMORY);
    setInput("");
    setMobileTab("chat");
    try {
      window.localStorage.removeItem(PUBLIC_QUOTER_STORAGE_KEY);
    } catch {
      // Ignorar si almacenamiento no está disponible
    }
  };

  const handleSend = async (textOverride?: string) => {
    const content = (textOverride ?? input).trim();
    if (!content || isSending) return;

    if (!sessionIdRef.current) {
      sessionIdRef.current = createPublicSessionId();
    }

    const lastStudioMsg =
      [...messages].reverse().find((m) => m.role === "studio")?.text ?? null;

    const userMsg: QuoterMessage = {
      id: nextPublicMsgId("u"),
      role: "user",
      text: content,
      time: formatLocalTime(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setIsSending(true);

    try {
      const payload: QuoterRequestPayload = {
        sessionId: sessionIdRef.current,
        message: content,
        memory,
        lastStudioMessage: lastStudioMsg ? lastStudioMsg.slice(0, 600) : null,
        currentProposal: compactProposalForRequest(proposal),
      };
      const customReply = onSendMessage ? await onSendMessage(payload) : null;
      const reply = customReply ?? (await sendQuoterMessage(payload));

      if (reply.memory) {
        setMemory(reply.memory);
      }

      let snapshot: QuoterInlineSnapshot | undefined;
      if (reply.proposal) {
        setProposal(reply.proposal);
        const tiers = computePublicTiers(reply.proposal.modules);
        snapshot = {
          projectTitle: reply.proposal.projectTitle,
          activeCount: tiers.activeCount,
          recommendedBs: tiers.recommendedTotal,
          estimatedDays: reply.proposal.estimatedDays,
        };
      }

      const studioMsg: QuoterMessage = {
        id: nextPublicMsgId("s"),
        role: "studio",
        text: reply.text,
        time: formatLocalTime(),
        proposalSnapshot: snapshot,
      };
      setMessages((prev) => [...prev, studioMsg]);
    } catch {
      const fallbackMsg: QuoterMessage = {
        id: nextPublicMsgId("s"),
        role: "studio",
        text: "No pudimos conectar con el cotizador en este instante. Intenta enviar tu mensaje de nuevo en unos segundos.",
        time: formatLocalTime(),
      };
      setMessages((prev) => [...prev, fallbackMsg]);
    } finally {
      setIsSending(false);
    }
  };

  const toggleOptionalModule = (modId: string) => {
    setProposal((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        modules: prev.modules.map((m) =>
          m.id === modId && m.priority === "Opcional"
            ? { ...m, selected: !m.selected }
            : m
        ),
      };
    });
  };

  const tiers = proposal ? computePublicTiers(proposal.modules) : null;
  const basicTotal = tiers?.basicTotal ?? 0;
  const recommendedTotal = tiers?.recommendedTotal ?? 0;
  const completeTotal = tiers?.completeTotal ?? 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Cotizador MoopCode"
      aria-hidden={!open}
      className={`quoter-overlay fixed inset-0 z-[80] h-[100dvh] w-full bg-[#E6E8E9] text-[#13191B] flex flex-col overflow-hidden ${
        open ? "is-open pointer-events-auto" : "pointer-events-none"
      }`}
    >
      {/* Header fijo (shrink-0) */}
      <header className="shrink-0 bg-[#F2F4F5] border-b border-[#13191B]/12 px-4 sm:px-8 py-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-3 sm:px-3.5 inline-flex items-center gap-1.5 text-xs font-semibold text-[#13191B] bg-[#E6E8E9]/80 hover:bg-[#E6E8E9] rounded-xl transition-colors shrink-0 cursor-pointer"
          >
            <span>←</span>
            <span className="hidden sm:inline">Volver a la web</span>
          </button>
          <div className="min-w-0">
            <h2 className="font-display text-sm sm:text-base font-semibold text-[#13191B] truncate">
              {proposal ? proposal.projectTitle : "Nuevo proyecto · MoopCode"}
            </h2>
            <p className="text-[11px] text-[#4A5559] truncate">
              {proposal
                ? `${proposal.category} · ${proposal.estimatedDays}`
                : "Estimación directa en línea"}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={isSending || (messages.length === 0 && !proposal)}
            onClick={handleResetQuoter}
            title="Limpiar conversación y empezar una nueva cotización"
            className={`min-h-[40px] px-3 inline-flex items-center gap-1.5 text-xs font-medium rounded-xl border transition-colors ${
              isSending || (messages.length === 0 && !proposal)
                ? "border-[#13191B]/8 bg-transparent text-[#4A5559]/45 cursor-not-allowed"
                : "border-[#13191B]/14 bg-white/80 text-[#4A5559] hover:border-[#1B4D6E] hover:text-[#13191B] cursor-pointer"
            }`}
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 16 16"
              fill="none"
              aria-hidden="true"
            >
              <path
                d="M13.5 8A5.5 5.5 0 1 1 11.88 4.11M13.5 2.5v2.75H10.75"
                stroke="currentColor"
                strokeWidth="1.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span className="hidden sm:inline">Nueva cotización</span>
          </button>

          <button
            type="button"
            disabled={!proposal}
            onClick={() => {
              if (!proposal) return;
              if (window.innerWidth < 1024) {
                setMobileTab("proposal");
              } else {
                printProposalPdf(proposal);
              }
            }}
            className={`min-h-[44px] px-4 sm:px-5 text-xs font-semibold rounded-tl-[20px] rounded-tr-[6px] rounded-br-[20px] rounded-bl-[6px] transition-all shrink-0 cursor-pointer ${
              proposal
                ? "bg-[#832158] text-[#F2F4F5] hover:opacity-95 shadow-sm"
                : "bg-[#E6E8E9] text-[#4A5559]/60 cursor-not-allowed"
            }`}
          >
            Ver Propuesta
          </button>
        </div>
      </header>

      {/* Selector limpio en móvil: Conversación | Propuesta (>=44px) */}
      <div className="lg:hidden shrink-0 bg-[#F2F4F5] border-b border-[#13191B]/10 px-4 py-2 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => setMobileTab("chat")}
          className={`min-h-[44px] text-xs font-semibold rounded-xl transition-colors ${
            mobileTab === "chat"
              ? "bg-[#1B4D6E] text-[#F2F4F5]"
              : "bg-[#E6E8E9]/70 text-[#4A5559]"
          }`}
        >
          Conversación
        </button>
        <button
          type="button"
          onClick={() => setMobileTab("proposal")}
          className={`min-h-[44px] text-xs font-semibold rounded-xl transition-colors tabular-nums ${
            mobileTab === "proposal"
              ? "bg-[#1B4D6E] text-[#F2F4F5]"
              : "bg-[#E6E8E9]/70 text-[#4A5559]"
          }`}
        >
          Propuesta{" "}
          {proposal ? `· Bs. ${recommendedTotal.toLocaleString("es-BO")}` : ""}
        </button>
      </div>

      {/* Cuerpo dividido en desktop / por pestaña en móvil */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12">
        {/* COLUMNA CONVERSACIÓN (7/12 en desktop) */}
        <section
          className={`lg:col-span-7 flex flex-col min-h-0 bg-[#E6E8E9] ${
            mobileTab === "chat" ? "flex" : "hidden lg:flex"
          }`}
        >
          <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-8 py-6 space-y-4">
            {messages.length === 0 ? (
              <div className="max-w-xl mx-auto my-auto pt-6 sm:pt-12 space-y-6">
                <div className="space-y-2">
                  <span className="text-xs font-semibold text-[#1B4D6E] block">
                    Estudio MoopCode
                  </span>
                  <h3 className="font-display text-2xl sm:text-3xl font-semibold text-[#13191B] leading-tight">
                    Cuéntanos qué quieres{" "}
                    <em className="font-editorial-serif text-[#832158]">
                      construir
                    </em>
                  </h3>
                  <p className="text-sm text-[#4A5559] leading-relaxed">
                    Explícanos en tus palabras qué necesitas o elige uno de
                    estos puntos de partida para armar un alcance y presupuesto
                    claro.
                  </p>
                </div>

                <div className="flex flex-col sm:flex-row flex-wrap gap-2.5">
                  {QUOTER_STARTERS.map((starter) => (
                    <button
                      key={starter}
                      type="button"
                      onClick={() => void handleSend(starter)}
                      className="min-h-[44px] px-4 py-2.5 text-left text-xs sm:text-sm font-medium bg-[#F2F4F5] border border-[#13191B]/12 hover:border-[#1B4D6E] text-[#13191B] rounded-tl-[20px] rounded-tr-[6px] rounded-br-[20px] rounded-bl-[6px] transition-colors cursor-pointer"
                    >
                      {starter}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="max-w-2xl mx-auto space-y-4">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${
                      msg.role === "user" ? "items-end" : "items-start"
                    }`}
                  >
                    <div
                      className={`max-w-[90%] sm:max-w-[82%] px-4 py-3 text-sm leading-relaxed rounded-2xl ${
                        msg.role === "user"
                          ? "bg-[#13191B] text-[#F2F4F5] rounded-br-[4px]"
                          : "bg-[#F2F4F5] text-[#13191B] border border-[#13191B]/10 rounded-bl-[4px]"
                      }`}
                    >
                      <p className="whitespace-pre-line">{msg.text}</p>

                      {msg.proposalSnapshot && (
                        <div className="mt-3 pt-3 border-t border-[#13191B]/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                          <div className="text-xs space-y-0.5">
                            <div className="font-semibold text-[#13191B]">
                              {msg.proposalSnapshot.projectTitle}
                            </div>
                            <div className="text-[#4A5559] tabular-nums">
                              {msg.proposalSnapshot.activeCount} módulos ·
                              Recomendada:{" "}
                              <strong className="text-[#1E6F5C]">
                                {msg.proposalSnapshot.recommendedBs.toLocaleString(
                                  "es-BO"
                                )}{" "}
                                Bs.
                              </strong>{" "}
                              · {msg.proposalSnapshot.estimatedDays}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              if (window.innerWidth < 1024) {
                                setMobileTab("proposal");
                              } else if (proposal) {
                                printProposalPdf(proposal);
                              }
                            }}
                            className="min-h-[38px] px-3 text-xs font-semibold text-[#1B4D6E] bg-white border border-[#1B4D6E]/25 hover:border-[#1B4D6E] rounded-lg shrink-0 cursor-pointer"
                          >
                            Ver propuesta →
                          </button>
                        </div>
                      )}
                    </div>
                    <span className="text-[10px] text-[#4A5559]/75 mt-1 px-1 tabular-nums">
                      {msg.time}
                    </span>
                  </div>
                ))}

                {isSending && (
                  <p className="text-xs text-[#4A5559] italic pl-1">
                    Revisando el alcance...
                  </p>
                )}
                <div ref={bottomRef} />
              </div>
            )}
          </div>

          {/* Composer inferior fijo (shrink-0) */}
          <div
            className="shrink-0 bg-[#F2F4F5] border-t border-[#13191B]/12 px-4 sm:px-8 py-3"
            style={{
              paddingBottom: "calc(12px + env(safe-area-inset-bottom))",
            }}
          >
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSend();
              }}
              className="max-w-2xl mx-auto flex items-end gap-2.5"
            >
              <div className="relative flex-1">
                <textarea
                  ref={textareaRef}
                  rows={1}
                  maxLength={2000}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void handleSend();
                    }
                  }}
                  placeholder="Describe tu negocio, web o idea personal..."
                  className={`quoter-textarea w-full block resize-none overflow-y-auto bg-white border border-[#13191B]/14 focus:border-[#1B4D6E] focus:outline-none rounded-2xl px-4 py-3 text-sm text-[#13191B] placeholder:text-[#4A5559]/70 min-h-[44px] max-h-[160px] ${
                    input.length > 1800 ? "pb-6" : ""
                  }`}
                />
                {input.length > 1800 && (
                  <span
                    className={`pointer-events-none absolute right-3 bottom-1.5 text-[10px] font-medium tabular-nums ${
                      input.length >= 1950
                        ? "text-[#832158]"
                        : "text-[#4A5559]/75"
                    }`}
                  >
                    {input.length} / 2000
                  </span>
                )}
              </div>
              <button
                type="submit"
                disabled={!input.trim() || isSending}
                className="min-h-[44px] px-5 bg-[#1B4D6E] text-[#F2F4F5] text-xs sm:text-sm font-semibold rounded-tl-[20px] rounded-tr-[6px] rounded-br-[20px] rounded-bl-[6px] hover:bg-[#1E6F5C] disabled:opacity-45 transition-colors shrink-0 cursor-pointer"
              >
                Enviar
              </button>
            </form>
          </div>
        </section>

        {/* COLUMNA RESUMEN / PROPUESTA EN VIVO (5/12 en desktop) */}
        <aside
          className={`lg:col-span-5 bg-[#F2F4F5] border-l border-[#13191B]/10 flex-col min-h-0 ${
            mobileTab === "proposal" ? "flex" : "hidden lg:flex"
          }`}
        >
          <div className="flex-1 min-h-0 overflow-y-auto p-5 sm:p-6 space-y-5">
            {!proposal ? (
              <div className="h-full flex flex-col items-center justify-center text-center px-6 py-12 space-y-3">
                <div className="w-11 h-11 rounded-2xl bg-[#E6E8E9] border border-[#13191B]/10 flex items-center justify-center text-[#1B4D6E]">
                  <svg
                    width="20"
                    height="20"
                    viewBox="0 0 20 20"
                    fill="none"
                    aria-hidden="true"
                  >
                    <rect
                      x="3"
                      y="2.5"
                      width="14"
                      height="15"
                      rx="2"
                      stroke="currentColor"
                      strokeWidth="1.25"
                    />
                    <path
                      d="M6.5 7H13.5M6.5 10.5H13.5M6.5 14H10.5"
                      stroke="currentColor"
                      strokeWidth="1.25"
                      strokeLinecap="round"
                    />
                  </svg>
                </div>
                <h3 className="font-display text-lg font-semibold text-[#13191B]">
                  Tu propuesta aparecerá aquí
                </h3>
                <p className="text-xs sm:text-sm text-[#4A5559] max-w-xs leading-relaxed">
                  Conforme converses con el estudio, verás los módulos
                  indispensables, opcionales, fases y hospedaje listos para
                  descargar en PDF.
                </p>
              </div>
            ) : (
              <>
                <div className="space-y-1 pb-4 border-b border-[#13191B]/10">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#1B4D6E]">
                      {proposal.category}
                    </span>
                    <span className="text-[#4A5559] tabular-nums">
                      {proposal.estimatedDays}
                    </span>
                  </div>
                  <h3 className="font-display text-xl font-semibold text-[#13191B]">
                    {proposal.projectTitle}
                  </h3>
                  <p className="text-xs text-[#4A5559] leading-relaxed pt-1">
                    {proposal.summary}
                  </p>
                </div>

                {/* Módulos Indispensables */}
                <div className="space-y-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#1E6F5C]">
                    Indispensables
                  </span>
                  <div className="space-y-2">
                    {proposal.modules
                      .filter((m) => m.priority === "Indispensable")
                      .map((m) => (
                        <div
                          key={m.id}
                          className="p-3 bg-white border border-[#13191B]/10 rounded-xl flex items-start justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#13191B]">
                              {m.name}
                            </div>
                            <div className="text-[11px] text-[#4A5559] mt-0.5 leading-snug">
                              {m.purpose}
                            </div>
                          </div>
                          <span className="font-display text-xs font-semibold text-[#13191B] tabular-nums shrink-0">
                            {m.priceBs} Bs.
                          </span>
                        </div>
                      ))}
                  </div>
                </div>

                {/* Módulos Opcionales (clicables) */}
                <div className="space-y-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#1B4D6E]">
                    Opcionales (clic para incluir o quitar)
                  </span>
                  <div className="space-y-2">
                    {proposal.modules
                      .filter((m) => m.priority === "Opcional")
                      .map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => toggleOptionalModule(m.id)}
                          className={`w-full text-left p-3 rounded-xl border transition-colors flex items-start justify-between gap-3 cursor-pointer ${
                            m.selected
                              ? "bg-white border-[#1B4D6E]/45"
                              : "bg-[#E6E8E9]/55 border-[#13191B]/10 opacity-70"
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-[#13191B]">
                              {m.selected ? "✓ " : "+ "}
                              {m.name}
                            </div>
                            <div className="text-[11px] text-[#4A5559] mt-0.5 leading-snug">
                              {m.purpose}
                            </div>
                          </div>
                          <span className="font-display text-xs font-semibold text-[#1B4D6E] tabular-nums shrink-0">
                            + {m.priceBs} Bs.
                          </span>
                        </button>
                      ))}
                  </div>
                </div>

                {/* 3 Opciones sugeridas (Básica / Recomendada / Completa) */}
                <div className="grid grid-cols-3 gap-2 pt-1">
                  <div className="p-3 rounded-xl bg-white border border-[#13191B]/10">
                    <span className="block text-[10px] font-semibold text-[#1E6F5C]">
                      Básica
                    </span>
                    <span className="font-display text-sm font-bold text-[#13191B] tabular-nums">
                      {basicTotal.toLocaleString("es-BO")} Bs.
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-[#832158]/[0.06] border border-[#832158]/35">
                    <span className="block text-[10px] font-semibold text-[#832158]">
                      Recomendada
                    </span>
                    <span className="font-display text-sm font-bold text-[#832158] tabular-nums">
                      {recommendedTotal.toLocaleString("es-BO")} Bs.
                    </span>
                  </div>
                  <div className="p-3 rounded-xl bg-white border border-[#13191B]/10">
                    <span className="block text-[10px] font-semibold text-[#1B4D6E]">
                      Completa
                    </span>
                    <span className="font-display text-sm font-bold text-[#13191B] tabular-nums">
                      {completeTotal.toLocaleString("es-BO")} Bs.
                    </span>
                  </div>
                </div>
                <p className="text-[11px] text-[#4A5559] leading-relaxed bg-[#E6E8E9]/55 border border-[#13191B]/10 rounded-xl px-3 py-2">
                  Nota: Esta cotización es un estimado referencial generado
                  automáticamente según los datos ingresados. El monto final y
                  el cronograma exacto se confirman tras una revisión técnica
                  por WhatsApp.
                </p>

                {/* Fases de entrega */}
                <div className="space-y-2 pt-2 border-t border-[#13191B]/10">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#13191B]">
                    Fases referenciales
                  </span>
                  <div className="space-y-1.5">
                    {proposal.phases.map((ph) => (
                      <div
                        key={ph.name}
                        className="p-2.5 bg-white border border-[#13191B]/10 rounded-lg text-xs"
                      >
                        <div className="flex items-center justify-between gap-2 font-semibold text-[#13191B]">
                          <span>{ph.name}</span>
                          <span className="text-[11px] font-medium text-[#1E6F5C] tabular-nums">
                            {ph.duration}
                          </span>
                        </div>
                        <p className="text-[11px] text-[#4A5559] mt-0.5">
                          {ph.detail}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Exclusiones claras */}
                <div className="space-y-1.5 pt-2 border-t border-[#13191B]/10">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#4A5559]">
                    No incluye (se coordina aparte)
                  </span>
                  <ul className="text-[11px] text-[#4A5559] space-y-1 list-disc pl-4">
                    {proposal.exclusions.map((ex) => (
                      <li key={ex}>{ex}</li>
                    ))}
                  </ul>
                </div>

                {/* Opciones de hospedaje */}
                <div className="space-y-1.5 pt-2 border-t border-[#13191B]/10">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-[#1B4D6E]">
                    Opciones de hospedaje
                  </span>
                  <div className="space-y-1.5">
                    {proposal.hostingOptions.map((h) => (
                      <div
                        key={h.label}
                        className="p-2.5 bg-[#E6E8E9]/65 rounded-lg flex items-start justify-between gap-3 text-[11px]"
                      >
                        <div>
                          <div className="font-semibold text-[#13191B]">
                            {h.label}
                          </div>
                          <div className="text-[#4A5559]">{h.detail}</div>
                        </div>
                        <span className="font-display font-semibold text-[#1B4D6E] tabular-nums shrink-0 text-right">
                          {cleanPlainPrice(h.monthlyText)}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Planes de consumo de IA (solo si el módulo de IA está activo) */}
                {hasSelectedAiModule(proposal.modules) && (
                  <div className="space-y-1.5 pt-2 border-t border-[#13191B]/10">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-[#832158]">
                      Planes de consumo de IA (mensual aparte)
                    </span>
                    <div className="space-y-1.5">
                      {AI_CONSUMPTION_PLANS.map((plan) => (
                        <div
                          key={plan.label}
                          className="p-2.5 bg-[#832158]/[0.05] border border-[#832158]/15 rounded-lg flex items-start justify-between gap-3 text-[11px]"
                        >
                          <div>
                            <div className="font-semibold text-[#13191B]">
                              {plan.label}
                            </div>
                            <div className="text-[#4A5559]">{plan.detail}</div>
                          </div>
                          <span className="font-display font-semibold text-[#832158] tabular-nums shrink-0 text-right">
                            {cleanPlainPrice(plan.monthlyText)}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>

          {/* Botones fijos inferiores: Enviar cotización + Descargar PDF */}
          <div
            className="shrink-0 p-4 sm:p-5 border-t border-[#13191B]/10 bg-[#F2F4F5] space-y-2"
            style={{
              paddingBottom: "calc(16px + env(safe-area-inset-bottom))",
            }}
          >
            <button
              type="button"
              disabled={!proposal}
              onClick={() => proposal && setSendModalOpen(true)}
              className={`w-full min-h-[46px] px-5 text-xs sm:text-sm font-semibold rounded-tl-[22px] rounded-tr-[6px] rounded-br-[22px] rounded-bl-[6px] transition-all cursor-pointer ${
                proposal
                  ? "bg-[#832158] text-[#F2F4F5] hover:opacity-95 shadow-sm"
                  : "bg-[#E6E8E9] text-[#4A5559]/60 cursor-not-allowed"
              }`}
            >
              Enviar cotización a MoopCode
            </button>
            <button
              type="button"
              disabled={!proposal}
              onClick={() => proposal && printProposalPdf(proposal)}
              className={`w-full min-h-[42px] px-5 text-xs sm:text-sm font-semibold rounded-tl-[18px] rounded-tr-[6px] rounded-br-[18px] rounded-bl-[6px] transition-all cursor-pointer ${
                proposal
                  ? "bg-[#1E6F5C] text-[#F2F4F5] hover:opacity-95 shadow-sm"
                  : "bg-[#E6E8E9] text-[#4A5559]/60 cursor-not-allowed"
              }`}
            >
              Descargar PDF
            </button>
          </div>
        </aside>
      </div>

      {proposal && (
        <SendQuoteModal
          open={sendModalOpen}
          onClose={() => setSendModalOpen(false)}
          proposal={proposal}
        />
      )}
    </div>
  );
}

// =============================================================================
// SECCIÓN 2: HERO EDITORIAL (SORA + INSTRUMENT SERIF ITÁLICA)
// =============================================================================
function HeroEditorial({
  reducedMotion,
  onJumpToIdeas,
  onOpenQuoter,
}: {
  reducedMotion: boolean;
  onJumpToIdeas: () => void;
  onOpenQuoter: () => void;
}) {
  const [ready, setReady] = useState<boolean>(false);
  const svgRef = useRef<SVGSVGElement>(null);

  useEffect(() => {
    if (reducedMotion) return;

    const rafId = requestAnimationFrame(() => setReady(true));

    if (svgRef.current) {
      const lines = svgRef.current.querySelectorAll<SVGGeometryElement>(
        ".hero-blueprint-line"
      );
      lines.forEach((line, idx) => {
        const len = line.getTotalLength();
        line.style.strokeDasharray = `${len}`;
        line.style.strokeDashoffset = `${len}`;
        void line.getBoundingClientRect();
        line.style.transition = `stroke-dashoffset 1.2s cubic-bezier(0.16, 1, 0.3, 1) ${
          0.12 + idx * 0.04
        }s`;
        line.style.strokeDashoffset = "0";
      });
    }

    return () => cancelAnimationFrame(rafId);
  }, [reducedMotion]);

  const isReady = reducedMotion || ready;

  return (
    <section
      id="inicio"
      className={`relative min-h-[100svh] flex items-center pt-28 pb-16 px-4 sm:px-8 lg:px-12 ${
        isReady ? "hero-ready" : ""
      }`}
    >
      <div className="max-w-7xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-10 items-center">
        {/* Columna Izquierda (60%) — Tipografía protagonista */}
        <div className="lg:col-span-7 space-y-6 sm:space-y-7">
          <div className="hero-fade inline-block text-xs font-medium text-[#4A5559] pb-2 border-b border-[#13191B]/12">
            Estudio de software a medida
          </div>

          <h1 className="font-display text-[36px] sm:text-5xl lg:text-[62px] font-semibold text-[#13191B] leading-[1.06]">
            <span className="block overflow-hidden">
              <span className="hero-line block">Si se puede imaginar</span>
            </span>
            <span className="block overflow-hidden">
              <span className="hero-line hero-line-2 block">y codificar,</span>
            </span>
            <span className="block overflow-hidden">
              <span className="hero-line hero-line-3 block">
                <em className="font-editorial-serif text-[#832158]">
                  lo construimos.
                </em>
              </span>
            </span>
          </h1>

          <p className="hero-fade text-base sm:text-lg text-[#4A5559] leading-relaxed max-w-xl">
            Desde sistemas a medida que ordenan negocios reales, hasta páginas
            web de alto impacto e ideas creativas o personales hechas código.
          </p>

          <div className="hero-fade flex flex-wrap items-center gap-4 sm:gap-5 pt-1">
            <button
              type="button"
              onClick={onOpenQuoter}
              className="min-h-[46px] px-6 inline-flex items-center justify-center bg-[#1B4D6E] text-[#F2F4F5] text-sm font-semibold rounded-tl-[26px] rounded-tr-[6px] rounded-br-[26px] rounded-bl-[6px] hover:bg-[#1E6F5C] transition-colors cursor-pointer"
            >
              Estimar mi proyecto →
            </button>
            <button
              type="button"
              onClick={onJumpToIdeas}
              className="min-h-[44px] py-2 text-sm font-medium text-[#13191B] border-b border-[#13191B]/30 hover:border-[#1B4D6E] hover:text-[#1B4D6E] transition-colors cursor-pointer"
            >
              Ver ideas fuera de la caja
            </button>
          </div>
        </div>

        {/* Columna Derecha (40%) — Plano SVG arquitectónico minimalista */}
        <div className="lg:col-span-5">
          <div className="bg-[#F2F4F5] border border-[#13191B]/10 rounded-tl-[26px] rounded-tr-[6px] rounded-br-[26px] rounded-bl-[6px] p-5 sm:p-7">
            <div className="flex items-center justify-between text-xs font-medium text-[#4A5559] pb-3 mb-4 border-b border-[#13191B]/10">
              <span>Plano general</span>
              <span className="text-[#1B4D6E] tabular-nums font-semibold">
                3 mundos
              </span>
            </div>

            <svg
              ref={svgRef}
              viewBox="0 0 400 320"
              fill="none"
              className="w-full h-auto"
              role="img"
              aria-label="Plano arquitectónico de los tres mundos de MoopCode"
            >
              <path
                className="hero-blueprint-line"
                d="M20 70 H380 M20 160 H380 M20 250 H380"
                stroke="#13191B"
                strokeOpacity="0.09"
                strokeWidth="1"
              />
              <path
                className="hero-blueprint-line"
                d="M100 20 V300 M200 20 V300 M300 20 V300"
                stroke="#13191B"
                strokeOpacity="0.09"
                strokeWidth="1"
              />

              <path
                className="hero-blueprint-line"
                d="M136 124 H264 V196 H136 Z"
                stroke="#1B4D6E"
                strokeWidth="1.25"
                fill="#E6E8E9"
                fillOpacity="0.55"
              />
              <text
                x="200"
                y="156"
                textAnchor="middle"
                fill="#13191B"
                fontSize="12"
                fontWeight="700"
                className="font-display"
              >
                MOOPCODE
              </text>
              <text
                x="200"
                y="174"
                textAnchor="middle"
                fill="#1B4D6E"
                fontSize="10"
                fontWeight="500"
              >
                Código a medida
              </text>

              <path
                className="hero-blueprint-line"
                d="M200 124 V70 H100"
                stroke="#1B4D6E"
                strokeWidth="1.25"
              />
              <path
                className="hero-blueprint-line"
                d="M200 124 V70 H300"
                stroke="#1B4D6E"
                strokeWidth="1.25"
              />
              <path
                className="hero-blueprint-line"
                d="M200 196 V250 H300"
                stroke="#832158"
                strokeWidth="1.25"
              />

              <g className="hero-node">
                <rect
                  x="44"
                  y="50"
                  width="112"
                  height="40"
                  rx="4"
                  fill="#F2F4F5"
                  stroke="#1B4D6E"
                  strokeWidth="1.25"
                />
                <text
                  x="100"
                  y="74"
                  textAnchor="middle"
                  fill="#1B4D6E"
                  fontSize="11"
                  fontWeight="600"
                  className="tabular-nums"
                >
                  01 · Sistemas
                </text>
              </g>

              <g className="hero-node">
                <rect
                  x="244"
                  y="50"
                  width="112"
                  height="40"
                  rx="4"
                  fill="#F2F4F5"
                  stroke="#1B4D6E"
                  strokeWidth="1.25"
                />
                <text
                  x="300"
                  y="74"
                  textAnchor="middle"
                  fill="#1B4D6E"
                  fontSize="11"
                  fontWeight="600"
                  className="tabular-nums"
                >
                  02 · Web
                </text>
              </g>

              <g className="hero-node">
                <rect
                  x="228"
                  y="230"
                  width="144"
                  height="40"
                  rx="4"
                  fill="#F2F4F5"
                  stroke="#832158"
                  strokeWidth="1.25"
                />
                <text
                  x="300"
                  y="254"
                  textAnchor="middle"
                  fill="#832158"
                  fontSize="11"
                  fontWeight="600"
                  className="tabular-nums"
                >
                  03 · Ideas propias
                </text>
              </g>
            </svg>

            <div className="mt-4 pt-3 border-t border-[#13191B]/10 flex items-center justify-between text-xs text-[#4A5559]">
              <span>Negocios · Web · Experimentos</span>
              <span className="font-semibold text-[#1E6F5C] tabular-nums">
                100% a medida
              </span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

// =============================================================================
// SECCIÓN 3: SCROLLYTELLING 3D DE METAMORFOSIS (3 MUNDOS + RESPIRO DE LECTURA)
// =============================================================================
function Metamorphosis3DStage({
  reducedMotion,
  isMobile,
  runwayRef,
}: {
  reducedMotion: boolean;
  isMobile: boolean;
  runwayRef: React.RefObject<HTMLElement | null>;
}) {
  const [progress, setProgress] = useState<number>(0);
  const targetRef = useRef<number>(0);
  const currentRef = useRef<number>(0);

  useEffect(() => {
    if (reducedMotion) return;

    const onScroll = () => {
      const el = runwayRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const total = el.offsetHeight - window.innerHeight;
      if (total <= 0) return;
      targetRef.current = clamp01(-rect.top / total);
    };

    let rafId = 0;
    const loop = () => {
      const diff = targetRef.current - currentRef.current;
      if (Math.abs(diff) > 0.00025) {
        currentRef.current += diff * 0.095;
        setProgress(currentRef.current);
      }
      rafId = requestAnimationFrame(loop);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      window.removeEventListener("scroll", onScroll);
    };
  }, [reducedMotion, runwayRef]);

  const jumpToProgress = (targetP: number) => {
    const el = runwayRef.current;
    if (!el) return;
    const total = el.offsetHeight - window.innerHeight;
    window.scrollTo({
      top: el.offsetTop + total * targetP,
      behavior: "smooth",
    });
  };

  const p = reducedMotion ? 0.92 : progress;
  const activeActIndex = p < 0.35 ? 0 : p < 0.7 ? 1 : 2;
  const activeAct = WORLD_ACTS[activeActIndex];

  const actTagColor =
    activeActIndex === 0
      ? "text-[#1B4D6E]"
      : activeActIndex === 1
      ? "text-[#1E6F5C]"
      : "text-[#832158]";

  const act1Out = easeInOutCubic(rangeProgress(p, 0.31, 0.38));
  const act1Opacity = 1 - act1Out;
  const scanT = rangeProgress(p, 0.05, 0.21);
  const scanOpacity = scanT > 0 && scanT < 1 ? Math.sin(scanT * Math.PI) : 0;
  const scanY = lerp(-120, 120, scanT);
  const depthScale = isMobile ? 0.38 : 1;

  const getCard3D = (card: ChaosCardPose): string => {
    const flipT = easeInOutCubic(
      rangeProgress(p, 0.06 + card.flipDelay, 0.2 + card.flipDelay)
    );
    const cx = lerp(card.x * depthScale, 0, flipT);
    const cy = lerp(card.y * depthScale, 0, flipT);
    const cz = lerp(card.z * depthScale, 0, flipT);
    const rz = lerp(card.rotZ, 0, flipT);
    const rx = lerp(card.rotX, 0, flipT);
    const ry = lerp(card.rotY, 180, flipT);
    return `translate3d(${cx}px, ${cy}px, ${cz}px) rotateX(${rx}deg) rotateY(${ry}deg) rotateZ(${rz}deg)`;
  };

  const act2In = easeOutCubic(rangeProgress(p, 0.33, 0.42));
  const act2Out = easeInOutCubic(rangeProgress(p, 0.66, 0.74));
  const act2Opacity = clamp01(act2In * (1 - act2Out));
  const webDrawT = easeOutCubic(rangeProgress(p, 0.36, 0.56));
  const webTiltX = lerp(12, isMobile ? 2 : 6, act2In);
  const webScale = lerp(0.92, 1, act2In);

  const act3In = easeOutCubic(rangeProgress(p, 0.69, 0.83));
  const act3LinesT = easeOutCubic(rangeProgress(p, 0.74, 0.92));

  return (
    <section
      id="mundos"
      ref={runwayRef}
      aria-label="Scrollytelling 3D de los 3 mundos de MoopCode"
      className="relative w-full border-t border-[#13191B]/10"
      style={{
        height: isMobile ? "calc(100svh + 1900px)" : "calc(100svh + 3400px)",
      }}
    >
      <div className="sticky top-0 h-[100svh] w-full overflow-hidden flex flex-col justify-between px-4 sm:px-8 lg:px-12 pt-20 sm:pt-24 pb-4 sm:pb-8">
        <div className="max-w-7xl w-full mx-auto flex items-center justify-between gap-4 z-20">
          <div className="flex items-center gap-1 text-xs font-medium tabular-nums">
            {WORLD_ACTS.map((act) => {
              const isAct = act.index === activeActIndex;
              return (
                <React.Fragment key={act.code}>
                  <button
                    type="button"
                    onClick={() => jumpToProgress(act.targetProgress)}
                    aria-label={`Ir a ${act.tag}`}
                    className={`min-w-[44px] min-h-[44px] inline-flex items-center justify-center rounded-lg transition-colors cursor-pointer ${
                      isAct
                        ? act.index === 2
                          ? "text-[#832158] font-bold bg-[#832158]/8"
                          : act.index === 1
                          ? "text-[#1E6F5C] font-bold bg-[#1E6F5C]/8"
                          : "text-[#1B4D6E] font-bold bg-[#1B4D6E]/8"
                        : "text-[#4A5559]/60 hover:text-[#13191B]"
                    }`}
                  >
                    {act.code}
                  </button>
                  {act.index < 2 && (
                    <span className="text-[#13191B]/20 select-none">/</span>
                  )}
                </React.Fragment>
              );
            })}
          </div>
          <span className="text-xs font-medium text-[#4A5559] tabular-nums">
            {Math.round(p * 100)}%
          </span>
        </div>

        <div className="max-w-7xl w-full mx-auto flex-1 grid grid-cols-1 lg:grid-cols-12 gap-3 sm:gap-6 lg:gap-10 items-center my-auto">
          <div className="lg:col-span-5 space-y-2 sm:space-y-4">
            <span
              className={`text-xs font-semibold block tabular-nums ${actTagColor}`}
            >
              {activeAct.tag}
            </span>
            <h2 className="font-display text-xl sm:text-4xl font-semibold text-[#13191B] leading-[1.08]">
              {activeAct.headline}
            </h2>
            <p className="text-xs sm:text-base text-[#4A5559] leading-relaxed max-w-md">
              {activeAct.description}
            </p>

            <div className="pt-1.5 sm:pt-3 max-w-xs">
              <div className="h-[2px] w-full bg-[#13191B]/12 overflow-hidden">
                <div
                  className="h-full bg-[#1B4D6E] origin-left"
                  style={{ transform: `scaleX(${Math.max(0.04, p)})` }}
                />
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 scene-3d-wrap relative min-h-[270px] sm:min-h-[400px] flex items-center justify-center">
            {/* ACTO 01: PAPEL CAÓTICO -> MÓDULOS DIGITALES PORCELANA GRIS */}
            <div
              className="preserve-3d absolute inset-0 flex items-center justify-center"
              style={{
                opacity: act1Opacity,
                pointerEvents: act1Opacity > 0.2 ? "auto" : "none",
                transform: `translate3d(0, ${(1 - act1Opacity) * -28}px, 0) scale(${lerp(
                  0.95,
                  1,
                  act1Opacity
                )})`,
              }}
            >
              <div className="preserve-3d relative w-full max-w-[600px]">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-[-12%] z-40 overflow-hidden"
                  style={{ opacity: scanOpacity }}
                >
                  <div
                    className="w-[140%] h-[2.5px] bg-[#1E6F5C] absolute top-1/2 left-[-20%]"
                    style={{
                      transform: `rotate(-20deg) translate3d(0, ${
                        scanY * 1.9
                      }px, 70px)`,
                      boxShadow: "0 0 14px 2px rgba(30, 111, 92, 0.35)",
                    }}
                  />
                </div>

                <div className="preserve-3d grid grid-cols-2 gap-2.5 sm:gap-4">
                  {BUSINESS_CARDS.map((card) => (
                    <div
                      key={card.id}
                      className="preserve-3d relative h-[126px] sm:h-[168px]"
                      style={{ transform: getCard3D(card) }}
                    >
                      <div className="card-face paper-sheet absolute inset-0 p-2.5 sm:p-3.5 pl-6 sm:pl-8 flex flex-col justify-between">
                        <svg
                          width="36"
                          height="11"
                          viewBox="0 0 40 13"
                          className="absolute -top-1.5 left-1/2 -translate-x-1/2 opacity-80"
                        >
                          <rect width="40" height="13" rx="1" fill="#DDD4BC" />
                        </svg>
                        <div>
                          <span className="text-[10px] font-medium text-[#8B7656] block tabular-nums">
                            {card.paperMeta}
                          </span>
                          <p className="text-[11px] sm:text-sm font-semibold text-[#1E3A8A] mt-0.5 sm:mt-1 leading-snug">
                            {card.paperTitle}
                          </p>
                        </div>
                        <span className="text-[10px] text-[#B91C1C] font-medium">
                          {card.paperNote}
                        </span>
                      </div>

                      <div className="card-face card-face-back bg-[#F2F4F5] border border-[#1B4D6E]/20 rounded-tl-[22px] sm:rounded-tl-[26px] rounded-tr-[6px] rounded-br-[22px] sm:rounded-br-[26px] rounded-bl-[6px] absolute inset-0 p-3 sm:p-4 flex flex-col justify-between shadow-sm">
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-semibold text-[#1B4D6E] tabular-nums">
                            {card.digitalCode}
                          </span>
                          <span className="w-2 h-2 rounded-full bg-[#1E6F5C]" />
                        </div>
                        <div>
                          <div className="text-[11px] sm:text-xs text-[#4A5559]">
                            {card.digitalTitle}
                          </div>
                          <div className="font-display text-base sm:text-xl font-semibold text-[#13191B] tabular-nums">
                            {card.digitalMetric}
                          </div>
                        </div>
                        <div className="text-[10px] font-medium text-[#1E6F5C] pt-1.5 sm:pt-2 border-t border-[#13191B]/10">
                          {card.digitalSub}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* ACTO 02: WIREFRAME EDITORIAL EN PERSPECTIVA */}
            <div
              className="preserve-3d absolute inset-0 flex items-center justify-center"
              style={{
                opacity: act2Opacity,
                pointerEvents: act2Opacity > 0.2 ? "auto" : "none",
                transform: `translate3d(0, ${
                  (1 - act2In) * 32 - act2Out * 24
                }px, 0) scale(${webScale}) rotateX(${webTiltX}deg)`,
              }}
            >
              <div className="w-full max-w-[600px] bg-[#F2F4F5] border border-[#13191B]/12 rounded-tl-[26px] rounded-tr-[6px] rounded-br-[26px] rounded-bl-[6px] p-4 sm:p-6 shadow-md">
                <div className="flex items-center justify-between pb-2.5 sm:pb-3 mb-3 sm:mb-4 border-b border-[#1E6F5C]/45">
                  <span className="text-xs font-medium text-[#13191B]">
                    tu-marca.bo
                  </span>
                  <span className="text-[11px] font-medium text-[#1E6F5C]">
                    Vista editorial
                  </span>
                </div>

                <svg viewBox="0 0 540 250" fill="none" className="w-full h-auto">
                  <rect
                    x="8"
                    y="8"
                    width="524"
                    height="30"
                    rx="4"
                    stroke="#1E6F5C"
                    strokeOpacity="0.4"
                    strokeWidth="1.25"
                    pathLength={1}
                    strokeDasharray={1}
                    strokeDashoffset={1 - webDrawT}
                  />
                  <text
                    x="22"
                    y="82"
                    fill="#13191B"
                    fontSize="24"
                    fontWeight="600"
                    className="font-display"
                    style={{
                      opacity: webDrawT,
                      transform: `translate3d(0, ${(1 - webDrawT) * 14}px, 0)`,
                    }}
                  >
                    Tu marca, sin plantillas.
                  </text>
                  <path
                    d="M22 102 H240 M22 118 H195"
                    stroke="#1E6F5C"
                    strokeOpacity="0.65"
                    strokeWidth="1.25"
                    pathLength={1}
                    strokeDasharray={1}
                    strokeDashoffset={1 - webDrawT}
                  />
                  <rect
                    x="22"
                    y="142"
                    width="124"
                    height="32"
                    rx="12"
                    fill="#1B4D6E"
                    style={{ opacity: clamp01((webDrawT - 0.3) * 2) }}
                  />
                  <text
                    x="84"
                    y="162"
                    textAnchor="middle"
                    fill="#F2F4F5"
                    fontSize="11"
                    fontWeight="600"
                    style={{ opacity: clamp01((webDrawT - 0.3) * 2) }}
                  >
                    Explorar →
                  </text>

                  <rect
                    x="300"
                    y="54"
                    width="232"
                    height="126"
                    rx="10"
                    fill="#E6E8E9"
                    stroke="#1E6F5C"
                    strokeWidth="1.25"
                    pathLength={1}
                    strokeDasharray={1}
                    strokeDashoffset={1 - webDrawT}
                  />
                  <path
                    d="M320 148 Q375 88, 430 120 T512 84"
                    stroke="#1E6F5C"
                    strokeWidth="1.5"
                    pathLength={1}
                    strokeDasharray={1}
                    strokeDashoffset={1 - clamp01((webDrawT - 0.25) * 1.4)}
                  />

                  <rect
                    x="8"
                    y="198"
                    width="164"
                    height="42"
                    rx="6"
                    stroke="#1B4D6E"
                    strokeOpacity="0.38"
                    strokeWidth="1.25"
                    pathLength={1}
                    strokeDasharray={1}
                    strokeDashoffset={1 - clamp01((webDrawT - 0.4) * 1.8)}
                  />
                  <rect
                    x="188"
                    y="198"
                    width="164"
                    height="42"
                    rx="6"
                    stroke="#1B4D6E"
                    strokeOpacity="0.38"
                    strokeWidth="1.25"
                    pathLength={1}
                    strokeDasharray={1}
                    strokeDashoffset={1 - clamp01((webDrawT - 0.5) * 1.8)}
                  />
                  <rect
                    x="368"
                    y="198"
                    width="164"
                    height="42"
                    rx="6"
                    stroke="#1E6F5C"
                    strokeOpacity="0.7"
                    strokeWidth="1.25"
                    pathLength={1}
                    strokeDasharray={1}
                    strokeDashoffset={1 - clamp01((webDrawT - 0.6) * 1.8)}
                  />
                  <text
                    x="90"
                    y="223"
                    textAnchor="middle"
                    fill="#13191B"
                    fontSize="11"
                    fontWeight="500"
                    className="tabular-nums"
                  >
                    60 FPS fluido
                  </text>
                  <text
                    x="270"
                    y="223"
                    textAnchor="middle"
                    fill="#13191B"
                    fontSize="11"
                    fontWeight="500"
                  >
                    SEO y velocidad
                  </text>
                  <text
                    x="450"
                    y="223"
                    textAnchor="middle"
                    fill="#1E6F5C"
                    fontSize="11"
                    fontWeight="600"
                  >
                    Diseño propio
                  </text>
                </svg>
              </div>
            </div>

            {/* ACTO 03: CAPAS FLOTANTES — FUERA DE LA CAJA */}
            <div
              className="preserve-3d absolute inset-0 flex items-center justify-center"
              style={{
                opacity: act3In,
                pointerEvents: act3In > 0.2 ? "auto" : "none",
                transform: `rotateX(${lerp(10, isMobile ? 2 : 5, act3In)}deg) rotateY(${lerp(
                  -8,
                  isMobile ? 0 : -4,
                  act3In
                )}deg)`,
              }}
            >
              <div className="preserve-3d relative w-full max-w-[600px] flex flex-col justify-center gap-2.5 sm:gap-4">
                <svg
                  aria-hidden="true"
                  viewBox="0 0 600 300"
                  fill="none"
                  className="pointer-events-none absolute inset-0 w-full h-full z-0"
                >
                  <path
                    d="M90 60 V240"
                    stroke="#1E6F5C"
                    strokeWidth="1.25"
                    pathLength={1}
                    strokeDasharray={1}
                    strokeDashoffset={1 - act3LinesT}
                  />
                  <path
                    d="M90 60 H140 M90 150 H175 M90 240 H140"
                    stroke="#1B4D6E"
                    strokeOpacity="0.4"
                    strokeWidth="1.25"
                    pathLength={1}
                    strokeDasharray={1}
                    strokeDashoffset={1 - act3LinesT}
                  />
                </svg>

                <div
                  className="relative z-10 bg-[#F2F4F5] border border-[#13191B]/12 rounded-tl-[22px] sm:rounded-tl-[26px] rounded-tr-[6px] rounded-br-[22px] sm:rounded-br-[26px] rounded-bl-[6px] p-3 sm:p-5 shadow-sm flex items-center justify-between gap-3"
                  style={{
                    transform: `translate3d(${lerp(-20, 0, act3In)}px, 0, ${
                      22 * depthScale * act3In
                    }px)`,
                  }}
                >
                  <div>
                    <span className="text-[11px] font-semibold text-[#1B4D6E] tabular-nums">
                      01 · Personal
                    </span>
                    <h3 className="font-display text-sm sm:text-lg font-semibold text-[#13191B]">
                      Apps personales
                    </h3>
                    <p className="text-[11px] sm:text-xs text-[#4A5559] mt-0.5">
                      Hábitos, finanzas propias, colecciones o herramientas
                      privadas.
                    </p>
                  </div>
                  <span className="hidden sm:inline text-xs font-medium text-[#1B4D6E] shrink-0">
                    A tu medida
                  </span>
                </div>

                <div
                  className="relative z-10 sm:ml-8 bg-[#F2F4F5] border border-[#1E6F5C]/45 rounded-tl-[22px] sm:rounded-tl-[26px] rounded-tr-[6px] rounded-br-[22px] sm:rounded-br-[26px] rounded-bl-[6px] p-3 sm:p-5 shadow-md flex items-center justify-between gap-3"
                  style={{
                    transform: `translate3d(${lerp(24, 0, act3In)}px, 0, ${
                      54 * depthScale * act3In
                    }px)`,
                  }}
                >
                  <div>
                    <span className="text-[11px] font-semibold text-[#1E6F5C] tabular-nums">
                      02 · Herramientas / IA
                    </span>
                    <h3 className="font-display text-sm sm:text-lg font-semibold text-[#13191B]">
                      Herramientas experimentales e IA
                    </h3>
                    <p className="text-[11px] sm:text-xs text-[#4A5559] mt-0.5">
                      Copilotos de estudio, generadores automáticos y bots
                      útiles en WhatsApp.
                    </p>
                  </div>
                  <span className="hidden sm:inline text-xs font-semibold text-[#1E6F5C] shrink-0">
                    IA práctica
                  </span>
                </div>

                <div
                  className="relative z-10 bg-[#F2F4F5] border border-[#832158]/40 rounded-tl-[22px] sm:rounded-tl-[26px] rounded-tr-[6px] rounded-br-[22px] sm:rounded-br-[26px] rounded-bl-[6px] p-3 sm:p-5 shadow-sm flex items-center justify-between gap-3"
                  style={{
                    transform: `translate3d(${lerp(-16, 0, act3In)}px, 0, ${
                      32 * depthScale * act3In
                    }px)`,
                  }}
                >
                  <div>
                    <span className="text-[11px] font-semibold text-[#832158] tabular-nums">
                      03 · Creativo
                    </span>
                    <h3 className="font-display text-sm sm:text-lg font-semibold text-[#13191B]">
                      Experiencias interactivas y regalos digitales
                    </h3>
                    <p className="text-[11px] sm:text-xs text-[#4A5559] mt-0.5">
                      Scrapbooks animados, invitaciones vivas, mini-juegos web y
                      detalles únicos.
                    </p>
                  </div>
                  <span className="hidden sm:inline text-xs font-semibold text-[#832158] shrink-0">
                    Fuera de molde
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        <div className="max-w-7xl w-full mx-auto flex items-center justify-between text-xs text-[#4A5559] z-20">
          <span style={{ opacity: clamp01(1 - p * 9) }}>
            Desliza para recorrer los 3 mundos ↓
          </span>
          <span className="hidden sm:inline text-[#13191B]/45">
            Un solo equipo · Cualquier código
          </span>
        </div>
      </div>
    </section>
  );
}

// =============================================================================
// SECCIÓN 4: VITRINA INTERACTIVA ("ALGUNOS EJEMPLOS EN VIVO")
// =============================================================================
function TiltCard({
  children,
  className,
  reducedMotion,
}: {
  children: React.ReactNode;
  className?: string;
  reducedMotion: boolean;
}) {
  const cardRef = useRef<HTMLDivElement>(null);

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (reducedMotion) return;
    if (
      typeof window !== "undefined" &&
      !window.matchMedia("(hover: hover)").matches
    )
      return;
    const el = cardRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width - 0.5;
    const py = (e.clientY - rect.top) / rect.height - 0.5;
    el.style.transform = `perspective(900px) rotateX(${(-py * 7).toFixed(
      2
    )}deg) rotateY(${(px * 8).toFixed(2)}deg) translate3d(0, -3px, 0)`;
  };

  const handleLeave = () => {
    if (cardRef.current) {
      cardRef.current.style.transform =
        "perspective(900px) rotateX(0deg) rotateY(0deg) translate3d(0, 0, 0)";
    }
  };

  return (
    <div
      ref={cardRef}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      className={`tilt-card ${className ?? ""}`}
    >
      {children}
    </div>
  );
}

function LiveShowcaseSection({ reducedMotion }: { reducedMotion: boolean }) {
  return (
    <section
      id="ejemplos"
      className="relative py-20 sm:py-28 px-4 sm:px-8 lg:px-12 border-t border-[#13191B]/10"
    >
      <div className="max-w-7xl mx-auto">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-6 mb-10 sm:mb-12">
          <div className="space-y-2 max-w-2xl">
            <span className="text-xs font-semibold text-[#1B4D6E] block">
              Vitrina interactiva
            </span>
            <h2 className="font-display text-3xl sm:text-5xl font-semibold text-[#13191B] leading-[1.06]">
              Algunos ejemplos{" "}
              <em className="font-editorial-serif text-[#1E6F5C]">en vivo</em>
            </h2>
          </div>
          <p className="text-sm sm:text-base text-[#4A5559] max-w-md leading-relaxed">
            Tres formas reales de resolver ideas distintas con código limpio,
            diseño propio y cero plantillas repetidas.
          </p>
        </div>

        <div className="flex lg:grid lg:grid-cols-3 gap-5 overflow-x-auto lg:overflow-visible snap-x snap-mandatory pb-4 lg:pb-0 -mx-4 px-4 sm:mx-0 sm:px-0 scrollbar-hide">
          <TiltCard
            reducedMotion={reducedMotion}
            className="snap-center shrink-0 w-[85vw] sm:w-[380px] lg:w-auto bg-[#F2F4F5] border border-[#13191B]/10 rounded-tl-[26px] rounded-tr-[6px] rounded-br-[26px] rounded-bl-[6px] p-5 sm:p-6 flex flex-col justify-between gap-5"
          >
            <div>
              <div className="flex items-center justify-between text-xs mb-4">
                <span className="font-semibold text-[#1B4D6E]">
                  Sistema de control
                </span>
                <span className="text-[#4A5559] tabular-nums">01</span>
              </div>

              <div className="bg-[#E6E8E9]/70 border border-[#13191B]/10 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between text-xs pb-2 border-b border-[#13191B]/10">
                  <span className="font-semibold text-[#13191B]">
                    Panel diario
                  </span>
                  <span className="text-[#1E6F5C] font-semibold tabular-nums">
                    Caja: Bs. 3,420
                  </span>
                </div>
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between bg-[#F2F4F5] px-3 py-2 rounded-lg border border-[#13191B]/8">
                    <span className="font-medium text-[#13191B]">
                      Pedido #108 · Uniformes
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1E6F5C]">
                      <span className="w-2 h-2 rounded-full bg-[#1E6F5C]" />{" "}
                      Listo
                    </span>
                  </div>
                  <div className="flex items-center justify-between bg-[#F2F4F5] px-3 py-2 rounded-lg border border-[#13191B]/8">
                    <span className="font-medium text-[#13191B]">
                      Pedido #109 · Repuesto
                    </span>
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#1B4D6E]">
                      <span className="w-2 h-2 rounded-full bg-[#1B4D6E]" /> En
                      curso
                    </span>
                  </div>
                  <div className="flex items-center justify-between bg-[#F2F4F5] px-3 py-2 rounded-lg border border-[#13191B]/8">
                    <span className="font-medium text-[#13191B]">
                      Saldo pendiente
                    </span>
                    <span className="font-semibold text-[#13191B] tabular-nums">
                      Bs. 650
                    </span>
                  </div>
                </div>
              </div>
            </div>

            <div>
              <h3 className="font-display text-lg font-semibold text-[#13191B]">
                Control de pedidos y caja
              </h3>
              <p className="text-xs sm:text-sm text-[#4A5559] mt-1 leading-relaxed">
                Semáforo de entregas, adelantos confirmados y comprobantes
                listos para enviar por WhatsApp.
              </p>
            </div>
          </TiltCard>

          <TiltCard
            reducedMotion={reducedMotion}
            className="snap-center shrink-0 w-[85vw] sm:w-[380px] lg:w-auto bg-[#F2F4F5] border border-[#13191B]/10 rounded-tl-[26px] rounded-tr-[6px] rounded-br-[26px] rounded-bl-[6px] p-5 sm:p-6 flex flex-col justify-between gap-5"
          >
            <div>
              <div className="flex items-center justify-between text-xs mb-4">
                <span className="font-semibold text-[#1E6F5C]">
                  Web editorial
                </span>
                <span className="text-[#4A5559] tabular-nums">02</span>
              </div>

              <div className="bg-[#E6E8E9]/70 border border-[#13191B]/10 rounded-xl p-4 space-y-3">
                <div className="flex items-center justify-between text-[11px] pb-2 border-b border-[#1E6F5C]/35">
                  <span className="font-semibold text-[#13191B]">
                    estudio-sur.bo
                  </span>
                  <span className="text-[#1E6F5C] font-medium">
                    Lanzamiento
                  </span>
                </div>
                <div className="py-1">
                  <div className="font-display text-base font-semibold text-[#13191B] leading-tight">
                    Arquitectura con{" "}
                    <em className="font-editorial-serif text-[#1B4D6E]">
                      identidad
                    </em>
                  </div>
                  <svg
                    viewBox="0 0 260 66"
                    fill="none"
                    className="w-full h-16 mt-2"
                  >
                    <path
                      d="M6 52 C 55 12, 115 62, 165 24 C 198 4, 232 34, 254 14"
                      stroke="#1E6F5C"
                      strokeWidth="1.75"
                      className="showcase-curve"
                    />
                    <circle cx="165" cy="24" r="3.5" fill="#1B4D6E" />
                    <circle cx="254" cy="14" r="3.5" fill="#1E6F5C" />
                  </svg>
                </div>
              </div>
            </div>

            <div>
              <h3 className="font-display text-lg font-semibold text-[#13191B]">
                Landing de marca con ritmo
              </h3>
              <p className="text-xs sm:text-sm text-[#4A5559] mt-1 leading-relaxed">
                Tipografía editorial, animaciones fluidas en GPU y carga veloz
                pensada para convertir visitas.
              </p>
            </div>
          </TiltCard>

          <TiltCard
            reducedMotion={reducedMotion}
            className="snap-center shrink-0 w-[85vw] sm:w-[380px] lg:w-auto bg-[#F2F4F5] border border-[#13191B]/10 rounded-tl-[26px] rounded-tr-[6px] rounded-br-[26px] rounded-bl-[6px] p-5 sm:p-6 flex flex-col justify-between gap-5"
          >
            <div>
              <div className="flex items-center justify-between text-xs mb-4">
                <span className="font-semibold text-[#832158]">
                  Idea personal
                </span>
                <span className="text-[#4A5559] tabular-nums">03</span>
              </div>

              <div className="bg-[#E6E8E9]/70 border border-[#13191B]/10 rounded-xl p-4 relative overflow-hidden min-h-[146px] flex flex-col justify-between">
                <div className="flex items-center justify-between text-[11px] text-[#4A5559]">
                  <span className="font-semibold text-[#13191B]">
                    Álbum interactivo
                  </span>
                  <span className="text-[#832158] font-medium tabular-nums">
                    12 capítulos
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-2.5 my-2">
                  <div className="bg-[#F2F4F5] border border-[#13191B]/10 rounded-lg p-2.5 -rotate-2 shadow-xs">
                    <div className="h-8 rounded bg-[#1B4D6E]/12 mb-1.5" />
                    <span className="text-[10px] font-medium text-[#13191B] block">
                      Recuerdo #04
                    </span>
                  </div>
                  <div className="bg-[#F2F4F5] border border-[#832158]/25 rounded-lg p-2.5 rotate-2 shadow-xs">
                    <div className="h-8 rounded bg-[#1E6F5C]/14 mb-1.5" />
                    <span className="text-[10px] font-medium text-[#13191B] block">
                      Nota con audio
                    </span>
                  </div>
                </div>
                <div className="text-[10px] text-[#4A5559]">
                  Enlace privado · Animado en móvil
                </div>
              </div>
            </div>

            <div>
              <h3 className="font-display text-lg font-semibold text-[#13191B]">
                Scrapbook o app personal
              </h3>
              <p className="text-xs sm:text-sm text-[#4A5559] mt-1 leading-relaxed">
                Regalos digitales, diarios interactivos o herramientas hechas
                exactamente para un gusto propio.
              </p>
            </div>
          </TiltCard>
        </div>

        <p className="lg:hidden text-[11px] text-[#4A5559] mt-2 text-center">
          Desliza horizontalmente para ver los 3 ejemplos →
        </p>
      </div>
    </section>
  );
}

// =============================================================================
// SECCIÓN 5: PROCESO EN 4 ETAPAS CON LÍNEA DE TIEMPO SVG ANIMADA
// =============================================================================
function ProcessTimelineSection({
  reducedMotion,
}: {
  reducedMotion: boolean;
}) {
  const sectionRef = useRef<HTMLElement>(null);
  const [lineProgress, setLineProgress] = useState<number>(0);

  useEffect(() => {
    if (reducedMotion) return;

    const onScroll = () => {
      const el = sectionRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const start = window.innerHeight * 0.78;
      const total = el.offsetHeight * 0.75;
      if (total <= 0) return;
      const p = clamp01((start - rect.top) / total);
      setLineProgress(p);
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener("scroll", onScroll);
  }, [reducedMotion]);

  const effectiveProgress = reducedMotion ? 1 : lineProgress;

  return (
    <section
      id="proceso"
      ref={sectionRef}
      className="relative py-20 sm:py-28 px-4 sm:px-8 lg:px-12 border-t border-[#13191B]/10 bg-[#F2F4F5]/55"
    >
      <div className="max-w-7xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-start">
        <div className="lg:col-span-5 lg:sticky lg:top-28 space-y-3">
          <span className="text-xs font-semibold text-[#1B4D6E] block">
            Cómo trabajamos
          </span>
          <h2 className="font-display text-3xl sm:text-5xl font-semibold text-[#13191B] leading-[1.06]">
            Cuatro pasos claros de la idea al{" "}
            <em className="font-editorial-serif text-[#1E6F5C]">código</em>
          </h2>
          <p className="text-sm sm:text-base text-[#4A5559] leading-relaxed max-w-md pt-1">
            Sin misterios ni meses esperando en silencio. Ves avances reales en
            cada etapa y decides con información clara.
          </p>
        </div>

        <div className="lg:col-span-7 relative pl-10 sm:pl-14">
          <svg
            aria-hidden="true"
            viewBox="0 0 24 400"
            preserveAspectRatio="none"
            className="pointer-events-none absolute left-2 sm:left-4 top-2 bottom-2 w-6 h-[calc(100%-16px)]"
          >
            <defs>
              <linearGradient id="timelineGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#1B4D6E" />
                <stop offset="100%" stopColor="#1E6F5C" />
              </linearGradient>
            </defs>
            <line
              x1="12"
              y1="0"
              x2="12"
              y2="400"
              stroke="#13191B"
              strokeOpacity="0.12"
              strokeWidth="2"
            />
            <line
              x1="12"
              y1="0"
              x2="12"
              y2="400"
              stroke="url(#timelineGrad)"
              strokeWidth="2.5"
              pathLength={1}
              strokeDasharray={1}
              strokeDashoffset={1 - effectiveProgress}
            />
          </svg>

          <div className="space-y-6 sm:space-y-8">
            {PROCESS_STAGES.map((stage, idx) => {
              const threshold = idx * 0.24;
              const isLit = reducedMotion || effectiveProgress >= threshold;
              const nodeColor = idx < 2 ? "#1B4D6E" : "#1E6F5C";

              return (
                <article
                  key={stage.number}
                  className="relative bg-[#F2F4F5] border border-[#13191B]/10 rounded-tl-[26px] rounded-tr-[6px] rounded-br-[26px] rounded-bl-[6px] p-5 sm:p-6 transition-all duration-500"
                  style={{
                    opacity: isLit ? 1 : 0.45,
                    transform: isLit
                      ? "translate3d(0, 0, 0)"
                      : "translate3d(0, 14px, 0)",
                  }}
                >
                  <span
                    aria-hidden="true"
                    className="absolute -left-[33px] sm:-left-[41px] top-7 w-3.5 h-3.5 rounded-full border-2 border-[#E6E8E9] transition-transform duration-300"
                    style={{
                      backgroundColor: isLit ? nodeColor : "#B8C0C4",
                      transform: isLit ? "scale(1.15)" : "scale(0.85)",
                    }}
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <span
                      className="text-xs font-bold tabular-nums"
                      style={{ color: nodeColor }}
                    >
                      Etapa {stage.number}
                    </span>
                    <span className="text-[11px] font-medium text-[#4A5559] bg-[#E6E8E9]/80 px-2.5 py-1 rounded-md">
                      {stage.deliverable}
                    </span>
                  </div>
                  <h3 className="font-display text-xl sm:text-2xl font-semibold text-[#13191B]">
                    {stage.title}
                  </h3>
                  <p className="text-sm text-[#4A5559] mt-1.5 leading-relaxed">
                    {stage.summary}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}

// =============================================================================
// SECCIÓN 6: CAPACIDADES SIN ETIQUETAS RÍGIDAS (SCROLL REVEAL)
// =============================================================================
function CapabilitiesEditorial({ reducedMotion }: { reducedMotion: boolean }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [visibleCodes, setVisibleCodes] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    if (reducedMotion) return;

    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const code = entry.target.getAttribute("data-cap-code");
            if (code) {
              setVisibleCodes((prev) => {
                if (prev.has(code)) return prev;
                const next = new Set(prev);
                next.add(code);
                return next;
              });
            }
          }
        });
      },
      { threshold: 0.2 }
    );

    const cards = containerRef.current?.querySelectorAll("[data-cap-code]");
    cards?.forEach((card) => observer.observe(card));
    return () => observer.disconnect();
  }, [reducedMotion]);

  return (
    <section
      id="capacidades"
      className="relative py-20 sm:py-28 px-4 sm:px-8 lg:px-12 border-t border-[#13191B]/10"
    >
      <div className="max-w-7xl mx-auto">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 mb-12 items-end">
          <div className="lg:col-span-7 space-y-2.5">
            <span className="text-xs font-semibold text-[#1B4D6E] block">
              Capacidades abiertas
            </span>
            <h2 className="font-display text-3xl sm:text-5xl font-semibold text-[#13191B] leading-[1.06]">
              Sin etiquetas rígidas. Si aporta valor o te entusiasma, lo
              programamos.
            </h2>
          </div>
          <p className="lg:col-span-5 text-sm sm:text-base text-[#4A5559] leading-relaxed">
            No te encajamos en paquetes cerrados. Escuchamos lo que quieres
            lograr, diseñamos la arquitectura exacta y te entregamos código
            limpio y escalable.
          </p>
        </div>

        <div
          ref={containerRef}
          className="divide-y divide-[#13191B]/12 border-t border-b border-[#13191B]/12"
        >
          {CAPABILITIES.map((item, idx) => {
            const isVisible = reducedMotion || visibleCodes.has(item.code);
            return (
              <article
                key={item.code}
                data-cap-code={item.code}
                className="group py-7 sm:py-9 grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-8 items-start transition-colors hover:bg-[#F2F4F5]/80 px-3 sm:px-5 -mx-3 sm:-mx-5 rounded-tl-[26px] rounded-tr-[6px] rounded-br-[26px] rounded-bl-[6px]"
                style={{
                  opacity: isVisible ? 1 : 0,
                  transform: isVisible
                    ? "translate3d(0, 0, 0)"
                    : "translate3d(0, 22px, 0)",
                  transition: `opacity 0.6s ease ${
                    idx * 0.06
                  }s, transform 0.6s cubic-bezier(0.22, 1, 0.36, 1) ${
                    idx * 0.06
                  }s, background-color 0.25s ease`,
                }}
              >
                <div className="lg:col-span-2 flex items-center gap-3">
                  <span className="text-xs font-bold text-[#1B4D6E] tabular-nums">
                    {item.code}
                  </span>
                  <span className="text-xs font-medium text-[#4A5559]">
                    {item.accentTag}
                  </span>
                </div>

                <div className="lg:col-span-5">
                  <h3 className="font-display text-xl sm:text-[26px] font-semibold text-[#13191B] group-hover:text-[#1B4D6E] transition-colors leading-tight">
                    {item.title}
                  </h3>
                  <p className="text-sm text-[#4A5559] mt-2 leading-relaxed max-w-lg">
                    {item.detail}
                  </p>
                </div>

                <div className="lg:col-span-5 flex flex-wrap items-center gap-2 lg:justify-end pt-1">
                  {item.examples.map((ex) => (
                    <span
                      key={ex}
                      className="px-3 py-1.5 text-xs font-medium bg-[#F2F4F5] group-hover:bg-white border border-[#13191B]/10 text-[#13191B] rounded-lg transition-colors"
                    >
                      {ex}
                    </span>
                  ))}
                </div>
              </article>
            );
          })}
        </div>
      </div>
    </section>
  );
}

// =============================================================================
// SECCIÓN 7: PREGUNTAS FRECUENTES (ACORDEÓN FLUIDO grid-template-rows)
// =============================================================================
function FaqAccordionSection() {
  const [openId, setOpenId] = useState<string | null>(FAQ_ITEMS[0].id);

  return (
    <section
      id="preguntas"
      className="relative py-20 sm:py-28 px-4 sm:px-8 lg:px-12 border-t border-[#13191B]/10"
    >
      <div className="max-w-4xl mx-auto">
        <div className="space-y-2.5 mb-10 sm:mb-12">
          <span className="text-xs font-semibold text-[#1B4D6E] block">
            Preguntas frecuentes
          </span>
          <h2 className="font-display text-3xl sm:text-4xl font-semibold text-[#13191B] leading-[1.08]">
            Dudas comunes antes de{" "}
            <em className="font-editorial-serif text-[#1E6F5C]">empezar</em>
          </h2>
        </div>

        <div className="space-y-3">
          {FAQ_ITEMS.map((item) => {
            const isOpen = openId === item.id;
            return (
              <div
                key={item.id}
                className={`bg-[#F2F4F5] border rounded-tl-[22px] rounded-tr-[6px] rounded-br-[22px] rounded-bl-[6px] transition-colors ${
                  isOpen ? "border-[#1B4D6E]/35" : "border-[#13191B]/10"
                }`}
              >
                <button
                  type="button"
                  aria-expanded={isOpen}
                  onClick={() => setOpenId(isOpen ? null : item.id)}
                  className="w-full min-h-[54px] px-5 sm:px-6 py-4 text-left flex items-center justify-between gap-4 cursor-pointer"
                >
                  <span className="font-display text-base sm:text-lg font-semibold text-[#13191B]">
                    {item.question}
                  </span>
                  <span
                    aria-hidden="true"
                    className={`w-7 h-7 rounded-full border flex items-center justify-center text-sm font-medium shrink-0 transition-transform duration-300 ${
                      isOpen
                        ? "border-[#1B4D6E] text-[#1B4D6E] rotate-45"
                        : "border-[#13191B]/20 text-[#4A5559]"
                    }`}
                  >
                    +
                  </span>
                </button>

                <div className={`faq-collapse ${isOpen ? "is-open" : ""}`}>
                  <div className="overflow-hidden">
                    <p className="px-5 sm:px-6 pb-5 text-sm sm:text-[15px] text-[#4A5559] leading-relaxed">
                      {item.answer}
                    </p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}

// =============================================================================
// SECCIÓN 8: CIERRE CONVERSACIONAL + FOOTER SOBRIO
// =============================================================================
function ConversationalClosing({
  onOpenQuoter,
}: {
  onOpenQuoter: () => void;
}) {
  return (
    <section
      id="contacto"
      className="relative bg-[#F2F4F5] border-t border-[#13191B]/10 px-4 sm:px-8 lg:px-12 pt-20 pb-24 md:pb-12"
    >
      <div className="max-w-5xl mx-auto text-center space-y-6 pb-16">
        <span className="text-xs font-semibold text-[#1B4D6E] block">
          Hablemos
        </span>
        <h2 className="font-display text-3xl sm:text-5xl font-semibold text-[#13191B] leading-[1.06]">
          ¿Tienes un problema que ordenar o una idea{" "}
          <em className="font-editorial-serif text-[#832158]">única</em> en
          mente?
        </h2>
        <p className="text-sm sm:text-base text-[#4A5559] max-w-xl mx-auto leading-relaxed">
          Cuéntanos en tus palabras qué quieres construir. Estima tu proyecto en
          vivo con nuestro asistente o revisa cómo trabajamos.
        </p>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-4 pt-2">
          <button
            type="button"
            onClick={onOpenQuoter}
            className="w-full sm:w-auto min-h-[48px] px-7 inline-flex items-center justify-center bg-[#832158] text-[#F2F4F5] text-sm font-semibold rounded-tl-[26px] rounded-tr-[6px] rounded-br-[26px] rounded-bl-[6px] hover:opacity-95 transition-opacity cursor-pointer"
          >
            Abrir Cotizador
          </button>
          <a
            href="#proceso"
            className="min-h-[44px] px-5 inline-flex items-center justify-center text-sm font-medium text-[#13191B] border-b border-[#13191B]/30 hover:border-[#1B4D6E] hover:text-[#1B4D6E] transition-colors"
          >
            Ver el proceso
          </a>
        </div>
      </div>

      <footer className="max-w-7xl mx-auto pt-8 border-t border-[#13191B]/10 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-[#4A5559]">
        <div className="font-semibold text-[#13191B]">MOOPCODE</div>
        <span className="text-[#4A5559]/80">
          Software a medida · Web · Ideas en código
        </span>
      </footer>
    </section>
  );
}

// =============================================================================
// COMPONENTE PRINCIPAL EXPORTABLE
// =============================================================================
export default function MoopCodePublicLanding({
  onSendMessage,
}: MoopCodeLandingProps = {}) {
  const [reducedMotion, setReducedMotion] = useState<boolean>(false);
  const [isMobile, setIsMobile] = useState<boolean>(false);
  const [scrollProgress, setScrollProgress] = useState<number>(0);
  const [activeSectionIndex, setActiveSectionIndex] = useState<number>(0);
  const [menuOpen, setMenuOpen] = useState<boolean>(false);
  const [quoterOpen, setQuoterOpen] = useState<boolean>(false);

  const runwayRef = useRef<HTMLElement>(null);
  const bgWaveRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");

    const handleResize = () => setIsMobile(window.innerWidth < 768);
    const handleMotionChange = () => setReducedMotion(mq.matches);

    const initRaf = requestAnimationFrame(() => {
      handleMotionChange();
      handleResize();
    });

    mq.addEventListener("change", handleMotionChange);
    window.addEventListener("resize", handleResize, { passive: true });

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setMenuOpen(false);
        setQuoterOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);

    let rafId = 0;
    const onScroll = () => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(() => {
        const docHeight =
          document.documentElement.scrollHeight - window.innerHeight;
        if (docHeight > 0) {
          setScrollProgress(clamp01(window.scrollY / docHeight));
        }

        const marker = window.scrollY + window.innerHeight * 0.35;
        let currentIdx = 0;
        NAV_SECTIONS.forEach((sec, idx) => {
          const el = document.getElementById(sec.id);
          if (el && el.offsetTop <= marker) {
            currentIdx = idx;
          }
        });
        setActiveSectionIndex(currentIdx);

        if (!mq.matches && bgWaveRef.current) {
          const offset = Math.min(120, window.scrollY * 0.045);
          bgWaveRef.current.style.transform = `translate3d(0, ${-offset}px, 0)`;
        }
      });
    };

    window.addEventListener("scroll", onScroll, { passive: true });
    onScroll();

    return () => {
      cancelAnimationFrame(initRaf);
      cancelAnimationFrame(rafId);
      mq.removeEventListener("change", handleMotionChange);
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", onScroll);
    };
  }, []);

  useEffect(() => {
    if (menuOpen || quoterOpen) {
      document.body.style.overflow = "hidden";
    } else {
      document.body.style.overflow = "";
    }
    return () => {
      document.body.style.overflow = "";
    };
  }, [menuOpen, quoterOpen]);

  const handleJumpToIdeas = () => {
    const el = runwayRef.current;
    if (!el) return;
    const total = el.offsetHeight - window.innerHeight;
    window.scrollTo({ top: el.offsetTop + total * 0.9, behavior: "smooth" });
  };

  return (
    <div
      className="public-landing-root relative min-h-screen w-full bg-[#E6E8E9] text-[#13191B] selection:bg-[#1B4D6E] selection:text-white overflow-x-clip"
      style={{
        fontFamily:
          "var(--font-plus-jakarta-sans), 'Plus Jakarta Sans', system-ui, -apple-system, sans-serif",
      }}
    >
      <style>{`
        html { scroll-behavior: smooth; }
        .public-landing-root .font-display {
          font-family: var(--font-sora), 'Sora', system-ui, sans-serif;
          letter-spacing: -0.03em;
        }
        .public-landing-root .font-editorial-serif {
          font-family: var(--font-instrument-serif), 'Instrument Serif', Georgia, serif;
          font-style: italic;
          font-weight: 400;
          font-size: 1.06em;
          letter-spacing: -0.01em;
        }
        .cta-magnetic {
          transition: transform 0.28s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.2s ease, background-color 0.2s ease;
        }
        .section-ticker-track {
          transition: transform 0.42s cubic-bezier(0.22, 1, 0.36, 1);
          will-change: transform;
        }
        .menu-overlay {
          clip-path: inset(0 0 100% 0);
          opacity: 0;
          transition: clip-path 0.65s cubic-bezier(0.76, 0, 0.24, 1), opacity 0.35s ease;
          will-change: clip-path, opacity;
        }
        .menu-overlay.is-open {
          clip-path: inset(0 0 0% 0);
          opacity: 1;
        }
        .quoter-overlay {
          clip-path: inset(100% 0 0 0);
          opacity: 0;
          transition: clip-path 0.58s cubic-bezier(0.76, 0, 0.24, 1), opacity 0.32s ease;
          will-change: clip-path, opacity;
        }
        .quoter-overlay.is-open {
          clip-path: inset(0 0 0 0);
          opacity: 1;
        }
        .quoter-textarea::-webkit-scrollbar { display: none; }
        .quoter-textarea { scrollbar-width: none; -ms-overflow-style: none; }
        .hero-line {
          clip-path: inset(0 0 100% 0);
          transform: translate3d(0, 28px, 0);
          opacity: 0;
          transition: clip-path 0.9s cubic-bezier(0.16, 1, 0.3, 1), transform 0.9s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.75s ease;
        }
        .hero-ready .hero-line {
          clip-path: inset(0 0 0% 0);
          transform: translate3d(0, 0, 0);
          opacity: 1;
        }
        .hero-ready .hero-line-2 { transition-delay: 0.08s; }
        .hero-ready .hero-line-3 { transition-delay: 0.16s; }
        .hero-fade {
          opacity: 0;
          transform: translate3d(0, 18px, 0);
          transition: opacity 0.8s ease 0.22s, transform 0.8s cubic-bezier(0.22, 1, 0.36, 1) 0.22s;
        }
        .hero-ready .hero-fade {
          opacity: 1;
          transform: translate3d(0, 0, 0);
        }
        .hero-node {
          opacity: 0;
          transform: scale(0.9);
          transform-box: fill-box;
          transform-origin: center;
          transition: opacity 0.55s ease 0.6s, transform 0.55s cubic-bezier(0.22, 1, 0.36, 1) 0.6s;
        }
        .hero-ready .hero-node {
          opacity: 1;
          transform: scale(1);
        }
        .scene-3d-wrap {
          perspective: 1400px;
        }
        @media (max-width: 767px) {
          .scene-3d-wrap {
            perspective: 900px;
          }
        }
        .preserve-3d {
          transform-style: preserve-3d;
        }
        .card-face {
          backface-visibility: hidden;
          -webkit-backface-visibility: hidden;
        }
        .card-face-back {
          transform: rotateY(180deg);
        }
        .paper-sheet {
          background-color: #EFE9D8;
          background-image:
            linear-gradient(90deg, transparent 22px, rgba(185, 28, 28, 0.22) 22px, rgba(185, 28, 28, 0.22) 23px, transparent 23px),
            repeating-linear-gradient(to bottom, transparent 0px, transparent 19px, rgba(30, 58, 138, 0.14) 19px, rgba(30, 58, 138, 0.14) 20px);
          box-shadow: 0 12px 24px -8px rgba(19, 25, 27, 0.2);
          border: 1px solid rgba(139, 118, 86, 0.32);
          border-radius: 4px 10px 3px 8px;
        }
        .tilt-card {
          transition: transform 0.35s cubic-bezier(0.22, 1, 0.36, 1), border-color 0.25s ease;
          will-change: transform;
        }
        .faq-collapse {
          display: grid;
          grid-template-rows: 0fr;
          transition: grid-template-rows 0.32s cubic-bezier(0.22, 1, 0.36, 1);
        }
        .faq-collapse.is-open {
          grid-template-rows: 1fr;
        }
        .scrollbar-hide::-webkit-scrollbar {
          display: none;
        }
        .scrollbar-hide {
          -ms-overflow-style: none;
          scrollbar-width: none;
        }
        @media (prefers-reduced-motion: reduce) {
          .hero-line, .hero-fade, .hero-node, .tilt-card, .faq-collapse, .menu-overlay, .quoter-overlay, .section-ticker-track {
            transition: none !important;
          }
          .hero-line, .hero-fade, .hero-node {
            opacity: 1 !important;
            transform: none !important;
            clip-path: none !important;
          }
        }
      `}</style>

      {/* Fondo mineral sutil en SVG inline con parallax ligero */}
      <div
        ref={bgWaveRef}
        className="pointer-events-none fixed inset-[-60px] z-0 overflow-hidden"
        aria-hidden="true"
      >
        <svg
          viewBox="0 0 1440 960"
          preserveAspectRatio="xMidYMid slice"
          className="w-full h-full"
        >
          <path
            d="M-120 740 C 320 580, 620 290, 1040 350 C 1280 385, 1400 190, 1560 130"
            fill="none"
            stroke="#1B4D6E"
            strokeOpacity="0.06"
            strokeWidth="1.25"
          />
          <path
            d="M-100 240 C 280 360, 580 640, 1020 560 C 1280 510, 1410 700, 1560 740"
            fill="none"
            stroke="#1E6F5C"
            strokeOpacity="0.06"
            strokeWidth="1.25"
          />
        </svg>
      </div>

      {/* Flujo modular de las 8 secciones + Navegación Editorial + Cotizador Público */}
      <div className="relative z-10">
        <EditorialNavigation
          activeSectionIndex={activeSectionIndex}
          scrollProgress={scrollProgress}
          menuOpen={menuOpen}
          setMenuOpen={setMenuOpen}
          onOpenQuoter={() => {
            setMenuOpen(false);
            setQuoterOpen(true);
          }}
          reducedMotion={reducedMotion}
        />

        <main>
          <HeroEditorial
            reducedMotion={reducedMotion}
            onJumpToIdeas={handleJumpToIdeas}
            onOpenQuoter={() => setQuoterOpen(true)}
          />
          <Metamorphosis3DStage
            reducedMotion={reducedMotion}
            isMobile={isMobile}
            runwayRef={runwayRef}
          />
          <LiveShowcaseSection reducedMotion={reducedMotion} />
          <ProcessTimelineSection reducedMotion={reducedMotion} />
          <CapabilitiesEditorial reducedMotion={reducedMotion} />
          <FaqAccordionSection />
          <ConversationalClosing onOpenQuoter={() => setQuoterOpen(true)} />
        </main>

        <CotizadorView
          open={quoterOpen}
          onClose={() => setQuoterOpen(false)}
          onSendMessage={onSendMessage}
        />
      </div>
    </div>
  );
}
