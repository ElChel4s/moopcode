export function MineralWavesBackground() {
  return (
    <div
      className="fixed inset-0 pointer-events-none z-0 overflow-hidden"
      aria-hidden="true"
    >
      <svg
        className="w-full h-full"
        viewBox="0 0 1440 900"
        preserveAspectRatio="xMidYMid slice"
        xmlns="http://www.w3.org/2000/svg"
      >
        <defs>
          {/* Gradiente principal vibrante de Verde Glaciar -> Azul Cobalto -> Ciruela Borgoña */}
          <linearGradient
            id="mineralFlowRibbon"
            x1="0%"
            y1="85%"
            x2="100%"
            y2="15%"
          >
            <stop offset="0%" stopColor="#0D5C54" stopOpacity="0.34" />
            <stop offset="48%" stopColor="#166088" stopOpacity="0.32" />
            <stop offset="100%" stopColor="#832158" stopOpacity="0.34" />
          </linearGradient>

          {/* Segunda ola cruzada en dirección opuesta */}
          <linearGradient
            id="mineralSecondaryWave"
            x1="100%"
            y1="10%"
            x2="0%"
            y2="90%"
          >
            <stop offset="0%" stopColor="#832158" stopOpacity="0.24" />
            <stop offset="52%" stopColor="#166088" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#0D5C54" stopOpacity="0.26" />
          </linearGradient>

          {/* Trazo continuo de alta nitidez */}
          <linearGradient id="mineralStroke" x1="0%" y1="50%" x2="100%" y2="50%">
            <stop offset="0%" stopColor="#0D5C54" stopOpacity="0.65" />
            <stop offset="50%" stopColor="#166088" stopOpacity="0.62" />
            <stop offset="100%" stopColor="#832158" stopOpacity="0.68" />
          </linearGradient>

          {/* Resplandores ambientales suaves */}
          <radialGradient id="haloTeal" cx="18%" cy="78%" r="46%">
            <stop offset="0%" stopColor="#0D5C54" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#0D5C54" stopOpacity="0" />
          </radialGradient>

          <radialGradient id="haloPlum" cx="85%" cy="22%" r="48%">
            <stop offset="0%" stopColor="#832158" stopOpacity="0.20" />
            <stop offset="100%" stopColor="#832158" stopOpacity="0" />
          </radialGradient>

          <radialGradient id="haloCobalt" cx="52%" cy="48%" r="42%">
            <stop offset="0%" stopColor="#166088" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#166088" stopOpacity="0" />
          </radialGradient>
        </defs>

        {/* Atmósfera cromática de base */}
        <rect width="1440" height="900" fill="url(#haloTeal)" />
        <rect width="1440" height="900" fill="url(#haloPlum)" />
        <rect width="1440" height="900" fill="url(#haloCobalt)" />

        {/* Retícula arquitectónica tenue */}
        <g stroke="#13191B" strokeOpacity="0.045" strokeWidth="1">
          <line x1="160" y1="0" x2="160" y2="900" />
          <line x1="520" y1="0" x2="520" y2="900" />
          <line x1="920" y1="0" x2="920" y2="900" />
          <line x1="1280" y1="0" x2="1280" y2="900" />
          <line x1="0" y1="220" x2="1440" y2="220" />
          <line x1="0" y1="680" x2="1440" y2="680" />
        </g>

        {/* Corriente principal profunda con ondulación real de ola */}
        <g className="svg-wave-primary">
          <path
            d="M -140 760 C 240 560, 440 120, 880 260 C 1220 360, 1340 40, 1580 20 L 1580 340 C 1320 420, 1180 620, 830 460 C 440 310, 240 890, -140 940 Z"
            fill="url(#mineralFlowRibbon)"
          >
            <animate
              attributeName="d"
              dur="7.5s"
              repeatCount="indefinite"
              values="
                M -140 760 C 240 560, 440 120, 880 260 C 1220 360, 1340 40, 1580 20 L 1580 340 C 1320 420, 1180 620, 830 460 C 440 310, 240 890, -140 940 Z;
                M -140 560 C 280 840, 420 380, 860 110 C 1200 -40, 1360 310, 1580 180 L 1580 480 C 1340 240, 1160 520, 810 640 C 420 770, 260 660, -140 790 Z;
                M -140 760 C 240 560, 440 120, 880 260 C 1220 360, 1340 40, 1580 20 L 1580 340 C 1320 420, 1180 620, 830 460 C 440 310, 240 890, -140 940 Z"
            />
          </path>
          <path
            d="M -140 760 C 240 560, 440 120, 880 260 C 1220 360, 1340 40, 1580 20"
            fill="none"
            stroke="url(#mineralStroke)"
            strokeWidth="2.8"
          >
            <animate
              attributeName="d"
              dur="7.5s"
              repeatCount="indefinite"
              values="
                M -140 760 C 240 560, 440 120, 880 260 C 1220 360, 1340 40, 1580 20;
                M -140 560 C 280 840, 420 380, 860 110 C 1200 -40, 1360 310, 1580 180;
                M -140 760 C 240 560, 440 120, 880 260 C 1220 360, 1340 40, 1580 20"
            />
          </path>
          <path
            className="svg-dash-flow"
            d="M -140 940 C 240 890, 440 310, 830 460 C 1180 620, 1320 420, 1580 340"
            fill="none"
            stroke="url(#mineralStroke)"
            strokeWidth="2"
            strokeDasharray="7 9"
          >
            <animate
              attributeName="d"
              dur="7.5s"
              repeatCount="indefinite"
              values="
                M -140 940 C 240 890, 440 310, 830 460 C 1180 620, 1320 420, 1580 340;
                M -140 790 C 260 660, 420 770, 810 640 C 1160 520, 1340 240, 1580 480;
                M -140 940 C 240 890, 440 310, 830 460 C 1180 620, 1320 420, 1580 340"
            />
          </path>
        </g>

        {/* Segunda ola cruzada con cresta opuesta para mayor profundidad y movimiento */}
        <g className="svg-wave-secondary">
          <path
            d="M -120 110 C 340 240, 520 620, 960 480 C 1260 390, 1380 740, 1560 790 L 1560 930 C 1320 840, 1160 620, 880 730 C 480 860, 260 320, -120 290 Z"
            fill="url(#mineralSecondaryWave)"
          >
            <animate
              attributeName="d"
              dur="9s"
              repeatCount="indefinite"
              values="
                M -120 110 C 340 240, 520 620, 960 480 C 1260 390, 1380 740, 1560 790 L 1560 930 C 1320 840, 1160 620, 880 730 C 480 860, 260 320, -120 290 Z;
                M -120 290 C 320 40, 560 390, 940 650 C 1240 790, 1380 460, 1560 580 L 1560 760 C 1340 660, 1180 840, 860 560 C 460 320, 280 540, -120 450 Z;
                M -120 110 C 340 240, 520 620, 960 480 C 1260 390, 1380 740, 1560 790 L 1560 930 C 1320 840, 1160 620, 880 730 C 480 860, 260 320, -120 290 Z"
            />
          </path>
          <path
            d="M -120 110 C 340 240, 520 620, 960 480 C 1260 390, 1380 740, 1560 790"
            fill="none"
            stroke="url(#mineralStroke)"
            strokeWidth="2.2"
          >
            <animate
              attributeName="d"
              dur="9s"
              repeatCount="indefinite"
              values="
                M -120 110 C 340 240, 520 620, 960 480 C 1260 390, 1380 740, 1560 790;
                M -120 290 C 320 40, 560 390, 940 650 C 1240 790, 1380 460, 1560 580;
                M -120 110 C 340 240, 520 620, 960 480 C 1260 390, 1380 740, 1560 790"
            />
          </path>
        </g>

        {/* Anillos de calibración arquitectónica */}
        <g
          className="svg-orbit-cw"
          fill="none"
          stroke="#832158"
          strokeOpacity="0.22"
        >
          <circle
            cx="1180"
            cy="210"
            r="190"
            strokeWidth="1.2"
            strokeDasharray="14 8"
          />
          <circle cx="1180" cy="210" r="135" strokeWidth="0.9" />
        </g>

        <g
          className="svg-orbit-ccw"
          fill="none"
          stroke="#0D5C54"
          strokeOpacity="0.24"
        >
          <circle
            cx="290"
            cy="690"
            r="210"
            strokeWidth="1.2"
            strokeDasharray="10 10"
          />
          <circle cx="290" cy="690" r="150" strokeWidth="0.9" />
        </g>
      </svg>
    </div>
  );
}
