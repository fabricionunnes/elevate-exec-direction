import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import "./natal.css";

// Festão de pinheiro (foto) na borda de cima da grade de indicadores, com laço em cada emenda
// e uma bolinha balançando em cada card. Vai como filho da própria grade (que precisa ser relative).
type Caixa = { x: number; w: number };

export const FestaoIndicadores = () => {
  const ref = useRef<HTMLDivElement>(null);
  const [cards, setCards] = useState<Caixa[]>([]);
  const [largura, setLargura] = useState(0);

  useLayoutEffect(() => {
    const grade = ref.current?.parentElement;
    if (!grade) return;
    grade.classList.add("nx-natal-grid");
    return () => grade.classList.remove("nx-natal-grid");
  }, []);

  useEffect(() => {
    const grade = ref.current?.parentElement;
    if (!grade) return;
    const medir = () => {
      const r0 = grade.getBoundingClientRect();
      const filhos = [...grade.children].filter((k) => !(k as HTMLElement).dataset.nx) as HTMLElement[];
      const topo = filhos[0]?.getBoundingClientRect().top ?? 0;
      // só a primeira linha da grade (no celular a grade quebra em 2 colunas)
      const linha = filhos.filter((k) => Math.abs(k.getBoundingClientRect().top - topo) < 4);
      setLargura(Math.round(r0.width));
      setCards(linha.map((k) => { const r = k.getBoundingClientRect(); return { x: r.left - r0.left, w: r.width }; }));
    };
    medir();
    const ro = new ResizeObserver(medir);
    ro.observe(grade);
    return () => ro.disconnect();
  }, []);

  const brilhos = useMemo(
    () => Array.from({ length: 26 }, (_, i) => ({ x: ((i * 0.6180339) % 1) * 100, y: 10 + ((i * 7) % 14), i })),
    []
  );

  const larguraFestao = cards.length ? cards[cards.length - 1].x + cards[cards.length - 1].w : largura;
  const emendas = cards.length ? [0, ...cards.map((c) => c.x + c.w)] : [];

  return (
    <div ref={ref} data-nx="1" aria-hidden className="pointer-events-none absolute left-0 top-0 z-30" style={{ width: largura || "100%", height: 0 }}>
      {larguraFestao > 0 && (
        <div
          className="absolute"
          style={{
            left: -6, top: -17, width: larguraFestao + 12, height: 34,
            backgroundImage: "url(/natal/festao.webp)", backgroundRepeat: "repeat-x", backgroundSize: "auto 34px",
          }}
        >
          {brilhos.map((b) => (
            <span
              key={b.i}
              className="nx-brilho"
              style={{ left: `${b.x}%`, top: b.y - 4.5, width: 9, height: 9, ["--d" as string]: `${((b.i * 0.37) % 2.2).toFixed(2)}s`, ["--t" as string]: `${(1.6 + (b.i % 4) * 0.4).toFixed(1)}s` }}
            />
          ))}
        </div>
      )}
      {emendas.map((x, i) => (
        <img
          key={`l${i}`}
          src="/natal/laco.webp"
          alt=""
          className="absolute"
          style={{ left: x - 17 + (i === 0 ? 6 : i === emendas.length - 1 ? -6 : 0), top: -20, height: 40, width: "auto", zIndex: 3 }}
        />
      ))}
      {cards.map((c, i) => (
        <div key={`b${i}`} className="nx-bola absolute flex flex-col items-center" style={{ left: c.x + c.w * 0.62, top: 10, zIndex: 2, animationDelay: `${(i * 0.45).toFixed(2)}s` }}>
          <div style={{ width: 1, height: 8 + (i % 3) * 4, background: "linear-gradient(#c9a84c,#8a6d2a)" }} />
          <img src={i % 2 ? "/natal/bola-dourada.webp" : "/natal/bola-vermelha.webp"} alt="" style={{ height: 24, width: "auto" }} />
        </div>
      ))}
    </div>
  );
};

export default FestaoIndicadores;
