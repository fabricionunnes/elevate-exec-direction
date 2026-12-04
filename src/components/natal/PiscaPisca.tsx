import { useEffect, useId, useRef, useState, type ReactElement } from "react";
import "./natal.css";

// Pisca-pisca de lâmpadas de vidro pendurado na borda de baixo do elemento pai (que precisa ser relative).
// Cada lâmpada tem uma versão apagada fixa e a acesa (com halo) por cima, que pisca só na opacidade.
const CORES: [string, string, string][] = [
  ["r", "#ff3b2f", "#8a0d06"],
  ["a", "#ffd34d", "#8a6200"],
  ["v", "#3fe07a", "#0b5a26"],
  ["z", "#5ab8ff", "#0b3f7a"],
  ["l", "#ff9a2e", "#7a3a00"],
];
const BULBO = "M-4.6,7 C-5.6,13 -3.6,19.5 0,22 C3.6,19.5 5.6,13 4.6,7 Z";

export const PiscaPisca = ({ offset = 30 }: { offset?: number }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [largura, setLargura] = useState(0);
  // id único por instância: o cabeçalho do celular e o do computador existem juntos (um escondido),
  // e gradiente com id repetido dentro de display:none some no Chrome.
  const u = "nx" + useId().replace(/[^a-zA-Z0-9]/g, "");

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setLargura(Math.round(el.getBoundingClientRect().width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const altura = 16;
  const H = altura * 2 + 34;
  const nCurvas = Math.max(3, Math.round(largura / 190));
  const porCurva = largura < 500 ? 5 : 6;
  const w = largura / nCurvas;
  let d = "";
  for (let i = 0; i < nCurvas; i++) {
    const x0 = i * w;
    d += `${i ? "" : `M${x0},4`} Q${x0 + w / 2},${altura * 2 - 4} ${x0 + w},4 `;
  }
  const lampadas: ReactElement[] = [];
  let n = 0;
  if (largura > 0) {
    for (let i = 0; i < nCurvas; i++) {
      const x0 = i * w;
      for (let k = 1; k <= porCurva; k++) {
        const t = k / (porCurva + 1);
        const x = (1 - t) * (1 - t) * x0 + 2 * (1 - t) * t * (x0 + w / 2) + t * t * (x0 + w);
        const y = (1 - t) * (1 - t) * 4 + 2 * (1 - t) * t * (altura * 2 - 4) + t * t * 4;
        const ang = (Math.atan2(2 * (1 - t) * (altura * 2 - 8) - 2 * t * (altura * 2 - 8), w) * 180) / Math.PI;
        const [id] = CORES[n % CORES.length];
        n++;
        lampadas.push(
          <g key={n} transform={`translate(${x.toFixed(1)},${y.toFixed(1)}) rotate(${(ang * 0.5 + (n % 2 ? 6 : -6)).toFixed(1)})`}>
            <rect x={-3.2} y={-1} width={6.4} height={7} rx={1.4} fill={`url(#${u}soq)`} />
            <path d={BULBO} fill={`url(#${u}d${id})`} />
            <g className="nx-acesa" style={{ ["--d" as string]: `${((n * 0.43) % 2.2).toFixed(2)}s`, ["--t" as string]: `${1.6 + (n % 4) * 0.35}s` }}>
              <circle cx={0} cy={14} r={17} fill={`url(#${u}h${id})`} />
              <path d={BULBO} fill={`url(#${u}b${id})`} />
            </g>
            <path d="M-2.6,9.5 C-3.2,12.5 -2.4,15.5 -1,17" stroke="#fff" strokeWidth={1.1} strokeLinecap="round" fill="none" opacity={0.75} />
          </g>
        );
      }
    }
  }

  return (
    <div ref={ref} aria-hidden className="pointer-events-none absolute inset-x-0 z-30" style={{ bottom: -offset - 16, height: H }}>
      {largura > 0 && (
        <svg width={largura} height={H} viewBox={`0 0 ${largura} ${H}`} style={{ overflow: "visible" }}>
          <defs>
            {CORES.map(([id, viva, escura]) => (
              <g key={id}>
                <radialGradient id={`${u}b${id}`} cx="38%" cy="35%" r="70%">
                  <stop offset={0} stopColor="#fffbe8" />
                  <stop offset={0.25} stopColor={viva} />
                  <stop offset={1} stopColor={escura} />
                </radialGradient>
                <radialGradient id={`${u}d${id}`} cx="40%" cy="35%" r="75%">
                  <stop offset={0} stopColor={viva} stopOpacity={0.55} />
                  <stop offset={1} stopColor={escura} stopOpacity={0.9} />
                </radialGradient>
                <radialGradient id={`${u}h${id}`}>
                  <stop offset={0} stopColor={viva} stopOpacity={0.55} />
                  <stop offset={0.45} stopColor={viva} stopOpacity={0.18} />
                  <stop offset={1} stopColor={viva} stopOpacity={0} />
                </radialGradient>
              </g>
            ))}
            <linearGradient id={`${u}soq`} x1={0} y1={0} x2={1} y2={0}>
              <stop offset={0} stopColor="#0d2416" />
              <stop offset={0.45} stopColor="#2f5a3c" />
              <stop offset={1} stopColor="#0a1c11" />
            </linearGradient>
          </defs>
          <path d={d} fill="none" stroke="#0e1f14" strokeWidth={2.4} strokeLinecap="round" />
          <path d={d} fill="none" stroke="#3c6b4a" strokeWidth={0.8} strokeLinecap="round" opacity={0.7} transform="translate(0,-0.6)" />
          {lampadas}
        </svg>
      )}
    </div>
  );
};

export default PiscaPisca;
