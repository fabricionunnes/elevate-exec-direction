import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { useThemeCustomization } from "@/contexts/ThemeCustomizationContext";
import { useTenant } from "@/contexts/TenantContext";

// Nexus inteiro no padrão do CRM (Fabrício, 31/12/2026: "quero também todo o padrão do sistema inteiro
// nexus começando do dashboard no mesmo padrão"). Nas telas internas (Nexus, Financeiro e CRM) o <html>
// fica com "crm-cockpit" (paleta e fonte no index.css) e "dark" (liga as variantes escuras do Tailwind,
// inclusive em janelas e menus que abrem em portal). Site, páginas públicas, login e white label seguem
// com o tema próprio.
const INTERNAS = [/^\/onboarding-tasks(\/|$)/, /^\/crm(\/|$)/];
const FORA = [/^\/onboarding-tasks\/(login|reset-password)(\/|$)/];

export const rotaNoPadraoCockpit = (pathname: string) =>
  INTERNAS.some((r) => r.test(pathname)) && !FORA.some((r) => r.test(pathname));

export function TemaCockpit() {
  const { pathname } = useLocation();
  const { currentPreset } = useThemeCustomization();
  const { isWhiteLabel } = useTenant();
  const ativo = !isWhiteLabel && rotaNoPadraoCockpit(pathname);
  const temaEscuroRef = useRef(currentPreset.isDark);
  temaEscuroRef.current = currentPreset.isDark;

  useEffect(() => {
    if (!ativo) return;
    const raiz = document.documentElement;
    // o tema do sistema reaplica a própria classe quando carrega, por isso o observador
    const garantir = () => {
      if (!raiz.classList.contains("crm-cockpit")) raiz.classList.add("crm-cockpit");
      if (!raiz.classList.contains("dark")) raiz.classList.add("dark");
    };
    garantir();
    const obs = new MutationObserver(garantir);
    obs.observe(raiz, { attributes: true, attributeFilter: ["class"] });
    return () => {
      obs.disconnect();
      raiz.classList.remove("crm-cockpit");
      raiz.classList.toggle("dark", temaEscuroRef.current);
    };
  }, [ativo]);

  return null;
}
