"use client";

import {
  useRef,
  useState,
  type ChangeEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import { ArchitectPanel } from "@/core/ui/atoms/ArchitectPanel";
import { applyModulePatchAction } from "@/app/(admin)/lab/actions";
import type { LabModuleData, ModuleChangeType } from "@/core/registry/lab-types";

interface SchemaTabProps {
  activeModule: LabModuleData;
  onNotify: (message: string) => void;
  onCopy: (text: string, successMsg: string) => void;
  onModulePatched: () => void;
}

interface TableCoord {
  x: number;
  y: number;
}

interface DragState {
  tableName: string;
  offsetX: number;
  offsetY: number;
}

interface PatchAnalysisState {
  hasDestructive: boolean;
  message: string;
}

const CHANGE_TYPE_LABELS: Record<ModuleChangeType, string> = {
  CREATED: "Creación inicial",
  FEATURE_ADDED: "Nueva capacidad",
  SQL_MIGRATION: "Migración SQL",
  BUGFIX: "Corrección",
  PRICE_UPDATE: "Ajuste comercial",
};

function buildInitialCoords(
  module: LabModuleData
): Record<string, TableCoord> {
  const coords: Record<string, TableCoord> = {};
  for (const table of module.tables) {
    coords[table.name] = { x: table.x, y: table.y };
  }
  return coords;
}

export function SchemaTab({
  activeModule,
  onNotify,
  onCopy,
  onModulePatched,
}: SchemaTabProps) {
  const [tablePositions, setTablePositions] = useState<
    Record<string, TableCoord>
  >(() => buildInitialCoords(activeModule));
  const [selectedTableName, setSelectedTableName] = useState<string>(
    () => activeModule.tables[0]?.name ?? ""
  );

  // Estado del formulario de parches SQL
  const [patchInputMode, setPatchInputMode] = useState<"file" | "text">("file");
  const [patchSqlContent, setPatchSqlContent] = useState("");
  const [patchTextArea, setPatchTextArea] = useState("");
  const [sqlFileLabel, setSqlFileLabel] = useState(
    "Haz clic para elegir un archivo .sql"
  );
  const [newVersionTag, setNewVersionTag] = useState("");
  const [newVersionNote, setNewVersionNote] = useState("");
  const [changeType, setChangeType] =
    useState<ModuleChangeType>("SQL_MIGRATION");
  const [requiresMigration, setRequiresMigration] = useState(true);
  const [patchAnalysis, setPatchAnalysis] = useState<PatchAnalysisState | null>(
    null
  );
  const [patchConfirmed, setPatchConfirmed] = useState(false);
  const [isApplyingPatch, setIsApplyingPatch] = useState(false);

  // Arrastre de tarjetas ERD en SVG
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [dragInfo, setDragInfo] = useState<DragState | null>(null);
  const hasDraggedRef = useRef(false);

  const tablesWithCoords = activeModule.tables.map((table) => {
    const pos = tablePositions[table.name];
    return pos ? { ...table, x: pos.x, y: pos.y } : table;
  });

  const selectedTable =
    tablesWithCoords.find((t) => t.name === selectedTableName) ??
    tablesWithCoords[0];

  const startTableDrag = (
    e: ReactMouseEvent<SVGGElement>,
    tableName: string
  ) => {
    const svg = svgRef.current;
    const table = tablesWithCoords.find((t) => t.name === tableName);
    if (!svg || !table) return;

    const ctm = svg.getScreenCTM();
    if (!ctm) return;

    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const svgP = pt.matrixTransform(ctm.inverse());

    hasDraggedRef.current = false;
    setDragInfo({
      tableName,
      offsetX: svgP.x - table.x,
      offsetY: svgP.y - table.y,
    });
  };

  const maxCardBottom = tablesWithCoords.reduce(
    (max, table) => Math.max(max, table.y + 42 + table.columns.length * 24 + 28),
    260
  );

  const onTableDrag = (e: ReactMouseEvent<SVGSVGElement>) => {
    if (!dragInfo || !svgRef.current) return;
    const svg = svgRef.current;
    const ctm = svg.getScreenCTM();
    if (!ctm) return;

    const targetTable = tablesWithCoords.find(
      (t) => t.name === dragInfo.tableName
    );
    if (!targetTable) return;

    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const svgP = pt.matrixTransform(ctm.inverse());

    const cardHeight = 42 + targetTable.columns.length * 24 + 10;
    const maxAllowedY = Math.max(460, maxCardBottom - cardHeight);

    const newX = Math.max(
      8,
      Math.min(900 - targetTable.w - 8, svgP.x - dragInfo.offsetX)
    );
    const newY = Math.max(8, Math.min(maxAllowedY, svgP.y - dragInfo.offsetY));

    if (
      Math.abs(newX - targetTable.x) > 2 ||
      Math.abs(newY - targetTable.y) > 2
    ) {
      hasDraggedRef.current = true;
    }

    setTablePositions((prev) => ({
      ...prev,
      [dragInfo.tableName]: { x: newX, y: newY },
    }));
  };

  const endTableDrag = () => {
    setDragInfo(null);
  };

  const handleResetDiagram = () => {
    const resetCoords: Record<string, TableCoord> = {};
    activeModule.tables.forEach((table, idx) => {
      const col = idx % 3;
      const row = Math.floor(idx / 3);
      resetCoords[table.name] = {
        x: 24 + col * 294,
        y: 24 + row * 220,
      };
    });
    setTablePositions(resetCoords);
    onNotify("Tablas acomodadas automáticamente");
  };

  const handleSqlFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (ev) => {
      const content =
        typeof ev.target?.result === "string" ? ev.target.result : "";
      setPatchSqlContent(content);
      setSqlFileLabel(`Archivo cargado: ${file.name}`);
    };
    reader.readAsText(file);
  };

  const handleAnalyzePatch = () => {
    const sql =
      patchInputMode === "file"
        ? patchSqlContent.trim()
        : patchTextArea.trim();

    if (!sql) {
      onNotify("Sube un archivo .sql o pega el código SQL");
      return;
    }

    const hasDestructive =
      /\b(DROP\s+TABLE|TRUNCATE|DELETE\s+FROM)\b/i.test(sql);

    setPatchAnalysis({
      hasDestructive,
      message: hasDestructive
        ? "Advertencia: contiene instrucciones destructivas (DROP TABLE, TRUNCATE o DELETE FROM)."
        : "Revisión segura: sin borrados destructivos detectados.",
    });
    setPatchConfirmed(false);
  };

  const handleApplyPatch = async () => {
    if (!patchConfirmed) {
      onNotify("Confirma la casilla antes de aplicar");
      return;
    }

    if (!activeModule.isPersistedInDb) {
      onNotify(
        "Este módulo está en vista previa; regístralo primero para guardar parches reales."
      );
      return;
    }

    const version =
      newVersionTag.trim() || `${activeModule.version}-parche`;
    const note =
      newVersionNote.trim() || "Actualización SQL aplicada desde Laboratorio.";

    setIsApplyingPatch(true);
    try {
      const result = await applyModulePatchAction({
        slug: activeModule.slug,
        newVersion: version,
        note,
        changeType,
        requiresMigration,
      });

      if (!result.success) {
        onNotify(result.error);
        return;
      }

      setNewVersionTag("");
      setNewVersionNote("");
      setPatchSqlContent("");
      setPatchTextArea("");
      setSqlFileLabel("Haz clic para elegir un archivo .sql");
      setPatchAnalysis(null);
      setPatchConfirmed(false);
      onNotify(`Módulo actualizado a v${result.version}`);
      onModulePatched();
    } finally {
      setIsApplyingPatch(false);
    }
  };

  return (
    <section className="space-y-7">
      <ArchitectPanel rail="top" className="p-5 sm:p-7">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 mb-5">
          <div>
            <h2 className="text-xl font-semibold text-[#13191B]">
              Diagrama Visual de Base de Datos
            </h2>
            <p className="text-xs sm:text-sm text-[#4B555B] mt-0.5">
              Arrastra cualquier tabla para acomodarla a tu gusto. Haz clic en
              ella para inspeccionar sus columnas y copiar su SQL.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleResetDiagram}
              className="px-3.5 py-2 bg-[#F8F9FA] text-[#4B555B] border border-[#13191B]/18 text-xs font-medium btn-asymmetric hover:text-[#13191B]"
            >
              Ordenar diagrama
            </button>
            <button
              type="button"
              onClick={() =>
                onCopy(
                  `-- ${activeModule.title} (v${activeModule.version})\n\n` +
                    activeModule.tables.map((t) => t.sql).join("\n\n"),
                  "Base de datos completa copiada en SQL"
                )
              }
              className="px-4 py-2 bg-[#13191B] text-white text-xs font-medium btn-asymmetric hover:bg-[#0D5C54] transition-colors flex items-center gap-2"
            >
              <span>Copiar toda la base de datos (SQL)</span>
            </button>
          </div>
        </div>

        <div className="w-full overflow-x-auto bg-[#E6E8E9]/65 border border-[#13191B]/12 rounded-2xl p-3 custom-scroll">
          <div className="min-w-[860px]">
            <svg
              ref={svgRef}
              className="w-full"
              viewBox={`0 0 900 ${maxCardBottom}`}
              onMouseMove={onTableDrag}
              onMouseUp={endTableDrag}
              onMouseLeave={endTableDrag}
            >
              {activeModule.relations.map((rel, index) => {
                const t1 = tablesWithCoords.find((t) => t.name === rel.from);
                const t2 = tablesWithCoords.find((t) => t.name === rel.to);
                if (!t1 || !t2) return null;

                const x1 = t1.x + t1.w / 2;
                const y1 = t1.y + 72;
                const x2 = t2.x + t2.w / 2;
                const y2 = t2.y + 72;

                return (
                  <path
                    key={`${rel.from}-${rel.to}-${index}`}
                    d={`M ${x1} ${y1} C ${(x1 + x2) / 2} ${y1}, ${
                      (x1 + x2) / 2
                    } ${y2}, ${x2} ${y2}`}
                    fill="none"
                    stroke="#166088"
                    strokeOpacity="0.45"
                    strokeWidth="1.8"
                    strokeDasharray="5 4"
                  />
                );
              })}

              {tablesWithCoords.map((table) => {
                const isSelected = table.name === selectedTable?.name;
                const cardHeight = 42 + table.columns.length * 24 + 10;

                return (
                  <g
                    key={table.name}
                    className="erd-table-card"
                    onMouseDown={(e) => startTableDrag(e, table.name)}
                    onClick={() => {
                      if (!hasDraggedRef.current) {
                        setSelectedTableName(table.name);
                      }
                    }}
                  >
                    <rect
                      x={table.x}
                      y={table.y}
                      width={table.w}
                      height={cardHeight}
                      rx="12"
                      fill="#F8F9FA"
                      stroke={isSelected ? "#832158" : "rgba(19,25,27,0.22)"}
                      strokeWidth={isSelected ? 2.2 : 1.2}
                    />
                    <path
                      d={`M ${table.x} ${table.y + 12} Q ${table.x} ${
                        table.y
                      } ${table.x + 12} ${table.y} L ${
                        table.x + table.w - 12
                      } ${table.y} Q ${table.x + table.w} ${table.y} ${
                        table.x + table.w
                      } ${table.y + 12} L ${table.x + table.w} ${
                        table.y + 34
                      } L ${table.x} ${table.y + 34} Z`}
                      fill={table.accent}
                      fillOpacity="0.12"
                    />
                    <text
                      x={table.x + 14}
                      y={table.y + 21}
                      fill="#13191B"
                      fontSize="11.5"
                      fontWeight="600"
                      className="font-display"
                    >
                      {table.name}
                    </text>
                    <line
                      x1={table.x}
                      y1={table.y + 34}
                      x2={table.x + table.w}
                      y2={table.y + 34}
                      stroke="rgba(19,25,27,0.12)"
                    />
                    {table.columns.map((col, idx) => {
                      const cy = table.y + 56 + idx * 24;
                      const badgeFill =
                        col.badge === "PK"
                          ? "#0D5C54"
                          : col.badge === "FK"
                          ? "#832158"
                          : "transparent";

                      return (
                        <g key={col.name}>
                          {col.badge && (
                            <>
                              <rect
                                x={table.x + 10}
                                y={cy - 11}
                                width="22"
                                height="14"
                                rx="3"
                                fill={badgeFill}
                                fillOpacity="0.14"
                              />
                              <text
                                x={table.x + 21}
                                y={cy - 1}
                                textAnchor="middle"
                                fill={badgeFill}
                                fontSize="8.5"
                                fontWeight="600"
                                className="font-mono-tech"
                              >
                                {col.badge}
                              </text>
                            </>
                          )}
                          <text
                            x={table.x + (col.badge ? 38 : 12)}
                            y={cy - 1}
                            fill="#13191B"
                            fontSize="11"
                          >
                            {col.name}
                          </text>
                          <text
                            x={table.x + table.w - 12}
                            y={cy - 1}
                            textAnchor="end"
                            fill="#788288"
                            fontSize="10"
                            className="font-mono-tech"
                          >
                            {col.type}
                          </text>
                        </g>
                      );
                    })}
                  </g>
                );
              })}
            </svg>
          </div>
        </div>
      </ArchitectPanel>

      <ArchitectPanel rail="left" className="p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-base font-semibold text-[#13191B]">
              ¿Qué información soporta esta base de datos? (Resumen para cotizar)
            </h3>
            <p className="text-xs text-[#4B555B]">
              Traducción directa para responder dudas del cliente sin leer
              código SQL.
            </p>
          </div>
          <span className="text-xs font-semibold text-[#166088] bg-[#166088]/10 px-3 py-1 rounded-lg tabular-nums">
            {tablesWithCoords.length} tablas activas
          </span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
          {tablesWithCoords.map((table) => (
            <div
              key={table.name}
              className="p-3 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12"
            >
              <div className="font-semibold text-[#13191B] mb-1 truncate">
                {table.name}
              </div>
              <p className="text-[#4B555B] leading-relaxed">{table.desc}</p>
            </div>
          ))}
        </div>
      </ArchitectPanel>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        <ArchitectPanel rail="left" className="lg:col-span-6 p-6">
          {!selectedTable ? (
            <div className="py-10 text-center text-sm text-[#4B555B]">
              Este módulo no tiene tablas SQL definidas todavía.
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 pb-4 mb-4 border-b border-[#13191B]/12">
                <div>
                  <span className="text-xs text-[#788288]">
                    Tabla seleccionada
                  </span>
                  <h3 className="text-lg font-semibold text-[#13191B]">
                    {selectedTable.name}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    onCopy(
                      selectedTable.sql,
                      `SQL de ${selectedTable.name} copiado`
                    )
                  }
                  className="px-3 py-1.5 text-xs font-medium bg-[#F8F9FA] text-[#13191B] border border-[#13191B]/18 rounded-lg hover:border-[#0D5C54] hover:text-[#0D5C54] transition-colors"
                >
                  Copiar SQL de esta tabla
                </button>
              </div>
              <p className="text-xs sm:text-sm text-[#4B555B] mb-4">
                {selectedTable.desc}
              </p>
              <div className="mb-4">
                <span className="block text-xs font-semibold text-[#13191B] mb-2">
                  Regla de seguridad (RLS)
                </span>
                <div className="text-xs text-[#0D5C54] bg-[#0D5C54]/10 border border-[#0D5C54]/20 rounded-lg px-3 py-2">
                  {selectedTable.rls}
                </div>
              </div>
              <div>
                <span className="block text-xs font-semibold text-[#13191B] mb-2">
                  Código SQL de creación
                </span>
                <pre className="font-mono-tech text-xs leading-relaxed p-3.5 rounded-xl bg-[#F8F9FA] border border-[#13191B]/12 text-[#13191B] overflow-x-auto max-h-60 custom-scroll">
                  {selectedTable.sql}
                </pre>
              </div>
            </>
          )}
        </ArchitectPanel>

        <div className="lg:col-span-6 flex flex-col gap-6">
          <ArchitectPanel rail="top" className="p-6">
            <div className="flex items-center justify-between gap-2 mb-1">
              <h3 className="text-lg font-semibold text-[#13191B]">
                Actualizar módulo con archivo o texto SQL
              </h3>
              <span className="text-xs font-medium text-[#0D5C54]">
                Con verificación previa
              </span>
            </div>
            <p className="text-xs text-[#4B555B] mb-4">
              Sube un archivo <code className="font-mono-tech">.sql</code> o
              pega los cambios. Antes de aplicar nada, se revisarán los riesgos.
            </p>

            {!activeModule.isPersistedInDb && (
              <div className="mb-4 p-3 rounded-xl bg-[#166088]/10 border border-[#166088]/20 text-xs text-[#166088]">
                Este módulo está en modo vista previa. Regístralo en el catálogo
                real para persistir nuevas versiones y bitácoras en Supabase.
              </div>
            )}

            <div className="flex items-center gap-2 mb-4">
              <button
                type="button"
                onClick={() => setPatchInputMode("file")}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-lg ${
                  patchInputMode === "file"
                    ? "bg-[#13191B] text-white"
                    : "bg-[#F8F9FA] text-[#4B555B] border border-[#13191B]/15"
                }`}
              >
                Subir archivo .sql
              </button>
              <button
                type="button"
                onClick={() => setPatchInputMode("text")}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-lg ${
                  patchInputMode === "text"
                    ? "bg-[#13191B] text-white"
                    : "bg-[#F8F9FA] text-[#4B555B] border border-[#13191B]/15"
                }`}
              >
                Pegar código SQL
              </button>
            </div>

            {patchInputMode === "file" ? (
              <div className="mb-4">
                <label
                  htmlFor="sqlFileInput"
                  className="flex flex-col items-center justify-center p-5 border-2 border-dashed border-[#13191B]/22 rounded-xl bg-[#F8F9FA] hover:border-[#832158] cursor-pointer transition-colors text-center"
                >
                  <span className="text-xs font-medium text-[#13191B]">
                    {sqlFileLabel}
                  </span>
                  <input
                    id="sqlFileInput"
                    type="file"
                    accept=".sql,.txt"
                    onChange={handleSqlFileUpload}
                    className="hidden"
                  />
                </label>
              </div>
            ) : (
              <div className="mb-4">
                <textarea
                  rows={4}
                  value={patchTextArea}
                  onChange={(e) => setPatchTextArea(e.target.value)}
                  placeholder="Ej. ALTER TABLE auth_user_security_profiles ADD COLUMN whatsapp_verified BOOLEAN DEFAULT false;"
                  className="w-full font-mono-tech text-xs p-3 bg-[#F8F9FA] border border-[#13191B]/18 rounded-xl focus:outline-none focus:border-[#832158]"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-3">
              <div>
                <label
                  htmlFor="patchNewVersionInput"
                  className="block text-xs font-medium text-[#4B555B] mb-1"
                >
                  Nueva versión
                </label>
                <input
                  id="patchNewVersionInput"
                  type="text"
                  value={newVersionTag}
                  onChange={(e) => setNewVersionTag(e.target.value)}
                  placeholder="Ej. 1.1.0"
                  className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg focus:outline-none focus:border-[#832158]"
                />
              </div>
              <div>
                <label
                  htmlFor="patchChangeTypeSelect"
                  className="block text-xs font-medium text-[#4B555B] mb-1"
                >
                  Tipo de cambio
                </label>
                <select
                  id="patchChangeTypeSelect"
                  value={changeType}
                  onChange={(e) =>
                    setChangeType(e.target.value as ModuleChangeType)
                  }
                  className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg focus:outline-none focus:border-[#832158]"
                >
                  <option value="SQL_MIGRATION">Migración SQL</option>
                  <option value="FEATURE_ADDED">Nueva capacidad</option>
                  <option value="BUGFIX">Corrección</option>
                  <option value="PRICE_UPDATE">Ajuste comercial</option>
                </select>
              </div>
              <div>
                <label
                  htmlFor="patchNoteInput"
                  className="block text-xs font-medium text-[#4B555B] mb-1"
                >
                  Resumen del cambio
                </label>
                <input
                  id="patchNoteInput"
                  type="text"
                  value={newVersionNote}
                  onChange={(e) => setNewVersionNote(e.target.value)}
                  placeholder="Ej. Verificación WhatsApp"
                  className="w-full px-3 py-2 text-xs bg-[#F8F9FA] border border-[#13191B]/16 rounded-lg focus:outline-none focus:border-[#832158]"
                />
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-[#4B555B] mb-4 cursor-pointer">
              <input
                type="checkbox"
                checked={requiresMigration}
                onChange={(e) => setRequiresMigration(e.target.checked)}
                className="accent-[#0D5C54]"
              />
              <span>Requiere ejecutar migración SQL en instancias de clientes</span>
            </label>

            <button
              type="button"
              onClick={handleAnalyzePatch}
              className="w-full py-2.5 bg-[#166088] text-white text-xs font-semibold btn-asymmetric hover:opacity-95"
            >
              1. Revisar seguridad y detectar cambios
            </button>

            {patchAnalysis && (
              <div className="mt-4 p-4 rounded-xl border border-[#13191B]/15 bg-[#F8F9FA] space-y-3">
                <div
                  className={`text-xs font-semibold ${
                    patchAnalysis.hasDestructive
                      ? "text-[#832158]"
                      : "text-[#0D5C54]"
                  }`}
                >
                  {patchAnalysis.message}
                </div>
                <label className="flex items-start gap-2 text-xs text-[#4B555B] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={patchConfirmed}
                    onChange={(e) => setPatchConfirmed(e.target.checked)}
                    className="mt-0.5 accent-[#832158]"
                  />
                  <span>
                    Confirmo que revisé los cambios y deseo actualizar el esquema
                    y la versión de este módulo.
                  </span>
                </label>
                <button
                  type="button"
                  disabled={isApplyingPatch || !activeModule.isPersistedInDb}
                  onClick={handleApplyPatch}
                  className="w-full py-2.5 bg-[#832158] text-white text-xs font-semibold btn-asymmetric hover:opacity-95 disabled:opacity-50"
                >
                  {isApplyingPatch
                    ? "Sincronizando módulo..."
                    : "2. Aplicar actualización y sincronizar módulo"}
                </button>
              </div>
            )}
          </ArchitectPanel>

          <ArchitectPanel rail="left" className="p-6">
            <h3 className="text-base font-semibold text-[#13191B] mb-3">
              Historial de actualizaciones
            </h3>
            {activeModule.changelog.length === 0 ? (
              <p className="text-xs text-[#788288]">
                Aún no hay entradas registradas en la bitácora.
              </p>
            ) : (
              <div className="space-y-4 border-l border-[#13191B]/15 pl-4">
                {activeModule.changelog.map((item, idx) => (
                  <div
                    key={item.id ?? `${item.version}-${idx}`}
                    className="relative"
                  >
                    <span
                      className={`w-2.5 h-2.5 rounded-full ${
                        idx === 0 ? "bg-[#832158]" : "bg-[#0D5C54]"
                      } absolute -left-[21.5px] top-1.5`}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-semibold text-sm text-[#13191B]">
                          Versión {item.version}
                        </span>
                        {item.changeType && (
                          <span className="text-[11px] font-medium px-2 py-0.5 rounded-md bg-[#E6E8E9] text-[#4B555B]">
                            {CHANGE_TYPE_LABELS[item.changeType]}
                          </span>
                        )}
                      </div>
                      <span className="text-xs tabular-nums text-[#788288]">
                        {item.date}
                      </span>
                    </div>
                    <p className="text-xs text-[#4B555B] mt-1">{item.note}</p>
                    {item.requiresClientMigration && (
                      <span className="inline-block text-[11px] font-medium text-[#832158] mt-1">
                        Requiere migración en clientes activos
                      </span>
                    )}
                  </div>
                ))}
              </div>
            )}
          </ArchitectPanel>
        </div>
      </div>
    </section>
  );
}
