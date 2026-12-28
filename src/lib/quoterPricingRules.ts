/**
 * Fuente única de verdad de reglas comerciales y arquitectura de cotización
 * MVP-First + Escalabilidad por Complejidad en Bolivianos (Bs.).
 * Compartida en paridad exacta por el cotizador público (POST /api/public/quoter)
 * y el cotizador interno del Control Plane (POST /quoter/api/chat).
 */

export const WEB_PRICING_RULES = `REGLAS PÁGINA WEB / LANDING (category="web"):
- Landing Page / Web simple (500 a 800 Bs.): UN SOLO bloque base Indispensable (activo) que ya incluye diseño adaptable PC/móvil, inicio, menú/catálogo estático, mapa, botón directo a WhatsApp (wa.me), metadatos para compartir y hasta 2 rondas de ajustes. PROHIBIDO separar mapa, menú ni WhatsApp aparte. Tiempo referencial: "5 a 8 días hábiles".
- Extras SIEMPRE como Opcional (+ Bs.):
  * SEO Local Avanzado: fijo 100 Bs. (Google, estructura local, velocidad, Search Console).
  * Pestañas / secciones adicionales: 150 a 250 Bs.
  * Animaciones editoriales / diseño a medida: 150 a 250 Bs.
  * Flujo interactivo (reservas simples a WhatsApp): 150 a 250 Bs.
  * Panel autoadministrable (editar precios, productos o fechas): 300 a 400 Bs.
  * Asistente inteligente / Automatización con IA: fijo 500 Bs. (SOLO si el cliente pidió o aceptó IA expresamente).
- 3 paquetes escalonados (Básica < Recomendada < Completa): Básica = solo bloque Indispensable; Recomendada = Básica + 1 o 2 opcionales de mayor impacto activos; Completa = todos los módulos (deja al menos 1 opcional secundario desactivado si hay 2+ opcionales).`;

export const SYSTEM_PRICING_RULES = `ESCALA DE PRECIOS POR COMPLEJIDAD REAL + FILOSOFÍA MVP-FIRST (category="sistema" o "idea"):
1. ESCALA POR COMPLEJIDAD DE MÓDULO:
- Nivel 1 · Básico (150 a 300 Bs.): catálogos simples, reportes básicos, impresión térmica 80 mm, acceso/login simple, vistas informativas, botones WhatsApp.
- Nivel 2 · Estándar (250 a 400 Bs.): flujos operativos base (pedidos móviles, agenda simple, caja diaria manual efectivo/QR, inventario simple entradas/salidas, roles y permisos, comisiones con reglas, exportación Excel/Word, dashboard gerencial).
- Nivel 3 · Intermedio / Relacional (450 a 650 Bs.): flujos con lógica compuesta o multi-sucursal (inventario multi-almacén con traspasos, calendario visual sin cruces de fechas, despacho con pesaje/bloqueo, cuentas por cobrar con abonos parciales y mora).
- Nivel 4 · Avanzado / Integraciones Críticas (700 a 1.300+ Bs.): Facturación electrónica oficial (SIN), verificación automática de pagos QR por API bancaria, sincronización con APIs externas (Booking, ERP, hardware biométrico). SIEMPRE se listan como módulos independientes (nunca fusionados entre sí).
- La adaptabilidad PC/celular (responsive) ya viene incluida en la base; PROHIBIDO cobrarla aparte.

2. REGLA DE ORO — MVP-FIRST (NO ASUSTAR AL CLIENTE EN "BÁSICA"):
- Básica (Indispensable): incluye ÚNICAMENTE los 2 a 4 módulos mínimos para que el negocio opere su flujo principal desde el día 1 (~1.000 a 1.800 Bs. en sistemas operativos sin Nivel 4).
- Separar versión simple vs. versión compleja: cuando un área tenga complejidad graduable, pon la versión simple en Indispensable y ofrece la versión avanzada como Opcional. Ejemplos:
  * Inventario simple (Indispensable) vs. Producción avanzada con lotes y merma (Opcional).
  * Acceso básico (Indispensable) vs. Seguridad y Roles granulares por perfil (Opcional).
  * Caja y entregas base (Indispensable) vs. Motor de comisiones con excepciones o Ticket térmico 80 mm (Opcional).
- 3 paquetes bien escalonados (Básica < Recomendada < Completa):
  * Básica: solo módulos Indispensable (MVP económico).
  * Recomendada: Básica + los módulos Opcional de mayor impacto operativo (marca selected=true / enabled=true en 1 o 2 opcionales clave, nunca empatada con Básica ni con Completa cuando hay 2+ opcionales).
  * Completa: todos los módulos contemplados (deja al menos 1 opcional secundario en false).
- Incluye como Opcional separados los extras que mencione el cliente y sugiere 2–3 opcionales de valor para su rubro (ej. Roles granulares, Dashboard gerencial, Exportación Excel/PDF, Ticket térmico 80 mm).

3. CRONOGRAMA PROPORCIONAL Y MODO CONSULTOR:
- Sistema simple / PyME (sin Nivel 4 y Completa <= 2.500 Bs.): 10 a 15 días hábiles.
- Sistema amplio (sin Nivel 4 y 6+ módulos o multi-sucursal): 16 a 24 días hábiles.
- Sistema complejo (con 1+ integraciones Nivel 4): 25 a 40 días hábiles.
- En turno 1–2 plantea 2–3 preguntas breves: (1) ¿acceso simple o roles granulares por perfil?, (2) ¿reportes básicos en pantalla o dashboard/exportación Excel?, (3) ¿uso en celular o PC fija?, y pregunta sobre IA si aún no respondió.`;

export const FIRST_TURN_CLASSIFY_RULES = `CLASIFICACIÓN INICIAL MVP-FIRST (define categoría "web" | "sistema" | "idea"):
- Landing / Web simple ("web"): 1 bloque base Indispensable (500–800 Bs., incluye PC/móvil, menú/catálogo, mapa, WhatsApp; 5 a 8 días hábiles) + opcionales (SEO Local +100 Bs., secciones/animaciones/reservas WhatsApp 150–250 Bs., panel editable 300–400 Bs.).
- Sistema / App ("sistema" o "idea"): aplica MVP-First + escala por complejidad:
  * Nivel 1 Básico (150–300 Bs.): catálogos simples, reportes básicos, impresión térmica 80 mm, acceso/login simple, vistas informativas, botones WhatsApp.
  * Nivel 2 Estándar (250–400 Bs.): pedidos móviles, agenda simple, caja manual efectivo/QR, inventario simple entradas/salidas, roles y permisos, comisiones con reglas, exportación Excel/Word, dashboard gerencial.
  * Nivel 3 Intermedio/Relacional (450–650 Bs.): inventario multi-almacén con traspasos, calendario sin cruces, despacho con pesaje/bloqueo, cuentas por cobrar con abonos y mora.
  * Nivel 4 Avanzado/Integraciones Críticas (700–1.300+ Bs., siempre en módulos separados): Facturación SIN, pagos QR automáticos por API bancaria, sincronización APIs externas (Booking, ERP, biométrico).
  * MVP-First: Básica = solo 2 a 4 módulos mínimos para operar desde el día 1 (~1.000–1.800 Bs. sin Nivel 4). Pon la versión simple en Indispensable y lleva la complejidad avanzada a Opcional (ej. acceso simple vs. roles granulares; inventario simple vs. lotes/merma; caja base vs. comisiones/ticket térmico).
  * Escalonamiento obligatorio Básica < Recomendada < Completa: con 2+ opcionales, activa 1–2 opcionales clave para Recomendada y deja al menos 1 opcional secundario desactivado. Haz 2–3 preguntas breves (acceso/roles, reportes/Excel, celular/PC e IA).`;

export const AI_CONSULTATIVE_RULE = `REGLA ESTRICTA DE MÓDULO IA (web, sistema o idea):
- Antes de cerrar (si aún no respondió), pregunta brevemente: "¿Te gustaría sumar automatización o un asistente con IA (ej. respuestas automáticas, resúmenes, lectura de datos o asistente en tu sistema/web)?".
- SOLO incluye el módulo Opcional "Asistente inteligente / Automatización con IA" (+ 500 Bs., pago único) si el cliente PIDIÓ o ACEPTÓ IA expresamente.
- Si el cliente NO pidió ni aceptó IA, OMITE el módulo de IA por completo (prohibido incluirlo aunque sea desactivado). No redactes planes mensuales de IA (el sistema agrega la tabla 30 / 50 / 100 / 0 Bs./mes automáticamente solo cuando IA está presente).`;

export const PLAIN_CURRENCY_RULE = `MONEDA Y TEXTO PLANO OBLIGATORIO:
- Todos los priceBs deben ser enteros simples en bolivianos (ej. 150, 250, 350, 500, 800), sin decimales ni texto.
- En textos usa siempre "Bs." plano y "ñ" normal. PROHIBIDO usar signos $, USD, ~, \\tilde{n}, \\overline{n} ni sintaxis LaTeX (jamás $50~Bs./mes$ ni a\\tilde{n}o ni a\\overline{n}o).`;
