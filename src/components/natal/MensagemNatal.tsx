import { useEffect, useState } from "react";
import { useLocation } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ehNatalTela, hojeBrasilia, MENSAGENS_NATAL } from "./natal";
import "./natal.css";

// Mensagem natalina do dia (04/12 a 25/12/2026): aparece uma vez por dia por usuário,
// no primeiro acesso do dia a uma área logada do sistema. Nunca no site público.
const AREAS_LOGADAS = ["/onboarding-tasks", "/crm", "/portal/app"];
const chave = (uid: string) => `nx-natal-msg:${uid}`;

const lerVisto = (uid: string) => { try { return localStorage.getItem(chave(uid)); } catch { return null; } };
const marcarVisto = (uid: string, dia: string) => { try { localStorage.setItem(chave(uid), dia); } catch { /* sem armazenamento: mostra de novo, sem quebrar */ } };

const dataPorExtenso = () => {
  const t = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long" }).format(new Date());
  return t.charAt(0).toUpperCase() + t.slice(1);
};

export const MensagemNatal = () => {
  const { pathname } = useLocation();
  const [aberta, setAberta] = useState(false);
  const [texto, setTexto] = useState("");

  useEffect(() => {
    if (!ehNatalTela()) return;
    const naArea = AREAS_LOGADAS.some((a) => pathname === a || pathname.startsWith(a + "/")) && !pathname.endsWith("/login");
    if (!naArea) return;
    const dia = hojeBrasilia();
    const msg = MENSAGENS_NATAL[dia];
    if (!msg) return;
    let ativo = true;
    supabase.auth.getSession().then(({ data }) => {
      const uid = data.session?.user?.id;
      if (!ativo || !uid || lerVisto(uid) === dia) return;
      marcarVisto(uid, dia);
      setTexto(msg);
      setAberta(true);
    });
    return () => { ativo = false; };
  }, [pathname]);

  if (!texto) return null;

  return (
    <Dialog open={aberta} onOpenChange={setAberta}>
      <DialogContent className="nx-mensagem max-w-md overflow-hidden p-0">
        <div className="relative h-9" style={{ backgroundImage: "url(/natal/festao.webp)", backgroundRepeat: "repeat-x", backgroundSize: "auto 34px", backgroundPosition: "center 0" }}>
          <img src="/natal/laco.webp" alt="" className="absolute left-1/2 top-0 h-10 w-auto -translate-x-1/2" />
        </div>
        <div className="px-6 pb-6 pt-3 text-center">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{dataPorExtenso()}</p>
          <DialogTitle className="mt-1 text-lg font-bold">Mensagem do dia</DialogTitle>
          <DialogDescription className="mt-3 text-base leading-relaxed text-foreground">{texto}</DialogDescription>
          <button
            type="button"
            onClick={() => setAberta(false)}
            className="mt-5 inline-flex h-10 items-center justify-center rounded-md px-6 text-sm font-semibold text-white transition-opacity hover:opacity-90"
            style={{ background: "#F40505" }}
          >
            Bora pra cima
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default MensagemNatal;
