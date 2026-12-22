// @ts-nocheck
// Motor do Metas & KPIs 2.0 (16/12/2026). Recebe os dados de uma empresa já preparados e desenha
// as telas de resultado, análise e operação dentro de um elemento. Não usa React por dentro: as
// telas são HTML e SVG montados à mão, com clique tratado por delegação no elemento raiz. Todo
// texto que vem do banco (nomes de pessoa, de indicador e da empresa) é escapado em prepararDados.
const CSS = `.k2{--bg:#F3F5F8;--card:#FFFFFF;--card2:#F8FAFC;--ink:#0B1F33;--mut:#5C6B7A;--line:#E3E8EE;--navy:#082B48;--acc:#F40505;--serie:#0B4F85;--serie2:#9FB3C6;--pre:#7A8794;--good:#0B8A5A;--warn:#A9680A;--bad:#D32B1E;--goodbg:#E5F5EE;--warnbg:#FBF1DC;--badbg:#FCE9E7;--side:#082B48;--sideink:#C9D6E2;--sideact:#FFFFFF;--shadow:0 1px 2px rgba(8,43,72,.06),0 4px 16px rgba(8,43,72,.05)}
.k2[data-tema=dark]{--bg:#0B1118;--card:#131B24;--card2:#182230;--ink:#EAF0F6;--mut:#93A1B0;--line:#243140;--navy:#EAF0F6;--serie:#5AA9E6;--serie2:#4A5B6C;--pre:#8794A1;--good:#4FD28A;--warn:#F2B544;--bad:#FF6B6B;--goodbg:#12301F;--warnbg:#35290F;--badbg:#3A1A18;--side:#0A141E;--sideink:#93A1B0;--shadow:none}
.k2 .num{font-variant-numeric:tabular-nums}
.k2 .top{display:flex;flex-wrap:wrap;align-items:center;gap:12px;padding:0 0 14px;border-bottom:1px solid var(--line);margin-bottom:18px}
.k2 .top h1{font-size:19px;margin:0;font-weight:700;letter-spacing:-.2px}
.k2 .top .sub{color:var(--mut);font-size:12.5px}
.k2 .sp{flex:1}
.k2 .seg{display:inline-flex;background:var(--card);border:1px solid var(--line);border-radius:9px;padding:3px}
.k2 .seg button{border:0;background:none;color:var(--mut);font:inherit;font-size:13px;padding:6px 11px;border-radius:6px;cursor:pointer}
.k2 .seg button.on{background:var(--navy);color:var(--bg);font-weight:600}
.k2[data-tema=dark] .seg button.on{background:#EAF0F6;color:#0B1118}
.k2 .btn{border:1px solid var(--line);background:var(--card);color:var(--ink);font:inherit;font-size:13px;padding:7px 12px;border-radius:9px;cursor:pointer}
.k2 .btn.pri{background:var(--acc);border-color:var(--acc);color:#fff;font-weight:600}
.k2 .mesnav{display:inline-flex;align-items:center;gap:4px;background:var(--card);border:1px solid var(--line);border-radius:9px;padding:3px}
.k2 .mesnav button{border:0;background:none;color:var(--ink);font-size:15px;width:28px;height:28px;border-radius:6px;cursor:pointer}
.k2 .mesnav button:disabled{opacity:.25;cursor:default}
.k2 .mesnav b{font-size:13px;min-width:112px;text-align:center}
.k2 .grid{display:grid;gap:16px}
.k2 .c{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:18px 20px;box-shadow:var(--shadow);min-width:0}
.k2 .c h3{margin:0 0 2px;font-size:13.5px;font-weight:650}
.k2 .c .d{color:var(--mut);font-size:12px;margin:0 0 12px}
.k2 .lbl{font-size:11px;letter-spacing:1.1px;text-transform:uppercase;color:var(--mut);font-weight:600}
.k2 .hero{display:grid;grid-template-columns:1.6fr 1fr;gap:16px}
.k2 .big{font-size:40px;font-weight:750;letter-spacing:-1px;line-height:1.05;margin:6px 0 2px}
.k2 .big small{font-size:15px;font-weight:500;color:var(--mut);letter-spacing:0}
.k2 .pill{white-space:nowrap;flex:none;display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:650;padding:3px 9px;border-radius:99px}
.k2 .pill.good{background:var(--goodbg);color:var(--good)}
.k2 .pill.warn{background:var(--warnbg);color:var(--warn)}
.k2 .pill.bad{background:var(--badbg);color:var(--bad)}
.k2 .pill.neu{background:var(--card2);color:var(--mut);border:1px solid var(--line)}
.k2 .prog{position:relative;height:12px;background:var(--card2);border:1px solid var(--line);border-radius:99px;margin:18px 0 26px}
.k2 .prog i{position:absolute;left:0;top:-1px;bottom:-1px;border-radius:99px;background:var(--serie)}
.k2 .prog u{position:absolute;top:-6px;bottom:-6px;width:2px;background:var(--ink)}
.k2 .prog u span{position:absolute;top:22px;left:50%;transform:translateX(-50%);white-space:nowrap;font-size:11px;color:var(--mut);text-decoration:none}
.k2 .mini{display:grid;grid-template-columns:repeat(4,1fr);gap:0;border-top:1px solid var(--line);margin:0 -20px -18px;}
.k2 .hero .big{font-size:46px}
.k2 .mini div{padding:12px 20px;border-right:1px solid var(--line)}
.k2 .mini div:last-child{border:0}
.k2 .mini b{display:block;font-size:17px;font-weight:700;letter-spacing:-.3px}
.k2 .mini span{font-size:11.5px;color:var(--mut)}
.k2 .al{display:flex;gap:10px;align-items:flex-start;padding:10px 0;border-bottom:1px solid var(--line);cursor:default}
.k2 .al:last-child{border:0}
.k2 .al.clk{cursor:pointer}
.k2 .al.clk:hover b{text-decoration:underline}
.k2 .al .ic{flex:none;width:22px;height:22px;border-radius:6px;display:grid;place-items:center;font-size:12px;font-weight:800}
.k2 .al .ic.bad{background:var(--badbg);color:var(--bad)}
.k2 .al .ic.warn{background:var(--warnbg);color:var(--warn)}
.k2 .al .ic.good{background:var(--goodbg);color:var(--good)}
.k2 .al b{display:block;font-size:13px;font-weight:600}
.k2 .al span{font-size:12px;color:var(--mut)}
.k2 .tiles{display:grid;grid-template-columns:repeat(6,1fr);gap:12px}
.k2 .tile{background:var(--card);border:1px solid var(--line);border-radius:12px;padding:13px 14px;box-shadow:var(--shadow);cursor:pointer;min-width:0}
.k2 .tile:hover{border-color:var(--serie)}
.k2 .tile .v{font-size:20px;font-weight:720;letter-spacing:-.4px;margin:3px 0 1px;white-space:nowrap}
.k2 .dl{font-size:12px;font-weight:600}
.k2 .dl.good{color:var(--good)}
.k2 .dl.bad{color:var(--bad)}
.k2 .dl.neu{color:var(--mut)}
.k2 .tile svg{display:block;margin-top:6px;width:100%}
.k2 .two{display:grid;grid-template-columns:1.7fr 1fr;gap:16px}
.k2 .three{display:grid;grid-template-columns:repeat(3,1fr);gap:16px}
.k2 .four{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}
.k2 .leg{display:flex;gap:16px;flex-wrap:wrap;font-size:12px;color:var(--mut);margin:0 0 6px}
.k2 .leg i{display:inline-block;width:14px;height:0;border-top:2px solid;vertical-align:middle;margin-right:6px}
.k2 .leg i.sq{height:10px;width:10px;border:0;border-radius:2px}
.k2 table{width:100%;border-collapse:collapse;font-size:13px}
.k2 th{font-size:11px;letter-spacing:.9px;text-transform:uppercase;color:var(--mut);font-weight:600;text-align:right;padding:8px 10px;border-bottom:1px solid var(--line);white-space:nowrap;cursor:pointer;user-select:none}
.k2 th:nth-child(-n+2),.k2 td:nth-child(-n+2),.k2 .tl3 th:nth-child(3),.k2 .tl3 td:nth-child(3){text-align:left}
.k2 td{padding:10px;border-bottom:1px solid var(--line);text-align:right;white-space:nowrap}
.k2 tr.rw{cursor:pointer}
.k2 tr.rw:hover td{background:var(--card2)}
.k2 tr:last-child td{border-bottom:0}
.k2 .bar{position:relative;height:8px;background:var(--card2);border-radius:99px;min-width:90px;border:1px solid var(--line)}
.k2 .bar i{position:absolute;left:0;top:-1px;bottom:-1px;border-radius:99px}
.k2 .bar u{position:absolute;top:-4px;bottom:-4px;width:2px;background:var(--ink)}
.k2 .rk{display:flex;align-items:center;gap:10px;padding:8px 0;border-bottom:1px solid var(--line);cursor:pointer}
.k2 .rk:last-of-type{border:0}
.k2 .rk:hover b{text-decoration:underline}
.k2 .rk em{font-style:normal;width:22px;height:22px;border-radius:50%;background:var(--card2);border:1px solid var(--line);display:grid;place-items:center;font-size:11px;font-weight:700;flex:none}
.k2 .rk b{font-weight:600;font-size:13px;flex:1;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.k2 .tip{position:absolute;left:0;top:0;pointer-events:none;background:var(--ink);color:var(--bg);font-size:12px;padding:7px 10px;border-radius:8px;z-index:50;display:none;line-height:1.5;box-shadow:0 6px 20px rgba(0,0,0,.25);white-space:nowrap}
.k2 .tip b{font-weight:700}
.k2 .crumb{font-size:12.5px;color:var(--mut);margin-bottom:12px}
.k2 .crumb a{color:var(--serie);cursor:pointer;text-decoration:none;font-weight:600}
.k2 .antes{box-sizing:border-box;background:var(--card2);border:1px solid var(--line);border-radius:12px;padding:14px 16px;min-width:0}
.k2 .note{background:var(--card2);border:1px dashed var(--line);border-radius:12px;padding:14px 16px;color:var(--mut);font-size:12.5px}
.k2 ul.cob{margin:0;padding-left:18px}
.k2 ul.cob li{margin:6px 0}
.k2 input[type=range]{width:100%;accent-color:var(--serie)}
.k2 .hero{grid-template-columns:1.9fr 1fr}
.k2 .hx{background:linear-gradient(135deg,#082B48 0%,#0E426F 100%);color:#fff;border:0;display:grid;grid-template-columns:1.2fr 1fr;padding:0;overflow:hidden}
.k2[data-tema=dark] .hx{background:linear-gradient(135deg,#0F2236,#163A5C);border:1px solid var(--line)}
.k2 .hx .l{padding:22px 24px 0;display:flex;flex-direction:column}
.k2 .hx .r{padding:22px 24px;background:rgba(255,255,255,.06);border-left:1px solid rgba(255,255,255,.1)}
.k2 .hx .lbl{color:rgba(255,255,255,.68)}
.k2 .hx .big{font-size:52px;color:#fff;margin-top:14px}
.k2 .hx .sub2{color:rgba(255,255,255,.75);font-size:14px}
.k2 .hx .sub2 b{color:#fff}
.k2 .hx .pill{background:#fff}
.k2[data-tema=dark] .hx .pill{background:rgba(0,0,0,.35)}
.k2 .hx .prog{background:rgba(255,255,255,.14);border:0;margin:22px 0 34px}
.k2 .hx .prog i{background:#7CC4FF;top:0;bottom:0}
.k2 .hx .prog u{background:#fff}
.k2 .hx .prog u span{color:rgba(255,255,255,.78)}
.k2 .hx .mini{grid-template-columns:1fr 1fr;border-color:rgba(255,255,255,.12);margin:auto -24px 0}
.k2 .hx .mini div{border-color:rgba(255,255,255,.12);padding:12px 24px;border-right:1px solid rgba(255,255,255,.12)}
.k2 .hx .mini div:nth-child(even){border-right:0}
.k2 .hx .mini div:nth-child(-n+2){border-bottom:1px solid rgba(255,255,255,.12)}
.k2 .hx .mini span{color:rgba(255,255,255,.66)}
.k2 .cen .row{margin:16px 0}
.k2 .cen .t{display:flex;justify-content:space-between;gap:10px;font-size:12.5px;color:rgba(255,255,255,.8)}
.k2 .cen .t b{color:#fff;font-weight:700;white-space:nowrap}
.k2 .cen .tr{position:relative;height:6px;border-radius:9px;background:rgba(255,255,255,.14);margin-top:7px}
.k2 .cen .tr i{position:absolute;left:0;top:0;bottom:0;border-radius:9px}
.k2 .cen .tr u{position:absolute;top:-4px;bottom:-4px;width:2px;background:#fff;left:83.33%}
.k2 .cen .obs{font-size:11px;color:rgba(255,255,255,.6)}
.k2 .cen .vd{margin-top:14px;padding:10px 12px;border-radius:9px;background:rgba(255,255,255,.1);font-size:12.5px;color:rgba(255,255,255,.9)}
.k2 .cen .vd b{color:#fff}
.k2 .sm{font-size:11.5px;color:var(--mut)}
.k2 .wf{display:grid;grid-template-columns:150px 1fr 104px;gap:10px;align-items:center;margin:10px 0;font-size:12.5px}
.k2 .wt{position:relative;height:20px;background:var(--card2);border-radius:4px}
.k2 .wt i{position:absolute;top:0;bottom:0;border-radius:4px}
.k2 .wt i.neu{background:var(--serie2)}
.k2 .wt i.ser{background:var(--serie)}
.k2 .wt i.good,.k2 .gt i.good{background:var(--good)}
.k2 .wt i.bad,.k2 .gt i.bad{background:var(--bad)}
.k2 .wf b,.k2 .gp b{text-align:right;font-weight:650}
.k2 .gp{display:grid;grid-template-columns:130px 1fr 104px;gap:10px;align-items:center;margin:9px 0;font-size:12.5px;cursor:pointer}
.k2 .gp:hover span{text-decoration:underline}
.k2 .gp span{font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.k2 .gt{position:relative;height:14px}
.k2 .gt:before{content:"";position:absolute;left:50%;top:-4px;bottom:-4px;width:1px;background:var(--mut);opacity:.5}
.k2 .gt i{position:absolute;top:0;bottom:0;border-radius:3px}
.k2 .chips{display:flex;flex-wrap:wrap;gap:6px}
.k2 .chip{font-size:12px;padding:4px 9px;border-radius:99px;border:1px solid var(--line);color:var(--mut);cursor:pointer;white-space:nowrap}
.k2 .chip.on{border-color:var(--good);color:var(--good);background:var(--goodbg);font-weight:600}
.k2 .ct{margin:14px 0}
.k2 .ct .t{display:flex;justify-content:space-between;gap:10px;font-size:12.5px;margin-bottom:6px}
.k2 #tela .c,.k2 #tela .tile{animation:k2up .4s cubic-bezier(.2,.7,.2,1) both}
.k2 #tela .grid>*:nth-child(2) .tile,.k2 #tela .grid>*:nth-child(2){animation-delay:.05s}
.k2 #tela .grid>*:nth-child(3) .c{animation-delay:.1s}
.k2 #tela .grid>*:nth-child(4) .c{animation-delay:.15s}
.k2 .fx{flex:1;min-width:150px;background:var(--card2);border:1px solid var(--line);border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:4px}
.k2 .fx b{font-size:24px;font-weight:750;letter-spacing:-.5px}
.k2 .fa{flex:0 0 132px;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:6px;padding:0 8px;text-align:center}
.k2 .fa span{font-size:11.5px;color:var(--mut);line-height:1.3}
.k2 .fa i{width:100%;height:2px;background:var(--serie2);position:relative}
.k2 .fa i:after{content:"";position:absolute;right:-1px;top:-4px;border:5px solid transparent;border-left-color:var(--serie2)}
.k2 .stk{display:flex;gap:2px;height:30px;margin:4px 0 14px}
.k2 .stk i{border-radius:4px;min-width:3px}
.k2 .lg{display:flex;align-items:center;gap:8px;padding:7px 0;border-bottom:1px solid var(--line);font-size:12.5px}
.k2 .lg:last-of-type{border:0}
.k2 .lg i{width:10px;height:10px;border-radius:2px;flex:none}
.k2 .lg span{flex:1;color:var(--mut)}
.k2 .lg b{font-weight:650}
.k2 .lg em{font-style:normal;color:var(--mut);min-width:40px;text-align:right}
.k2 .hm{display:grid;gap:3px;align-items:center;min-width:560px}
.k2 .hd{font-size:10.5px;color:var(--mut);text-align:center}
.k2 .hn{font-size:12.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;cursor:pointer}
.k2 .hn:hover{text-decoration:underline}
.k2 .hc{display:block;height:20px;border-radius:4px;background:var(--serie)}
.k2 .hc.z{background:var(--serie2)}
.k2 .hc.no{background:var(--badbg);box-shadow:inset 0 0 0 1px var(--bad)}
.k2 .hc.hj{background:none;outline:1.5px dashed var(--warn);outline-offset:-1.5px}
.k2 .hc.sb,.k2 .hc.fu{background:var(--card2);box-shadow:inset 0 0 0 1px var(--line)}
.k2 .pd{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 0;border-bottom:1px solid var(--line)}
.k2 .pd:last-child{border:0}
.k2 .pd b{display:block;font-size:13px;font-weight:600}
.k2 .pd span{font-size:12px;color:var(--mut)}
.k2 .tv{container-type:inline-size;aspect-ratio:16/9;background:radial-gradient(120% 120% at 0% 0%,#123A5E 0%,#061726 60%);border-radius:14px;color:#fff;overflow:hidden;box-shadow:var(--shadow)}
.k2 .tv:fullscreen{border-radius:0;aspect-ratio:auto}
.k2 .tvw{font-size:1.32cqw;height:100%;display:flex;flex-direction:column;padding:2em 2.4em 1.4em}
.k2 .tvh{display:flex;justify-content:space-between;align-items:center;margin-bottom:1.2em}
.k2 .tvh b{display:block;font-size:1.5em;letter-spacing:.12em}
.k2 .tvh span{font-size:1em;opacity:.7}
.k2 .tck{font-size:2.6em;font-weight:700;letter-spacing:-.02em}
.k2 .tvb{flex:1;display:grid;grid-template-columns:1fr 1.75fr 1fr;gap:1.6em;min-height:0}
.k2 .tvb>div{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.08);border-radius:1.1em;padding:1.3em 1.4em;min-width:0;overflow:hidden}
.k2 .tvb h4{margin:0 0 .8em;font-size:.85em;letter-spacing:.16em;text-transform:uppercase;opacity:.65;font-weight:600}
.k2 .tv1{text-align:center;display:flex;flex-direction:column;align-items:center}
.k2 .tv1 svg{width:62%;margin-bottom:.4em}
.k2 .tvn{font-size:2.3em;font-weight:800;letter-spacing:-.03em;line-height:1.1}
.k2 .tvs{font-size:1em;opacity:.7}
.k2 .tvk{display:grid;grid-template-columns:1fr 1fr;gap:.8em;width:100%;margin-top:auto}
.k2 .tvk div{background:rgba(255,255,255,.07);border-radius:.7em;padding:.6em .4em}
.k2 .tvk b{display:block;font-size:1.15em}
.k2 .tvk span{font-size:.8em;opacity:.7}
.k2 .tvr{display:grid;grid-template-columns:1.9em minmax(0,8em) 1fr 5.8em 2.8em;gap:.7em;align-items:center;padding:.48em 0;font-size:1.05em}
.k2 .tvr em{font-style:normal;width:1.9em;height:1.9em;border-radius:50%;background:rgba(255,255,255,.1);display:grid;place-items:center;font-weight:800;font-size:.85em}
.k2 .tvr em.p1{background:#F5C451;color:#3A2A00}
.k2 .tvr em.p2{background:#C9D3DD;color:#1F2A35}
.k2 .tvr em.p3{background:#D9966A;color:#3A1D08}
.k2 .tvr span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:600}
.k2 .tvr div{height:.6em;border-radius:99px;background:rgba(255,255,255,.1)}
.k2 .tvr div i{display:block;height:100%;border-radius:99px;background:#7CC4FF}
.k2 .tvr b{text-align:right;font-weight:700}
.k2 .tvr u{text-decoration:none;text-align:right;opacity:.7;font-size:.9em}
.k2 .tvp{height:.6em;border-radius:99px;background:rgba(255,255,255,.12);margin:.8em 0 1em}
.k2 .tvp i{display:block;height:100%;border-radius:99px;background:#6EE7A8}
.k2 .tvl{display:flex;justify-content:space-between;gap:.6em;padding:.42em 0;border-top:1px solid rgba(255,255,255,.08);font-size:.98em}
.k2 .tvl span{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:.85}
.k2 .tvl b{font-weight:700}
.k2 .tvf{margin-top:1em;font-size:1.05em;opacity:.9;text-align:center}
.k2{position:relative;color:var(--ink);font:14px/1.45 Inter,-apple-system,"Segoe UI",Helvetica,Arial,sans-serif;-webkit-font-smoothing:antialiased;--neu:#5C6B7A;--neubg:#F8FAFC;min-width:0}
.k2[data-tema=dark]{--neu:#93A1B0;--neubg:#182230}
.k2 *{box-sizing:border-box}
.k2 ul.cob{list-style:disc}
.k2 u{text-decoration:none}
.k2 button:disabled{cursor:default}
.k2 .btn.pri:hover{filter:brightness(.94)}
.k2 .mesnav b{white-space:nowrap}
.k2 .perw{position:relative;display:inline-flex}
.k2 .mesnav .perbt{width:auto;padding:0 8px;display:inline-flex;align-items:center;gap:6px;font:inherit}
.k2 .mesnav .perbt:hover{background:var(--card2)}
.k2 .mesnav .perbt b{min-width:96px;font-size:13px}
.k2 .mesnav .perbt i{font-style:normal;font-size:10px;color:var(--mut)}
.k2 .perpop{position:absolute;top:calc(100% + 6px);right:0;z-index:40;width:276px;background:var(--card);border:1px solid var(--line);border-radius:12px;box-shadow:0 14px 36px rgba(8,43,72,.2);padding:10px;text-align:left}
.k2 .perpop .perl{font-size:10.5px;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--mut);padding:2px 2px 6px}
.k2 .perpop .pero{display:grid;grid-template-columns:1fr 1fr;gap:5px;margin-bottom:10px}
.k2 .perpop .pero button{border:1px solid var(--line);background:var(--card);color:var(--ink);font:inherit;font-size:12.5px;padding:7px 9px;border-radius:8px;cursor:pointer;text-align:left}
.k2 .perpop .pero button:hover{background:var(--card2)}
.k2 .perpop .pero button.on{background:var(--navy);border-color:var(--navy);color:var(--bg);font-weight:600}
.k2 .perpop .perd{display:grid;grid-template-columns:1fr 1fr;gap:6px}
.k2 .perpop label{display:grid;gap:3px;font-size:11px;color:var(--mut);min-width:0}
.k2 .perpop input{font:inherit;font-size:12.5px;padding:6px 6px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--ink);width:100%;min-width:0;box-sizing:border-box}
.k2[data-tema=dark] .perpop input{color-scheme:dark}
.k2 .perpop .perap{width:100%;margin-top:8px;border:0;background:var(--acc);color:#fff;font:inherit;font-size:13px;font-weight:600;padding:8px;border-radius:8px;cursor:pointer}
.k2 .perpop .perm{font-size:11.5px;color:var(--bad);padding-top:6px}
.k2 .perpop .perm:empty{display:none}
.k2[data-w=sm] .perpop{right:auto;left:0;max-width:calc(100vw - 32px)}
.k2 .seg{flex-wrap:wrap}
.k2 .seg button{white-space:nowrap;max-width:190px;overflow:hidden;text-overflow:ellipsis}
.k2 .four{grid-template-columns:repeat(auto-fit,minmax(150px,1fr))}
.k2 .tiles{grid-template-columns:repeat(auto-fill,minmax(160px,1fr))}
.k2[data-w=md] .hero,.k2[data-w=sm] .hero,.k2[data-w=md] .two,.k2[data-w=sm] .two,.k2[data-w=md] .three,.k2[data-w=sm] .three{grid-template-columns:1fr !important}
.k2[data-w=sm] .hx{grid-template-columns:1fr}.k2[data-w=sm] .hx .r{border-left:0}
.k2[data-w=sm] .hx .big{font-size:38px}.k2[data-w=sm] .big{font-size:30px}
.k2[data-w=sm] .tiles{grid-template-columns:repeat(2,1fr)}
.k2[data-w=sm] .four{grid-template-columns:repeat(2,1fr) !important}
.k2[data-w=sm] .wf{grid-template-columns:104px 1fr 84px}.k2[data-w=sm] .gp{grid-template-columns:96px 1fr 84px}
.k2[data-w=sm] .c{padding:16px 14px}.k2[data-w=sm] .hx{padding:0}
.k2[data-w=sm] .c:not(.hx)>.mini{margin-left:-14px;margin-right:-14px;margin-bottom:-16px}.k2[data-w=sm] .c:not(.hx)>.mini div{padding:12px 14px}
.k2[data-w=sm] .top h1{font-size:17px}.k2[data-w=sm] .top .sp{display:none}.k2[data-w=sm] .top>div:first-child{flex:1 0 100%}
.k2[data-w=md] .fa,.k2[data-w=sm] .fa{flex:1 0 100%;padding:8px 0}.k2[data-w=md] .fa i,.k2[data-w=sm] .fa i{display:none}
.k2[data-w=sm] .tvw{font-size:1.9cqw}
.k2 .tvr{grid-template-columns:1.9em minmax(0,13em) 1fr 5.8em 3em}
.k2 .tvl b{white-space:nowrap;flex:none}
.k2 .tvk b{white-space:nowrap}
@keyframes k2up{from{opacity:0;transform:translateY(8px)}}
@media(prefers-reduced-motion:reduce){.k2 #tela .c,.k2 #tela .tile{animation:none}}
`;
if (typeof document !== "undefined" && !document.getElementById("k2-css")) { const s = document.createElement("style"); s.id = "k2-css"; s.textContent = CSS; document.head.appendChild(s) }


const escH = (s: any) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const semAcento = (s: string) => (s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

/** Transforma o retorno da RPC kpis2_dados no formato que o motor usa.
 *  o.unidade / o.time / o.setor / o.pessoa recortam por cadastro do vendedor; o.rotulo é o texto do recorte; o.feriado(iso) diz se o dia é feriado. */
export function prepararDados(b: any, o: any = {}): any {
  const cfg = b.cfg || {}, feriado = o.feriado || (() => false);
  const util = (iso) => { const w = new Date(iso + "T12:00").getDay(); if (w === 6 && !cfg.sab) return false; if (w === 0 && !cfg.dom) return false; if (!cfg.fer && feriado(iso)) return false; return true };
  const diasUteisMes = (m) => { const y = +m.slice(0, 4), n = +m.slice(5); let c = 0; const t = new Date(y, n, 0).getDate(); for (let d = 1; d <= t; d++) if (util(m + "-" + String(d).padStart(2, "0"))) c++; return { uteis: c, total: t } };
  const filtrado = !!(o.unidade || o.time || o.setor || o.pessoa);
  const noRec = (p) => (!o.unidade || p.unidade === o.unidade) && (!o.time || p.time === o.time) && (!o.setor || p.setor === o.setor) && (!o.pessoa || p.id === o.pessoa);
  const lider = new Set((b.setores || []).filter((s) => /lideran|caixa/.test(semAcento(s.nome))).map((s) => s.id));
  const caixa = new Set((b.setores || []).filter((s) => /caixa/.test(semAcento(s.nome))).map((s) => s.id));
  const ehLider = (p) => !!p && !!p.setor && lider.has(p.setor);
  const comLanc = new Set(b.diario.map((r) => r[1]));
  const todas = b.pessoas || [];
  const pessoas = todas.filter((p) => (p.ativo || comLanc.has(p.id)) && noRec(p));
  const idx = new Map(pessoas.map((p, i) => [p.id, i]));
  const kpisB = (b.kpis || []).filter((k) => !filtrado || ((!k.unidade || !o.unidade || k.unidade === o.unidade) && (!k.time || !o.time || k.time === o.time) && (!k.pessoa || !o.pessoa || k.pessoa === o.pessoa)));
  const chave = new Map(kpisB.map((k, i) => [k.id, "k" + i]));
  const dias = {}, sp = {}, mesesTot = {};
  kpisB.forEach((k) => { const c = chave.get(k.id); dias[c] = {}; sp[c] = {}; mesesTot[c] = {} });
  for (const [d, pid, kid, val] of b.diario) {
    const c = chave.get(kid); if (!c) continue; const i = idx.get(pid); if (filtrado && i == null) continue;
    const v = +val || 0; dias[c][d] = (dias[c][d] || 0) + v;
    if (i != null) { (sp[c][i] = sp[c][i] || {})[d] = ((sp[c][i] || {})[d] || 0) + v }
    if (filtrado) { const m = d.slice(0, 7); mesesTot[c][m] = (mesesTot[c][m] || 0) + v }
  }
  if (!filtrado) for (const [m, kid, t] of b.mensal || []) { const c = chave.get(kid); if (c) mesesTot[c][m] = +t || 0 }
  // metas: mesmas regras do painel clássico (nível "Meta", vendedor > equipe > unidade > empresa)
  const porMesKpi = new Map();
  for (const r of b.metas || []) { const key = r[0] + "|" + r[1]; let l = porMesKpi.get(key); if (!l) porMesKpi.set(key, (l = [])); l.push({ nivel: r[2], v: +r[3] || 0, un: r[4], ti: r[5], pe: r[6] }) }
  const nivel = (l) => { if (!l.length) return null; const m = l.find((x) => x.nivel === "Meta"); return (m || l[0]).v };
  const somaNivel = (l) => { if (!l.length) return null; const temMeta = l.some((x) => x.nivel === "Meta"); const n0 = temMeta ? "Meta" : l[0].nivel; return l.filter((x) => x.nivel === n0).reduce((s, x) => s + x.v, 0) };
  const ativosNaoLider = (f) => Math.max(todas.filter((p) => p.ativo && !ehLider(p) && f(p)).length, 1);
  const escala = (k, m, v) => { if (v == null) return null; if (k.periodo === "daily") { const d = diasUteisMes(m); return v * (d.uteis || d.total) } if (k.periodo === "weekly") return v * Math.ceil(diasUteisMes(m).total / 7); return v };
  // igual ao painel clássico: a meta da empresa soma só as metas de vendedor ATIVO
  const idsRec = new Set(pessoas.filter((p) => p.ativo).map((p) => p.id));
  const metaEmpresa = (k, m) => {
    const l = porMesKpi.get(m + "|" + k.id) || [];
    const emp = l.filter((x) => !x.un && !x.ti && !x.pe);
    let v = null;
    if (o.pessoa || o.setor) {
      // vendedor ou setor: a meta do recorte é a soma da meta de cada vendedor dele (já na escala do mês)
      let s = null; pessoas.forEach((p) => { const x = metaPessoa(k, m, p); if (x != null) s = (s || 0) + x }); return s;
    }
    if (filtrado) {
      if (o.time) v = nivel(l.filter((x) => x.ti === o.time && !x.pe));
      if (v == null && o.unidade && !o.time) v = nivel(l.filter((x) => x.un === o.unidade && !x.ti && !x.pe));
      if (v == null) v = somaNivel(l.filter((x) => x.pe && idsRec.has(x.pe)));
    } else if (k.unidade && !k.time && !k.pessoa) {
      // indicador que pertence a uma unidade: vale a meta da unidade dele, nunca a soma das outras
      v = nivel(l.filter((x) => x.un === k.unidade && !x.ti && !x.pe));
      if (v == null) v = nivel(emp);
      if (v == null && +k.meta > 0) v = +k.meta;
    } else {
      v = somaNivel(l.filter((x) => x.pe && idsRec.has(x.pe)));
      if (v == null) v = nivel(emp);
      if (v == null) v = somaNivel(l.filter((x) => x.un && !x.ti && !x.pe));
      if (v == null) v = somaNivel(l.filter((x) => x.ti && !x.pe));
      if (v == null && +k.meta > 0) v = +k.meta;
    }
    return escala(k, m, v);
  };
  const metaPessoa = (k, m, p) => {
    const l = porMesKpi.get(m + "|" + k.id) || [];
    let v = nivel(l.filter((x) => x.pe === p.id));
    if (v == null) {
      if (ehLider(p) || !p.ativo) return null;
      if (p.time) { const t = nivel(l.filter((x) => x.ti === p.time && !x.pe)); if (t != null) v = t / ativosNaoLider((q) => q.time === p.time) }
      if (v == null && p.unidade) { const u = nivel(l.filter((x) => x.un === p.unidade && !x.ti && !x.pe)); if (u != null) v = u / ativosNaoLider((q) => q.unidade === p.unidade) }
      if (v == null) { const e = nivel(l.filter((x) => !x.un && !x.ti && !x.pe)); const base = e != null ? e : +k.meta > 0 ? +k.meta : null; if (base != null) v = base / ativosNaoLider(() => true) }
    }
    return escala(k, m, v);
  };
  const hoje = b.hoje, mesAtual = hoje.slice(0, 7), mesMin = (b.ini_diario || hoje).slice(0, 7);
  // o primeiro mês com lançamento diário serve só de base de comparação; a navegação começa no seguinte
  const mesesNav = []; { let y = +mesMin.slice(0, 4), n = +mesMin.slice(5); for (;;) { const s = y + "-" + String(n).padStart(2, "0"); mesesNav.push(s); if (s >= mesAtual) break; n++; if (n > 12) { n = 1; y++ } } }
  const mesesHist = new Set(mesesNav); kpisB.forEach((k) => Object.keys(mesesTot[chave.get(k.id)]).forEach((m) => mesesHist.add(m)));
  const metasMes = {};
  kpisB.forEach((k) => { const c = chave.get(k.id); metasMes[c] = {}; mesesHist.forEach((m) => { const v = metaEmpresa(k, m); if (v) metasMes[c][m] = v }) });
  const vend = pessoas.map((p) => { const meta = {}; kpisB.forEach((k) => { const c = chave.get(k.id); mesesNav.forEach((m) => { const v = metaPessoa(k, m, p); if (v) (meta[c] = meta[c] || {})[m] = v }) }); return { id: p.id, n: escH(p.nome), meta, ativo: !!p.ativo, fora: !!p.fora_ranking || caixa.has(p.setor), foraCobranca: !!p.fora_cobranca } });
  const inv = (k) => /devolu|cancel|perd|churn|nao faturad|inadimpl|reclama|no.?show|falta|estorno|desqualific/.test(semAcento(k.nome));
  const kpis = kpisB.map((k) => ({ k: chave.get(k.id), id: k.id, n: escH(k.nome), nb: semAcento(k.nome), t: k.tipo === "monetary" ? "R$" : "n", principal: !!k.principal, inv: inv(k) }));
  let mains = kpis.filter((k) => k.principal);
  if (!mains.length) mains = kpis.filter((k) => k.t === "R$").slice(0, 1);
  if (!mains.length) mains = kpis.slice(0, 1);
  // meta principal que abre o painel: a que tem meta ou lançamento recente; no empate, a de valor em R$
  const recente = (k) => { const d = dias[k.k] || {}; for (const x in d) if (x.slice(0, 7) >= (mesesNav[mesesNav.length - 2] || mesAtual) && d[x] > 0) return 1; return 0 };
  const nota = (k) => ((metasMes[k.k] || {})[mesAtual] ? 2 : 0) + recente(k) + (k.t === "R$" ? 0.5 : 0);
  const main = mains.length ? [...mains].sort((x, y) => nota(y) - nota(x))[0].k : null;
  const hist = filtrado ? [] : (b.historico || []).map((h) => ({ m: String(h.month_year || "").slice(0, 7), v: +h.revenue || 0, n: h.sales_count == null ? null : +h.sales_count, pre: !!h.is_pre_unv, meta: h.target_revenue == null ? null : +h.target_revenue })).filter((h) => /^\d{4}-\d{2}$/.test(h.m)).sort((x, y) => (x.m < y.m ? -1 : 1));
  return { hist, temHist: (b.historico || []).length > 0, empresa: escH(b.empresa || ""), hoje, mesMin, mesNav: mesesNav[1] || mesesNav[0], kpis, mains: mains.map((k) => k.k), main, vend, dias, sp, mesesTot, metasMes, util, filtrado, recorte: escH(o.rotulo || ""), soUm: !!o.pessoa };
}

/** Monta o painel dentro de `root`. opts: { inicial:{tela,mes,main}, onTela(tela,info), onLancar() } */
export function montarKpis2(root: any, D: any, opts: any = {}): any {
  root.classList.add("k2");
  const tema = () => { root.dataset.tema = document.documentElement.classList.contains("dark") ? "dark" : "light"; const w = root.clientWidth || 1200; root.dataset.w = w < 640 ? "sm" : w < 1020 ? "md" : "lg" };
  tema();
  if (!D.kpis.length || !D.main) {
    root.innerHTML = '<div class="note">Esta empresa ainda não tem indicador ativo. Cadastre os indicadores em Configuração pra o painel aparecer.</div>';
    return { ir() {}, estado: () => ({}), destruir() { root.innerHTML = "" }, erro: () => null, telas: () => [] };
  }
  root.innerHTML = '<div id="topo"></div><div id="tela"></div><div class="tip" id="tip"></div>';
  const ini = opts.inicial || {};
  const S: any = { tela: ini.tela || "visao", mes: ini.mes && ini.mes >= D.mesNav && ini.mes <= D.hoje.slice(0, 7) ? ini.mes : D.hoje.slice(0, 7), vend: null, kpi: null, ord: "real", sim: null };
  let MAIN = ini.main && D.mains.includes(ini.main) ? ini.main : D.main;
  let P: any = {}, erro: any = null;
  const MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  const $ = (s) => root.querySelector(s);
  const kp = (k) => D.kpis.find((x) => x.k === k);
  const mon = (k) => k === "ticket" || (kp(k) || {}).t === "R$";
  const nm = () => kp(MAIN).n;
  const fMoney = (v) => { const a = Math.abs(v), s = v < 0 ? "-" : ""; return a >= 1e6 ? s + "R$ " + (a / 1e6).toFixed(2).replace(".", ",") + " mi" : a >= 1e4 ? s + "R$ " + (a / 1e3).toFixed(1).replace(".", ",") + " mil" : s + "R$ " + Math.round(a).toLocaleString("pt-BR") };
  const fN = (v) => { const a = Math.abs(v || 0); return (a > 0 && a < 10 && Math.round(a) !== a ? (v).toFixed(1).replace(".", ",") : Math.round(v || 0).toLocaleString("pt-BR")) };
  const fR = (v) => (mon(MAIN) ? fMoney(v || 0) : fN(v));
  const fRf = (v) => (mon(MAIN) ? "R$ " + (v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : fN(v));
  const fP = (v) => (v == null || !isFinite(v) ? "–" : Math.round(v) + "%");
  const fK = (k, v) => (mon(k) ? fMoney(v || 0) : fN(v));
  const dd = (s) => s.slice(8) + "/" + s.slice(5, 7);
  const mesLbl = (m) => { if (ehPer(m)) { const p = per(m), dt = p.ini === p.fim ? dC(p.ini) : dC(p.ini) + " a " + dC(p.fim), pr = PRE().find((x) => x[1] === m); return pr ? pr[0] + " · " + dt : dt } const n = +m.slice(5), y = m.slice(0, 4); return MES[n - 1][0].toUpperCase() + MES[n - 1].slice(1) + " " + y };
  // Período (Fabrício, 16/12/2026: "tem que ter um lugar pra filtrar por data, período... hoje, essa semana,
  // semana passada"). S.mes guarda "AAAA-MM" (mês) ou "AAAA-MM-DD~AAAA-MM-DD" (intervalo). No intervalo o dia
  // de hoje CONTA no realizado (quem escolhe "Hoje" quer ver hoje); no mês continua valendo só dia fechado.
  // A meta do intervalo é a meta do mês proporcional aos dias úteis que caem nele.
  const ehPer = (m) => m.length > 7;
  const iso = (dt) => dt.getFullYear() + "-" + String(dt.getMonth() + 1).padStart(2, "0") + "-" + String(dt.getDate()).padStart(2, "0");
  const maisDias = (d, n) => { const dt = new Date(d + "T12:00"); dt.setDate(dt.getDate() + n); return iso(dt) };
  const mkPer = (a, b) => a + "~" + b;
  const per = (m) => (ehPer(m) ? { ini: m.slice(0, 10), fim: m.slice(11) } : { ini: m + "-01", fim: m + "-" + String(new Date(+m.slice(0, 4), +m.slice(5), 0).getDate()).padStart(2, "0") });
  const den = (m) => { if (!ehPer(m)) return (d) => d.startsWith(m); const p = per(m); return (d) => d >= p.ini && d <= p.fim };
  const nDias = (m) => { const p = per(m); return Math.round((new Date(p.fim + "T12:00").getTime() - new Date(p.ini + "T12:00").getTime()) / 864e5) + 1 };
  const okPer = (m) => { if (typeof m !== "string") return false; if (!ehPer(m)) return /^\d{4}-\d\d$/.test(m) && m >= D.mesNav && m <= D.hoje.slice(0, 7);
    if (!/^\d{4}-\d\d-\d\d~\d{4}-\d\d-\d\d$/.test(m)) return false; const p = per(m); return p.ini <= p.fim && p.ini >= D.mesNav + "-01" && p.ini <= D.hoje && nDias(m) <= 400 };
  const navPer = (m, s) => { if (!ehPer(m)) return s < 0 ? prevMes(m) : nextMes(m); const p = per(m), n = nDias(m) * s; return mkPer(maisDias(p.ini, n), maisDias(p.fim, n)) };
  const PRE = () => { const h = D.hoje, seg = maisDias(h, -((new Date(h + "T12:00").getDay() + 6) % 7)), ma = h.slice(0, 7);
    return [["Hoje", mkPer(h, h)], ["Ontem", mkPer(maisDias(h, -1), maisDias(h, -1))], ["Esta semana", mkPer(seg, maisDias(seg, 6))], ["Semana passada", mkPer(maisDias(seg, -7), maisDias(seg, -1))],
      ["Últimos 7 dias", mkPer(maisDias(h, -6), h)], ["Últimos 30 dias", mkPer(maisDias(h, -29), h)], ["Este mês", ma], ["Mês passado", prevMes(ma)]].filter((x) => okPer(x[1])) };
  const dC = (d) => d.slice(8) + "/" + d.slice(5, 7) + (d.slice(0, 4) !== D.hoje.slice(0, 4) ? "/" + d.slice(2, 4) : "");
  const tx = (h) => (ehPer(S.mes) ? String(h).replace(/\u2060mês/g, "período").replace(/\u2060Mês/g, "Período") : String(h).replace(/\u2060/g, ""));
  // período de comparação: o mesmo tamanho logo antes (um dia só compara com o dia útil anterior)
  const prevM = (m) => { if (!ehPer(m)) return prevMes(m); const p = per(m), n = nDias(m); if (n === 1) { let d = maisDias(p.ini, -1), i = 0; while (!D.util(d) && i++ < 10) d = maisDias(d, -1); return mkPer(d, d) } return mkPer(maisDias(p.ini, -n), maisDias(p.fim, -n)) };
  const metaPer = (g, m) => { if (!g) return null; if (!ehPer(m)) return g[m] || null; const q = {}; du(m).forEach((d) => { const mm = d.slice(0, 7); q[mm] = (q[mm] || 0) + 1 }); let t = 0; for (const mm in q) { const tot = du(mm).length; if (g[mm] && tot) t += (g[mm] * q[mm]) / tot } return t || null };
  const prevMes = (m) => { let y = +m.slice(0, 4), n = +m.slice(5) - 1; if (!n) { n = 12; y-- } return y + "-" + String(n).padStart(2, "0") };
  const nextMes = (m) => { let y = +m.slice(0, 4), n = +m.slice(5) + 1; if (n > 12) { n = 1; y++ } return y + "-" + String(n).padStart(2, "0") };
  const duC = {};
  function du(m) { if (duC[m]) return duC[m]; const p = per(m), o = []; for (let d = p.ini, i = 0; d <= p.fim && i < 800; d = maisDias(d, 1), i++) if (D.util(d)) o.push(d); return (duC[m] = o) }
  const atual = (m) => { const p = per(m); return p.ini <= D.hoje && p.fim >= D.hoje };
  if (ini.mes && okPer(ini.mes)) S.mes = ini.mes;
  const src = (k, v) => (v == null ? D.dias[k] || {} : (D.sp[k] || {})[v] || {});
  const soma = (o, f) => { let a = 0; for (const d in o) if (f(d)) a += o[d]; return a };
  function papeis() {
    const m = mon(MAIN), cand = (tipo) => D.kpis.filter((x) => x.k !== MAIN && x.t === tipo);
    const acha = (tipo, regras, nao) => { const l = cand(tipo).filter((x) => !(nao && nao.test(x.nb))); for (const re of regras) { const k = l.find((x) => re.test(x.nb)); if (k) return k.k } return null };
    P = { vendas: m ? acha("n", [/^vendas$/, /^vendas (realizadas|concluidas)$/, /^fechamentos?$/, /^fechou$/, /^planos vendidos$/, /^vendas\b/], /via |perd|cancel|adiciona/) : null,
      atend: acha("n", [/^atendimentos$/, /^atendimentos\b/, /atendimentos$/]),
      orc: m ? acha("R$", [/orcamento/, /valor em proposta/], /abert|pendent/) : null,
      pnf: m ? acha("R$", [/nao faturad/]) : null, dev: m ? acha("R$", [/devolu/]) : null };
  }
  const temFunil = () => !!(P.orc && P.atend);
  const CC = new Map();
  function calc(m, v, k = MAIN) {
    const ck = m + "|" + v + "|" + k, cc = CC.get(ck); if (cc) return cc;
    const dias = du(m), cur = atual(m), o = src(k, v), dn = den(m), hc = ehPer(m), lim = (d) => (hc ? d <= D.hoje : d < D.hoje);
    const pass = cur ? dias.filter(lim) : dias; // dias úteis fechados (hoje não conta)
    const real = soma(o, dn), fech = cur ? soma(o, (d) => dn(d) && lim(d)) : real;
    const meta = metaPer(v == null ? D.metasMes[k] : (D.vend[v].meta || {})[k], m);
    const rest = dias.length - pass.length, ritmo = pass.length ? fech / pass.length : 0;
    const proj = cur ? (hc ? Math.max(ritmo * dias.length, real) : ritmo * dias.length) : real;
    // comparação justa: mês anterior até o mesmo número de dias úteis (ou inteiro, se o mês já fechou)
    const pm = prevM(m), pdn = den(pm), pd = du(pm).slice(0, pass.length), corte = pd.length ? pd[pd.length - 1] : null, po = src(k, v);
    let temPrev = false; for (const d in po) if (pdn(d)) { temPrev = true; break }
    const prev = !temPrev || per(pm).ini < D.mesMin + "-01" ? null : cur ? (corte ? soma(po, (d) => pdn(d) && d <= corte) : null) : soma(po, pdn);
    let ult = null; for (const d in o) if (dn(d) && o[d] > 0 && (!ult || d > ult)) ult = d;
    const sem = cur ? dias.filter((d) => lim(d) && (!ult || d > ult)).length : 0;
    const oc = src(k, null), ex = new Set(dias); for (const d in oc) if (dn(d) && oc[d] > 0) ex.add(d);
    const eixo = [...ex].sort();
    const r = { dias, pass, eixo, real, fech, meta, rest, ritmo, proj, prev, ult, sem, cur,
      esp: meta ? (meta * pass.length) / dias.length : null, nec: meta && rest ? Math.max(0, meta - fech) / rest : 0,
      pRit: meta && pass.length ? (fech / ((meta * pass.length) / dias.length)) * 100 : null, pMeta: meta ? (real / meta) * 100 : null, pProj: meta ? (proj / meta) * 100 : null,
      dPrev: prev ? ((fech - prev) / prev) * 100 : null };
    CC.set(ck, r); return r;
  }
  function st(c) { if (c.meta == null) return { c: "neu", t: "Sem meta", i: "–" };
    if (!c.cur) return c.pMeta >= 100 ? { c: "good", t: "Bateu a meta", i: "✓" } : c.pMeta >= 70 ? { c: "warn", t: "Ficou perto", i: "!" } : { c: "bad", t: "Não bateu", i: "✕" };
    if (c.pRit == null) return { c: "neu", t: "Início do \u2060mês", i: "–" };
    return c.pRit >= 100 ? { c: "good", t: "No ritmo", i: "✓" } : c.pRit >= 85 ? { c: "warn", t: "Atenção", i: "!" } : { c: "bad", t: "Abaixo do ritmo", i: "✕" } }
const pill=s=>`<span class="pill ${s.c}">${s.i} ${s.t}</span>`;
const delta=(v,inv)=>v==null?'<span class="dl neu">sem base</span>':`<span class="dl ${Math.abs(v)<1?'neu':((v>0)!==!!inv?'good':'bad')}">${v>0?'▲':'▼'} ${Math.abs(v).toFixed(0)}%</span>`;
  function ticket(m, v) { if (!P.vendas) return { real: 0, prev: null }; const f = calc(m, v, MAIN), n = calc(m, v, P.vendas); return { real: n.fech ? f.fech / n.fech : 0, prev: f.prev && n.prev ? f.prev / n.prev : null } }
  function time(m) { return D.vend.map((x, i) => ({ i, n: x.n, fora: x.fora, ...calc(m, i) })).filter((x) => !x.fora && (x.meta || x.real)) }
  const semTxt = () => (mon(MAIN) ? "sem faturar" : "sem resultado");

  function alertas(m) { const a = [], c = calc(m, null); if (!c.cur || !c.pass.length || (ehPer(m) && !c.rest)) return a;
    if (c.meta && c.pProj < 100) a.push({ g: c.pProj < 90 ? "bad" : "warn", t: `${D.soUm && D.vend[0] ? D.vend[0].n : "Time"} projeta fechar em ${fP(c.pProj)} da meta`, s: `No ritmo atual faltariam ${fR(c.meta - c.proj)}. Precisa de ${fR(c.nec)} por dia útil, hoje faz ${fR(c.ritmo)}.`, go: "ritmo" });
    const t = time(m).filter((x) => x.meta);
    const crit = (D.soUm ? [] : t).filter((x) => x.pRit < 70).sort((x, y) => x.fech - x.esp - (y.fech - y.esp)).slice(0, 3);
    crit.forEach((x) => a.push({ g: "bad", t: `${x.n} em ${fP(x.pRit)} do ritmo`, s: `${fR(x.esp - x.fech)} abaixo do esperado até hoje.${x.sem >= 2 ? ` Há ${x.sem} dias úteis ${semTxt()}.` : ""}`, v: x.i }));
    t.filter((x) => x.sem >= 2 && !crit.includes(x)).sort((x, y) => y.sem - x.sem).slice(0, 2).forEach((x) => a.push({ g: "warn", t: `${x.n} há ${x.sem} dias úteis ${semTxt()}`, s: x.ult ? `Último lançamento com resultado em ${dd(x.ult)}.` : "Nenhum resultado no \u2060mês.", v: x.i }));
    const tk = ticket(m, null); if (tk.prev && tk.real < tk.prev * 0.95) a.push({ g: "warn", t: `Ticket médio caiu ${fP((1 - tk.real / tk.prev) * 100)}`, s: `${fMoney(tk.real)} agora contra ${fMoney(tk.prev)} no mesmo período do \u2060mês anterior.`, go: "indic" });
    if (P.pnf) { const p = calc(m, null, P.pnf); if (p.prev != null && p.fech > p.prev * 1.5) a.push({ g: "warn", t: `${fMoney(p.fech)} em ${kp(P.pnf).n.toLowerCase()}`, s: `Era ${fMoney(p.prev)} no mesmo período do \u2060mês anterior. Dinheiro vendido que ainda não virou faturamento.`, go: "indic" }) }
    const top = t.filter((x) => x.pRit >= 110).sort((x, y) => y.pRit - x.pRit)[0]; if (top) a.push({ g: "good", t: `${top.n} em ${fP(top.pRit)} do ritmo`, s: `Projeta ${fR(top.proj)} contra meta de ${fR(top.meta)}.`, v: top.i });
    return a }
const alHtml=a=>a.length?a.map(x=>`<div class="al ${x.v!=null||x.go?'clk':''}" ${x.v!=null?`data-v="${x.v}"`:x.go?`data-go="${x.go}"`:''}><div class="ic ${x.g}">${x.g==='good'?'✓':x.g==='bad'?'✕':'!'}</div><div><b>${x.t}</b><span>${x.s}</span></div></div>`).join(''):'<div class="note">\u2060Mês fechado. Os alertas aparecem no \u2060mês em andamento.</div>';
  const css = (v) => getComputedStyle(root).getPropertyValue(v).trim();
  const tip = $("#tip");
function showTip(e,h){tip.innerHTML=tx(h);tip.style.display='block';const r=root.getBoundingClientRect(),w=tip.offsetWidth;let x=e.clientX-r.left+14;if(e.clientX+14+w>innerWidth-8)x=e.clientX-r.left-w-14;tip.style.left=Math.max(0,x)+'px';tip.style.top=(e.clientY-r.top-10)+'px'}
const hideTip=()=>tip.style.display='none';
function eixoY(max){const p=Math.pow(10,Math.floor(Math.log10(max||1))),n=max/p,st=(n<=2?.5:n<=5?1:2)*p,o=[];for(let v=0;v<=max*1.001;v+=st)o.push(v);return o}
function chart(el,{labels,bars,lines=[],ref,fmt=fR,h=240,tipf,mark,cor,div}){
  if(!el)return;if(!labels.length){el.innerHTML='<div class="note">Nenhum dia útil nem lançamento neste período.</div>';return}
  const W=el.clientWidth||600,L=58,R=14,T=12,B=26,iw=W-L-R,ih=h-T-B,n=labels.length;
  let max=Math.max(1,...(bars||[]).map(b=>b||0),...lines.flatMap(l=>l.v.filter(x=>x!=null)),ref?ref.v:0)*1.08;
  const ys=eixoY(max);max=Math.max(max,ys[ys.length-1]);
  const y=v=>T+ih-(v/max)*ih,bw=iw/n,x=i=>L+bw*i+bw/2,g=css('--line'),mu=css('--mut'),se=css('--serie');
  let s=`<svg width="${W}" height="${h}" viewBox="0 0 ${W} ${h}">`;
  ys.forEach(v=>s+=`<line x1="${L}" x2="${W-R}" y1="${y(v)}" y2="${y(v)}" stroke="${g}"/><text x="${L-8}" y="${y(v)+4}" text-anchor="end" font-size="11" fill="${mu}">${fmt(v).replace('R$ ','')}</text>`);
  const passo=Math.max(Math.ceil(n/14),Math.ceil(n*(Math.max(...labels.map(l=>String(l).length))*6.5+6)/iw));labels.forEach((l,i)=>{if(i%passo===0)s+=`<text x="${x(i)}" y="${h-7}" text-anchor="middle" font-size="11" fill="${mu}">${l}</text>`});
  if(bars)bars.forEach((v,i)=>{if(v==null)return;const w=Math.max(3,Math.min(n<=12?44:26,bw*(n<=12?.5:1)-2)),hh=Math.max(0,y(0)-y(v)),r=Math.min(4,hh);s+=`<path d="M${x(i)-w/2},${y(0)}v${-(hh-r)}q0,${-r} ${r},${-r}h${w-2*r}q${r},0 ${r},${r}v${hh-r}z" fill="${cor?cor(i):mark&&mark(i)?css('--serie2'):se}"/>`});
  if(div&&div.i>0&&div.i<n){const dx=L+bw*div.i;s+=`<line x1="${dx}" x2="${dx}" y1="${T}" y2="${T+ih}" stroke="${css('--ink')}" stroke-width="1.5" stroke-dasharray="4 4"/><text x="${dx>L+iw*.6?dx-6:dx+6}" y="${T+11}" text-anchor="${dx>L+iw*.6?'end':'start'}" font-size="11" font-weight="600" fill="${css('--ink')}">${div.t}</text>`}
  if(ref)s+=`<line x1="${L}" x2="${W-R}" y1="${y(ref.v)}" y2="${y(ref.v)}" stroke="${css('--ink')}" stroke-width="1.5" stroke-dasharray="5 4"/><text x="${W-R}" y="${y(ref.v)-6}" text-anchor="end" font-size="11" font-weight="600" fill="${css('--ink')}">${ref.t}</text>`;
  lines.forEach(l=>{let d='';l.v.forEach((v,i)=>{if(v!=null)d+=(d?'L':'M')+x(i)+','+y(v)});s+=`<path d="${d}" fill="none" stroke="${l.c}" stroke-width="2" ${l.dash?'stroke-dasharray="6 5"':''} stroke-linejoin="round"/>`;
    if(l.end){let li=l.v.length-1;while(li>0&&l.v[li]==null)li--;s+=`<circle cx="${x(li)}" cy="${y(l.v[li])}" r="4" fill="${l.c}" stroke="${css('--card')}" stroke-width="2"/>`}});
  s+=`<line id="cx" y1="${T}" y2="${T+ih}" stroke="${mu}" stroke-width="1" style="display:none"/><rect x="${L}" y="${T}" width="${iw}" height="${ih}" fill="transparent"/></svg>`;
  el.innerHTML=tx(s);const sv=el.firstChild,cx=sv.querySelector('#cx');
  sv.onmousemove=e=>{const r=sv.getBoundingClientRect(),i=Math.max(0,Math.min(n-1,Math.floor((e.clientX-r.left-L)/bw)));cx.setAttribute('x1',x(i));cx.setAttribute('x2',x(i));cx.style.display='';showTip(e,tipf(i))};
  sv.onmouseleave=()=>{cx.style.display='none';hideTip()}
}
function spark(vals,w=150,h=30){const m=Math.max(1,...vals),n=vals.length;let d='';vals.forEach((v,i)=>d+=(i?'L':'M')+(i/(n-1)*w).toFixed(1)+','+(h-2-(v/m)*(h-4)).toFixed(1));return `<svg viewBox="0 0 ${w} ${h}" height="${h}" preserveAspectRatio="none"><path d="${d}" fill="none" stroke="${css('--serie')}" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>`}
const ult30=(k,v)=>{const a=[...du(prevM(S.mes)),...du(S.mes)].filter(d=>d<=D.hoje).slice(-26),o=src(k,v);return a.map(d=>o[d]||0)};
  function gAcum(el, m, v) { const c = calc(m, v), o = src(MAIN, v), n = c.dias.length || 1, ex = c.eixo; let ac = 0;
    const nd = (d) => { let q = 0; for (const x of c.dias) if (x <= d) q++; return q };
    const lp = c.pass.length ? c.pass[c.pass.length - 1] : null;
    const real = ex.map((d) => { if (c.cur && d > D.hoje) return null; ac += o[d] || 0; return ac });
    const meta = c.meta ? ex.map((d) => (c.meta * nd(d)) / n) : null;
    const pj = c.cur && lp ? ex.map((d) => (d < lp ? null : c.fech + c.ritmo * (nd(d) - c.pass.length))) : null;
    const ls = []; if (meta) ls.push({ v: meta, c: css("--serie2") }); if (pj) ls.push({ v: pj, c: css("--serie"), dash: 1 }); ls.push({ v: real, c: css("--serie"), end: 1 });
    chart(el, { labels: ex.map((d) => d.slice(8)), lines: ls, h: 260, tipf: (i) => `<b>${dd(ex[i])}</b><br>Realizado acumulado: ${real[i] != null ? fRf(real[i]) : "–"}${meta ? `<br>Meta acumulada: ${fRf(meta[i])}` : ""}${pj && pj[i] != null && real[i] == null ? `<br>Projeção: ${fRf(pj[i])}` : ""}` }) }
  function gDia(el, m, v, k = MAIN) { const c = calc(m, v, k), o = src(k, v), f = (x) => fK(k, x), ex = c.eixo;
    chart(el, { labels: ex.map((d) => d.slice(8)), bars: ex.map((d) => (c.cur && d > D.hoje ? null : o[d] || 0)), fmt: f, h: 220, mark: (i) => c.cur && ex[i] === D.hoje,
      ref: c.meta && c.dias.length ? { v: c.cur ? c.nec : c.meta / c.dias.length, t: c.cur ? `necessário por dia · ${f(c.nec)}` : `meta por dia · ${f(c.meta / c.dias.length)}` } : null,
      tipf: (i) => `<b>${dd(ex[i])}</b>${c.cur && ex[i] === D.hoje ? " (hoje, parcial)" : ""}<br>${f(o[ex[i]] || 0)}` }) }
const legAcum=`<div class="leg"><span><i style="border-color:var(--serie)"></i>Realizado acumulado</span><span><i style="border-color:var(--serie);border-top-style:dashed"></i>Projeção no ritmo atual</span><span><i style="border-color:var(--serie2)"></i>Meta acumulada</span></div>`;
  const T: any = {};
function cenarios(c,m,v){const o=src(MAIN,v),fp=ehPer(m)&&!c.rest; // intervalo que termina hoje: não há o que projetar
  if(c.cur&&!c.pass.length&&!fp)return `<span class="lbl">Cenários de fechamento</span><div class="cen"><div class="vd">Primeiro dia útil do \u2060mês. Os cenários aparecem amanhã, com o primeiro dia fechado.</div></div>`;
  if(!c.cur||fp){const ds=c.eixo.length?c.eixo:[per(m).ini],best=ds.reduce((a,d)=>(o[d]||0)>(o[a]||0)?d:a,ds[0]),md=c.meta&&c.dias.length?c.meta/c.dias.length:null,ac=md?c.dias.filter(d=>(o[d]||0)>=md).length:null;
    return `<span class="lbl">Como foi o \u2060mês</span><div class="cen"><div class="row"><div class="t"><span>Melhor dia</span><b class="num">${dd(best)} · ${fR(o[best]||0)}</b></div></div>${md?`<div class="row"><div class="t"><span>Dias acima da meta diária</span><b class="num">${ac} de ${c.dias.length}</b></div></div>`:''}<div class="row"><div class="t"><span>Contra o \u2060mês anterior</span><b class="num">${c.dPrev!=null?(c.dPrev>0?'+':'')+c.dPrev.toFixed(0)+'%':'sem base'}</b></div></div></div>`}
  const p=c.pass,u5=p.slice(-5),r5=u5.reduce((a,d)=>a+(o[d]||0),0)/Math.max(1,u5.length);let b5=0;
  for(let i=0;i+5<=p.length;i++){const s=p.slice(i,i+5).reduce((a,d)=>a+(o[d]||0),0)/5;if(s>b5)b5=s}
  const s5=p.length>=5,cs=[['No ritmo do \u2060mês',c.proj],[s5?'No ritmo dos últimos 5 dias':'No ritmo do último dia',c.fech+(s5?r5:(o[p[p.length-1]]||0))*c.rest]];if(s5)cs.push(['Repetindo a melhor semana',c.fech+b5*c.rest]);
  return `<span class="lbl">Cenários de fechamento</span><div class="cen">${cs.map(([t,val])=>{const pc=c.meta?val/c.meta*100:0;return `<div class="row"><div class="t"><span>${t}</span><b class="num">${fR(val)}${c.meta?' · '+fP(pc):''}</b></div>${c.meta?`<div class="tr"><i style="width:${Math.min(100,pc/1.2)}%;background:${pc>=100?'#6EE7A8':pc>=90?'#FFD166':'#7CC4FF'}"></i><u></u></div>`:''}</div>`}).join('')}${c.meta?`<div class="obs">O traço branco é a meta.</div><div class="vd">${!s5?(cs[0][1]>=c.meta?'No ritmo atual o \u2060mês bate a meta.':`No ritmo atual o \u2060mês não bate a meta. Precisa de <b>${fR(c.nec)} por dia útil</b>, e vem fazendo ${fR(c.ritmo)}.`):cs[2][1]<c.meta?`Nem repetindo a melhor semana o \u2060mês bate a meta. Precisa de <b>${fR(c.nec)} por dia</b>, e a melhor semana fez ${fR(b5)}.`:cs[0][1]>=c.meta?'No ritmo atual o \u2060mês bate a meta.':`Dá pra bater: a melhor semana do \u2060mês fez <b>${fR(b5)} por dia</b>, acima dos ${fR(c.nec)} necessários.`}</div>`:''}</div>`}
function hero(c,titulo,m=S.mes,v=null){const s=st(c),p=Math.min(100,c.pMeta||0),e=c.cur&&c.esp&&c.meta?Math.min(100,c.esp/c.meta*100):null,hj=c.cur?(src(MAIN,v)[D.hoje]||0):null,ac=c.cur&&c.meta&&c.ritmo?(c.nec/c.ritmo-1)*100:null;
  return `<div class="c hx"><div class="l"><div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><span class="lbl">${titulo}</span>${pill(s)}</div>
  <div class="big num">${fR(c.real)}</div><div class="sub2">de ${c.meta?fR(c.meta)+' · <b>'+fP(c.pMeta)+' da meta</b>':'meta não definida'}</div>
  ${c.meta?`<div class="prog"><i style="width:${p}%"></i>${e!=null?`<u style="left:${e}%"><span>esperado até hoje · ${fR(c.esp)}</span></u>`:''}</div>`:'<div style="height:18px"></div>'}
  <div class="mini num"><div><b>${fR(c.ritmo)}</b><span>ritmo ${c.cur?'atual':'médio'} por dia útil</span></div>
  <div><b>${c.cur&&c.meta&&c.rest?fR(c.nec):'–'}</b><span>necessário por dia útil${ac!=null&&ac>0?' · '+fP(ac)+' acima do ritmo':''}</span></div>
  <div><b>${c.cur?c.rest:c.dias.length}</b><span>${c.cur?(ehPer(m)?'dias úteis restantes, depois de hoje':'dias úteis restantes, com hoje'):'dias úteis no \u2060mês'}</span></div>
  <div><b>${hj!=null?fR(hj):fR(c.dias.length?c.real/c.dias.length:0)}</b><span>${hj!=null?'hoje até agora':'média por dia útil'}</span></div></div></div>
  <div class="r">${cenarios(c,m,v)}</div></div>`}
  function decomp(m, v) { if (!P.vendas || !mon(MAIN)) return ""; return decompBase(m, v) }
function decompBase(m,v){const f=calc(m,v,MAIN),n=calc(m,v,P.vendas),a=P.atend?calc(m,v,P.atend):{prev:null,fech:0,dPrev:null};if(!f.prev||!n.prev||!n.fech||f.dPrev==null)return '';
  const t0=f.prev/n.prev,t1=f.fech/n.fech,vol=(n.fech-n.prev)*t0,tk=(t1-t0)*n.fech,dif=f.fech-f.prev,mx=Math.max(f.prev,f.fech,f.prev+Math.max(vol,0),f.prev+vol+Math.max(tk,0))*1.02;
  const row=(l,de,ate,cls,val)=>`<div class="wf"><span>${l}</span><div class="wt"><i class="${cls}" style="left:${Math.min(de,ate)/mx*100}%;width:${Math.max(Math.abs(ate-de)/mx*100,.6)}%"></i></div><b class="num">${val}</b></div>`;
  const sg=x=>(x>=0?'+ ':'− ')+fR(Math.abs(x));
  const volM=Math.abs(vol)>=Math.abs(tk),tkIgual=Math.abs(t1/t0-1)<.03;
  let fr=`${dif<0?'A queda':'O ganho'} de ${fR(Math.abs(dif))} vem ${Math.abs(volM?vol:tk)>=Math.abs(dif)*.8?(dif<0?'quase toda':'quase todo'):'principalmente'} de ${volM?`quantidade: foram <b>${fN(Math.abs(n.fech-n.prev))} vendas a ${n.fech<n.prev?'menos':'mais'}</b>`:`ticket: cada venda vale <b>${fR(Math.abs(t1-t0))} a ${t1<t0?'menos':'mais'}</b>`}. `;
  fr+=volM?`O ticket médio ${tkIgual?'ficou praticamente igual':t1>t0?'subiu':'caiu'} (de ${fR(t0)} pra ${fR(t1)}).`:`A quantidade foi de ${fN(n.prev)} pra ${fN(n.fech)} vendas.`;
  if(a.prev&&a.fech&&a.dPrev!=null)fr+=` Os atendimentos ${a.fech<a.prev?'caíram':'subiram'} ${fP(Math.abs(a.dPrev))}${volM&&dif<0&&a.fech<a.prev?', então o problema começa na entrada do funil':''}.`;
  return `<div class="c"><h3>Por que ${nm().toLowerCase()} ${dif>=0?'subiu':'caiu'} ${fP(Math.abs(f.dPrev))}</h3><p class="d">Contra o mesmo número de dias úteis do \u2060mês anterior, separado em quantidade de vendas e valor de cada venda.</p>
  ${row('\u2060Mês anterior',0,f.prev,'neu',fR(f.prev))}${row('Quantidade de vendas',f.prev,f.prev+vol,vol>=0?'good':'bad',sg(vol))}${row('Ticket médio',f.prev+vol,f.prev+vol+tk,tk>=0?'good':'bad',sg(tk))}${row('Este \u2060mês',0,f.fech,'ser',fR(f.fech))}
  <div class="note" style="margin-top:14px;color:var(--ink)">${fr}</div></div>`}
function gapCard(m){const t=time(m).filter(x=>x.meta);const cur=atual(m);if(!t.length||(cur&&!calc(m,null).pass.length))return '';
  const g=t.map(x=>({...x,g:cur?x.fech-x.esp:x.real-x.meta})).sort((a,b)=>a.g-b.g),neg=g.filter(x=>x.g<0),tn=neg.reduce((a,x)=>a+x.g,0),mx=Math.max(...g.map(x=>Math.abs(x.g)),1);
  const top=g.slice(0,6),pos=g.slice(-2).filter(x=>x.g>0&&!top.includes(x)),show=[...top,...pos],t3=neg.slice(0,3).reduce((a,x)=>a+x.g,0);
  return `<div class="c"><h3>Onde está a diferença pra meta</h3><p class="d">Quanto cada vendedor está acima ou abaixo ${cur?'do esperado até hoje':'da meta do \u2060mês'}. Clique pra abrir a ficha.</p>
  ${show.map(x=>`<div class="gp" data-v="${x.i}"><span>${x.n}</span><div class="gt"><i class="${x.g<0?'bad':'good'}" style="${x.g<0?'right':'left'}:50%;width:${Math.abs(x.g)/mx*50}%"></i></div><b class="num">${x.g<0?'− ':'+ '}${fR(Math.abs(x.g))}</b></div>`).join('')}
  ${neg.length?`<div class="note" style="margin-top:14px;color:var(--ink)"><b>${neg.length} de ${t.length}</b> vendedores estão abaixo e somam ${fR(-tn)}. Os 3 maiores respondem por <b>${fP(t3/tn*100)}</b> disso.</div>`:''}</div>`}
function hojeCard(m){if(!atual(m)||!time(m).length)return '';const o=D.sp[MAIN]||{},l=time(m).map(x=>({...x,h:(o[x.i]||{})[D.hoje]||0})).sort((a,b)=>b.h-a.h),ok=l.filter(x=>x.h>0),tot=ok.reduce((a,x)=>a+x.h,0),c=calc(m,null);
  return `<div class="c"><h3>Hoje, ${dd(D.hoje)}</h3><p class="d">Quem já lançou resultado no dia.</p>
  <div style="display:flex;gap:26px;margin-bottom:14px" class="num"><div><div class="big" style="font-size:26px">${fR(tot)}</div><span class="sm">até agora${c.meta?' · o dia pede '+fR(c.nec):''}</span></div><div><div class="big" style="font-size:26px">${ok.length}<small> de ${l.length}</small></div><span class="sm">com resultado hoje</span></div></div>
  <div class="chips">${l.map(x=>`<span class="chip ${x.h?'on':''}" data-v="${x.i}">${x.h?'✓ ':''}${x.n.split(' ')[0]}${x.h?' · '+fR(x.h):''}</span>`).join('')}</div></div>`}
function mapa(el,m){const cur=atual(m),t=time(m).filter(x=>x.meta&&x.dPrev!=null);if(!el)return;if(t.length<3){el.innerHTML='<div class="note">Precisa de pelo menos dois meses de lançamentos por vendedor pra montar o mapa.</div>';return}
  const W=el.clientWidth||700,h=340,L=52,R=18,T=18,B=38,iw=W-L-R,ih=h-T-B,px=x=>cur?x.pRit:x.pMeta;
  const X=v=>L+18+Math.min(200,Math.max(0,v))/200*(iw-36),Y=v=>T+ih/2-Math.max(-100,Math.min(100,v))/100*(ih/2-18),mu=css('--mut'),g=css('--line');
  let s=`<svg width="${W}" height="${h}" viewBox="0 0 ${W} ${h}"><rect x="${X(100)}" y="${T}" width="${L+iw-X(100)}" height="${ih/2}" fill="${css('--goodbg')}" opacity=".55"/><rect x="${L}" y="${Y(0)}" width="${X(100)-L}" height="${ih/2}" fill="${css('--badbg')}" opacity=".55"/>`;
  [0,50,100,150,200].forEach(v=>s+=`<line x1="${X(v)}" x2="${X(v)}" y1="${T}" y2="${T+ih}" stroke="${v===100?css('--ink'):g}" ${v===100?'stroke-width="1.5"':''}/><text x="${X(v)}" y="${h-18}" text-anchor="middle" font-size="11" fill="${mu}">${v}${v===200?'%+':'%'}</text>`);
  [-100,-50,0,50,100].forEach(v=>s+=`<line x1="${L}" x2="${L+iw}" y1="${Y(v)}" y2="${Y(v)}" stroke="${v===0?css('--ink'):g}" ${v===0?'stroke-width="1.5"':''}/><text x="${L-8}" y="${Y(v)+4}" text-anchor="end" font-size="11" fill="${mu}">${v>0?'+':''}${v}%</text>`);
  s+=`<text x="${L+iw/2}" y="${h-3}" text-anchor="middle" font-size="11" fill="${mu}">${cur?'% do ritmo da meta':'% da meta'}</text>`;
  [[L+iw-8,T+15,'end','No ritmo e crescendo'],[L+iw-8,T+ih-8,'end','No ritmo, mas caindo'],[L+8,T+15,'start','Abaixo, mas reagindo'],[L+8,T+ih-8,'start','Abaixo e caindo']].forEach(q=>s+=`<text x="${q[0]}" y="${q[1]}" text-anchor="${q[2]}" font-size="11" font-weight="600" fill="${mu}">${q[3]}</text>`);
  t.forEach(x=>{const k=st(x).c,ini=escH(x.n.replace(/&[#a-z0-9]+;/g,'').split(' ').filter(Boolean).map(w=>w[0]).join('').slice(0,2).toUpperCase());s+=`<g class="dot" data-v="${x.i}" style="cursor:pointer"><circle cx="${X(px(x))}" cy="${Y(x.dPrev)}" r="14" fill="${css('--'+k+'bg')}" stroke="${css('--'+k)}" stroke-width="2"/><text x="${X(px(x))}" y="${Y(x.dPrev)+3.5}" text-anchor="middle" font-size="10" font-weight="700" fill="${css('--'+k)}">${ini}</text></g>`});
  el.innerHTML=tx(s+'</svg>');
  el.querySelectorAll('.dot').forEach(d=>{const x=t.find(y=>y.i==d.dataset.v);d.onmousemove=e=>showTip(e,`<b>${x.n}</b><br>${cur?'Ritmo':'Meta'}: ${fP(px(x))}<br>Contra o \u2060mês anterior: ${x.dPrev>0?'+':''}${x.dPrev.toFixed(0)}%<br>Realizado: ${fR(x.real)}`);d.onmouseleave=hideTip})}
  function contraTime(m, v) { const d = calc(m, v).pass.length || 1, n = time(m).length || 1, f1 = (x) => x.toFixed(1).replace(".", ",");
    const ms = [[`${nm()} por dia útil`, calc(m, v).ritmo, calc(m, null).ritmo / n, fR]];
    if (P.vendas) { ms.push(["Ticket médio", ticket(m, v).real, ticket(m, null).real, fMoney]); ms.push([`${kp(P.vendas).n} por dia útil`, calc(m, v, P.vendas).fech / d, calc(m, null, P.vendas).fech / d / n, f1]) }
    if (P.atend) ms.push([`${kp(P.atend).n} por dia útil`, calc(m, v, P.atend).fech / d, calc(m, null, P.atend).fech / d / n, f1]);
    if (ms.length < 3) D.kpis.filter((k) => k.k !== MAIN && k.k !== P.vendas && k.k !== P.atend).slice(0, 3 - ms.length).forEach((k) => ms.push([`${k.n} por dia útil`, calc(m, v, k.k).fech / d, calc(m, null, k.k).fech / d / n, (x) => (k.t === "R$" ? fMoney(x) : f1(x))]));
    return `<div class="c"><h3>Contra a média do time</h3><p class="d">A barra é o vendedor. O traço preto é a média do time.</p>${ms.map(([l, a, b, f]) => { const mx = Math.max(a, b, 1e-9) * 1.15, df = b ? (a / b - 1) * 100 : null; return `<div class="ct"><div class="t"><span>${l}</span><span class="num"><b>${f(a)}</b> · média ${f(b)} ${delta(df)}</span></div><div class="bar" style="height:10px"><i style="width:${(a / mx) * 100}%;background:var(--serie)"></i><u style="left:${(b / mx) * 100}%"></u></div></div>` }).join("")}</div>` }

  T.visao = () => { const m = S.mes, c = calc(m, null), al = alertas(m), tk = ticket(m, null), hj = hojeCard(m), dc = decomp(m, null), gc = gapCard(m);
    const ks = D.kpis.filter((k) => k.k !== MAIN).map((k) => { const x = calc(m, null, k.k); return { k: k.k, n: k.n, v: x.fech, d: x.dPrev, inv: k.inv, sp: ult30(k.k) } });
    if (P.vendas) { const a = ult30(MAIN), b = ult30(P.vendas); ks.push({ k: "ticket", n: "Ticket médio", v: tk.real, d: tk.prev ? ((tk.real - tk.prev) / tk.prev) * 100 : null, sp: a.map((f, i) => (b[i] ? f / b[i] : 0)) }) }
    const rk = time(m).sort((a, b) => b.real - a.real).slice(0, 6), cam = `<div class="c"><h3>Caminho até a meta</h3><p class="d">Realizado acumulado por dia contra a meta e a projeção.</p>${legAcum}<div id="g1"></div></div>`;
    return [`<div class="grid">
  <div class="hero">${hero(c, nm() + " · meta principal", m, null)}
    <div class="c"><h3>Exige atenção</h3><p class="d">O que cobrar hoje, em ordem de gravidade. Clique pra abrir.</p>${c.cur && !c.pass.length ? '<div class="note">Primeiro dia útil do \u2060mês. Os alertas começam amanhã, com o primeiro dia fechado.</div>' : al.length || !c.cur ? alHtml(al) : c.meta ? '<div class="note">Nada pra cobrar agora. O time está no ritmo.</div>' : '<div class="note">Sem meta cadastrada pra este \u2060mês. Cadastre a meta em Configuração pra os alertas aparecerem.</div>'}</div></div>
  ${ks.length ? `<div class="tiles">${ks.map((k) => `<div class="tile" data-kpi="${k.k}"><span class="lbl">${k.n}</span><div class="v num">${fK(k.k, k.v)}</div>${delta(k.d, k.inv)} <span class="sm">vs \u2060mês anterior</span>${spark(k.sp)}</div>`).join("")}</div>` : ""}
  ${dc && gc ? `<div class="two" style="grid-template-columns:1fr 1fr">${dc}${gc}</div>` : dc || gc}
  ${hj ? `<div class="two">${cam}${hj}</div>` : cam}
  <div class="two"><div class="c"><h3>${nm()} por dia</h3><p class="d">Cada barra é um dia. A linha tracejada é quanto precisa entrar por dia útil pra bater a meta.</p><div id="g2"></div></div>
    <div class="c"><h3>Ranking do \u2060mês</h3><p class="d">${nm()} e % da meta individual.</p>${rk.length ? rk.map((x, i) => `<div class="rk" data-v="${x.i}"><em>${i + 1}</em><b>${x.n}</b><span class="num" style="font-weight:650">${fR(x.real)}</span><span class="pill ${st(x).c}" style="min-width:52px;justify-content:center">${fP(x.pMeta)}</span></div>`).join("") : '<div class="note">Sem lançamento por vendedor neste \u2060mês.</div>'}<div style="margin-top:10px"><button class="btn" data-go="time">Ver o time inteiro</button></div></div></div>
  </div>`, () => { gAcum($("#g1"), m, null); gDia($("#g2"), m, null) }] };

  T.ritmo = () => { const m = S.mes, c = calc(m, null); if (S.sim == null || S.simM !== m + MAIN) { S.sim = Math.round(c.ritmo); S.simM = m + MAIN }
    const o = src(MAIN, null), sem = [], wk = (d) => Math.floor((new Date(d + "T12:00").getDate() + new Date(m + "-01T12:00").getDay() - 1) / 7);
    c.eixo.forEach((d) => { const w = wk(d); (sem[w] = sem[w] || { d: [], r: 0 }).r += !c.cur || d <= D.hoje ? o[d] || 0 : 0 });
    c.dias.forEach((d) => { const w = wk(d); (sem[w] = sem[w] || { d: [], r: 0 }).d.push(d) });
    const md = c.meta && c.dias.length ? c.meta / c.dias.length : null, mx = Math.max(Math.round(c.nec * 1.6), Math.round(c.ritmo * 1.6), 10), stp = mx > 20000 ? 500 : mx > 2000 ? 50 : mx > 200 ? 5 : 1;
    return [`<div class="grid">${hero(c, "Ritmo da meta · " + nm(), m, null)}
  <div class="two"><div class="c"><h3>Caminho até a meta</h3><p class="d">Onde o time está contra onde deveria estar em cada dia.</p>${legAcum}<div id="g1"></div></div>
   <div class="c"><h3>Simulador de fechamento</h3><p class="d">Arraste pra ver como o \u2060mês fecha fazendo esse valor por dia útil daqui pra frente.</p>
    ${c.cur && c.rest ? `<div class="lbl">${nm()} por dia útil</div><div class="big num" id="simV" style="font-size:30px"></div><input type="range" id="sim" min="0" max="${mx}" step="${stp}" value="${S.sim}">
    <div class="mini num" style="grid-template-columns:1fr 1fr;margin-top:16px"><div><b id="simF"></b><span>fecha o \u2060mês em</span></div><div><b id="simP"></b><span>${c.meta ? "da meta" : "sem meta cadastrada"}</span></div></div>` : '<div class="note">Disponível no \u2060mês em andamento.</div>'}</div></div>
  <div class="c"><h3>Semana a semana</h3><p class="d">Realizado de cada semana contra o que a meta pedia pros dias úteis dela.</p>
   <div style="overflow:auto"><table class="num"><thead><tr><th>Semana</th><th>Dias</th><th>Realizado</th><th>Meta da semana</th><th>% da meta</th><th>Diferença</th></tr></thead><tbody>
   ${sem.filter((s) => s && s.d.length).map((s, i) => { const mt = md != null ? md * s.d.length : null, p = mt ? (s.r / mt) * 100 : null, ab = c.cur && s.d[0] > D.hoje, and = c.cur && !ab && s.d[s.d.length - 1] >= D.hoje; return `<tr><td>Semana ${i + 1}${and ? ' <span class="pill neu">em andamento</span>' : ""}</td><td>${dd(s.d[0])} a ${dd(s.d[s.d.length - 1])} · ${s.d.length} ${s.d.length > 1 ? "dias úteis" : "dia útil"}</td><td>${ab ? "–" : fR(s.r)}</td><td>${mt != null ? fR(mt) : "–"}</td><td>${ab || p == null ? "–" : `<span class="pill ${p >= 100 ? "good" : p >= 85 ? "warn" : "bad"}">${fP(p)}</span>`}</td><td>${ab || mt == null ? "–" : fR(s.r - mt)}</td></tr>` }).join("")}</tbody></table></div></div>
  <div class="c"><h3>${nm()} por dia</h3><p class="d">Dias acima e abaixo do necessário.</p><div id="g2"></div></div></div>`,
    () => { gAcum($("#g1"), m, null); gDia($("#g2"), m, null); const s = $("#sim"); if (s) { const up = () => { S.sim = +s.value; const f = c.fech + S.sim * c.rest; $("#simV").textContent = fR(S.sim); $("#simF").textContent = fR(f); $("#simP").innerHTML = c.meta ? `<span style="color:var(--${f >= c.meta ? "good" : f >= c.meta * 0.9 ? "warn" : "bad"})">${fP((f / c.meta) * 100)}</span>` : "–" }; s.oninput = up; up() } }] };

T.time=()=>{const m=S.mes,t=time(m),tot=t.reduce((a,x)=>a+x.real,0),cm=t.filter(x=>x.meta);
  const ord={real:x=>-x.real,pmeta:x=>-(x.pMeta||0),proj:x=>-(x.pProj||0),ritmo:x=>-x.ritmo,prev:x=>-(x.dPrev??-999),sem:x=>-x.sem,nome:x=>x.n};
  t.sort((a,b)=>{const f=ord[S.ord],x=f(a),y=f(b);return x<y?-1:x>y?1:0});
  const top3=[...t].sort((a,b)=>b.real-a.real).slice(0,3).reduce((a,x)=>a+x.real,0),cnt=k=>cm.filter(x=>st(x).c===k).length;
  const th=(k,l)=>`<th data-ord="${k}">${l}${S.ord===k?' ▾':''}</th>`;
  if(!t.length)return ['<div class="note">Nenhum vendedor com meta ou lançamento neste \u2060mês.</div>',null];
  return [`<div class="grid"><div class="four">
   <div class="c"><span class="lbl">${calc(m,null).cur?'No ritmo':'Bateram a meta'}</span><div class="big num" style="font-size:30px;color:var(--good)">${cnt('good')}<small> de ${cm.length}</small></div></div>
   <div class="c"><span class="lbl">Atenção</span><div class="big num" style="font-size:30px;color:var(--warn)">${cnt('warn')}</div></div>
   <div class="c"><span class="lbl">${calc(m,null).cur?'Abaixo do ritmo':'Não bateram'}</span><div class="big num" style="font-size:30px;color:var(--bad)">${cnt('bad')}</div></div>
   <div class="c"><span class="lbl">Concentração</span><div class="big num" style="font-size:30px">${fP(top3/tot*100)}</div><span class="sm">do resultado vem dos 3 primeiros</span></div></div>
  <div class="c"><h3>Mapa do time</h3><p class="d">Cada círculo é um vendedor. Pra direita, mais perto da meta. Pra cima, crescendo contra o \u2060mês anterior. Passe o mouse ou clique.</p><div id="gm"></div></div>
  <div class="c"><h3>Time comercial</h3><p class="d">Clique no cabeçalho pra ordenar e no vendedor pra abrir a ficha. O traço preto na barra é onde ele deveria estar hoje.</p>
  <div style="overflow:auto"><table class="num tl3"><thead><tr><th>#</th>${th('nome','Vendedor')}<th>Situação</th>${th('real','Realizado')}<th>Meta</th>${th('pmeta','% da meta')}${th('proj','Projeção')}<th>Precisa/dia</th>${th('prev','vs \u2060mês ant.')}${th('sem',mon(MAIN)?'Sem faturar':'Sem resultado')}</tr></thead><tbody>
  ${t.map((x,i)=>{const s=st(x),e=x.cur&&x.esp?Math.min(100,x.esp/x.meta*100):null;return `<tr class="rw" data-v="${x.i}"><td>${i+1}</td><td style="font-weight:600">${x.n}</td><td>${pill(s)}</td><td>${fR(x.real)}</td><td>${x.meta?fR(x.meta):'–'}</td>
   <td><div style="display:flex;align-items:center;gap:8px;justify-content:flex-end"><div class="bar"><i style="width:${Math.min(100,x.pMeta||0)}%;background:var(--${s.c==='neu'?'serie2':s.c})"></i>${e!=null?`<u style="left:${e}%"></u>`:''}</div><span style="min-width:36px">${fP(x.pMeta)}</span></div></td>
   <td>${x.meta?fP(x.pProj):'–'}</td><td>${x.cur&&x.meta?fR(x.nec):'–'}</td><td>${delta(x.dPrev)}</td><td>${x.sem?x.sem+(x.sem>1?' dias':' dia'):'–'}</td></tr>`}).join('')}</tbody></table></div></div></div>`,()=>mapa($('#gm'),m)]};

  T.ficha = () => { const m = S.mes, v = S.vend; if (v == null || !D.vend[v]) { S.tela = "time"; return T.time() }
    const c = calc(m, v), x = D.vend[v], tk = ticket(m, v), t = time(m).sort((a, b) => b.real - a.real), pos = t.findIndex((y) => y.i === v) + 1;
    const med = t.length ? t.reduce((a, y) => a + y.real, 0) / t.length : 0, tkT = ticket(m, null), oc = P.orc ? calc(m, v, P.orc) : null;
    const cob = []; if (c.cur && c.meta && c.pRit != null) { if (c.pRit < 100) cob.push(`Está ${fR(c.esp - c.fech)} abaixo do esperado até hoje. Pra bater a meta precisa de <b>${fR(c.nec)} por dia útil</b>, e vem fazendo ${fR(c.ritmo)}.`); else cob.push(`Está ${fR(c.fech - c.esp)} acima do esperado. Mantendo o ritmo, fecha em <b>${fP(c.pProj)}</b> da meta.`) }
    if (!c.cur && c.meta) cob.push(`Fechou o \u2060mês em <b>${fP(c.pMeta)}</b> da meta (${fR(c.real)} de ${fR(c.meta)}).`);
    if (c.sem >= 2) cob.push(`${c.sem} dias úteis seguidos ${semTxt()}${c.ult ? ` (último em ${dd(c.ult)})` : ""}.`);
    if (tk.real && tkT.real) cob.push(`Ticket médio de ${fMoney(tk.real)}, ${tk.real >= tkT.real ? "acima" : "abaixo"} da média do time (${fMoney(tkT.real)}).`);
    if (c.dPrev != null) cob.push(`Fez ${Math.abs(c.dPrev).toFixed(0)}% ${c.dPrev >= 0 ? "a mais" : "a menos"} que no mesmo período do \u2060mês anterior.`);
    if (oc && oc.fech && c.fech) cob.push(`Converteu ${fP((c.fech / oc.fech) * 100)} do valor orçado em faturamento (${fMoney(oc.fech)} em orçamentos).`);
    const tl = [];
    if (P.vendas) { const nv = calc(m, v, P.vendas); tl.push([kp(P.vendas).n, fN(nv.fech), delta(nv.dPrev)]); tl.push(["Ticket médio", fMoney(tk.real), delta(tk.prev ? ((tk.real - tk.prev) / tk.prev) * 100 : null)]) }
    if (P.atend) { const at = calc(m, v, P.atend); tl.push([kp(P.atend).n, fN(at.fech), delta(at.dPrev)]) }
    D.kpis.filter((k) => k.k !== MAIN && k.k !== P.vendas && k.k !== P.atend).slice(0, Math.max(0, 3 - tl.length)).forEach((k) => { const y = calc(m, v, k.k); tl.push([k.n, fK(k.k, y.fech), delta(y.dPrev, k.inv)]) });
    tl.push(["Contra a média do time", med ? fP((c.real / med) * 100) : "–", `<span class="sm">média de ${fR(med)} por vendedor</span>`]);
    return [`<div class="crumb"><a data-go="time">Time comercial</a> › ${x.n}</div><div class="grid">
  <div class="hero">${hero(c, x.n + (pos ? " · " + pos + "º no ranking" : ""), m, v)}<div class="c"><h3>Pontos pra reunião com ${x.n.split(" ")[0]}</h3><p class="d">Gerado a partir dos números do \u2060mês.</p><ul class="cob">${cob.map((l) => `<li>${l}</li>`).join("") || "<li>Sem dados suficientes neste \u2060mês.</li>"}</ul></div></div>
  <div class="four" style="grid-template-columns:repeat(${tl.length},1fr)">${tl.map((y) => `<div class="c"><span class="lbl">${y[0]}</span><div class="big num" style="font-size:26px">${y[1]}</div>${y[2]}</div>`).join("")}</div>
  <div class="two"><div class="c"><h3>Caminho até a meta individual</h3><p class="d">Realizado acumulado contra a meta dele.</p>${legAcum}<div id="g1"></div></div>${contraTime(m, v)}</div>
  ${decomp(m, v)}
  <div class="c"><h3>${nm()} por dia</h3><p class="d">Dias fortes, dias fracos e dias zerados.</p><div id="g2"></div></div></div>`,
    () => { gAcum($("#g1"), m, v); gDia($("#g2"), m, v) }] };

  T.indic = () => { const m = S.mes, tk = ticket(m, null);
    const rows = D.kpis.map((k) => { const x = calc(m, null, k.k); return { k: k.k, n: k.n, main: k.k === MAIN, pr: k.principal, inv: k.inv, v: x.fech, p: x.prev, d: x.dPrev, meta: x.meta, pm: x.pMeta } });
    if (P.vendas) rows.push({ k: "ticket", n: "Ticket médio", v: tk.real, p: tk.prev, d: tk.prev ? ((tk.real - tk.prev) / tk.prev) * 100 : null });
    const sel = !S.kpi || S.kpi === "ticket" || !kp(S.kpi) ? MAIN : S.kpi, sn = kp(sel).n;
    return [`<div class="grid"><div class="c"><h3>Todos os indicadores</h3><p class="d">\u2060Mês até ontem contra o mesmo número de dias úteis do \u2060mês anterior. Clique num indicador pra ver o dia a dia.</p>
  <div style="overflow:auto"><table class="num"><thead><tr><th>Indicador</th><th></th><th>No \u2060mês</th><th>\u2060Mês anterior, mesmo período</th><th>Variação</th><th>Meta</th><th>% da meta</th><th>Últimos 26 dias úteis</th></tr></thead><tbody>
  ${rows.map((r) => `<tr class="rw" data-kpi="${r.k}" ${r.k === sel ? 'style="background:var(--card2)"' : ""}><td style="font-weight:600">${r.n}</td><td>${r.main ? '<span class="pill neu">meta principal</span>' : r.pr ? '<span class="pill neu">principal</span>' : ""}</td><td>${fK(r.k, r.v)}</td><td>${r.p != null ? fK(r.k, r.p) : "–"}</td><td>${delta(r.d, r.inv)}</td><td>${r.meta ? fK(r.k, r.meta) : "–"}</td><td>${r.meta ? fP(r.pm) : "–"}</td><td style="width:170px">${r.k === "ticket" ? "" : spark(ult30(r.k), 160, 24)}</td></tr>`).join("")}</tbody></table></div></div>
  <div class="c"><h3>${sn} por dia</h3><p class="d">Dia a dia no \u2060mês selecionado.</p><div id="g2"></div></div></div>`,
    () => gDia($("#g2"), m, null, sel)] };

  // Histórico de vendas mensal cadastrado (company_sales_history): meses de antes e de depois da UNV.
  // Mês sem linha no histórico usa o total lançado do indicador principal, quando ele é em R$.
  const histBloco = (f, ma) => {
    if (D.filtrado) return D.temHist ? ['<div class="c"><h3>Antes e depois da UNV</h3><p class="d">O histórico de vendas de antes da UNV é da empresa inteira. Tire o filtro pra ver.</p></div>', null] : ["", null];
    const H = D.hist || []; if (!H.length) return ["", null];
    const mapa = {}; H.forEach((h) => (mapa[h.m] = { m: h.m, v: h.v, n: h.n, pre: h.pre, meta: h.meta, lanc: false }));
    const prim = H.filter((h) => !h.pre)[0], ultPre = H.filter((h) => h.pre).slice(-1)[0];
    if (mon(MAIN)) Object.keys(f).forEach((m) => { if (!mapa[m] && m <= ma && (!ultPre || m > ultPre.m)) mapa[m] = { m, v: f[m], n: null, pre: false, meta: (D.metasMes[MAIN] || {})[m] || null, lanc: true } });
    const L = Object.values(mapa).sort((x: any, y: any) => (x.m < y.m ? -1 : 1)) as any[];
    const pre = L.filter((x) => x.pre), pos = L.filter((x) => !x.pre), posF = pos.filter((x) => x.m < ma), med = (a) => (a.length ? a.reduce((t, x) => t + x.v, 0) / a.length : null);
    const mPre = med(pre), mPos = med(posF), var_ = mPre && mPos != null ? ((mPos - mPre) / mPre) * 100 : null, melhor = L.length ? L.reduce((a, x) => (x.v > a.v ? x : a), L[0]) : null;
    const curto = (m) => MES[+m.slice(5) - 1].slice(0, 3) + "/" + m.slice(2, 4), longo = (m) => MES[+m.slice(5) - 1] + " de " + m.slice(0, 4);
    const fase = (x) => (x.pre ? "Antes da UNV" : x.m === ma ? "Depois da UNV, em andamento" : "Depois da UNV");
    const ticket = (x) => (x.n ? fMoney(x.v / x.n) : "–");
    const html = `<div class="c"><h3>Antes e depois da UNV</h3><p class="d">Vendas mês a mês, com o histórico de antes da entrada na UNV.${pos.some((x) => x.lanc) ? " Depois da entrada, mês sem histórico cadastrado usa o total lançado de " + nm() + "." : ""}</p>
   <div class="four" style="margin-bottom:14px">
    <div class="antes"><span class="lbl">Média mensal antes</span><div class="big num" style="font-size:24px">${mPre != null ? fMoney(mPre) : "–"}</div><span class="sm">${pre.length ? pre.length + (pre.length === 1 ? " mês" : " meses") + ", de " + curto(pre[0].m) + " a " + curto(pre[pre.length - 1].m) : "sem mês cadastrado"}</span></div>
    <div class="antes"><span class="lbl">Média mensal depois</span><div class="big num" style="font-size:24px">${mPos != null ? fMoney(mPos) : "–"}</div><span class="sm">${posF.length ? posF.length + (posF.length === 1 ? " mês fechado" : " meses fechados") : "ainda sem mês fechado depois da entrada"}</span></div>
    <div class="antes"><span class="lbl">Depois contra antes</span><div class="big num" style="font-size:24px">${var_ != null ? (var_ > 0 ? "+" : "") + Math.round(var_) + "%" : "–"}</div><span class="sm">${var_ != null ? delta(var_) + " na média mensal" : "precisa de um mês fechado em cada fase"}</span></div>
    <div class="antes"><span class="lbl">Melhor mês do histórico</span><div class="big num" style="font-size:24px">${melhor ? fMoney(melhor.v) : "–"}</div><span class="sm">${melhor ? longo(melhor.m) + ", " + (melhor.pre ? "antes" : "depois") + " da UNV" : ""}</span></div></div>
   <div class="leg"><span><i class="sq" style="background:var(--pre)"></i>Antes da UNV</span><span><i class="sq" style="background:var(--serie)"></i>Depois da UNV</span>${pos.some((x) => x.m === ma) ? '<span><i class="sq" style="background:var(--serie);opacity:.45"></i>Mês em andamento</span>' : ""}${mPre != null ? '<span><i style="border-color:var(--pre);border-top-style:dashed"></i>Média de antes</span>' : ""}</div><div id="gh"></div>
   <div style="overflow:auto;margin-top:12px;max-height:372px"><table class="num"><thead><tr><th>Mês</th><th>Fase</th><th>Vendas (R$)</th><th>Contra a média de antes</th><th>Nº de vendas</th><th>Ticket médio</th></tr></thead><tbody>${[...L].reverse().map((x) => `<tr><td style="font-weight:600">${longo(x.m)}</td><td><span class="pill neu">${fase(x)}</span></td><td>${"R$ " + x.v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</td><td>${mPre && x.m !== ma ? delta(((x.v - mPre) / mPre) * 100) : "–"}</td><td>${x.n != null ? fN(x.n) : "–"}</td><td>${ticket(x)}</td></tr>`).join("")}</tbody></table></div></div>`;
    const draw = () => { const se = css("--serie"), cp = css("--pre"), iDiv = pre.length && pos.length && pre[pre.length - 1].m < pos[0].m ? pre.length : 0; // só marca a entrada quando as fases não se misturam no tempo
      chart($("#gh"), { labels: L.map((x) => curto(x.m)), bars: L.map((x) => x.v), fmt: fMoney, h: 280, cor: (i) => (L[i].pre ? cp : L[i].m === ma ? se + "73" : se), div: iDiv ? { i: iDiv, t: "Entrada na UNV" } : null,
        lines: mPre != null ? [{ v: L.map(() => mPre), c: cp, dash: 1 }] : [],
        tipf: (i) => `<b>${longo(L[i].m)}</b><br>${fase(L[i])}<br>Vendas: R$ ${L[i].v.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${L[i].n != null ? "<br>Nº de vendas: " + fN(L[i].n) + "<br>Ticket médio: " + ticket(L[i]) : ""}${mPre && L[i].m !== ma ? "<br>Contra a média de antes: " + (L[i].v >= mPre ? "+" : "") + Math.round(((L[i].v - mPre) / mPre) * 100) + "%" : ""}` }) };
    return [html, draw] };

  T.evol = () => { const f = D.mesesTot[MAIN] || {}, MM = D.metasMes[MAIN] || {}, ma = D.hoje.slice(0, 7), ms = Object.keys(f).filter((x) => x <= ma).sort(), n = P.vendas ? D.mesesTot[P.vendas] || {} : null, c = calc(ma, null);
    const [hH, hD] = histBloco(f, ma);
    if (!ms.length) return [hH ? `<div class="grid"><div class="note">Ainda não há lançamentos pra montar a evolução do indicador.</div>${hH}</div>` : '<div class="note">Ainda não há lançamentos pra montar a evolução.</div>', hD];
    const fech = ms.filter((x) => x < ma), melhor = fech.length ? fech.reduce((a, x) => (f[x] > f[a] ? x : a), fech[0]) : null, u3 = fech.slice(-3), a3 = fech.slice(-6, -3), s = (a) => a.reduce((t, x) => t + f[x], 0);
    const bate = fech.filter((x) => MM[x] && f[x] >= MM[x]).length, comMeta = fech.filter((x) => MM[x]).length;
    const lb = ms.map((x) => MES[+x.slice(5) - 1].slice(0, 3) + "/" + x.slice(2, 4));
    return [`<div class="grid"><div class="four">
   <div class="c"><span class="lbl">Últimos ${u3.length || ""} meses fechados</span><div class="big num" style="font-size:26px">${u3.length ? fR(s(u3)) : "–"}</div>${a3.length === 3 && s(a3) ? delta(((s(u3) - s(a3)) / s(a3)) * 100) + ' <span class="sm">vs 3 meses anteriores</span>' : '<span class="sm">' + u3.map((x) => MES[+x.slice(5) - 1].slice(0, 3)).join(", ") + "</span>"}</div>
   <div class="c"><span class="lbl">Melhor mês</span><div class="big num" style="font-size:26px">${melhor ? fR(f[melhor]) : "–"}</div><span class="sm">${melhor ? mesLbl(melhor) : "sem mês fechado ainda"}</span></div>
   <div class="c"><span class="lbl">Média mensal</span><div class="big num" style="font-size:26px">${fech.length ? fR(s(fech) / fech.length) : "–"}</div><span class="sm">${fech.length} ${fech.length === 1 ? "mês fechado" : "meses fechados"}</span></div>
   <div class="c"><span class="lbl">Meses com meta batida</span><div class="big num" style="font-size:26px">${bate}<small> de ${comMeta}</small></div><span class="sm">entre os meses com meta cadastrada</span></div></div>
  <div class="c"><h3>${nm()} mês a mês</h3><p class="d">Barra clara é o mês em andamento. A linha é a meta de cada mês.</p><div class="leg"><span><i class="sq" style="background:var(--serie)"></i>${nm()}</span><span><i class="sq" style="background:var(--serie2)"></i>Mês em andamento</span><span><i style="border-color:var(--ink)"></i>Meta do mês</span></div><div id="g1"></div></div>
  ${n ? `<div class="two" style="grid-template-columns:1fr 1fr"><div class="c"><h3>${kp(P.vendas).n} por mês</h3><p class="d">Quantidade no mês.</p><div id="g3"></div></div><div class="c"><h3>Ticket médio por mês</h3><p class="d">${nm()} dividido por ${kp(P.vendas).n.toLowerCase()}.</p><div id="g4"></div></div></div>` : ""}${hH}</div>`,
    () => { const cur = (i) => ms[i] === ma; if (hD) hD();
      chart($("#g1"), { labels: lb, bars: ms.map((x) => f[x]), lines: [{ v: ms.map((x) => MM[x] ?? null), c: css("--ink"), end: 0 }], h: 270, mark: cur, tipf: (i) => `<b>${mesLbl(ms[i])}</b>${cur(i) ? " (em andamento)" : ""}<br>${nm()}: ${fRf(f[ms[i]])}${MM[ms[i]] ? `<br>Meta: ${fRf(MM[ms[i]])}<br>Atingiu ${fP((f[ms[i]] / MM[ms[i]]) * 100)}` : ""}${cur(i) && c.pass.length ? `<br>Projeção: ${fRf(c.proj)}` : ""}` });
      if (n) { chart($("#g3"), { labels: lb, bars: ms.map((x) => n[x] || 0), fmt: fN, h: 200, mark: cur, tipf: (i) => `<b>${mesLbl(ms[i])}</b><br>${fN(n[ms[i]] || 0)}` });
        chart($("#g4"), { labels: lb, bars: ms.map((x) => (n[x] ? f[x] / n[x] : 0)), fmt: fMoney, h: 200, mark: cur, tipf: (i) => `<b>${mesLbl(ms[i])}</b><br>Ticket médio: ${fMoney(n[ms[i]] ? f[ms[i]] / n[ms[i]] : 0)}` }) } }] };

  T.padroes = () => { const o = D.dias[MAIN] || {}, ds = Object.keys(o).filter((d) => d < D.hoje && o[d] > 0).sort(), W = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"], ag = {}, sm = {};
    if (ds.length < 5) return ['<div class="note">Precisa de pelo menos 5 dias com lançamento pra mostrar os padrões.</div>', null];
    ds.forEach((d) => { const dt = new Date(d + "T12:00"), w = dt.getDay(), q = Math.min(4, Math.floor((dt.getDate() - 1) / 7)); (ag[w] = ag[w] || []).push(o[d]); (sm[q] = sm[q] || []).push(o[d]) });
    const av = (a) => a.reduce((x, y) => x + y, 0) / a.length, wd = [1, 2, 3, 4, 5, 6, 0].filter((w) => ag[w]), best = [...ds].sort((a, b) => o[b] - o[a]).slice(0, 5), tot = av(ds.map((d) => o[d]));
    const mw = wd.reduce((a, w) => (av(ag[w]) > av(ag[a]) ? w : a), wd[0]), pw = wd.reduce((a, w) => (av(ag[w]) < av(ag[a]) ? w : a), wd[0]), desde = MES[+ds[0].slice(5, 7) - 1];
    return [`<div class="grid"><div class="three">
   <div class="c"><span class="lbl">Dia mais forte</span><div class="big" style="font-size:26px">${W[mw]}</div><span class="num sm">${fR(av(ag[mw]))} em média, ${fP((av(ag[mw]) / tot - 1) * 100)} acima do dia comum</span></div>
   <div class="c"><span class="lbl">Dia mais fraco</span><div class="big" style="font-size:26px">${W[pw]}</div><span class="num sm">${fR(av(ag[pw]))} em média, ${fP((1 - av(ag[pw]) / tot) * 100)} abaixo do dia comum</span></div>
   <div class="c"><span class="lbl">Dia comum</span><div class="big num" style="font-size:26px">${fR(tot)}</div><span class="sm">média de ${ds.length} dias com lançamento desde ${desde}</span></div></div>
  <div class="two" style="grid-template-columns:1fr 1fr"><div class="c"><h3>Média por dia da semana</h3><p class="d">Onde o time rende mais.</p><div id="g1"></div></div><div class="c"><h3>Média por semana do mês</h3><p class="d">Mostra se o time deixa pra vender no fim do mês.</p><div id="g2"></div></div></div>
  <div class="c"><h3>Os 5 melhores dias</h3><p class="d">Desde ${desde}.</p><div style="overflow:auto"><table class="num"><thead><tr><th>#</th><th>Dia</th><th>${nm()}</th><th>Contra o dia comum</th></tr></thead><tbody>${best.map((d, i) => `<tr><td>${i + 1}</td><td>${W[new Date(d + "T12:00").getDay()]}, ${dd(d)}</td><td>${fR(o[d])}</td><td><span class="dl good">▲ ${fP((o[d] / tot - 1) * 100)}</span></td></tr>`).join("")}</tbody></table></div></div></div>`,
    () => { chart($("#g1"), { labels: wd.map((w) => W[w]), bars: wd.map((w) => av(ag[w])), h: 220, tipf: (i) => `<b>${W[wd[i]]}</b><br>Média: ${fRf(av(ag[wd[i]]))}<br>${ag[wd[i]].length} dias na conta` });
      const q = [0, 1, 2, 3, 4].filter((x) => sm[x]); chart($("#g2"), { labels: q.map((x) => "Semana " + (x + 1)), bars: q.map((x) => av(sm[x])), h: 220, tipf: (i) => `<b>Semana ${q[i] + 1} do mês</b><br>Média por dia: ${fRf(av(sm[q[i]]))}` }) }] };

  const fd1 = (x) => x.toFixed(1).replace(".", ",");
  const WD = ["Dom", "Seg", "Ter", "Qua", "Qui", "Sex", "Sáb"];
  const dow = (d) => new Date(d + "T12:00").getDay();
  function semanasDe(m) { const o = []; du(m).forEach((d) => { if (!o.length || dow(d) === 1) o.push([]); o[o.length - 1].push(d) }); return o }
  const tileC = (l, v, s) => `<div class="c"><span class="lbl">${l}</span><div class="big num" style="font-size:28px">${v}</div><span class="sm">${s || ""}</span></div>`;
  const spv = (k, i, d) => ((D.sp[k] || {})[i] || {})[d];
  T.funil = () => { const m = S.mes, Z = { fech: 0, prev: null, dPrev: null }, a = calc(m, null, P.atend), o = calc(m, null, P.orc), f = calc(m, null, MAIN), n = P.vendas ? calc(m, null, P.vendas) : null, p = P.pnf ? calc(m, null, P.pnf) : Z, dv = P.dev ? calc(m, null, P.dev) : null;
    const cv = o.fech ? (f.fech / o.fech) * 100 : 0, cvP = o.prev && f.prev != null ? (f.prev / o.prev) * 100 : null, nc = Math.max(0, o.fech - f.fech - p.fech), pa = a.fech ? f.fech / a.fech : 0, paP = a.prev && f.prev != null ? f.prev / a.prev : null;
    const t = D.vend.map((x, i) => { const A = calc(m, i, P.atend).fech, O = calc(m, i, P.orc).fech, F = calc(m, i, MAIN).fech; return { i, n: x.n, A, O, F, cv: O ? (F / O) * 100 : null, pa: A ? F / A : null, nc: Math.max(0, O - F) } }).filter((x) => x.O || x.F).sort((x, y) => y.nc - x.nc);
    const seg = [["Virou " + nm().toLowerCase(), f.fech, "var(--serie)"]]; if (P.pnf) seg.push([kp(P.pnf).n, p.fech, "var(--warn)"]); seg.push(["Não converteu", nc, "var(--serie2)"]);
    const tot = seg.reduce((s, x) => s + x[1], 0) || 1, no = kp(P.orc).n;
    const et = [[kp(P.atend).n, fN(a.fech), a.dPrev, ""], [no, fMoney(o.fech), o.dPrev, a.fech ? fMoney(o.fech / a.fech) + " por atendimento" : ""], [nm(), fR(f.fech), f.dPrev, fP(cv) + " de " + no.toLowerCase() + " vira " + nm().toLowerCase()]];
    if (dv) et.push(["Líquido de devolução", fR(f.fech - dv.fech), null, f.fech ? fd1((dv.fech / f.fech) * 100) + "% devolvido" : ""]);
    const dm = D.dias[MAIN] || {}, dq = D.dias[P.orc] || {};
    const wk = (mm) => semanasDe(mm).map((w) => { const ds = w.filter((d) => !atual(mm) || d < D.hoje), F = ds.reduce((s, d) => s + (dm[d] || 0), 0), O = ds.reduce((s, d) => s + (dq[d] || 0), 0); return ds.length && O ? (F / O) * 100 : null });
    const w1 = wk(m), w0 = prevM(m) >= D.mesMin ? wk(prevM(m)) : [], top = t[0];
    const tl = [tileC("Conversão em valor", fP(cv), cvP != null ? `<span class="dl ${cv >= cvP ? "good" : "bad"}">${cv >= cvP ? "▲" : "▼"} ${fd1(Math.abs(cv - cvP))} pontos</span> vs \u2060mês anterior` : "de " + no.toLowerCase() + " vira " + nm().toLowerCase()),
      tileC(nm() + " por atendimento", fR(pa), paP ? delta((pa / paP - 1) * 100) + " vs \u2060mês anterior" : "")];
    if (n) tl.push(tileC(kp(P.vendas).n + " por atendimento", a.fech ? fd1(n.fech / a.fech) : "–", fN(n.fech) + " em " + fN(a.fech) + " atendimentos"));
    tl.push(tileC("Dinheiro na mesa", fMoney(nc), "orçado que não virou venda" + (P.pnf ? " nem pedido" : "")));
    return [`<div class="grid">
  <div class="four">${tl.join("")}</div>
  <div class="c"><h3>Do atendimento ao dinheiro</h3><p class="d">Cada etapa do caminho e a taxa de passagem de uma pra outra. A variação é contra o mesmo período do \u2060mês anterior.</p>
   <div class="flow">${et.map((e, i) => `${i ? `<div class="fa"><span>${e[3]}</span><i></i></div>` : ""}<div class="fx"><span class="lbl">${e[0]}</span><b class="num">${e[1]}</b>${e[2] != null ? delta(e[2]) : i === 3 ? '<span class="dl neu">já descontado</span>' : delta(null)}</div>`).join("")}</div></div>
  <div class="two" style="grid-template-columns:1fr 1fr">
   <div class="c"><h3>Pra onde foi o valor orçado</h3><p class="d">Tudo que foi orçado no período, dividido pelo que aconteceu com ele.</p>
    <div class="stk">${seg.map((x) => `<i style="width:${(x[1] / tot) * 100}%;background:${x[2]}"></i>`).join("")}</div>
    ${seg.map((x) => `<div class="lg"><i style="background:${x[2]}"></i><span>${x[0]}</span><b class="num">${fMoney(x[1])}</b><em class="num">${fP((x[1] / tot) * 100)}</em></div>`).join("")}
    <div class="note" style="margin-top:12px;color:var(--ink)">Cada ponto de conversão a mais vale <b>${fMoney(o.fech / 100)}</b> no período. ${top && top.nc ? `O maior valor parado está com <b>${top.n}</b>: ${fMoney(top.nc)} orçados sem virar venda.` : ""}</div></div>
   <div class="c"><h3>Conversão por semana</h3><p class="d">Quanto do valor orçado em cada semana virou ${nm().toLowerCase()}.</p><div class="leg"><span><i class="sq" style="background:var(--serie)"></i>${mesLbl(m)}</span><span><i style="border-color:var(--mut);border-top-style:dashed"></i>\u2060Mês anterior</span></div><div id="g1"></div></div></div>
  <div class="c"><h3>Conversão por vendedor</h3><p class="d">Ordenado por valor parado. O traço preto na barra é a conversão do time. Clique pra abrir a ficha.</p><div style="overflow:auto"><table class="num"><thead><tr><th>#</th><th>Vendedor</th><th>Atendimentos</th><th>Orçado</th><th>Realizado</th><th>Conversão</th><th></th><th>Por atendimento</th><th>Valor parado</th></tr></thead><tbody>
   ${t.map((x, i) => `<tr class="rw" data-v="${x.i}"><td>${i + 1}</td><td style="font-weight:600">${x.n}</td><td>${fN(x.A)}</td><td>${fMoney(x.O)}</td><td>${fR(x.F)}</td><td>${x.cv != null ? fP(x.cv) : "–"}</td><td><div class="bar"><i style="width:${Math.min(100, x.cv || 0)}%;background:var(--${x.cv == null ? "serie2" : x.cv >= cv ? "good" : x.cv >= cv * 0.8 ? "warn" : "bad"})"></i><u style="left:${Math.min(100, cv)}%"></u></div></td><td>${x.pa != null ? fR(x.pa) : "–"}</td><td style="font-weight:650">${fMoney(x.nc)}</td></tr>`).join("") || '<tr><td colspan="9" style="text-align:left">Sem lançamento por vendedor neste \u2060mês.</td></tr>'}</tbody></table></div></div>
  </div>`, () => chart($("#g1"), { labels: w1.map((_, i) => "Semana " + (i + 1)), bars: w1, lines: w0.length ? [{ v: w1.map((_, i) => w0[i] ?? null), c: css("--mut"), dash: true }] : [], fmt: (v) => Math.round(v) + "%", h: 230, tipf: (i) => `<b>Semana ${i + 1}</b><br>${mesLbl(m)}: ${w1[i] != null ? fP(w1[i]) : "sem dado"}<br>\u2060Mês anterior: ${w0[i] != null ? fP(w0[i]) : "sem dado"}` })] };


  T.lanc = () => { const m = S.mes, cur = atual(m), c = calc(m, null), ds = c.eixo, ks = D.kpis.map((k) => k.k), L = (i, d) => ks.some((k) => spv(k, i, d) != null), fatd = (i, d) => spv(MAIN, i, d) || 0, ut = new Set(c.dias);
    const vs = D.vend.map((x, i) => ({ i, n: x.n, ativo: x.ativo, fc: x.foraCobranca })).filter((x) => ds.some((d) => L(x.i, d)) || x.ativo);
    const obr = c.pass, u5 = obr.slice(-5), cob = vs.filter((x) => x.ativo && !x.fc);
    vs.forEach((x) => { x.mx = Math.max(1, ...ds.map((d) => fatd(x.i, d))); x.falt = x.ativo && !x.fc ? obr.filter((d) => !L(x.i, d)) : []; x.hoje = cur && L(x.i, D.hoje); x.p = x.falt.filter((d) => u5.includes(d)) });
    const tc = cob.length * obr.length || 1, tf = cob.reduce((s, x) => s + x.falt.length, 0), lh = cob.filter((x) => x.hoje).length, hjUtil = cur && ut.has(D.hoje);
    const pend = cob.filter((x) => x.p.length || (hjUtil && !x.hoje)).sort((x, y) => y.p.length - x.p.length);
    const cell = (x, d) => { const l = L(x.i, d), v = fatd(x.i, d), fut = cur && d > D.hoje, hj = cur && d === D.hoje, nu = !ut.has(d), cls = fut ? "fu" : l ? (v ? "ok" : "z") : hj && !nu ? "hj" : nu || !x.ativo || x.fc ? "sb" : "no";
      return `<i class="hc ${cls}" ${l && v ? `style="opacity:${(0.28 + (0.72 * v) / x.mx).toFixed(2)}"` : ""} data-t="<b>${x.n}</b><br>${WD[dow(d)]}, ${dd(d)}<br>${fut ? "Ainda não chegou" : l ? nm() + ": " + fRf(v) : hj ? "Ainda não lançou hoje" : nu ? "Dia não útil, sem lançamento" : "Sem lançamento"}"></i>` };
    const ult = []; for (const d of [...ds].reverse()) { if (cur && d > D.hoje) continue; vs.filter((x) => L(x.i, d)).sort((x, y) => fatd(y.i, d) - fatd(x.i, d)).forEach((x) => ult.push([d, x])); if (ult.length >= 10) break }
    const ox = D.kpis.filter((k) => k.k !== MAIN).slice(0, 4);
    return [`<div class="grid">
  <div class="four">${tileC(hjUtil ? "Lançaram hoje" : "Vendedores no \u2060mês", hjUtil ? `${lh}<small> de ${cob.length}</small>` : vs.length, hjUtil ? (cob.length - lh ? `${cob.length - lh} ainda não lançaram` : "todo mundo lançou") : "com lançamento ou ativos")}
   ${tileC("Preenchimento do \u2060mês", obr.length ? fP((1 - tf / tc) * 100) : "–", "dos dias úteis fechados têm lançamento")}
   ${tileC("Dias sem lançamento", tf, "somando o time, só dias úteis")}
   ${tileC("Com pendência", cob.filter((x) => x.p.length).length, "faltou lançar nos últimos 5 dias úteis")}</div>
  <div class="c"><h3>Mapa de lançamentos do \u2060mês</h3><p class="d">Cada quadrado é um dia de um vendedor. Quanto mais forte o azul, maior o resultado do dia pra ele. Passe o mouse.</p>
    <div class="leg"><span><i class="sq" style="background:var(--serie)"></i>Lançou</span><span><i class="sq" style="background:var(--badbg);outline:1px solid var(--bad)"></i>Sem lançamento</span><span><i class="sq" style="outline:1.5px dashed var(--warn)"></i>Falta lançar hoje</span><span><i class="sq" style="background:var(--card2);outline:1px solid var(--line)"></i>Dia não útil ou que ainda não chegou</span></div>
    <div style="overflow:auto"><div class="hm" id="hm" style="grid-template-columns:150px repeat(${ds.length},minmax(15px,1fr)) 40px"><span></span>${ds.map((d) => `<span class="hd num">${d.slice(8)}</span>`).join("")}<span class="hd">Falta</span>
     ${vs.map((x) => `<span class="hn" data-v="${x.i}">${x.n}</span>${ds.map((d) => cell(x, d)).join("")}<span class="hd num" style="font-weight:700;color:var(--${x.falt.length ? "bad" : "mut"})">${x.falt.length || "–"}</span>`).join("")}</div></div></div>
  <div class="two" style="grid-template-columns:1fr 1.6fr;align-items:start">
   <div class="c"><h3>Pendências</h3><p class="d">Quem precisa ser lembrado de lançar.</p>${pend.length ? pend.slice(0, 10).map((x) => `<div class="pd"><div><b data-v="${x.i}" style="cursor:pointer">${x.n}</b><span>${[hjUtil && !x.hoje ? "hoje" : null, ...x.p.map(dd)].filter(Boolean).join(", ")}</span></div></div>`).join("") : '<div class="note">Ninguém com pendência.</div>'}${opts.onLancar ? '<div style="margin-top:12px"><button class="btn pri" data-acao="lancar">Lançar vendas</button></div>' : ""}</div>
   <div class="c"><h3>Últimos lançamentos</h3><p class="d">Os mais recentes, do maior pro menor em cada dia.</p><div style="overflow:auto"><table class="num"><thead><tr><th>Dia</th><th>Vendedor</th><th>${nm()}</th>${ox.map((k) => `<th>${k.n}</th>`).join("")}</tr></thead><tbody>
    ${ult.slice(0, 10).map(([d, x]) => `<tr><td>${dd(d)}</td><td style="font-weight:600">${x.n}</td><td>${fRf(fatd(x.i, d))}</td>${ox.map((k) => `<td>${spv(k.k, x.i, d) != null ? fK(k.k, spv(k.k, x.i, d)) : "–"}</td>`).join("")}</tr>`).join("") || '<tr><td colspan="9" style="text-align:left">Sem lançamento neste \u2060mês.</td></tr>'}</tbody></table></div></div></div>
  </div>`, () => { const h = $("#hm"); h.onmousemove = (e) => { const q = e.target.closest(".hc"); q ? showTip(e, q.dataset.t) : hideTip() }; h.onmouseleave = hideTip }] };

  T.gv = () => { const m = S.mes, c = calc(m, null), cur = c.cur, t = time(m).sort((x, y) => y.real - x.real), mx = Math.max(...t.map((x) => x.real), 1), o = D.sp[MAIN] || {}, dm = D.dias[MAIN] || {};
    const hj = cur ? t.map((x) => ({ n: x.n, h: (o[x.i] || {})[D.hoje] || 0 })).filter((x) => x.h).sort((x, y) => y.h - x.h) : [], th = cur ? dm[D.hoje] || 0 : 0;
    const bd = Object.keys(dm).filter(den(m)).sort((x, y) => dm[y] - dm[x]).slice(0, 6);
    const pc = Math.min(100, c.pMeta || 0), C = 2 * Math.PI * 42;
    return [`<div class="grid"><div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><button class="btn pri" id="fs">Abrir em tela cheia</button><span class="sm">É a tela pra deixar na TV do time. Em tela cheia ela ocupa o monitor inteiro.</span></div>
  <div class="tv" id="tv"><div class="tvw">
   <div class="tvh"><div><b>${D.empresa.toUpperCase()}</b><span>${D.recorte ? D.recorte + " · " : ""}${mesLbl(m)}${cur ? " · " + c.rest + (c.rest === 1 ? " dia útil pela frente" : " dias úteis pela frente") : " · \u2060mês fechado"}</span></div><div class="tck num" id="ck"></div></div>
   <div class="tvb">
    <div class="tv1"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="42" fill="none" stroke="rgba(255,255,255,.12)" stroke-width="9"/><circle cx="50" cy="50" r="42" fill="none" stroke="#7CC4FF" stroke-width="9" stroke-linecap="round" stroke-dasharray="${(C * pc) / 100} ${C}" transform="rotate(-90 50 50)"/><text x="50" y="52" text-anchor="middle" font-size="21" font-weight="800" fill="#fff">${c.meta ? fP(c.pMeta) : "–"}</text><text x="50" y="63" text-anchor="middle" font-size="5.5" letter-spacing="1" fill="rgba(255,255,255,.7)">DA META</text></svg>
     <div class="tvn num">${fR(c.real)}</div><div class="tvs num">${c.meta ? "de " + fR(c.meta) : nm()}</div>
     <div class="tvk num">${c.meta ? `<div><b>${fR(Math.max(0, c.meta - c.real))}</b><span>faltam</span></div>` : ""}<div><b>${cur && c.meta ? fR(c.nec) : fR(c.ritmo)}</b><span>${cur && c.meta ? "por dia pra bater" : "média por dia útil"}</span></div></div></div>
    <div class="tv2"><h4>Ranking do \u2060mês</h4>${t.slice(0, 8).map((x, i) => `<div class="tvr"><em class="${i < 3 ? "p" + (i + 1) : ""}">${i + 1}</em><span>${x.n}</span><div><i style="width:${(x.real / mx) * 100}%"></i></div><b class="num">${fR(x.real)}</b><u class="num">${x.meta ? fP(x.pMeta) : ""}</u></div>`).join("") || '<div class="tvs">Sem lançamento por vendedor.</div>'}</div>
    <div class="tv3"><h4>${cur ? "Hoje" : "Melhores dias"}</h4>${cur ? `<div class="tvn num" style="font-size:2.6em">${fR(th)}</div>${c.meta ? `<div class="tvs num">o dia pede ${fR(c.nec)}</div><div class="tvp"><i style="width:${Math.min(100, c.nec ? (th / c.nec) * 100 : 0)}%"></i></div>` : '<div style="height:1em"></div>'}${hj.slice(0, 6).map((x) => `<div class="tvl"><span>${x.n}</span><b class="num">${fR(x.h)}</b></div>`).join("")}` : bd.map((d) => `<div class="tvl"><span>${WD[dow(d)]}, ${dd(d)}</span><b class="num">${fR(dm[d])}</b></div>`).join("")}</div></div>
   <div class="tvf">${cur && hj[0] ? `Destaque de hoje: <b>${hj[0].n}</b> com ${fR(hj[0].h)}` : t[0] ? `Melhor do \u2060mês: <b>${t[0].n}</b> com ${fR(t[0].real)}` : ""}</div></div></div></div>`,
    () => { clearInterval(relogio); const tk = () => { const e = $("#ck"); if (!e) { clearInterval(relogio); return } e.textContent = new Date().toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) }; tk(); relogio = setInterval(tk, 15000);
      $("#fs").onclick = () => { const e = $("#tv"); e.requestFullscreen && e.requestFullscreen() } }] };

  let relogio: any = null;
  const TIT = { visao: "Visão geral", ritmo: "Ritmo da meta", time: "Time comercial", ficha: "Ficha do vendedor", indic: "Indicadores", evol: "Evolução", padroes: "Padrões de venda", funil: "Funil e conversão", lanc: "Lançamentos", gv: "Gestão à vista" };
  function popPer() { const p = per(S.mes), mn = D.mesNav + "-01", de = p.ini < mn ? mn : p.ini > D.hoje ? D.hoje : p.ini, ate = p.fim > D.hoje ? D.hoje : p.fim;
    return `<div class="perpop"><div class="perl">Atalhos</div><div class="pero">${PRE().map((x) => `<button data-per="${x[1]}" class="${x[1] === S.mes ? "on" : ""}">${x[0]}</button>`).join("")}</div><div class="perl">Entre datas</div><div class="perd"><label>De<input type="date" id="pde" min="${mn}" max="${D.hoje}" value="${de}"></label><label>Até<input type="date" id="pate" min="${mn}" max="${D.hoje}" value="${ate}"></label></div><button class="perap" data-acao="peraplicar">Aplicar</button><div class="perm" id="perm"></div></div>` }
  function topo() { const c = calc(S.mes, null), cur = c.cur, ep = ehPer(S.mes), hist = S.tela === "evol" || S.tela === "padroes";
    const mains = D.mains.length > 1 ? `<div class="seg" title="Qual meta principal guia o painel">${D.mains.map((k) => `<button class="${k === MAIN ? "on" : ""}" data-main="${k}">${kp(k).n}</button>`).join("")}</div>` : "";
    const sub = hist && ep ? " · esta tela usa o histórico inteiro, o período não se aplica" : ep ? (cur ? " · dados até " + dd(D.hoje) + ", contando hoje · " + c.pass.length + " de " + c.dias.length + (c.dias.length === 1 ? " dia útil" : " dias úteis") : " · período fechado · " + c.dias.length + (c.dias.length === 1 ? " dia útil" : " dias úteis")) : cur ? " · dados até " + dd(D.hoje) + ", " + c.pass.length + " de " + c.dias.length + " dias úteis fechados" : " · mês fechado";
    return `<div class="top"><div><h1>${TIT[S.tela]}</h1><div class="sub">${D.empresa}${D.recorte ? " · " + D.recorte : ""} · ${mesLbl(S.mes)}${sub}</div></div><div class="sp"></div>${mains}
    <div class="perw"><div class="mesnav"><button data-mes="-1" title="Período anterior" ${okPer(navPer(S.mes, -1)) ? "" : "disabled"}>‹</button><button class="perbt" data-acao="per" title="Escolher o período"><b>${mesLbl(S.mes)}</b><i>▾</i></button><button data-mes="1" title="Próximo período" ${!cur && okPer(navPer(S.mes, 1)) ? "" : "disabled"}>›</button></div>${S.perAb ? popPer() : ""}</div>${opts.onLancar ? '<button class="btn pri" data-acao="lancar">Lançar vendas</button>' : ""}</div>` }
  const pintaTopo = () => { $("#topo").innerHTML = tx(topo()) };
  const aplicarPer = () => { const a = ($("#pde") || {}).value, b = ($("#pate") || {}).value, msg = $("#perm"), avisa = (t) => { if (msg) msg.textContent = t };
    if (!a || !b) return avisa("Escolha as duas datas.");
    let i = a <= b ? a : b, f = a <= b ? b : a; const mn = D.mesNav + "-01"; if (i < mn) i = mn; if (f > D.hoje) f = D.hoje; if (i > f) return avisa("Período fora dos dados disponíveis.");
    const mm = i.slice(0, 7), m = i === mm + "-01" && f === per(mm).fim ? mm : mkPer(i, f); // mês cheio vira a visão de mês
    if (!okPer(m)) return avisa("Período fora dos dados disponíveis.");
    S.mes = m; S.perAb = false; S.sim = null; render() };
  function render() { CC.clear(); tema(); papeis(); erro = null;
    if (!T[S.tela] || (S.tela === "funil" && !temFunil())) S.tela = "visao";
    let html, after;
    try { [html, after] = T[S.tela]() } catch (e) { console.error("[kpis2] tela", S.tela, e); erro = e; html = '<div class="note">Não consegui montar esta tela com os dados desta empresa. Use a versão clássica enquanto isso é corrigido.</div>'; after = null }
    if (ehPer(S.mes) && !okPer(S.mes)) S.mes = D.hoje.slice(0, 7);
    pintaTopo(); $("#tela").innerHTML = tx(html);
    try { after && after() } catch (e) { console.error("[kpis2] gráficos", S.tela, e); erro = e }
    opts.onTela && opts.onTela(S.tela === "ficha" ? "time" : S.tela, { alertas: alertas(D.hoje.slice(0, 7)).filter((a) => a.g !== "good").length, funil: temFunil(), mes: S.mes, main: MAIN }) }
  const clique = (e) => { const q = (s) => e.target.closest(s), g = q("[data-go]"), v = q("[data-v]"), k = q("[data-kpi]"), o = q("[data-ord]"), mn = q("[data-main]"), ms = q("[data-mes]"), ac = q("[data-acao]"), pr = q("[data-per]"), noPop = q(".perpop");
    if (S.perAb && !noPop && !(ac && ac.dataset.acao === "per")) { S.perAb = false; pintaTopo() }
    if (pr) { if (okPer(pr.dataset.per)) { S.mes = pr.dataset.per; S.perAb = false; S.sim = null; render() } return }
    if (ac) { const qual = ac.dataset.acao; if (qual === "lancar" && opts.onLancar) opts.onLancar(); else if (qual === "per") { S.perAb = !S.perAb; pintaTopo() } else if (qual === "peraplicar") aplicarPer(); return }
    if (noPop) return;
    if (mn) { MAIN = mn.dataset.main; S.kpi = null; S.sim = null; render(); return }
    if (ms) { if (ms.disabled) return; const nv = navPer(S.mes, ms.dataset.mes === "-1" ? -1 : 1); if (okPer(nv)) { S.mes = nv; S.sim = null; render() } return }
    if (o) { S.ord = o.dataset.ord; render(); return }
    if (v) { S.vend = +v.dataset.v; S.tela = "ficha"; render(); subir(); return }
    if (k) { S.kpi = k.dataset.kpi; S.tela = "indic"; render(); subir(); return }
    if (g) { S.tela = g.dataset.go; render(); subir() } };
  const subir = () => { try { const r = root.getBoundingClientRect(); if (r.top < 0) root.scrollIntoView({ block: "start" }) } catch (e) { /* sem rolagem */ } };
  root.addEventListener("click", clique);
  const cliqueFora = (e) => { if (S.perAb && !root.contains(e.target)) { S.perAb = false; pintaTopo() } };
  document.addEventListener("mousedown", cliqueFora);
  let rz: any, larg = root.clientWidth;
  const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(() => { if (Math.abs(root.clientWidth - larg) < 8) return; larg = root.clientWidth; clearTimeout(rz); rz = setTimeout(render, 150) }) : null;
  ro && ro.observe(root);
  render();
  return { ir(t) { if (T[t]) { S.tela = t; render() } }, ficha(i) { if (D.vend[i]) { S.vend = i; S.tela = "ficha"; render() } }, definir(o) { if (o.mes && okPer(o.mes)) S.mes = o.mes; if (o.main && D.mains.includes(o.main)) MAIN = o.main; render() }, estado: () => ({ tela: S.tela, mes: S.mes, main: MAIN }), erro: () => erro, telas: () => Object.keys(T), render,
    destruir() { clearInterval(relogio); clearTimeout(rz); ro && ro.disconnect(); root.removeEventListener("click", clique); document.removeEventListener("mousedown", cliqueFora); root.innerHTML = "" } };
}
