"use client";

import { useCallback, useState } from "react";
import { useRouter } from "next/navigation";
import { ToastBanner } from "@/core/ui/molecules/ToastBanner";
import { createModuleDraftAction } from "@/app/(admin)/lab/actions";
import type { LabModuleData, LabPlannedModule } from "@/core/registry/lab-types";
import {
  TrxLabView,
  type TrxLabTabId,
  type TrxSqlBundle,
} from "@/modules/trx-core/ui";
import { ExplorerTab } from "./ExplorerTab";
import { CommercialTab } from "./CommercialTab";
import { SchemaTab } from "./SchemaTab";

interface LabWorkspaceProps {
  initialModules: LabModuleData[];
  initialPlannedModules: LabPlannedModule[];
  initialActiveSlug?: string;
  trxSqlFiles?: TrxSqlBundle;
}

type LabTabId = "explorer" | "commercial" | "schema";

const NEW_MODULE_CATEGORIES = [
  "Seguridad y Base",
  "Operaciones",
  "Finanzas y Cobros",
  "Documentos y Analítica",
] as const;

export function LabWorkspace({
  initialModules,
  initialPlannedModules,
  initialActiveSlug,
  trxSqlFiles,
}: LabWorkspaceProps) {
  const router = useRouter();

  const [activeModuleId, setActiveModuleId] = useState<string>(
    () =>
      (initialActiveSlug
        ? initialModules.find((m) => m.slug === initialActiveSlug)?.id
        : undefined) ??
      initialModules.find((m) => m.slug === "auth-rbac")?.id ??
      initialModules[0]?.id ??
      "auth-rbac"
  );
  const [activeTab, setActiveTab] = useState<LabTabId>("explorer");

  // Modales
  const [catalogModalOpen, setCatalogModalOpen] = useState(false);
  const [catalogSearch, setCatalogSearch] = useState("");
  const [newModModalOpen, setNewModModalOpen] = useState(false);
  const [newModName, setNewModName] = useState("");
  const [newModCat, setNewModCat] = useState<string>(NEW_MODULE_CATEGORIES[0]);
  const [newModDesc, setNewModDesc] = useState("");
  const [isCreatingModule, setIsCreatingModule] = useState(false);

  // ToastBanner
  const [toastMessage, setToastMessage] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
  }, []);

  const copyToClipboard = useCallback(
    (text: string, successMsg: string) => {
      const fallbackCopy = () => {
        const temp = document.createElement("textarea");
        temp.value = text;
        temp.setAttribute("readonly", "true");
        temp.style.position = "fixed";
        temp.style.opacity = "0";
        document.body.appendChild(temp);
        temp.select();
        try {
          document.execCommand("copy");
          showToast(successMsg);
        } catch {
          showToast("No se pudo copiar");
        }
        document.body.removeChild(temp);
      };

      if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
        navigator.clipboard
          .writeText(text)
          .then(() => showToast(successMsg))
          .catch(fallbackCopy);
        return;
      }

      fallbackCopy();
    },
    [showToast]
  );

  const activeModule =
    initialModules.find((m) => m.id === activeModuleId) ?? initialModules[0];

  const handleSwitchModule = (modId: string) => {
    const nextMod = initialModules.find((m) => m.id === modId);
    if (!nextMod) return;
    setActiveModuleId(nextMod.id);
    setCatalogModalOpen(false);
    showToast(`Módulo cambiado a ${nextMod.title}`);
  };

  const handleConfirmNewModule = async () => {
    const trimmedName = newModName.trim();
    if (!trimmedName) {
      showToast("Escribe el nombre visible del módulo");
      return;
    }

    setIsCreatingModule(true);
    try {
      const result = await createModuleDraftAction({
        name: trimmedName,
        category: newModCat,
        commercialDescription: newModDesc.trim() || undefined,
      });

      if (!result.success) {
        showToast(result.error);
        return;
      }

      setNewModName("");
      setNewModDesc("");
      setNewModModalOpen(false);
      setActiveModuleId(result.slug);
      showToast(`Módulo "${result.name}" registrado en el catálogo`);
      router.refresh();
    } finally {
      setIsCreatingModule(false);
    }
  };

  const catalogQuery = catalogSearch.trim().toLowerCase();
  const filteredReadyModules = initialModules.filter(
    (item) =>
      catalogQuery.length === 0 ||
      item.title.toLowerCase().includes(catalogQuery) ||
      item.category.toLowerCase().includes(catalogQuery) ||
      item.synergySubtitle.toLowerCase().includes(catalogQuery)
  );
  const filteredPlannedModules = initialPlannedModules.filter(
    (item) =>
      catalogQuery.length === 0 ||
      item.title.toLowerCase().includes(catalogQuery) ||
      item.category.toLowerCase().includes(catalogQuery)
  );

  const realModulesCount = initialModules.filter(
    (m) => m.status !== "Vista previa"
  ).length;

  const isTrxCore = activeModule?.slug === "trx-core";
  const trxControlledTab: TrxLabTabId =
    activeTab === "explorer"
      ? "sandbox"
      : activeTab === "commercial"
        ? "commercial"
        : "sql";

  const handleTrxTabChange = (tab: TrxLabTabId) => {
    setActiveTab(
      tab === "sandbox" ? "explorer" : tab === "commercial" ? "commercial" : "schema"
    );
  };

  return (
    <div className="w-full max-w-[1600px] mx-auto px-5 sm:px-8 md:pl-28 md:pr-8 py-6 sm:py-8">
      <ToastBanner
        message={toastMessage ?? ""}
        visible={toastMessage !== null}
        onClose={() => setToastMessage(null)}
      />

      {/* 1. CABECERA EDITORIAL */}
      <header className="flex flex-col xl:flex-row xl:items-end justify-between gap-5 pb-5 border-b border-[#13191B]/15">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5 text-xs font-medium text-[#4B555B] mb-2">
            <span>MoopCode Control Plane</span>
            <span className="text-[#13191B]/30">⟠</span>
            <span>Catálogo reutilizable</span>
            <span className="text-[#13191B]/30">⟠</span>
            <span>Base de conocimiento para cotizaciones</span>
          </div>
          <h1 className="text-3xl sm:text-4xl font-semibold text-[#13191B]">
            Laboratorio Modular y Explorador Técnico
          </h1>
          <p className="text-sm sm:text-base text-[#4B555B] mt-1.5 max-w-2xl">
            Prueba cada capacidad de tus módulos en lenguaje claro, consulta el
            alcance listo para el Agente Cotizador y mantén tus tablas SQL
            actualizadas con seguridad.
          </p>
        </div>

        <div className="flex flex-wrap sm:flex-nowrap items-center gap-5 shrink-0">
          <div className="flex items-center gap-4 shrink-0">
            <div className="shrink-0">
              <span className="block text-xs text-[#788288] whitespace-nowrap">
                Módulos listos
              </span>
              <span className="text-2xl font-display font-semibold tabular-nums text-[#13191B]">
                {realModulesCount}
              </span>
            </div>
            <div className="h-8 w-px bg-[#13191B]/15 shrink-0" />
            <div className="shrink-0">
              <span className="block text-xs text-[#788288] whitespace-nowrap">
                Capacidades
              </span>
              <span className="text-2xl font-display font-semibold tabular-nums text-[#13191B]">
                {activeModule?.functions.length ?? 0}
              </span>
            </div>
            <div className="h-8 w-px bg-[#13191B]/15 shrink-0" />
            <div className="shrink-0">
              <span className="block text-xs text-[#788288] whitespace-nowrap">
                Motor de datos
              </span>
              <span className="text-lg font-display font-semibold text-[#13191B] whitespace-nowrap">
                Agnóstico SQL
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setNewModModalOpen(true)}
            className="px-5 py-2.5 bg-[#832158] text-white text-sm font-medium btn-asymmetric hover:opacity-95 shadow-sm whitespace-nowrap shrink-0"
          >
            Registrar nuevo módulo
          </button>
        </div>
      </header>

      {/* 2. BARRA UNIFICADA: MÓDULO PROTAGONISTA + 3 PESTAÑAS */}
      {activeModule && (
        <>
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-[#13191B]/15 mt-5 mb-6 pb-3 lg:pb-0">
            <div className="pb-1 lg:pb-3 flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setCatalogSearch("");
                  setCatalogModalOpen(true);
                }}
                className="group flex items-center gap-3.5 px-4 py-2.5 bg-white/95 border border-[#13191B]/22 hover:border-[#832158] btn-asymmetric text-left transition-all shadow-sm min-w-[260px] max-w-[380px] w-full lg:w-auto"
              >
                <span className="w-10 h-10 rounded-lg bg-[#E6E8E9] border border-[#13191B]/15 flex items-center justify-center font-display font-semibold text-xs text-[#13191B] tracking-wide shrink-0">
                  {activeModule.shortCode}
                </span>
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] font-medium text-[#788288]">
                      Módulo activo
                    </span>
                    <span className="text-[#13191B]/25 text-[10px]">—</span>
                    <span className="text-[11px] font-semibold text-[#4B555B] tabular-nums">
                      Versión {activeModule.version}
                    </span>
                    {!activeModule.isPersistedInDb && (
                      <span className="text-[11px] font-medium text-[#166088] bg-[#166088]/10 px-2 py-0.5 rounded-md">
                        Local
                      </span>
                    )}
                  </div>
                  <div className="text-sm sm:text-base font-display font-semibold text-[#13191B] truncate">
                    {activeModule.title}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 text-xs font-semibold text-[#832158] pl-3 border-l border-[#13191B]/12 shrink-0">
                  <span>Cambiar</span>
                  <svg
                    width="15"
                    height="15"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2.2"
                    aria-hidden="true"
                  >
                    <rect x="3" y="3" width="7" height="7" rx="1" />
                    <rect x="14" y="3" width="7" height="7" rx="1" />
                    <rect x="14" y="14" width="7" height="7" rx="1" />
                    <rect x="3" y="14" width="7" height="7" rx="1" />
                  </svg>
                </div>
              </button>

              {initialModules.length > 1 && initialModules.length <= 4 && (
                <div className="inline-flex items-center gap-1.5 p-1 rounded-xl bg-[#F2F4F5] border border-[#13191B]/12">
                  {initialModules.map((mod) => {
                    const selected = mod.id === activeModule.id;
                    return (
                      <button
                        key={mod.id}
                        type="button"
                        onClick={() => handleSwitchModule(mod.id)}
                        className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                          selected
                            ? "bg-white text-[#832158] shadow-sm border border-[#832158]/25"
                            : "text-[#4B555B] hover:text-[#13191B]"
                        }`}
                      >
                        {mod.slug}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div
              className="flex flex-nowrap overflow-x-auto items-center gap-x-6 xl:gap-x-7 shrink-0 custom-scroll"
              role="tablist"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "explorer"}
                className={`lab-tab-btn whitespace-nowrap shrink-0 ${
                  activeTab === "explorer" ? "is-active" : ""
                }`}
                onClick={() => setActiveTab("explorer")}
              >
                {isTrxCore ? "Explorador y Demo en Vivo" : "Explorador y Pruebas"}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "commercial"}
                className={`lab-tab-btn whitespace-nowrap shrink-0 ${
                  activeTab === "commercial" ? "is-active" : ""
                }`}
                onClick={() => setActiveTab("commercial")}
              >
                {isTrxCore
                  ? "Matriz Comercial y Switches"
                  : "Registro para Cotizador IA"}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === "schema"}
                className={`lab-tab-btn whitespace-nowrap shrink-0 ${
                  activeTab === "schema" ? "is-active" : ""
                }`}
                onClick={() => setActiveTab("schema")}
              >
                {isTrxCore ? "SQL y Políticas RLS" : "Base de Datos y Parches"}
              </button>
            </div>
          </div>

          {/* CONTENIDO DE PESTAÑA ACTIVA */}
          {isTrxCore ? (
            <TrxLabView
              sqlFiles={trxSqlFiles}
              controlledTab={trxControlledTab}
              onTabChange={handleTrxTabChange}
              onNotify={showToast}
              onCopy={copyToClipboard}
            />
          ) : (
            <>
              {activeTab === "explorer" && (
                <ExplorerTab
                  key={activeModule.id}
                  activeModule={activeModule}
                  onNotify={showToast}
                  onCopy={copyToClipboard}
                />
              )}

              {activeTab === "commercial" && (
                <CommercialTab
                  key={activeModule.id}
                  activeModule={activeModule}
                  onNotify={showToast}
                  onCopy={copyToClipboard}
                />
              )}

              {activeTab === "schema" && (
                <SchemaTab
                  key={activeModule.id}
                  activeModule={activeModule}
                  onNotify={showToast}
                  onCopy={copyToClipboard}
                  onModulePatched={() => router.refresh()}
                />
              )}
            </>
          )}
        </>
      )}

      {/* MODAL: REGISTRAR NUEVO MÓDULO */}
      {newModModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#13191B]/35 backdrop-blur-sm">
          <div className="bg-[#F2F4F5] border border-[#13191B]/20 btn-asymmetric max-w-md w-full p-6 shadow-2xl">
            <h3 className="text-xl font-semibold text-[#13191B] mb-1">
              Registrar nuevo módulo
            </h3>
            <p className="text-xs text-[#4B555B] mb-4">
              Crea la ficha inicial en Supabase para incorporarlo al laboratorio
              y al catálogo del cotizador.
            </p>
            <div className="space-y-3 mb-5">
              <div>
                <label
                  htmlFor="newModNameInput"
                  className="block text-xs font-medium text-[#4B555B] mb-1"
                >
                  Nombre visible
                </label>
                <input
                  id="newModNameInput"
                  type="text"
                  value={newModName}
                  onChange={(e) => setNewModName(e.target.value)}
                  placeholder="Ej. Gestión de Cobranzas QR"
                  className="w-full px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg focus:outline-none focus:border-[#832158]"
                />
              </div>
              <div>
                <label
                  htmlFor="newModCatSelect"
                  className="block text-xs font-medium text-[#4B555B] mb-1"
                >
                  Categoría
                </label>
                <select
                  id="newModCatSelect"
                  value={newModCat}
                  onChange={(e) => setNewModCat(e.target.value)}
                  className="w-full px-3 py-2 text-sm bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg focus:outline-none focus:border-[#832158]"
                >
                  {NEW_MODULE_CATEGORIES.map((category) => (
                    <option key={category} value={category}>
                      {category}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="newModDescInput"
                  className="block text-xs font-medium text-[#4B555B] mb-1"
                >
                  Resumen comercial (opcional)
                </label>
                <textarea
                  id="newModDescInput"
                  rows={2}
                  value={newModDesc}
                  onChange={(e) => setNewModDesc(e.target.value)}
                  placeholder="Ej. Conciliación automática de cobros QR con comprobantes."
                  className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/18 rounded-lg focus:outline-none focus:border-[#832158]"
                />
              </div>
            </div>
            <div className="flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={isCreatingModule}
                onClick={() => setNewModModalOpen(false)}
                className="px-4 py-2 text-xs font-medium text-[#4B555B] hover:text-[#13191B]"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={isCreatingModule}
                onClick={handleConfirmNewModule}
                className="px-4 py-2 bg-[#832158] text-white text-xs font-medium btn-asymmetric hover:opacity-95 disabled:opacity-50"
              >
                {isCreatingModule ? "Guardando..." : "Crear módulo"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CATÁLOGO DE MÓDULOS */}
      {catalogModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-8 bg-[#13191B]/45 backdrop-blur-sm">
          <div className="bg-[#E6E8E9] border border-[#13191B]/20 btn-asymmetric max-w-5xl w-full max-h-[88vh] flex flex-col shadow-2xl overflow-hidden">
            <div className="p-6 bg-[#F2F4F5] border-b border-[#13191B]/14 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-2xl font-display font-semibold text-[#13191B]">
                  Catálogo de Módulos
                </h2>
                <p className="text-xs sm:text-sm text-[#4B555B] mt-0.5">
                  Selecciona un módulo para abrirlo en el laboratorio o revisa
                  su resumen.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCatalogModalOpen(false)}
                className="self-start sm:self-auto px-4 py-2 text-xs font-semibold bg-[#13191B] text-white btn-asymmetric hover:bg-[#832158] transition-colors"
              >
                Cerrar
              </button>
            </div>

            <div className="px-6 py-4 bg-[#F8F9FA] border-b border-[#13191B]/10">
              <input
                type="text"
                autoFocus
                value={catalogSearch}
                onChange={(e) => setCatalogSearch(e.target.value)}
                placeholder="Buscar módulo por nombre, categoría o lo que hace..."
                className="w-full px-4 py-2.5 text-sm bg-white border border-[#13191B]/18 rounded-xl text-[#13191B] focus:outline-none focus:border-[#832158]"
              />
            </div>

            <div className="p-6 overflow-y-auto grid grid-cols-1 md:grid-cols-2 gap-4 custom-scroll">
              {filteredReadyModules.map((item) => {
                const isOpen = item.id === activeModule?.id;
                const statusText = isOpen
                  ? "Abierto ahora"
                  : item.isPersistedInDb
                  ? item.status
                  : "Vista previa";
                const statusClass = isOpen
                  ? "text-[#832158]"
                  : item.isPersistedInDb
                  ? "text-[#0D5C54]"
                  : "text-[#166088]";

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSwitchModule(item.id)}
                    className={`text-left p-5 btn-asymmetric border transition-all flex flex-col justify-between gap-4 ${
                      isOpen
                        ? "bg-white border-2 border-[#832158] shadow-md"
                        : "bg-[#F2F4F5] border-[#13191B]/16 hover:border-[#13191B]/45 hover:bg-white"
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2 mb-2">
                        <span className="text-xs font-semibold px-2.5 py-0.5 rounded-md bg-[#E6E8E9] text-[#4B555B]">
                          {item.category}
                        </span>
                        <div className="flex items-center gap-2">
                          {!item.isPersistedInDb && isOpen && (
                            <span className="text-[11px] font-medium text-[#166088]">
                              Vista previa
                            </span>
                          )}
                          <span className={`text-xs font-semibold ${statusClass}`}>
                            {statusText}
                          </span>
                        </div>
                      </div>
                      <h3 className="text-lg font-display font-semibold text-[#13191B]">
                        {item.title}
                      </h3>
                      <p className="text-xs text-[#4B555B] mt-1">
                        {item.synergySubtitle}
                      </p>
                    </div>
                    <div className="pt-3 border-t border-[#13191B]/10 flex items-center justify-between text-xs text-[#4B555B]">
                      <span className="tabular-nums">
                        <strong>{item.functions.length}</strong> capacidades ·{" "}
                        <strong>{item.tables.length}</strong> tablas
                      </span>
                      <span className="font-semibold text-[#13191B] tabular-nums">
                        Desde Bs. {item.tiers.esencial.price}
                      </span>
                    </div>
                  </button>
                );
              })}

              {filteredPlannedModules.map((item) => (
                <div
                  key={`planned-${item.title}`}
                  className="p-5 btn-asymmetric border border-dashed border-[#13191B]/20 bg-[#F2F4F5]/60 flex flex-col justify-between gap-3 opacity-80"
                >
                  <div>
                    <span className="text-xs font-medium text-[#788288]">
                      {item.category} · {item.status}
                    </span>
                    <h3 className="text-base font-display font-semibold text-[#4B555B] mt-1">
                      {item.title}
                    </h3>
                  </div>
                  <span className="text-xs text-[#788288]">
                    Próximamente disponible
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
