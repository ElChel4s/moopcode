# Sistema de Diseño y Arquitectura Visual: MoopCode Control Plane
**Edición:** Hueso Mineral, Porcelana Gris & Ciruela Borgoña  
**Fuente oficial de verdad visual:** Todo componente, vista y flujo futuro del proyecto debe regirse estrictamente por esta especificación y reutilizar las piezas de `src/core/ui/`.

---

## 1. Filosofía del Diseño

Proyectamos **ingeniería editorial, calma operativa y autoridad técnica**, alejándonos por completo de interfaces genéricas oscuras con estética neón, cápsulas en mayúsculas tipo consola o adornos de barras `/` en etiquetas y badges.

- **Serenidad sobre el ruido visual:** Las superficies de lectura permanecen neutras y translúcidas mientras el color vive en la topografía animada del fondo y en los disparadores críticos.
- **Lenguaje formal y ejecutivo:** Redacción limpia, jerarquía editorial clara y `tabular-nums` en todas las cifras monetarias, métricas, códigos y horarios.
- **Prohibiciones estrictas:** Nada de fondos negros, nada de estética neón, nada de cápsulas en mayúsculas tipo consola ni barras `/` decorativas en etiquetas de navegación o badges.

---

## 2. Paleta Cromática y Tokens CSS (`:root`)

| Token CSS | Valor | Uso |
| :--- | :--- | :--- |
| `--bg-stone` | `#E6E8E9` | Hueso piedra frío: lienzo principal de la aplicación. |
| `--surface-porcelain` | `#F2F4F5` | Porcelana gris clara (`rgba(242, 244, 245, 0.88)` + `backdrop-filter: blur(14px)`). |
| `--surface-elevated` | `#F8F9FA` | Superficie elevada para campos de entrada, botones radiales y tarjetas internas. |
| `--ink-primary` | `#13191B` | Tinta grafito profundo: titulares, texto crítico y estructura. |
| `--ink-secondary` | `#4B555B` | Pizarra media: subtítulos, descripciones y controles secundarios. |
| `--ink-muted` | `#788288` | Niebla: etiquetas de soporte y metadatos discretos. |
| `--glacier-teal` | `#0D5C54` | Verde glaciar: estabilidad, sistemas operativos, módulos core y márgenes positivos. |
| `--glacier-teal-soft` | `rgba(13, 92, 84, 0.12)` | Fondo suave para estados nominales. |
| `--cobalt-marine` | `#166088` | Azul cobalto marino: arquitectura técnica, flujo de datos y conciliación. |
| `--cobalt-marine-soft` | `rgba(22, 96, 136, 0.12)` | Fondo suave para indicadores estructurales. |
| `--plum-burgundy` | `#832158` | Ciruela borgoña: Kill-Switch, alertas críticas, núcleo del tambor radial y CTA de síntesis IA. |
| `--plum-burgundy-soft` | `rgba(131, 33, 88, 0.12)` | Fondo suave para alertas y estados críticos. |
| `--border-neutral` | `rgba(19, 25, 27, 0.14)` | Borde estructural por defecto en paneles. |
| `--border-strong` | `rgba(19, 25, 27, 0.34)` | Borde en estado hover o foco estructural. |

- **Selección de texto:** `selection:bg-[#832158] selection:text-white`.

---

## 3. Tipografía

1. **`Outfit` (`--font-outfit` / `.font-display`)**: Titulares (`h1`, `h2`, `h3`) y cifras clave, con `letter-spacing: -0.025em`.
2. **`DM Sans` (`--font-dm-sans`)**: Tipografía base de cuerpo, formularios, bitácoras y controles (`tabular-nums` en montos, contadores y horarios).
3. **`JetBrains Mono` (`--font-jetbrains-mono` / `.font-mono-tech`)**: Reservada **exclusivamente** para los nodos internos del SVG del Astrolabio (`CORE`, `INV`, `TRX`, `DOC`, `BI`, `SEC`).

---

## 4. Geometría Asimétrica y Rieles

- **`.architect-panel`**:
  - `background: rgba(242, 244, 245, 0.88)` + `backdrop-filter: blur(14px)`.
  - `border: 1px solid var(--border-neutral)` (transiciona a `--border-strong` en `:hover`).
  - `border-radius: 26px 6px 26px 6px`.
- **Rieles neutros**:
  - `.architect-rail-left`: `border-left: 3px solid rgba(19, 25, 27, 0.42)`.
  - `.architect-rail-top`: `border-top: 3px solid rgba(19, 25, 27, 0.42)`.
- **Botones primarios**: Esquinas asimétricas (`rounded-tl-xl rounded-br-xl rounded-tr-sm rounded-bl-sm`).

---

## 5. Componentes Base en `src/core/ui/`

- **`src/core/ui/atoms/MineralWavesBackground.tsx`**: Escena SVG fija (`1440x900`) con `mineralFlowRibbon`, `mineralSecondaryWave`, `mineralStroke`, `haloTeal`, `haloPlum`, `haloCobalt`, retícula tenue (`stroke-opacity="0.045"`), corrientes topográficas (`oceanSwellPrimary` 8.5s, `oceanSwellSecondary` 10.5s, morfeo `<animate attributeName="d">` de 7.5s y 9s, `dashFlow` 8s) y anillos orbitales (`svg-orbit-cw` 45s en `1180,210` y `svg-orbit-ccw` 38s en `290,690`).
- **`src/core/ui/atoms/ArchitectPanel.tsx`**: Contenedor polimórfico (`section`, `article`, `div`) con variante `rail="left" | "top" | "none"`.
- **`src/core/ui/molecules/ToastBanner.tsx`**: Notificación flotante en `#13191B` con rombo `#832158` y esquinas `rounded-tl-2xl rounded-br-2xl rounded-tr-sm rounded-bl-sm`.
- **`src/core/ui/organisms/RevolverNavbar.tsx`**: Menú radial flotante `.revolver-dock` con núcleo rotatorio de `72deg`, recámaras `.chamber-1` a `.chamber-5` conectadas a `next/navigation` (`/`, `/lab`, `/quoter`, `/clients`, `/finance`), tooltips `.chamber-label` limpios (`12px 3px 12px 3px`), soporte táctil móvil y control discreto de cierre de sesión (`logoutAction`).
