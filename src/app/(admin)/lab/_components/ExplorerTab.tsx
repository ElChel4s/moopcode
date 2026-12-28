"use client";

import { useState } from "react";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import type {
  LabFunctionItem,
  LabModuleData,
  LabTierName,
} from "@/core/registry/lab-types";

interface ExplorerTabProps {
  activeModule: LabModuleData;
  onNotify: (message: string) => void;
  onCopy: (text: string, successMsg: string) => void;
}

interface SimulationResponseState {
  status: string;
  statusClass: string;
  latency: string;
  humanText: string;
  jsonText: string;
}

const TIER_FILTERS: Array<"Todos" | LabTierName> = [
  "Todos",
  "Esencial",
  "Control",
  "Pro",
];

function getTierColorClass(tier: LabTierName): string {
  switch (tier) {
    case "Esencial":
      return "text-[#0D5C54]";
    case "Control":
      return "text-[#166088]";
    case "Pro":
      return "text-[#832158]";
  }
}

function buildValidParams(fn?: LabFunctionItem): Record<string, string> {
  if (!fn) return {};
  const next: Record<string, string> = {};
  for (const field of fn.fields) {
    next[field.key] = field.valid;
  }
  return next;
}

function buildReadyResponse(fn?: LabFunctionItem): SimulationResponseState {
  if (!fn) {
    return {
      status: "Sin capacidades registradas",
      statusClass: "text-[#788288]",
      latency: "— ms",
      humanText: "Este módulo todavía no tiene funciones técnicas configuradas.",
      jsonText: "{}",
    };
  }
  return {
    status: "Listo para probar",
    statusClass: "text-[#4B555B]",
    latency: "— ms",
    humanText:
      'Presiona "Probar respuesta" para ver cómo responde esta capacidad. También puedes editar el JSON de abajo para ajustar el formato según necesites.',
    jsonText: JSON.stringify(fn.validResponse, null, 2),
  };
}

export function ExplorerTab({
  activeModule,
  onNotify,
  onCopy,
}: ExplorerTabProps) {
  const firstFn = activeModule.functions[0];

  const [fnSearch, setFnSearch] = useState("");
  const [tierFilter, setTierFilter] = useState<"Todos" | LabTierName>("Todos");
  const [selectedFnId, setSelectedFnId] = useState<string>(firstFn?.id ?? "");
  const [paramValues, setParamValues] = useState<Record<string, string>>(() =>
    buildValidParams(firstFn)
  );
  const [responseState, setResponseState] = useState<SimulationResponseState>(
    () => buildReadyResponse(firstFn)
  );

  const selectedFn =
    activeModule.functions.find((fn) => fn.id === selectedFnId) ?? firstFn;

  const filteredFunctions = activeModule.functions.filter((fn) => {
    const search = fnSearch.trim().toLowerCase();
    const matchTier = tierFilter === "Todos" || fn.tier === tierFilter;
    const matchSearch =
      search.length === 0 ||
      fn.humanTitle.toLowerCase().includes(search) ||
      fn.summary.toLowerCase().includes(search) ||
      fn.codeName.toLowerCase().includes(search);
    return matchTier && matchSearch;
  });

  const families = Array.from(new Set(filteredFunctions.map((fn) => fn.family)));

  const handleSelectFunction = (fn: LabFunctionItem) => {
    setSelectedFnId(fn.id);
    setParamValues(buildValidParams(fn));
    setResponseState({
      status: "Listo para probar",
      statusClass: "text-[#4B555B]",
      latency: "— ms",
      humanText:
        'Presiona "Probar respuesta" para ver qué devuelve el sistema con estos datos.',
      jsonText: JSON.stringify(fn.validResponse, null, 2),
    });
  };

  const handleLoadExample = (type: "valid" | "error") => {
    if (!selectedFn) return;
    const next: Record<string, string> = {};
    for (const field of selectedFn.fields) {
      next[field.key] = type === "valid" ? field.valid : field.error;
    }
    setParamValues(next);
    onNotify(
      type === "valid"
        ? "Datos correctos cargados"
        : "Escenario de error cargado"
    );
  };

  const handleExecuteTest = () => {
    if (!selectedFn) return;
    const hasError = selectedFn.fields.some((field) => {
      const value = (paramValues[field.key] ?? "").trim();
      return value === field.error || value === "";
    });
    const latency = Math.floor(Math.random() * 44) + 19;

    if (hasError) {
      setResponseState({
        status: "Se detectó un error controlado",
        statusClass: "text-[#832158]",
        latency: `${latency} ms`,
        humanText: selectedFn.errorHuman,
        jsonText: JSON.stringify(selectedFn.errorResponse, null, 2),
      });
    } else {
      setResponseState({
        status: "Prueba simulada exitosa",
        statusClass: "text-[#0D5C54]",
        latency: `${latency} ms`,
        humanText: selectedFn.validHuman,
        jsonText: JSON.stringify(selectedFn.validResponse, null, 2),
      });
    }
    onNotify(`Prueba completada en ${latency} ms`);
  };

  return (
    <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* COLUMNA IZQUIERDA (4 cols) */}
      <ArchitectPanel rail="left" className="lg:col-span-4 p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-lg font-semibold text-[#13191B]">
              ¿Qué puede hacer este módulo?
            </h2>
            <p className="text-xs text-[#4B555B]">
              Elige cualquier capacidad para entenderla y probarla paso a paso.
            </p>
          </div>
          <span className="text-xs font-medium text-[#4B555B] tabular-nums shrink-0">
            {filteredFunctions.length} opciones
          </span>
        </div>

        <div className="space-y-3 pb-4 mb-4 border-b border-[#13191B]/12">
          <input
            type="text"
            value={fnSearch}
            onChange={(e) => setFnSearch(e.target.value)}
            placeholder="Buscar qué necesitas hacer (ej. QR, huella, PIN)..."
            className="w-full px-3 py-2 text-xs sm:text-sm bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg text-[#13191B] focus:outline-none focus:border-[#832158]"
          />
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-[#788288] mr-1">Paquete:</span>
            {TIER_FILTERS.map((tier) => (
              <button
                key={tier}
                type="button"
                onClick={() => setTierFilter(tier)}
                className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors ${
                  tierFilter === tier
                    ? "bg-[#13191B] text-white"
                    : "bg-[#F8F9FA] text-[#4B555B] border border-[#13191B]/12 hover:border-[#13191B]/30"
                }`}
              >
                {tier}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-4 max-h-[680px] overflow-y-auto pr-1 custom-scroll">
          {filteredFunctions.length === 0 ? (
            <p className="text-xs text-[#788288] py-8 text-center">
              No encontramos capacidades con esa búsqueda.
            </p>
          ) : (
            families.map((family) => (
              <div key={family}>
                <h3 className="text-xs font-semibold text-[#788288] mb-2 pl-2">
                  {family}
                </h3>
                <div className="space-y-1 border-l border-[#13191B]/12 pl-1">
                  {filteredFunctions
                    .filter((fn) => fn.family === family)
                    .map((fn) => (
                      <button
                        key={fn.id}
                        type="button"
                        onClick={() => handleSelectFunction(fn)}
                        className={`fn-item ${
                          selectedFn?.id === fn.id ? "is-selected" : ""
                        } w-full text-left px-3 py-2.5 rounded-r-lg block`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-sm font-semibold text-[#13191B] leading-snug">
                            {fn.humanTitle}
                          </span>
                          <span
                            className={`text-[11px] font-medium shrink-0 mt-0.5 ${getTierColorClass(
                              fn.tier
                            )}`}
                          >
                            {fn.tier}
                          </span>
                        </div>
                        <p className="text-xs text-[#4B555B] mt-1">
                          {fn.summary}
                        </p>
                      </button>
                    ))}
                </div>
              </div>
            ))
          )}
        </div>
      </ArchitectPanel>

      {/* COLUMNA DERECHA (8 cols) */}
      <ArchitectPanel rail="top" className="lg:col-span-8 p-5 sm:p-6">
        {!selectedFn ? (
          <div className="py-12 text-center text-sm text-[#4B555B]">
            Este módulo aún no tiene capacidades detalladas registradas.
          </div>
        ) : (
          <>
            <div className="pb-5 mb-6 border-b border-[#13191B]/12">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                <span className="text-xs font-medium text-[#788288]">
                  {selectedFn.family}
                </span>
                <span
                  className={`text-xs font-semibold ${getTierColorClass(
                    selectedFn.tier
                  )}`}
                >
                  Incluido desde nivel {selectedFn.tier}
                </span>
              </div>

              <h2 className="text-2xl font-semibold text-[#13191B]">
                {selectedFn.humanTitle}
              </h2>
              <p className="text-sm text-[#4B555B] mt-1">
                {selectedFn.summary}
              </p>

              <div className="mt-4 p-4 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3 text-xs">
                <div>
                  <span className="block text-[11px] text-[#788288] mb-0.5">
                    Función interna
                  </span>
                  <span className="font-mono-tech font-medium text-[#13191B] break-words">
                    {selectedFn.codeName}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-[#788288] mb-0.5">
                    Naturaleza de la acción
                  </span>
                  <span className="font-semibold text-[#166088]">
                    {selectedFn.nature === "Criptografía"
                      ? "Criptografía y 2FA"
                      : selectedFn.nature}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-[#788288] mb-0.5">
                    Tablas que utiliza
                  </span>
                  <span className="font-medium text-[#13191B] break-words">
                    {selectedFn.tables}
                  </span>
                </div>
                <div>
                  <span className="block text-[11px] text-[#788288] mb-0.5">
                    Permiso requerido
                  </span>
                  <span className="font-medium text-[#13191B]">
                    {selectedFn.permission}
                  </span>
                </div>
              </div>
            </div>

            {/* PASO 1 */}
            <div className="mb-6">
              <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                <div className="flex items-center gap-2">
                  <span className="w-5 h-5 rounded-full bg-[#13191B] text-white text-[11px] font-semibold flex items-center justify-center">
                    1
                  </span>
                  <h3 className="text-sm font-semibold text-[#13191B]">
                    Edita los datos que vas a enviar en la prueba
                  </h3>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleLoadExample("valid")}
                    className="px-3 py-1 text-xs font-medium bg-[#F8F9FA] text-[#0D5C54] border border-[#0D5C54]/25 rounded-lg hover:bg-[#0D5C54] hover:text-white transition-colors"
                  >
                    Cargar caso válido
                  </button>
                  <button
                    type="button"
                    onClick={() => handleLoadExample("error")}
                    className="px-3 py-1 text-xs font-medium bg-[#F8F9FA] text-[#832158] border border-[#832158]/25 rounded-lg hover:bg-[#832158] hover:text-white transition-colors"
                  >
                    Simular error
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-[#E6E8E9]/45 p-4 rounded-xl border border-[#13191B]/10">
                {selectedFn.fields.map((field) => (
                  <div key={field.key}>
                    <label
                      className="block text-xs font-medium text-[#4B555B] mb-1"
                      htmlFor={`param_${selectedFn.id}_${field.key}`}
                    >
                      {field.label}
                    </label>
                    <input
                      id={`param_${selectedFn.id}_${field.key}`}
                      type="text"
                      placeholder={field.placeholder}
                      value={paramValues[field.key] ?? ""}
                      onChange={(e) =>
                        setParamValues((prev) => ({
                          ...prev,
                          [field.key]: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg text-[#13191B] focus:outline-none focus:border-[#832158]"
                    />
                  </div>
                ))}
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-[#788288]">
                  Prueba 100% simulada en el laboratorio: no altera datos reales
                  de clientes.
                </span>
                <button
                  type="button"
                  onClick={handleExecuteTest}
                  className="w-full sm:w-auto px-6 py-2.5 bg-[#832158] text-white text-sm font-medium btn-asymmetric hover:opacity-95 shadow-sm flex items-center justify-center gap-2"
                >
                  <span>Probar respuesta</span>
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <polygon points="5 3 19 12 5 21 5 3" />
                  </svg>
                </button>
              </div>
            </div>

            {/* PASO 2 */}
            <div>
              <div className="flex items-center gap-2 mb-2.5">
                <span className="w-5 h-5 rounded-full bg-[#13191B] text-white text-[11px] font-semibold flex items-center justify-center">
                  2
                </span>
                <h3 className="text-sm font-semibold text-[#13191B]">
                  Resultado y respuesta editable
                </h3>
              </div>

              <div className="p-4 rounded-xl border border-[#13191B]/14 bg-[#F8F9FA]">
                <div className="flex flex-wrap items-center justify-between gap-2 mb-1.5">
                  <span
                    className={`text-sm font-semibold ${responseState.statusClass}`}
                  >
                    {responseState.status}
                  </span>
                  <span className="text-xs text-[#788288]">
                    Tiempo simulado:{" "}
                    <strong className="tabular-nums text-[#13191B]">
                      {responseState.latency}
                    </strong>
                  </span>
                </div>
                <p className="text-xs sm:text-sm text-[#4B555B] mb-3">
                  {responseState.humanText}
                </p>

                <div className="pt-3 border-t border-[#13191B]/10">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                    <span className="text-xs font-medium text-[#166088]">
                      Respuesta técnica JSON (editable)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        onCopy(
                          responseState.jsonText,
                          "JSON copiado al portapapeles"
                        )
                      }
                      className="px-2.5 py-1 text-xs font-medium text-[#13191B] bg-white border border-[#13191B]/15 rounded-md hover:border-[#13191B]/40 transition-colors"
                    >
                      Copiar JSON
                    </button>
                  </div>
                  <textarea
                    rows={5}
                    value={responseState.jsonText}
                    onChange={(e) =>
                      setResponseState((prev) => ({
                        ...prev,
                        jsonText: e.target.value,
                      }))
                    }
                    className="w-full font-mono-tech text-xs leading-relaxed p-3 rounded-lg bg-[#E6E8E9]/75 text-[#13191B] border border-[#13191B]/12 focus:outline-none focus:border-[#832158] custom-scroll"
                  />
                </div>
              </div>
            </div>
          </>
        )}
      </ArchitectPanel>
    </section>
  );
}
