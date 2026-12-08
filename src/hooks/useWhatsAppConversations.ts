import { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { RealtimeChannel } from "@supabase/supabase-js";

export interface WhatsAppContact {
  id: string;
  phone: string;
  name: string | null;
  profile_picture_url: string | null;
}

export interface WhatsAppInstance {
  id: string;
  instance_name: string;
  display_name: string | null;
}

export interface WhatsAppOfficialInstance {
  id: string;
  display_name: string | null;
  phone_number: string | null;
}

export interface WhatsAppConversation {
  id: string;
  instance_id: string | null;
  official_instance_id: string | null;
  instagram_instance_id?: string | null;
  contact_id: string;
  status: string;
  assigned_to: string | null;
  lead_id: string | null;
  sector_id: string | null;
  last_message: string | null;
  last_message_at: string | null;
  unread_count: number;
  created_at: string;
  updated_at: string;
  channel?: "whatsapp" | "instagram";
  contact?: WhatsAppContact;
  lead?: {
    id: string;
    name: string;
    company?: string | null;
    origin_id?: string | null;
    stage_id?: string | null;
  };
  assigned_staff?: {
    id: string;
    name: string;
    avatar_url: string | null;
  };
  instance?: WhatsAppInstance;
  official_instance?: WhatsAppOfficialInstance;
}

interface UseWhatsAppConversationsOptions {
  instanceId?: string | null;
  status?: string;
  assignedTo?: string | null;
}

const ordenarPorUltima = <T extends { last_message_at: string | null; id: string }>(lista: T[]) =>
  lista.sort((a, b) => {
    const dA = a.last_message_at ? new Date(a.last_message_at).getTime() : 0;
    const dB = b.last_message_at ? new Date(b.last_message_at).getTime() : 0;
    return dB - dA || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
  });

export function useWhatsAppConversations(options: UseWhatsAppConversationsOptions = {}) {
  const [conversations, setConversations] = useState<WhatsAppConversation[]>([]);
  const [loading, setLoading] = useState(true);
  // depois da primeira carga, toda atualização é silenciosa (sem apagar a lista e perder a posição)
  const loadedOnce = useRef(false);
  const [error, setError] = useState<Error | null>(null);

  // corrida: só a carga mais nova pode escrever na lista
  const cargaAtual = useRef(0);
  // ids já na lista, pra o realtime saber se precisa buscar a conversa
  const idsCarregados = useRef<Set<string>>(new Set());
  useEffect(() => { idsCarregados.current = new Set(conversations.map((c) => String(c.id))); }, [conversations]);

  const fetchConversations = async () => {
    const minhaCarga = ++cargaAtual.current;
    // Recarga com a lista já na tela (11/11/2026, Fabrício: "quando chega muita msg, eu clico em uma aí some
    // todas, depois volta"): antes a lista voltava só com as 300 mais recentes e o resto reaparecia aos poucos.
    // Agora a lista antiga fica na tela até a nova estar completa, e só aí troca de uma vez.
    const refazendo = loadedOnce.current;
    try {
      if (!loadedOnce.current) setLoading(true);

      // Paginação por cursor (08/12/2026): antes era .range(from, to) e, com OFFSET de 15 mil, o banco montava
      // as 15 mil conversas puladas (com contato, lead etc.) só pra descartar: ~480 ms por lote no fim da
      // carteira. Agora cada lote pede "as próximas depois da última que já veio", pelo índice
      // idx_crm_wa_conv_lista (last_message_at desc nulls last, id) where pessoal = false: ~40 ms por lote.
      type Cursor = { at: string | null; id: string } | null;
      const pagina = (tamanho: number, cursor: Cursor) => {
        let query = supabase
          .from('crm_whatsapp_conversations')
          .select(`
            *,
            contact:crm_whatsapp_contacts(*),
            lead:crm_leads(id, name, company, origin_id, stage_id),
            assigned_staff:onboarding_staff(id, name, avatar_url),
            instance:whatsapp_instances(id, instance_name, display_name),
            official_instance:whatsapp_official_instances(id, display_name, phone_number)
          `)
          // conversa do WhatsApp pessoal do Fabrício nunca entra no Atendimento, nem depois que o número
          // é excluído e a conversa fica sem instância (28/10/2026: 654 órfãs de fabricio-pessoal apareciam)
          .eq('pessoal', false)
          .order('last_message_at', { ascending: false, nullsFirst: false })
          .order('id', { ascending: true })
          .limit(tamanho);

        if (cursor) {
          query = cursor.at
            ? query.or(`last_message_at.lt."${cursor.at}",and(last_message_at.eq."${cursor.at}",id.gt.${cursor.id}),last_message_at.is.null`)
            : query.is('last_message_at', null).gt('id', cursor.id);
        }

        if (options.instanceId) query = query.eq('instance_id', options.instanceId);
        if (options.status) query = query.eq('status', options.status);
        if (options.assignedTo) query = query.eq('assigned_to', options.assignedTo);
        return query;
      };

      // As conversas recentes são as que o atendente precisa ver agora: essas aparecem
      // na hora e o resto da carteira entra em segundo plano, sem travar a tela.
      const PRIMEIRA = 300;
      const LOTE = 1000;
      const { data: inicio, error: erroInicio } = await pagina(PRIMEIRA, null);
      if (erroInicio) throw erroInicio;
      if (minhaCarga !== cargaAtual.current) return;

      // Por id (09/11/2026): a carga é por blocos ordenados pela última mensagem; com mensagem chegando
      // no meio (disparo rodando), a conversa desce de bloco e vinha 2 ou 3 vezes. A cópia repetida
      // ficava presa na tela e o filtro "Não lidas" parecia não funcionar.
      const porId = new Map<string, any>();
      const juntar = (linhas: any[] | null) => { for (const l of linhas || []) porId.set(String(l.id), l); };
      juntar(inicio);
      if (!refazendo) setConversations(ordenarPorUltima(Array.from(porId.values())) as any);
      loadedOnce.current = true;
      setLoading(false);

      const cursorDe = (linhas: any[]): Cursor => {
        const ult = linhas[linhas.length - 1];
        return ult ? { at: ult.last_message_at ?? null, id: String(ult.id) } : null;
      };
      let cursor = cursorDe(inicio || []);
      let continuar = (inicio || []).length >= PRIMEIRA;
      while (continuar && cursor) {
        const { data: lote, error: erroLote } = await pagina(LOTE, cursor);
        if (erroLote) throw erroLote;
        if (minhaCarga !== cargaAtual.current) return;
        if (!lote || lote.length === 0) break;
        juntar(lote);
        if (!refazendo) setConversations(ordenarPorUltima(Array.from(porId.values())) as any);
        if (lote.length < LOTE) break;
        cursor = cursorDe(lote);
      }
      if (refazendo && minhaCarga === cargaAtual.current) setConversations(ordenarPorUltima(Array.from(porId.values())) as any);
    } catch (err) {
      console.error('Error fetching conversations:', err);
      if (minhaCarga === cargaAtual.current) setError(err as Error);
    } finally {
      if (minhaCarga === cargaAtual.current) setLoading(false);
    }
  };

  useEffect(() => {
    fetchConversations();

    // Tempo real em lotes (16/11/2026). Durante um disparo chegam mais de 200 mudanças de conversa por
    // minuto e cada uma redesenhava a lista inteira (e buscava a conversa no banco): a tela travava e a
    // conversa clicada demorava a abrir. Agora as mudanças se acumulam e entram juntas a cada 1,2 s, as
    // conversas novas vêm numa consulta só e a lista só é reordenada quando a data da última mensagem muda.
    const pendentes = new Map<string, Record<string, unknown>>();
    const buscar = new Set<string>();
    const removidas = new Set<string>();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let vivo = true;
    const aplicar = async () => {
      timer = null;
      const upd = new Map(pendentes); pendentes.clear();
      const ids = Array.from(buscar); buscar.clear();
      const del = new Set(removidas); removidas.clear();
      const completas = ids.length ? await fetchVariasConversas(ids.slice(0, 300)) : [];
      if (!vivo) return;
      setConversations((prev) => {
        const novas = new Map<string, WhatsAppConversation>(completas.map((c) => [String(c.id), c] as [string, WhatsAppConversation]));
        let reordenar = false;
        let lista = prev.filter((c) => !del.has(String(c.id))).map((c) => {
          const inteira = novas.get(String(c.id));
          if (inteira) { novas.delete(String(c.id)); if (inteira.last_message_at !== c.last_message_at) reordenar = true; return inteira; }
          const u = upd.get(String(c.id));
          if (!u) return c;
          if (u.last_message_at !== c.last_message_at) reordenar = true;
          return { ...c, ...u } as unknown as WhatsAppConversation;
        });
        if (novas.size) { lista = [...Array.from(novas.values()), ...lista]; reordenar = true; }
        return reordenar ? ordenarPorUltima(lista) : lista;
      });
    };
    const agendar = () => { if (!timer) timer = setTimeout(aplicar, 1200); };

    // Subscribe to realtime updates
    const channel: RealtimeChannel = supabase
      .channel('whatsapp_conversations_changes')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'crm_whatsapp_conversations',
        },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            // conversa nova: vem completa (com contato e lead) na próxima leva
            if (!(payload.new as any).pessoal) buscar.add(String(payload.new.id));
          } else if (payload.eventType === 'UPDATE') {
            const id = String((payload.new as any).id);
            // Conversa que subiu de bloco durante a carga pode ter ficado de fora: traz quando mexer nela.
            if (loadedOnce.current && !idsCarregados.current.has(id) && !(payload.new as any).pessoal
                && !options.instanceId && !options.status && !options.assignedTo) buscar.add(id);
            pendentes.set(id, { ...(pendentes.get(id) || {}), ...(payload.new as Record<string, unknown>) });
          } else if (payload.eventType === 'DELETE') {
            removidas.add(String(payload.old.id));
          }
          agendar();
        }
      )
      .subscribe();

    return () => {
      vivo = false;
      if (timer) clearTimeout(timer);
      supabase.removeChannel(channel);
    };
  }, [options.instanceId, options.status, options.assignedTo]);

  // Várias conversas completas de uma vez (usado pelo tempo real em lotes)
  const fetchVariasConversas = async (ids: string[]): Promise<WhatsAppConversation[]> => {
    const { data, error } = await supabase
      .from('crm_whatsapp_conversations')
      .select(`
        *,
        contact:crm_whatsapp_contacts(*),
        lead:crm_leads(id, name, company, origin_id, stage_id),
        assigned_staff:onboarding_staff(id, name, avatar_url),
        instance:whatsapp_instances(id, instance_name, display_name),
        official_instance:whatsapp_official_instances(id, display_name, phone_number)
      `)
      .in('id', ids);
    if (error) {
      console.error('Error fetching conversations batch:', error);
      return [];
    }
    return ((data || []) as any[]).filter((c) => !c.pessoal) as WhatsAppConversation[];
  };

  const fetchSingleConversation = async (id: string): Promise<WhatsAppConversation | null> => {
    const { data, error } = await supabase
      .from('crm_whatsapp_conversations')
      .select(`
        *,
        contact:crm_whatsapp_contacts(*),
        lead:crm_leads(id, name, company, origin_id, stage_id),
        assigned_staff:onboarding_staff(id, name, avatar_url),
        instance:whatsapp_instances(id, instance_name, display_name),
        official_instance:whatsapp_official_instances(id, display_name, phone_number)
      `)
      .eq('id', id)
      .single();

    if (error) {
      console.error('Error fetching single conversation:', error);
      return null;
    }
    if ((data as any)?.pessoal) return null;

    return data;
  };

  const updateConversation = async (id: string, updates: Partial<WhatsAppConversation>) => {
    const { error } = await supabase
      .from('crm_whatsapp_conversations')
      .update(updates)
      .eq('id', id);

    if (error) throw error;
  };

  const markAsRead = async (id: string) => {
    await updateConversation(id, { unread_count: 0, unread_manual: false } as any);
    // Leu no Atendimento = lido no WhatsApp também (não bloqueia a tela se falhar).
    supabase.functions.invoke('evolution-api', { body: { action: 'markRead', conversationId: id } }).catch(() => {});
  };

  // Marcar como não lida (19/10/2026): volta a conversa pra fila de não lidas (contador 1).
  const markAsUnread = async (id: string) => {
    // unread_manual: o webhook do celular não desfaz (19/10/2026, "tinha que marcar 3x")
    await updateConversation(id, { unread_count: 1, unread_manual: true } as any);
  };

  const assignToStaff = async (id: string, staffId: string | null) => {
    await updateConversation(id, { assigned_to: staffId });
  };

  const closeConversation = async (id: string) => {
    await updateConversation(id, { status: 'closed' });
  };

  const reopenConversation = async (id: string) => {
    await updateConversation(id, { status: 'open' });
  };

  return {
    conversations,
    loading,
    error,
    refetch: fetchConversations,
    updateConversation,
    markAsRead,
    markAsUnread,
    assignToStaff,
    closeConversation,
    reopenConversation,
  };
}