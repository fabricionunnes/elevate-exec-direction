import { useEffect, useMemo, useRef, useState } from "react";
import "./natal.css";

// Árvores de Natal (foto) fixas nas margens laterais, com luzinhas piscando, e neve fina caindo.
// Vai como filho do container principal da página: a margem é medida pela borda esquerda dele.
export const EnfeitesNatal = () => {
  const ref = useRef<HTMLSpanElement>(null);
  const [margem, setMargem] = useState(0);

  useEffect(() => {
    const cont = ref.current?.parentElement;
    if (!cont) return;
    const medir = () => setMargem(Math.max(0, Math.round(cont.getBoundingClientRect().left)));
    medir();
    window.addEventListener("resize", medir);
    return () => window.removeEventListener("resize", medir);
  }, []);

  const flocos = useMemo(
    () =>
      Array.from({ length: 22 }, (_, i) => {
        const r = (k: number) => ((Math.sin(i * 12.9898 + k * 78.233) * 43758.5453) % 1 + 1) % 1;
        return { i, left: r(1) * 100, tam: 4 + r(2) * 5, dur: 10 + r(3) * 10, atraso: r(4) * 18, dx: Math.round(r(5) * 80 - 40) };
      }),
    []
  );

  // árvore: proporção 1151 x 1469 (largura x altura)
  const H = Math.min(320, Math.max(150, margem * 1.75));
  const W = Math.round((H * 1151) / 1469);
  const lado = Math.max(-W * 0.18, (margem - W) / 2);
  const luzes = useMemo(
    () =>
      Array.from({ length: 16 }, (_, i) => {
        const r = (k: number) => ((Math.sin(i * 3.7 + k * 11.1) * 9631.17) % 1 + 1) % 1;
        const v = 0.1 + r(1) * 0.62;
        return { i, v, h: (r(2) * 2 - 1) * (0.08 + v * 0.42) };
      }),
    []
  );

  const arvore = (esq: boolean) => (
    <div className="pointer-events-none fixed bottom-1 z-20" style={{ [esq ? "left" : "right"]: lado, width: W, height: H }}>
      <img src="/natal/arvore.webp" alt="" width={W} height={H} style={{ width: W, height: H }} />
      {luzes.map((l) => (
        <span
          key={l.i}
          className="nx-brilho"
          style={{ left: W / 2 + (esq ? l.h : -l.h) * W - 4, top: l.v * H - 4, width: 8, height: 8, ["--d" as string]: `${((l.i * 0.37 + (esq ? 0 : 1.1)) % 2.2).toFixed(2)}s`, ["--t" as string]: `${(1.6 + (l.i % 4) * 0.4).toFixed(1)}s` }}
        />
      ))}
    </div>
  );

  return (
    <>
      <span ref={ref} aria-hidden className="hidden" />
      {margem >= 60 && (
        <div aria-hidden>
          {arvore(true)}
          {arvore(false)}
        </div>
      )}
      <div aria-hidden className="pointer-events-none fixed inset-0 z-[15] overflow-hidden">
        {flocos.map((f) => (
          <span
            key={f.i}
            className="nx-floco"
            style={{ left: `${f.left}%`, width: f.tam, height: f.tam, animationDuration: `${f.dur}s`, animationDelay: `-${f.atraso}s`, ["--dx" as string]: `${f.dx}px` }}
          />
        ))}
      </div>
    </>
  );
};

export default EnfeitesNatal;
