import type { QuoterModule, QuoterProposal } from "./quoterClient";
import {
  AI_CONSUMPTION_PLANS,
  cleanPlainPrice,
  FUTURE_EXPANSION_ITEMS,
  hasSelectedAiModule,
  SCOPE_CHANGE_CLAUSE_LABEL,
  SCOPE_CHANGE_CLAUSE_TEXT,
} from "./proposalTemplates";
import { MOOPCODE_WHATSAPP_DISPLAY } from "./publicQuotesTypes";

function escapeHtml(raw: string): string {
  return String(raw ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function formatNumberedModuleName(name: string, idx: number): string {
  const clean = name.replace(/^\d+\.\s*/, "").trim();
  return `${idx + 1}. ${clean || name}`;
}

export function computePublicTiers(modules: QuoterModule[]) {
  const indispensables = modules.filter((m) => m.priority === "Indispensable");
  const opcionales = modules.filter((m) => m.priority === "Opcional");
  const orderedModules = [...indispensables, ...opcionales];

  const selectedOptionals = opcionales.filter((m) => m.selected);
  const highestImpactOptional =
    opcionales.length > 0
      ? opcionales.reduce(
          (best, item) => (item.priceBs > best.priceBs ? item : best),
          opcionales[0]
        )
      : null;

  const recommendedOptionals =
    selectedOptionals.length > 0
      ? selectedOptionals
      : highestImpactOptional
      ? [highestImpactOptional]
      : [];

  const basicTotal = indispensables.reduce((acc, m) => acc + m.priceBs, 0);
  const recommendedTotal =
    basicTotal +
    recommendedOptionals.reduce((acc, m) => acc + m.priceBs, 0);
  const completeTotal = orderedModules.reduce((acc, m) => acc + m.priceBs, 0);
  const activeCount = indispensables.length + recommendedOptionals.length;

  return {
    indispensables,
    opcionales,
    orderedModules,
    recommendedOptionals,
    basicTotal,
    recommendedTotal,
    completeTotal,
    activeCount,
  };
}

export interface PrintPublicProposalOptions {
  code?: string;
  dateLabel?: string;
  companyName?: string;
  contactName?: string;
  phone?: string;
}

/**
 * Generador único de PDF (A4, flujo continuo) reutilizado tanto en la web pública
 * como en el apartado Cotizaciones del panel interno para reconstruir el PDF desde JSON.
 */
export function printProposalPdf(
  proposal: QuoterProposal,
  options?: PrintPublicProposalOptions
) {
  const {
    indispensables,
    orderedModules,
    recommendedOptionals,
    basicTotal,
    recommendedTotal,
    completeTotal,
  } = computePublicTiers(proposal.modules);

  const codeSuffix = String(
    Math.abs(
      Array.from(proposal.projectTitle).reduce(
        (acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 900,
        100
      )
    ) + 100
  ).slice(0, 3);
  const code =
    options?.code?.trim() || `PROP-${new Date().getFullYear()}-${codeSuffix}`;
  const today =
    options?.dateLabel?.trim() ||
    new Date().toLocaleDateString("es-ES", {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });

  const recNames = recommendedOptionals
    .map((m) => m.name.replace(/^\d+\.\s*/, "").trim())
    .join(", ");
  const showAiPlans = hasSelectedAiModule(proposal.modules);
  const isSystemProposal = proposal.category !== "Web editorial";
  const warrantySectionNumber = showAiPlans ? 7 : 6;

  const clientLineParts: string[] = [];
  if (options?.companyName?.trim()) {
    clientLineParts.push(
      `<strong>Cliente:</strong> ${escapeHtml(options.companyName.trim())}`
    );
  }
  if (options?.contactName?.trim()) {
    clientLineParts.push(
      `<strong>Contacto:</strong> ${escapeHtml(options.contactName.trim())}`
    );
  }
  if (options?.phone?.trim()) {
    clientLineParts.push(
      `<strong>WhatsApp:</strong> ${escapeHtml(options.phone.trim())}`
    );
  }

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <title>Propuesta ${escapeHtml(code)} — MoopCode</title>
  <style>
    @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&family=Sora:wght@600;700&display=swap');
    * { box-sizing: border-box; }
    body {
      font-family: 'Plus Jakarta Sans', system-ui, sans-serif;
      color: #13191B;
      margin: 0;
      padding: 0;
      background: #FFFFFF;
      line-height: 1.35;
      font-size: 10.6px;
    }
    .doc {
      width: 100%;
    }
    .top-bar { height: 3.5px; background: linear-gradient(90deg, #1B4D6E 0%, #1E6F5C 75%, #832158 100%); margin-bottom: 10px; }
    .header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 1px solid #D5DBE1; padding-bottom: 7px; margin-bottom: 10px; break-inside: avoid; page-break-inside: avoid; }
    .brand { font-family: 'Sora', sans-serif; font-size: 16px; font-weight: 700; letter-spacing: 0.05em; color: #1B4D6E; }
    .brand-sub { font-size: 10px; color: #4A5559; margin-top: 2px; }
    .meta { text-align: right; font-size: 10px; color: #4A5559; line-height: 1.42; }
    .client-bar { background: #F2F4F5; border: 1px solid #D5DBE1; padding: 6px 10px; font-size: 10px; color: #374151; margin: 0 0 10px; display: flex; flex-wrap: wrap; gap: 12px; break-inside: avoid; page-break-inside: avoid; }
    h1 { font-family: 'Sora', sans-serif; font-size: 17.5px; margin: 0 0 4px; letter-spacing: -0.02em; break-after: avoid; page-break-after: avoid; }
    .lead { font-size: 10.8px; color: #4A5559; margin: 0 0 10px; line-height: 1.38; }
    .pdf-section { break-inside: avoid; page-break-inside: avoid; }
    .pdf-section-flow { break-inside: auto; page-break-inside: auto; }
    .closing-group { break-inside: avoid; page-break-inside: avoid; }
    h2 { font-family: 'Sora', sans-serif; font-size: 12px; border-bottom: 1.5px solid #13191B; padding-bottom: 2.5px; margin: 13px 0 6px; break-after: avoid; page-break-after: avoid; }
    table { width: 100%; border-collapse: collapse; font-size: 10.5px; border: 1px solid #D5DBE1; margin-bottom: 5px; }
    thead { display: table-header-group; }
    tr { break-inside: avoid; page-break-inside: avoid; }
    thead tr { background: #F2F4F5; border-top: 1.8px solid #13191B; border-bottom: 1.3px solid #13191B; }
    th, td { padding: 5.5px 8px; text-align: left; border-right: 1px solid #E2E6EA; border-bottom: 1px solid #E2E6EA; vertical-align: top; font-size: 10.5px; line-height: 1.34; }
    th:last-child, td:last-child { border-right: none; }
    .right { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
    .ind { color: #1E6F5C; font-weight: 600; white-space: nowrap; }
    .opt { color: #1B4D6E; font-weight: 600; white-space: nowrap; }
    .rec-row { background: rgba(131, 33, 88, 0.04); }
    .rec-row td:first-child { border-left: 3px solid #832158; color: #832158; font-weight: 700; }
    .box { background: #F2F4F5; border: 1px solid #D5DBE1; padding: 8px 10px; font-size: 10.2px; color: #4A5559; margin-top: 10px; break-inside: avoid; page-break-inside: avoid; }
    .footer { margin-top: 12px; padding-top: 7px; border-top: 1px solid #D5DBE1; display: flex; justify-content: space-between; font-size: 9.5px; color: #6B767B; break-before: avoid; page-break-before: avoid; break-inside: avoid; page-break-inside: avoid; }
    @page { size: A4; margin: 12mm 14mm; }
  </style>
</head>
<body>
  <main class="doc">
    <div class="top-bar"></div>
    <header class="header">
      <div>
        <div class="brand">MOOPCODE</div>
        <div class="brand-sub">Software a Medida · Web · Ideas en Código</div>
        <div class="brand-sub">WhatsApp: ${escapeHtml(MOOPCODE_WHATSAPP_DISPLAY)}</div>
      </div>
      <div class="meta">
        <div><strong>Propuesta:</strong> ${escapeHtml(code)}</div>
        <div><strong>Fecha:</strong> ${escapeHtml(today)}</div>
        <div><strong>Vigencia:</strong> 15 días calendario</div>
      </div>
    </header>
    <h1>${escapeHtml(proposal.projectTitle)}</h1>
    ${
      clientLineParts.length > 0
        ? `<div class="client-bar">${clientLineParts.join("")}</div>`
        : ""
    }
    <p class="lead">${escapeHtml(proposal.summary)}</p>

    <section class="pdf-section-flow">
      <h2>1. Desglose modular estimado</h2>
      <table>
        <thead>
          <tr>
            <th style="width:26%;">Módulo</th>
            <th style="width:16%;">Prioridad</th>
            <th style="width:44%;">¿Para qué sirve?</th>
            <th class="right" style="width:14%;">Inversión</th>
          </tr>
        </thead>
        <tbody>
          ${orderedModules
            .map(
              (m, idx) => `<tr>
            <td><strong>${escapeHtml(formatNumberedModuleName(m.name, idx))}</strong></td>
            <td class="${m.priority === "Indispensable" ? "ind" : "opt"}">${escapeHtml(m.priority)}</td>
            <td>${escapeHtml(m.purpose)}</td>
            <td class="right"><strong>${m.priority === "Opcional" ? "+ " : ""}${m.priceBs.toLocaleString("es-BO")} Bs.</strong></td>
          </tr>`
            )
            .join("")}
        </tbody>
      </table>
    </section>

    <section class="pdf-section">
      <h2>2. Opciones de inversión (pago único por desarrollo)</h2>
      <table>
        <thead>
          <tr>
            <th style="width:28%;">Opción</th>
            <th style="width:54%;">¿Qué incluye?</th>
            <th class="right" style="width:18%;">Total Bs.</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td class="ind">Básica (Indispensable)</td>
            <td>Módulos indispensables (1 al ${indispensables.length}): listo para operar desde el primer día.</td>
            <td class="right"><strong>${basicTotal.toLocaleString("es-BO")} Bs.</strong></td>
          </tr>
          <tr class="rec-row">
            <td>Recomendada</td>
            <td>${recNames ? `Base indispensable (1 al ${indispensables.length}) + ${escapeHtml(recNames)}.` : `Base indispensable (${indispensables.length} módulos).`}</td>
            <td class="right"><strong>${recommendedTotal.toLocaleString("es-BO")} Bs.</strong></td>
          </tr>
          <tr>
            <td class="opt">Completa</td>
            <td>Todos los módulos contemplados en esta propuesta (1 al ${orderedModules.length}).</td>
            <td class="right"><strong>${completeTotal.toLocaleString("es-BO")} Bs.</strong></td>
          </tr>
        </tbody>
      </table>
      <p style="margin:6px 0 0;font-size:9.8px;color:#4A5559;line-height:1.38;font-style:italic;">Nota: Esta cotización es un estimado referencial generado automáticamente según los datos ingresados. El monto final y el cronograma exacto se confirman tras una revisión técnica por WhatsApp.</p>
    </section>

    <section class="pdf-section">
      <h2>3. Cronograma referencial (${escapeHtml(proposal.estimatedDays)})</h2>
      <table>
        <thead>
          <tr>
            <th style="width:28%;">Fase</th>
            <th style="width:52%;">Entregable</th>
            <th class="right" style="width:20%;">Duración</th>
          </tr>
        </thead>
        <tbody>
          ${proposal.phases
            .map(
              (ph) => `<tr>
            <td><strong>${escapeHtml(ph.name)}</strong></td>
            <td>${escapeHtml(ph.detail)}</td>
            <td class="right">${escapeHtml(ph.duration)}</td>
          </tr>`
            )
            .join("")}
        </tbody>
      </table>
    </section>

    <section class="pdf-section">
      <h2>4. Alcance incluido y exclusiones</h2>
      <table>
        <thead>
          <tr>
            <th style="width:50%;">Sí incluye</th>
            <th style="width:50%;">No incluye (se coordina aparte)</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td><ul style="margin:0;padding-left:15px;">${proposal.inclusions.map((i) => `<li>${escapeHtml(i)}</li>`).join("")}</ul></td>
            <td><ul style="margin:0;padding-left:15px;">${proposal.exclusions.map((e) => `<li>${escapeHtml(e)}</li>`).join("")}</ul></td>
          </tr>
        </tbody>
      </table>
    </section>

    <section class="pdf-section">
      <h2>5. Modalidades de hospedaje en línea</h2>
      <table>
        <thead>
          <tr>
            <th style="width:28%;">Modalidad de hospedaje</th>
            <th style="width:44%;">Detalle</th>
            <th class="right" style="width:28%;">Mensual / Anual</th>
          </tr>
        </thead>
        <tbody>
          ${proposal.hostingOptions
            .map(
              (h) => `<tr>
            <td><strong>${escapeHtml(cleanPlainPrice(h.label))}</strong></td>
            <td>${escapeHtml(cleanPlainPrice(h.detail))}</td>
            <td class="right"><strong>${escapeHtml(cleanPlainPrice(h.monthlyText))}</strong></td>
          </tr>`
            )
            .join("")}
        </tbody>
      </table>
    </section>

    ${
      showAiPlans
        ? `<section class="pdf-section">
      <h2>6. Planes de consumo de IA (aparte del desarrollo)</h2>
      <table>
        <thead>
          <tr>
            <th style="width:32%;">Plan de consumo IA</th>
            <th style="width:46%;">Uso referencial</th>
            <th class="right" style="width:22%;">Mensualidad</th>
          </tr>
        </thead>
        <tbody>
          ${AI_CONSUMPTION_PLANS.map(
            (plan) => `<tr>
            <td><strong>${escapeHtml(cleanPlainPrice(plan.label))}</strong></td>
            <td>${escapeHtml(cleanPlainPrice(plan.detail))}</td>
            <td class="right"><strong>${escapeHtml(cleanPlainPrice(plan.monthlyText))}</strong></td>
          </tr>`
          ).join("")}
        </tbody>
      </table>
    </section>`
        : ""
    }

    <div class="closing-group">
      <section class="pdf-section">
        <h2>${warrantySectionNumber}. ${isSystemProposal ? "Expansión futura, garantía y soporte" : "Garantía, soporte y forma de pago"}</h2>
      ${
        isSystemProposal
          ? `<table>
        <thead>
          <tr>
            <th style="width:50%;">Cotización de nuevos flujos a futuro (referencial)</th>
            <th style="width:50%;">Garantía y soporte posterior</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              <ul style="margin:0;padding-left:15px;">
                ${FUTURE_EXPANSION_ITEMS.map(
                  (item, idx) =>
                    `<li${
                      idx < FUTURE_EXPANSION_ITEMS.length - 1
                        ? ' style="margin-bottom:3px;"'
                        : ""
                    }><strong>${escapeHtml(item.label)}</strong> ${escapeHtml(item.detail)}</li>`
                ).join("")}
              </ul>
            </td>
            <td>
              <ul style="margin:0;padding-left:15px;">
                <li style="margin-bottom:3px;"><strong>Garantía total de 3 meses (0 Bs.):</strong> corrección gratuita de cualquier error de código entregado.</li>
                <li style="margin-bottom:3px;"><strong>Ajustes visuales post-garantía:</strong> desde 70 a 100 Bs.</li>
                <li style="margin-bottom:3px;"><strong>Ajustes de lógica post-garantía:</strong> desde 150 a 250 Bs.</li>
                <li style="margin-bottom:3px;"><strong>${escapeHtml(SCOPE_CHANGE_CLAUSE_LABEL)}</strong> ${escapeHtml(SCOPE_CHANGE_CLAUSE_TEXT)}</li>
                <li><strong>Forma de pago:</strong> 50% de anticipo al iniciar y 50% contra entrega revisada.</li>
              </ul>
            </td>
          </tr>
        </tbody>
      </table>`
          : `<div class="box" style="margin-top:0;">
        <ul style="margin:0;padding-left:16px;">
          <li style="margin-bottom:3px;"><strong>Garantía total de 3 meses (0 Bs.):</strong> corrección gratuita de cualquier error de código entregado.</li>
          <li style="margin-bottom:3px;"><strong>Ajustes visuales post-garantía:</strong> desde 70 a 100 Bs.</li>
          <li style="margin-bottom:3px;"><strong>Ajustes de lógica post-garantía:</strong> desde 150 a 250 Bs.</li>
          <li style="margin-bottom:3px;"><strong>${escapeHtml(SCOPE_CHANGE_CLAUSE_LABEL)}</strong> ${escapeHtml(SCOPE_CHANGE_CLAUSE_TEXT)}</li>
          <li><strong>Forma de pago:</strong> 50% de anticipo al iniciar y 50% contra entrega revisada.</li>
        </ul>
      </div>`
      }
      </section>

      <footer class="footer">
        <span>MoopCode</span>
        <span>${escapeHtml(code)} · WhatsApp: ${escapeHtml(MOOPCODE_WHATSAPP_DISPLAY)}</span>
      </footer>
    </div>
  </main>
</body>
</html>`;

  const w = window.open("", "_blank", "width=900,height=720");
  if (w) {
    w.document.open();
    w.document.write(html);
    w.document.close();
    w.focus();
    setTimeout(() => w.print(), 280);
  }
}
