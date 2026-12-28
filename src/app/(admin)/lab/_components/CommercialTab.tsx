"use client";

import { useState } from "react";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import type { LabCapability, LabModuleData } from "@/core/registry/lab-types";

interface CommercialTabProps {
  activeModule: LabModuleData;
  onNotify: (message: string) => void;
  onCopy: (text: string, successMsg: string) => void;
}

type TierPresetKey = "esencial" | "control" | "pro";

const TIER_KEYS: readonly TierPresetKey[] = ["esencial", "control", "pro"];

const ASTRO_NODES = [
  { code: "INV", x: 145, y: 38, color: "#166088" },
  { code: "TRX", x: 220, y: 98, color: "#166088" },
  { code: "DOC", x: 192, y: 192, color: "#832158" },
  { code: "BI", x: 98, y: 192, color: "#0D5C54" },
  { code: "SEC", x: 70, y: 98, color: "#0D5C54" },
] as const;

export function CommercialTab({
  activeModule,
  onNotify,
  onCopy,
}: CommercialTabProps) {
  const [activePresetTier, setActivePresetTier] = useState<
    TierPresetKey | "custom"
  >("esencial");
  const [activeCapabilities, setActiveCapabilities] = useState<Set<string>>(
    () => new Set(activeModule.tiers.esencial.enabledIds)
  );
  const [agentSimInput, setAgentSimInput] = useState("");
  const [agentSimResult, setAgentSimResult] = useState<LabCapability[] | null>(
    null
  );

  const activeAstroNode =
    ASTRO_NODES.find((node) => node.code === activeModule.shortCode) ??
    ASTRO_NODES[4];

  let quoteTotalBs = 0;
  let quoteTotalDaysRaw = 0;
  for (const capability of activeModule.capabilities) {
    if (activeCapabilities.has(capability.id)) {
      quoteTotalBs += capability.price;
      quoteTotalDaysRaw += capability.days;
    }
  }
  const quoteTotalDays = Number(quoteTotalDaysRaw.toFixed(2));

  const handleApplyTier = (tierKey: TierPresetKey) => {
    const tier = activeModule.tiers[tierKey];
    setActivePresetTier(tierKey);
    setActiveCapabilities(new Set(tier.enabledIds));
    onNotify(`Plantilla ${tier.label} cargada`);
  };

  const handleToggleCapability = (capId: string) => {
    setActiveCapabilities((prev) => {
      const next = new Set(prev);
      if (next.has(capId)) {
        next.delete(capId);
      } else {
        next.add(capId);
      }
      return next;
    });
    setActivePresetTier("custom");
  };

  const handleSimulateAgentMatch = () => {
    const query = agentSimInput.toLowerCase().trim();
    if (!query) {
      onNotify("Escribe primero qué pidió el cliente");
      return;
    }
    const words = query.split(/\s+/).filter((word) => word.length > 3);
    const matchedReady = activeModule.capabilities.filter((cap) =>
      words.some(
        (word) =>
          cap.title.toLowerCase().includes(word) ||
          cap.desc.toLowerCase().includes(word)
      )
    );
    setAgentSimResult(matchedReady);
  };

  const handleCopyScopeForQuoter = () => {
    const readyLines = activeModule.capabilities
      .filter((cap) => activeCapabilities.has(cap.id))
      .map((cap) => `- [Listo] ${cap.title} (Bs. ${cap.price})`)
      .join("\n");

    onCopy(
      `Módulo: ${activeModule.title} (v${activeModule.version})\nReferencia total: Bs. ${quoteTotalBs} (${quoteTotalDays} días)\n\n${readyLines}`,
      "Ficha del módulo copiada"
    );
  };

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
      <div className="lg:col-span-5 flex flex-col gap-6">
        <ArchitectPanel rail="top" className="p-6">
          <h2 className="text-xl font-semibold text-[#13191B]">
            Sinergias con otros módulos
          </h2>
          <p className="text-xs sm:text-sm text-[#4B555B] mt-1">
            {activeModule.synergySubtitle}
          </p>

          <div className="flex justify-center my-4">
            <svg
              width="290"
              height="240"
              viewBox="0 0 290 240"
              aria-label="Astrolabio de sinergias modulares"
            >
              <circle
                cx="145"
                cy="120"
                r="86"
                fill="none"
                stroke="#13191B"
                strokeOpacity="0.14"
                strokeDasharray="4 4"
              />
              <g
                stroke={activeModule.dotColor}
                strokeOpacity="0.45"
                strokeWidth="1.6"
                strokeDasharray="5 4"
              >
                {ASTRO_NODES.filter(
                  (node) => node.code !== activeAstroNode.code
                ).map((node) => (
                  <line
                    key={node.code}
                    x1={activeAstroNode.x}
                    y1={activeAstroNode.y}
                    x2={node.x}
                    y2={node.y}
                  />
                ))}
              </g>
              <circle cx="145" cy="120" r="23" fill="#13191B" />
              <text
                x="145"
                y="124"
                textAnchor="middle"
                fill="#F8F9FA"
                fontSize="9.5"
                className="font-mono-tech"
              >
                CORE
              </text>
              {ASTRO_NODES.map((node) =>
                node.code === activeAstroNode.code ? (
                  <g key={node.code}>
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r="24"
                      fill={activeModule.dotColor}
                      fillOpacity="0.16"
                    />
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r="18"
                      fill={activeModule.dotColor}
                      stroke="#832158"
                      strokeWidth="2.5"
                    />
                    <text
                      x={node.x}
                      y={node.y + 4}
                      textAnchor="middle"
                      fill="#FFFFFF"
                      fontSize="9"
                      fontWeight="600"
                      className="font-mono-tech"
                    >
                      {node.code}
                    </text>
                  </g>
                ) : (
                  <g key={node.code} opacity="0.72">
                    <circle
                      cx={node.x}
                      cy={node.y}
                      r="16"
                      fill="#F8F9FA"
                      stroke={node.color}
                      strokeWidth="1.5"
                    />
                    <text
                      x={node.x}
                      y={node.y + 4}
                      textAnchor="middle"
                      fill="#13191B"
                      fontSize="8.5"
                      className="font-mono-tech"
                    >
                      {node.code}
                    </text>
                  </g>
                )
              )}
            </svg>
          </div>

          <div className="space-y-2.5 text-xs text-[#4B555B] border-t border-[#13191B]/12 pt-4">
            {activeModule.synergies.map((synergy) => (
              <div key={synergy.title} className="flex items-start gap-2.5">
                <span
                  className="w-2 h-2 rounded-full mt-1.5 shrink-0"
                  style={{ background: synergy.color }}
                />
                <p>
                  <strong className="text-[#13191B]">{synergy.title}:</strong>{" "}
                  {synergy.text}
                </p>
              </div>
            ))}
          </div>
        </ArchitectPanel>

        <ArchitectPanel rail="left" className="p-6">
          <div className="flex items-center justify-between gap-2 mb-1">
            <h3 className="text-lg font-semibold text-[#13191B]">
              Simular pedido de cliente
            </h3>
            <span className="text-xs font-medium text-[#832158]">
              Vista previa IA
            </span>
          </div>
          <p className="text-xs text-[#4B555B] mb-3">
            Escribe qué pidió un cliente para comprobar al instante qué
            capacidades ya tienes listas dentro de este módulo.
          </p>
          <input
            type="text"
            value={agentSimInput}
            onChange={(e) => setAgentSimInput(e.target.value)}
            placeholder="Ej. Quiero login con huella y PIN para cajeros"
            className="w-full text-xs bg-[#F8F9FA] border border-[#13191B]/18 rounded-xl px-3.5 py-2.5 text-[#13191B] focus:outline-none focus:border-[#832158] mb-3"
          />
          <button
            type="button"
            onClick={handleSimulateAgentMatch}
            className="w-full py-2 bg-[#13191B] text-white text-xs font-medium btn-asymmetric hover:bg-[#0D5C54] transition-colors"
          >
            Consultar contra mi catálogo
          </button>
          {agentSimResult !== null && (
            <div className="mt-3 p-3.5 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12 text-xs space-y-1.5">
              <div className="font-semibold text-[#13191B]">
                Coincidencias encontradas en catálogo:
              </div>
              <div className="text-[#0D5C54]">
                {agentSimResult.length > 0
                  ? agentSimResult.map((c) => c.title).join(", ")
                  : "Ninguna coincidencia directa en las capacidades listas de este módulo."}
              </div>
            </div>
          )}
        </ArchitectPanel>
      </div>

      <div className="lg:col-span-7 flex flex-col gap-6">
        <ArchitectPanel rail="left" className="p-6 sm:p-7">
          <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
            <div>
              <h2 className="text-xl font-semibold text-[#13191B]">
                Catálogo base del módulo
              </h2>
              <p className="text-xs sm:text-sm text-[#4B555B] mt-1">
                Referencia de lo que ya tienes construido para que el Agente
                Cotizador y tú sepan exactamente qué cubre cada nivel.
              </p>
            </div>
            <span className="text-xs font-semibold px-3 py-1 rounded-lg bg-[#0D5C54]/12 text-[#0D5C54]">
              {activePresetTier === "custom"
                ? "Selección personalizada"
                : `Base: ${activeModule.tiers[activePresetTier].label}`}
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-6">
            {TIER_KEYS.map((tierKey) => {
              const tier = activeModule.tiers[tierKey];
              const isSelected = activePresetTier === tierKey;
              return (
                <button
                  key={tierKey}
                  type="button"
                  onClick={() => handleApplyTier(tierKey)}
                  className={`text-left p-3.5 rounded-xl transition-all ${
                    isSelected
                      ? "bg-white border-2"
                      : "bg-[#F8F9FA] border border-[#13191B]/14 hover:border-[#13191B]/35"
                  }`}
                  style={isSelected ? { borderColor: tier.color } : undefined}
                >
                  <span
                    className="text-xs font-semibold"
                    style={{ color: tier.color }}
                  >
                    {tier.label}
                  </span>
                  <div className="text-xl font-display font-semibold tabular-nums text-[#13191B] mt-0.5">
                    Bs. {tier.price}
                  </div>
                  <span className="text-[11px] text-[#788288] tabular-nums">
                    Referencia · {tier.days} días
                  </span>
                </button>
              );
            })}
          </div>

          <div className="mb-6">
            <div className="flex items-center justify-between mb-2.5">
              <h3 className="text-sm font-semibold text-[#13191B]">
                Capacidades listas en el módulo
              </h3>
              <span className="text-xs text-[#0D5C54] font-medium">
                Sin costo de desarrollo
              </span>
            </div>
            {activeModule.capabilities.length === 0 ? (
              <div className="p-4 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12 text-xs text-[#4B555B]">
                Aún no hay capacidades detalladas definidas para este borrador.
              </div>
            ) : (
              <div className="divide-y divide-[#13191B]/10 bg-[#F8F9FA] border border-[#13191B]/12 rounded-xl px-4">
                {activeModule.capabilities.map((cap) => (
                  <div
                    key={cap.id}
                    className="py-3 flex items-center justify-between gap-4"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-[#13191B]">
                        {cap.title}
                      </div>
                      <div className="text-xs text-[#4B555B]">{cap.desc}</div>
                      <div className="text-[11px] text-[#788288] mt-0.5 tabular-nums">
                        Referencia: Bs. {cap.price} · {cap.days} días
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleToggleCapability(cap.id)}
                      className={`toggle-switch ${
                        activeCapabilities.has(cap.id) ? "is-on-teal" : ""
                      }`}
                      aria-label={cap.title}
                    />
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="p-4 sm:p-5 rounded-xl bg-[#13191B] text-[#F8F9FA] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="space-y-1">
              <span className="text-xs text-[#E6E8E9]/70">
                Cálculo de referencia del alcance seleccionado
              </span>
              <div className="flex flex-wrap items-baseline gap-3">
                <span className="text-2xl font-display font-semibold tabular-nums">
                  Bs. {quoteTotalBs}
                </span>
                <span className="text-xs text-[#E6E8E9]/75">·</span>
                <span className="text-sm font-medium tabular-nums text-[#E6E8E9]">
                  {quoteTotalDays}{" "}
                  {quoteTotalDays === 1 ? "día estimado" : "días estimados"}
                </span>
              </div>
              <p className="text-xs text-[#E6E8E9]/75">
                {activeCapabilities.size} capacidades listas incluidas
              </p>
            </div>
            <button
              type="button"
              onClick={handleCopyScopeForQuoter}
              className="px-4 py-2.5 bg-[#F8F9FA] text-[#13191B] text-xs font-semibold btn-asymmetric hover:bg-[#E6E8E9] shrink-0"
            >
              Copiar ficha para cotizar
            </button>
          </div>
        </ArchitectPanel>
      </div>
    </section>
  );
}
