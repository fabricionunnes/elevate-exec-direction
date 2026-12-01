// Conversas de grupo no Atendimento (Fabrício, 01/12/2026): o botão de grupos da lista
// também vale pro aviso de mensagem nova. Grupo desligado = some da lista, dos contadores
// e não toca aviso. A escolha é por pessoa, no navegador.
export const CHAVE_MOSTRAR_GRUPOS = "crm_inbox_show_groups";

/** Conversa de grupo do WhatsApp: o "telefone" é o JID do grupo (120363… ou …@g.us). */
export const ehConversaDeGrupo = (c: any): boolean => {
  if (c?.channel === "instagram") return false;
  const bruto = String(c?.contact?.phone || "");
  if (bruto.includes("@g.us")) return true;
  const digitos = bruto.replace(/\D/g, "");
  return digitos.startsWith("120363") && digitos.length > 15;
};

export const lerMostrarGrupos = (): boolean => {
  try { return localStorage.getItem(CHAVE_MOSTRAR_GRUPOS) !== "0"; } catch { return true; }
};

export const salvarMostrarGrupos = (mostrar: boolean) => {
  try { localStorage.setItem(CHAVE_MOSTRAR_GRUPOS, mostrar ? "1" : "0"); } catch { /* sem storage */ }
};
