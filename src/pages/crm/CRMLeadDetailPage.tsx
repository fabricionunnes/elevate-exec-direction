import { useEffect, useState, useCallback } from "react";
import { useParams, useNavigate, Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { syncLeadToClint } from "@/hooks/useClintSync";
import { useCallDock } from "@/components/crm/call/CallDockProvider";
import { WhatsAppMessageDialog } from "@/components/onboarding-tasks/WhatsAppMessageDialog";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { samePhone } from "@/hooks/useLinkedLeads";
import { sendLoggedWhatsAppText, ensureWhatsAppConversation } from "@/lib/whatsapp/sendLoggedWhatsAppText";
import { getDefaultWhatsAppInstance } from "@/utils/whatsapp-defaults";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { 
  Phone, 
  MessageSquare, 
  Mail,
  Calendar,
  StickyNote,
  Flag,
  ChevronLeft,
  ChevronRight,
  MoreHorizontal,
  Trophy,
  XCircle,
  X,
  Plus,
  Smile,
  Trash2,
  ArrowRightLeft,
  Copy,
  FileSignature,
  FileText,
  Building2,
  Activity,
  User,
  Briefcase,
  FileAudio,
  ClipboardList,
  ScanLine,
  Video,
  ScrollText,
  FolderOpen,
  History,
  Sparkles,
  MessagesSquare,
  CreditCard,
  ShieldCheck,
  Lock,
} from "lucide-react";
import { AddLeadNoteDialog } from "@/components/crm/lead-detail/AddLeadNoteDialog";
import { LeadSummaryTab } from "@/components/crm/lead-detail/lead-summary/LeadSummaryTab";
import { DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { toast } from "sonner";
import { useCRMContext } from "./CRMLayout";
import { useCRMPipelinePermissions } from "@/hooks/useCRMPipelinePermissions";
import { StageGateDialog } from "@/components/crm/StageGateDialog";
import { checkStageGate, gateIsBlocked, logGateOverride, type LeadGateResult } from "@/lib/crm/stageGate";
import { createStageActivities } from "@/hooks/useStageActions";
import { createProjectFromWonLead } from "@/hooks/useCreateProjectOnWon";
import { trackMeetingEventOnStageChange, isRealizedStage } from "@/hooks/useMeetingEventTracker";
import {
  LeadActivitiesTab,
  LeadCustomFieldsTab,
  LeadFilesTab,
  LeadHistoryTab,
  LeadTranscriptionTab,
} from "@/components/crm/lead-detail";
import { LeadContractDataTab } from "@/components/crm/lead-detail/LeadContractDataTab";
import { LeadPaymentPanel } from "@/components/crm/lead-detail/LeadPaymentPanel";
import { useMetaAdNames } from "@/components/crm/useMetaAdNames";
import { LeadProposalTab } from "@/components/crm/lead-detail/LeadProposalTab";
import { LeadConversationsTab } from "@/components/crm/lead-detail/LeadConversationsTab";
import { LeadFormAnswersTab } from "@/components/crm/lead-detail/LeadFormAnswersTab";
import { LeadScannerTab } from "@/components/crm/lead-detail/LeadScannerTab";
import { LeadMeetingsPanel } from "@/components/crm/lead-detail/LeadMeetingsPanel";
import { LeadCalendarDialog } from "@/components/crm/lead-detail/LeadCalendarDialog";
import { OwnerSelector } from "@/components/crm/lead-detail/OwnerSelector";
import { SendContractButton } from "@/components/crm/SendContractButton";
import { LeadMeetingActions } from "@/components/crm/LeadMeetingActions";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { OfficialTemplateSendDialog } from "@/components/crm/OfficialTemplateSendDialog";
import { ConvertLeadToCompanyDialog } from "@/components/crm/lead-detail/ConvertLeadToCompanyDialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AddActivityDialog } from "@/components/crm/AddActivityDialog";

interface Lead {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  document: string | null;
  company: string | null;
  trade_name?: string | null;
  role: string | null;
  city: string | null;
  state: string | null;
  origin: string | null;
  origin_id: string | null;
  owner_staff_id: string | null;
  closer_staff_id: string | null;
  sdr_staff_id: string | null;
  product_id: string | null;
  pipeline_id: string | null;
  stage_id: string | null;
  opportunity_value: number | null;
  probability: number | null;
  segment: string | null;
  employee_count: string | null;
  main_pain: string | null;
  urgency: string | null;
  fit_score: number | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  utm_source?: string | null;
  utm_medium?: string | null;
  utm_campaign?: string | null;
  utm_content?: string | null;
  utm_term?: string | null;
  meta_campaign_id?: string | null;
  meta_adset_id?: string | null;
  meta_ad_id?: string | null;
  fbclid?: string | null;
  ad_name?: string | null;
  adset_name?: string | null;
  campaign_name?: string | null;
  stage?: { name: string; color: string; is_final: boolean; final_type: string | null };
  pipeline?: { name: string };
  owner?: { name: string; avatar_url?: string | null };
  origin_rel?: { name: string; group?: { name: string } | null };
  tags?: { tag: { id: string; name: string; color: string } }[];
}

interface Stage {
  id: string;
  name: string;
  color: string;
  sort_order: number;
  is_final: boolean;
  final_type: string | null;
}

interface Activity {
  id: string;
  type: string;
  title: string;
  description: string | null;
  scheduled_at: string | null;
  completed_at: string | null;
  status: string;
  notes: string | null;
  responsible?: { name: string } | null;
  created_at: string;
  is_automation?: boolean;
  automation_config?: unknown;
}

export const CRMLeadDetailPage = () => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { isAdmin, isMaster, staffId, selectedPipeline, setSelectedPipeline, setSelectedOrigin } = useCRMContext();
  // Acesso por funil + permissões granulares (lead_move / lead_delete)
  const pipelinePerms = useCRMPipelinePermissions();
  const [stageGate, setStageGate] = useState<{ result: LeadGateResult; targetStageId: string; targetStageName: string } | null>(null);
  
  const { startCall } = useCallDock();
  const [lead, setLead] = useState<Lead | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [adOriginOpen, setAdOriginOpen] = useState(false);
  const adNames = useMetaAdNames();
  const [stages, setStages] = useState<Stage[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  // Reunião realizada sem follow-up marcado é lead que esfria sozinho (Fabrício, 28/09/2026)
  const [tarefaObrigatoriaLeadId, setTarefaObrigatoriaLeadId] = useState<string | null>(null);
  const [lossReasons, setLossReasons] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  // lead existe mas está com outra pessoa (RLS esconde): mostra aviso em vez de erro
  const [semAcesso, setSemAcesso] = useState<{ leadName: string | null; ownerName: string | null } | null>(null);
  const [pedindoLead, setPedindoLead] = useState(false);
  const [leadPedido, setLeadPedido] = useState(false);

  // "Pedir este lead": avisa no WhatsApp o dono atual + gestão, com o link do lead
  const pedirLead = async () => {
    if (!id || pedindoLead) return;
    setPedindoLead(true);
    try {
      const { data, error } = await supabase.functions.invoke("crm-lead-request", { body: { lead_id: id } });
      if (error || (data as any)?.error) throw new Error((data as any)?.error || error?.message);
      setLeadPedido(true);
      if ((data as any)?.ja_pedido) toast.info("Você já pediu este lead há pouco. Aguarde a resposta.");
      else if ((data as any)?.enviados?.length) toast.success(`Pedido enviado para ${(data as any).enviados.join(", ")}.`);
      else toast.warning("Pedido registrado, mas não consegui avisar ninguém no WhatsApp. Fale com um administrador.");
    } catch (e: any) {
      toast.error("Não consegui enviar o pedido: " + (e?.message || "erro"));
    } finally {
      setPedindoLead(false);
    }
  };
  const [linkedProject, setLinkedProject] = useState<{ id: string; product_name: string | null } | null>(null);
  const [wonDialogOpen, setWonDialogOpen] = useState(false);
  // Abre a janela de ganho com a lista de produtos (usada no botão do cabeçalho e no menu "...").
  const abrirGanho = async () => {
    const { data: prods } = await supabase.from("onboarding_services").select("id, name").eq("is_active", true).order("sort_order" as any).order("name");
    setWonProducts(prods || []);
    setWonProductId((lead as any)?.product_id || "");
    setWonDialogOpen(true);
  };
  const [wonProducts, setWonProducts] = useState<{ id: string; name: string }[]>([]);
  const [wonProductId, setWonProductId] = useState<string>("");
  const [lostDialogOpen, setLostDialogOpen] = useState(false);
  const [reopenDialogOpen, setReopenDialogOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [changePipelineDialogOpen, setChangePipelineDialogOpen] = useState(false);
  const [duplicateDialogOpen, setDuplicateDialogOpen] = useState(false);
  const [pipelines, setPipelines] = useState<{ id: string; name: string }[]>([]);
  const [selectedPipelineId, setSelectedPipelineId] = useState("");
  const [duplicating, setDuplicating] = useState(false);
  const [selectedLossReason, setSelectedLossReason] = useState("");
  const [activeTab, setActiveTab] = useState("activities");
  const [addNoteDialogOpen, setAddNoteDialogOpen] = useState(false);
  const [allTags, setAllTags] = useState<{ id: string; name: string; color: string }[]>([]);
  const [tagPopoverOpen, setTagPopoverOpen] = useState(false);
  const [tagSearch, setTagSearch] = useState("");
  const [whatsappDialogOpen, setWhatsappDialogOpen] = useState(false);
  // Botão de mensagem do cabeçalho (03/11/2026, Fabrício): leva direto pra conversa do lead no
  // Atendimento, na instância que já conversa com ele. Zero ou mais de uma conversa: escolhe.
  type ConversaDoLead = { id: string; instancia: string; canal: string; ultima: string | null };
  const [escolhaAtendimento, setEscolhaAtendimento] = useState<null | { conversas: ConversaDoLead[] }>(null);
  const [abrindoAtendimento, setAbrindoAtendimento] = useState(false);
  const rotuloInst = (i: any) => (i?.display_name || i?.instance_name || i?.phone_number || "instância");
  const irParaConversa = (conversationId: string) => {
    setEscolhaAtendimento(null);
    navigate(`/crm/inbox?conversation=${conversationId}`);
  };
  const abrirNoAtendimento = async () => {
    if (!lead?.phone || abrindoAtendimento) return;
    setAbrindoAtendimento(true);
    try {
      const sel = "id, lead_id, instance_id, official_instance_id, last_message_at, merged_into, contact:crm_whatsapp_contacts(phone), instance:whatsapp_instances(id, instance_name, display_name, is_personal, show_in_inbox), official_instance:whatsapp_official_instances(id, display_name, phone_number, show_in_inbox)";
      // conversas vinculadas ao lead + conversas do mesmo telefone (DDD + 8 dígitos) ainda sem vínculo
      const digits = String(lead.phone).replace(/\D/g, "");
      const porLead = await (supabase as any).from("crm_whatsapp_conversations").select(sel).eq("lead_id", lead.id).is("merged_into", null);
      let porTel: { data: any[] } = { data: [] };
      if (digits.length >= 8) {
        const { data: cts } = await (supabase as any).from("crm_whatsapp_contacts").select("id, phone").ilike("phone", `%${digits.slice(-8)}`).limit(50);
        const ids = (cts || []).filter((c: any) => samePhone(c.phone, lead.phone)).map((c: any) => c.id);
        if (ids.length) porTel = await (supabase as any).from("crm_whatsapp_conversations").select(sel).is("merged_into", null).is("lead_id", null).in("contact_id", ids);
      }
      const vistos = new Set<string>();
      const conversas: ConversaDoLead[] = [];
      for (const c of [...(porLead.data || []), ...(porTel.data || [])]) {
        if (!c?.id || vistos.has(c.id)) continue;
        if (!c.lead_id && !samePhone(c.contact?.phone, lead.phone)) continue;
        const inst = c.instance, off = c.official_instance;
        if (inst?.is_personal) continue;
        if (inst && inst.show_in_inbox === false) continue;
        if (off && off.show_in_inbox === false) continue;
        if (!inst && !off) continue;
        vistos.add(c.id);
        conversas.push({ id: c.id, instancia: rotuloInst(inst || off), canal: inst ? "WhatsApp" : "API oficial", ultima: c.last_message_at });
      }
      conversas.sort((a, b) => (b.ultima || "").localeCompare(a.ultima || ""));
      if (conversas.length === 1) { irParaConversa(conversas[0].id); return; }
      setEscolhaAtendimento({ conversas });
    } catch (e: any) {
      toast.error(e?.message || "Não consegui abrir a conversa no Atendimento");
    } finally {
      setAbrindoAtendimento(false);
    }
  };
  const abrirNovaConversa = async (instanceId: string) => {
    if (!lead?.phone || abrindoAtendimento) return;
    setAbrindoAtendimento(true);
    try {
      const { conversationId } = await ensureWhatsAppConversation({ instanceId, phoneRaw: lead.phone, leadId: lead.id, leadName: lead.name });
      irParaConversa(conversationId);
    } catch (e: any) {
      toast.error(e?.message || "Não consegui criar a conversa nessa instância");
    } finally {
      setAbrindoAtendimento(false);
    }
  };
  const [officialTemplateOpen, setOfficialTemplateOpen] = useState(false);
  const [leadCalendarOpen, setLeadCalendarOpen] = useState(false);
  const [sendingWhatsapp, setSendingWhatsapp] = useState(false);
  const [siblingLeadIds, setSiblingLeadIds] = useState<string[]>([]);
  const [convertDialogOpen, setConvertDialogOpen] = useState(false);
  const [authorizedInstances, setAuthorizedInstances] = useState<
    Array<{ id: string; instance_name: string; display_name?: string | null }>
  >([]);

  // Load WhatsApp instances the current user is authorized to send from
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (isMaster || isAdmin) {
          const { data } = await supabase
            .from("whatsapp_instances")
            .select("id, instance_name, display_name, status")
            .order("instance_name");
          if (!cancelled) {
            setAuthorizedInstances(
              (data || [])
                .filter((i: any) => i.status === "connected" || i.status === "open")
                .map((i: any) => ({
                  id: i.id,
                  instance_name: i.instance_name,
                  display_name: i.display_name,
                }))
            );
          }
        } else if (staffId) {
          const { data } = await supabase
            .from("whatsapp_instance_access")
            .select("instance:whatsapp_instances(id, instance_name, display_name, status)")
            .eq("staff_id", staffId)
            .eq("can_send", true);
          if (!cancelled) {
            const list = (data || [])
              .map((a: any) => a.instance)
              .filter((i: any) => i && (i.status === "connected" || i.status === "open"))
              .map((i: any) => ({
                id: i.id,
                instance_name: i.instance_name,
                display_name: i.display_name,
              }));
            setAuthorizedInstances(list);
          }
        }
      } catch (err) {
        console.error("Error loading authorized instances:", err);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [isMaster, isAdmin, staffId]);

  // Barra lateral (Origens) acompanha o funil do lead aberto. Antes, abrindo o lead direto
  // (Atendimento, link), ela marcava o 1º funil da lista (Funil SE) mesmo com o lead em outro
  // funil (Fabrício, 20/10/2026: lead do Social Media com Funil SE marcado).
  const leadPipelineId = (lead as any)?.pipeline_id as string | undefined;
  useEffect(() => {
    if (!leadPipelineId || leadPipelineId === selectedPipeline) return;
    let vivo = true;
    (async () => {
      const { data: org } = await supabase.from("crm_origins").select("id").eq("pipeline_id", leadPipelineId).eq("is_active", true).order("sort_order").limit(1).maybeSingle();
      if (!vivo) return;
      setSelectedPipeline(leadPipelineId);
      if (org?.id) setSelectedOrigin(org.id);
    })();
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadPipelineId]);

  const loadLead = useCallback(async () => {
    if (!id) return;
    setSemAcesso(null);
    setLeadPedido(false);

    try {
      const { data, error } = await supabase
        .from("crm_leads")
        .select(`
          *,
          stage:crm_stages(name, color, is_final, final_type),
          pipeline:crm_pipelines(name),
          owner:onboarding_staff!crm_leads_owner_staff_id_fkey(name, avatar_url),
          origin_rel:crm_origins(name, group:crm_origin_groups(name)),
          tags:crm_lead_tags(tag:crm_tags(id, name, color))
        `)
        .eq("id", id)
        .single();

      if (error) throw error;
      setLead(data);

      // Backfill: se o lead já está GANHO e não existe venda registrada,
      // cria um registro em crm_sales para refletir faturamento/receita no dashboard.
      try {
        if (data?.stage?.final_type === "won") {
          const { data: existingSale, error: existingSaleError } = await supabase
            .from("crm_sales")
            .select("id")
            .eq("lead_id", data.id)
            .limit(1)
            .maybeSingle();

          if (existingSaleError) throw existingSaleError;

          if (!existingSale?.id) {
            const closerId = (data as any).closer_staff_id || data.owner_staff_id;
            const sdrId = (data as any).sdr_staff_id || null;
            const value = (data as any).opportunity_value || 0;
            const closedAt = (data as any).closed_at ? new Date((data as any).closed_at) : new Date();
            const saleDateStr = closedAt.toISOString().slice(0, 10);

            await supabase.from("crm_sales").insert({
              lead_id: data.id,
              closer_staff_id: closerId,
              sdr_staff_id: sdrId,
              pipeline_id: data.pipeline_id,
              product_id: (data as any).product_id || null,
              billing_value: value,
              revenue_value: value,
              sale_date: saleDateStr,
              payment_status: "pending",
            });
          }
        }
      } catch (e) {
        // Não bloquear carregamento do lead
        console.warn("Backfill de venda falhou:", e);
      }

        // If the lead is won, try to find the operational project created for this company
        // (The automation creates onboarding_projects but CRM didn't have a place to display it.)
        try {
          if (data?.stage?.final_type === "won" && data.company) {
            const { data: company } = await supabase
              .from("onboarding_companies")
              .select("id")
              .eq("name", data.company)
              .maybeSingle();

            if (company?.id) {
              const { data: project } = await supabase
                .from("onboarding_projects")
                .select("id, product_name")
                .eq("onboarding_company_id", company.id)
                .order("created_at", { ascending: false })
                .limit(1)
                .maybeSingle();

              setLinkedProject(project ? { id: project.id, product_name: project.product_name } : null);
            } else {
              setLinkedProject(null);
            }
          } else {
            setLinkedProject(null);
          }
        } catch (e) {
          // Non-blocking
          setLinkedProject(null);
        }

      // Load stages for this pipeline
      if (data.pipeline_id) {
        const { data: stagesData } = await supabase
          .from("crm_stages")
          .select("*")
          .eq("pipeline_id", data.pipeline_id)
          .order("sort_order");
        setStages(stagesData || []);
      }

      // Load activities
      const { data: activitiesData } = await supabase
        .from("crm_activities")
        .select(`
          *,
          responsible:onboarding_staff!crm_activities_responsible_staff_id_fkey(name)
        `)
        .eq("lead_id", id)
        .order("scheduled_at", { ascending: true });
      setActivities(activitiesData || []);

      // Load loss reasons
      const { data: reasonsData } = await supabase
        .from("crm_loss_reasons")
        .select("*")
        .eq("is_active", true)
        .order("sort_order");
      setLossReasons(reasonsData || []);

      // Load all pipelines for pipeline change
      const { data: pipelinesData } = await supabase
        .from("crm_pipelines")
        .select("id, name")
        .eq("is_active", true)
        .order("name");
      setPipelines(pipelinesData || []);

    } catch (error) {
      console.error("Error loading lead:", error);
      // Não veio nada: ou o lead não existe, ou está com outra pessoa e a permissão esconde.
      try {
        const { data: info } = await (supabase as any).rpc("crm_lead_access_info", { p_lead: id });
        if (info?.exists) {
          setSemAcesso({ leadName: info.lead_name || null, ownerName: info.owner_name || null });
          return;
        }
      } catch { /* segue pro erro padrão */ }
      toast.error("Erro ao carregar lead");
      navigate("/crm/leads");
    } finally {
      setLoading(false);
    }
  }, [id, navigate]);

  // Load sibling leads in the same stage for navigation
  const loadSiblingLeads = useCallback(async () => {
    if (!lead?.stage_id) return;
    const { data } = await supabase
      .from("crm_leads")
      .select("id")
      .eq("stage_id", lead.stage_id)
      .order("created_at", { ascending: false });
    setSiblingLeadIds((data || []).map(l => l.id));
  }, [lead?.stage_id]);

  useEffect(() => {
    loadLead();
  }, [loadLead]);

  useEffect(() => {
    loadSiblingLeads();
  }, [loadSiblingLeads]);

  const currentIndexInStage = siblingLeadIds.indexOf(id || "");
  const prevLeadId = currentIndexInStage > 0 ? siblingLeadIds[currentIndexInStage - 1] : null;
  const nextLeadId = currentIndexInStage >= 0 && currentIndexInStage < siblingLeadIds.length - 1 ? siblingLeadIds[currentIndexInStage + 1] : null;

  // Load all available tags
  useEffect(() => {
    const loadTags = async () => {
      const { data } = await supabase
        .from("crm_tags")
        .select("id, name, color")
        .eq("is_active", true)
        .order("name");
      setAllTags(data || []);
    };
    loadTags();
  }, []);

  const handleAddTag = async (tagId: string) => {
    if (!lead) return;
    try {
      const { error } = await supabase
        .from("crm_lead_tags")
        .insert({ lead_id: lead.id, tag_id: tagId });
      if (error) throw error;
      toast.success("Etiqueta adicionada");
      setTagPopoverOpen(false);
      loadLead();
    } catch (error: any) {
      if (error.code === "23505") {
        toast.info("Etiqueta já adicionada");
      } else {
        toast.error("Erro ao adicionar etiqueta");
      }
    }
  };

  const handleStageChange = async (stageId: string, opts?: { skipGate?: boolean }) => {
    if (!lead) return;
    if (!pipelinePerms.has("lead_move")) {
      toast.error("Você não tem permissão para mover leads entre etapas");
      return;
    }

    // Trava de etapa: atividade obrigatória pendente / campo exigido pela etapa destino
    if (!opts?.skipGate) {
      try {
        const res = await checkStageGate([lead.id], stageId);
        const r = res.get(lead.id);
        if (gateIsBlocked(r)) {
          setStageGate({ result: r!, targetStageId: stageId, targetStageName: stages.find((s) => s.id === stageId)?.name || "nova etapa" });
          return;
        }
      } catch (e) {
        console.error("checkStageGate:", e);
      }
    }

    try {
      const { error } = await supabase
        .from("crm_leads")
        .update({ stage_id: stageId })
        .eq("id", lead.id);

      if (error) throw error;

      // Sync stage change to Clint in background
      syncLeadToClint(lead.id, "stage_change");

      // Create automatic activities for this stage
      await createStageActivities(lead.id, stageId);
      
      // Track meeting events (scheduled/realized) for CRM metrics
      const targetStage = stages.find(s => s.id === stageId);
      if (staffId && lead.pipeline_id && targetStage) {
        await trackMeetingEventOnStageChange(
          lead.id,
          lead.pipeline_id,
          stageId,
          targetStage.name,
          staffId
        );
      }

      // Reunião realizada: exige o follow-up com data e hora antes de seguir
      if (targetStage && isRealizedStage(targetStage.name)) {
        setTarefaObrigatoriaLeadId(lead.id);
      }

      toast.success("Etapa atualizada");
      loadLead();
    } catch (error) {
      console.error("Error updating stage:", error);
      toast.error("Erro ao atualizar etapa");
    }
  };

  const handleActivityComplete = async (activityId: string) => {
    try {
      const { error } = await supabase
        .from("crm_activities")
        .update({
          status: "completed",
          completed_at: new Date().toISOString(),
        })
        .eq("id", activityId);

      if (error) throw error;
      toast.success("Atividade concluída");
      loadLead();
    } catch (error) {
      console.error("Error completing activity:", error);
      toast.error("Erro ao concluir atividade");
    }
  };

  const handleMarkWon = async () => {
    if (!lead) return;

    const wonStage = stages.find(s => s.final_type === "won");
    if (!wonStage) {
      toast.error("Etapa 'Ganho' não encontrada");
      return;
    }

    // Ganho exige valor: sem valor a venda entra zerada nas métricas e no ROAS do Meta.
    // (o banco também bloqueia via trigger enforce_won_value_upd — aqui é só o aviso amigável)
    if ((lead.opportunity_value || 0) <= 0) {
      toast.error("Preencha o valor da oportunidade antes de marcar o lead como Ganho.");
      return;
    }

    try {
      // A venda é do VENDEDOR RESPONSÁVEL pelo lead, não de quem clica em "Ganho".
      // (um master/admin pode dar ganho num lead de outra pessoa — ex.: Fabrício fecha
      //  um lead da Yasmim; a venda tem que contar pra Yasmim.)
      // Prioridade: closer já vinculado → dono do lead → quem clicou (só se o lead não tiver ninguém).
      const effectiveCloserId = lead.closer_staff_id || lead.owner_staff_id || staffId || null;

      const updatePayload: Record<string, any> = {
        stage_id: wonStage.id,
        closed_at: new Date().toISOString(),
      };
      if (wonProductId) updatePayload.product_id = wonProductId;
      // só define o closer se o lead ainda não tiver um — nunca sobrescreve o responsável
      if (!lead.closer_staff_id && effectiveCloserId) {
        updatePayload.closer_staff_id = effectiveCloserId;
      }

      const { error } = await supabase
        .from("crm_leads")
        .update(updatePayload)
        .eq("id", lead.id);

      if (error) throw error;

      // Registrar a venda para aparecer em indicadores (Pré-vendas / receita por closer)
      // (idempotente: se já existir venda para o lead, não cria outra)
      try {
        const { data: existingSale, error: existingSaleError } = await supabase
          .from("crm_sales")
          .select("id")
          .eq("lead_id", lead.id)
          .limit(1)
          .maybeSingle();

        if (existingSaleError) throw existingSaleError;

        if (!existingSale?.id) {
          const saleDate = new Date();
          const saleDateStr = saleDate.toISOString().slice(0, 10); // yyyy-mm-dd

          const closerId = effectiveCloserId;
          const sdrId = lead.sdr_staff_id || null;
          const value = lead.opportunity_value || 0;

          const { error: insertSaleError } = await supabase
            .from("crm_sales")
            .insert({
              lead_id: lead.id,
              closer_staff_id: closerId,
              sdr_staff_id: sdrId,
              pipeline_id: lead.pipeline_id,
              product_id: wonProductId || (lead as any).product_id || null,
              product_name: wonProducts.find(p => p.id === (wonProductId || (lead as any).product_id))?.name || null,
              billing_value: value,
              revenue_value: value,
              sale_date: saleDateStr,
              payment_status: "pending",
            });

          if (insertSaleError) throw insertSaleError;
        }
      } catch (e) {
        console.warn("Não foi possível registrar a venda automaticamente:", e);
      }

      // Criar projeto automaticamente
      const projectResult = await createProjectFromWonLead(lead.id);
      if (projectResult.success) {
        toast.success("🎉 Lead marcado como GANHO e projeto criado!");
        // Force refresh of the linked project badge
        setLinkedProject(projectResult.projectId ? { id: projectResult.projectId, product_name: null } : null);
      } else {
        toast.success("🎉 Lead marcado como GANHO!");
        if (projectResult.error && !projectResult.error.includes("não tem")) {
          console.warn("Projeto não criado:", projectResult.error);
        }
      }

      // A notificação de venda no grupo é disparada pelo BANCO (trigger
      // crm_won_notify → crm-won-notify, idempotente por lead). Mandar daqui
      // também gerava a mensagem em dobro no grupo (17/08/2026, Cr Sublime).
      toast.success("📱 O grupo será avisado da venda");

      setWonDialogOpen(false);
      loadLead();
    } catch (error) {
      console.error("Error marking as won:", error);
      toast.error("Erro ao marcar como ganho");
    }
  };

  const handleMarkLost = async () => {
    if (!lead || !selectedLossReason) {
      toast.error("Selecione um motivo de perda");
      return;
    }

    const lostStage = stages.find(s => s.final_type === "lost");
    if (!lostStage) {
      toast.error("Etapa 'Perdido' não encontrada");
      return;
    }

    try {
      const { error } = await supabase
        .from("crm_leads")
        .update({ 
          stage_id: lostStage.id,
          loss_reason_id: selectedLossReason,
          closed_at: new Date().toISOString()
        })
        .eq("id", lead.id);

      if (error) throw error;

      toast.success("Lead marcado como perdido");
      setLostDialogOpen(false);
      loadLead();
    } catch (error) {
      console.error("Error marking as lost:", error);
      toast.error("Erro ao marcar como perdido");
    }
  };

  const handleReopenLead = async () => {
    if (!lead) return;

    // Encontrar a primeira etapa do pipeline (que não seja final)
    const firstStage = stages
      .filter(s => !s.is_final)
      .sort((a, b) => a.sort_order - b.sort_order)[0];
    
    if (!firstStage) {
      toast.error("Nenhuma etapa inicial encontrada");
      return;
    }

    try {
      const { error } = await supabase
        .from("crm_leads")
        .update({ 
          stage_id: firstStage.id,
          closed_at: null,
          loss_reason_id: null
        })
        .eq("id", lead.id);

      if (error) throw error;

      toast.success("Lead reaberto com sucesso!");
      setReopenDialogOpen(false);
      loadLead();
    } catch (error) {
      console.error("Error reopening lead:", error);
      toast.error("Erro ao reabrir lead");
    }
  };

  const handleDeleteLead = async () => {
    if (!lead) return;

    try {
      // Delete all related records first to avoid foreign key violations
      const leadIdTables = [
        "crm_lead_tags", "crm_lead_history", "crm_activities", "crm_attachments",
        "crm_lead_files", "crm_custom_field_values", "crm_scheduled_calls",
        "crm_sales", "crm_forecasts", "crm_meeting_events", "crm_activity_history",
        "crm_lead_form_answers", "crm_transcriptions",
        "crm_whatsapp_conversations", "crm_whatsapp_contacts", "instagram_conversations",
      ];

      for (const table of leadIdTables) {
        await supabase.from(table as any).delete().eq("lead_id", lead.id);
      }

      // Clean references with different column names
      await supabase.from("crm_clint_sync_log" as any).delete().eq("crm_lead_id", lead.id);
      await supabase.from("onboarding_projects").update({ crm_lead_id: null } as any).eq("crm_lead_id", lead.id);

      const { error } = await supabase
        .from("crm_leads")
        .delete()
        .eq("id", lead.id);

      if (error) throw error;

      toast.success("Lead excluído com sucesso");
      setDeleteDialogOpen(false);
      navigate("/crm/pipeline");
    } catch (error) {
      console.error("Error deleting lead:", error);
      toast.error("Erro ao excluir lead");
    }
  };

  const handleRemoveTag = async (tagId: string) => {
    if (!lead) return;
    try {
      const { error } = await supabase
        .from("crm_lead_tags")
        .delete()
        .eq("lead_id", lead.id)
        .eq("tag_id", tagId);

      if (error) throw error;
      loadLead();
    } catch (error) {
      console.error("Error removing tag:", error);
    }
  };

  const handleChangePipeline = async () => {
    if (!lead || !selectedPipelineId) {
      toast.error("Selecione um funil");
      return;
    }

    try {
      // When changing pipeline we also need to ensure the lead's origin belongs
      // to the same pipeline, otherwise it will be hidden when filtering by origin.
      const { data: targetOrigin } = await supabase
        .from("crm_origins")
        .select("id")
        .eq("is_active", true)
        .eq("pipeline_id", selectedPipelineId)
        .order("sort_order")
        .limit(1)
        .maybeSingle();

      // Get the first stage of the new pipeline (use maybeSingle to avoid throwing when empty)
      const { data: firstStage, error: stageError } = await supabase
        .from("crm_stages")
        .select("id")
        .eq("pipeline_id", selectedPipelineId)
        .eq("is_final", false)
        .order("sort_order")
        .limit(1)
        .maybeSingle();

      if (stageError) throw stageError;

      if (!firstStage) {
        toast.error("Este funil não possui etapas configuradas. Configure as etapas antes de mover leads para ele.");
        return;
      }

      const { error } = await supabase
        .from("crm_leads")
        .update({ 
          pipeline_id: selectedPipelineId,
          stage_id: firstStage.id,
          // Align origin with the new pipeline (best-effort)
          origin_id: targetOrigin?.id ?? null,
        })
        .eq("id", lead.id);

      if (error) throw error;

      toast.success("Lead movido para outro funil!");
      setChangePipelineDialogOpen(false);
      setSelectedPipelineId("");
      loadLead();
    } catch (error: any) {
      console.error("Error changing pipeline:", error);
      toast.error(`Erro ao mudar de funil: ${error?.message || "erro desconhecido"}`);
    }
  };

  const handleDuplicateLead = async () => {
    if (!lead) return;

    setDuplicating(true);
    try {
      // Get first stage of the pipeline
      const { data: firstStage } = await supabase
        .from("crm_stages")
        .select("id")
        .eq("pipeline_id", lead.pipeline_id)
        .eq("is_final", false)
        .order("sort_order")
        .limit(1)
        .single();

      const { data: newLead, error } = await supabase
        .from("crm_leads")
        .insert({
          name: `${lead.name} (cópia)`,
          phone: lead.phone,
          email: lead.email,
          document: lead.document,
          company: lead.company,
          role: lead.role,
          city: lead.city,
          state: lead.state,
          origin: lead.origin,
          origin_id: lead.origin_id,
          owner_staff_id: lead.owner_staff_id,
          pipeline_id: lead.pipeline_id,
          stage_id: firstStage?.id || lead.stage_id,
          opportunity_value: lead.opportunity_value,
          probability: lead.probability,
          segment: lead.segment,
          employee_count: lead.employee_count,
          main_pain: lead.main_pain,
          urgency: lead.urgency,
          fit_score: lead.fit_score,
          notes: lead.notes,
        })
        .select("id")
        .single();

      if (error) throw error;

      // Copy tags
      if (lead.tags && lead.tags.length > 0 && newLead) {
        const tagInserts = lead.tags.map(t => ({
          lead_id: newLead.id,
          tag_id: t.tag.id
        }));
        await supabase.from("crm_lead_tags").insert(tagInserts);
      }

      toast.success("Lead duplicado com sucesso!");
      setDuplicateDialogOpen(false);
      
      // Navigate to the new lead
      if (newLead) {
        navigate(`/crm/leads/${newLead.id}`);
      }
    } catch (error) {
      console.error("Error duplicating lead:", error);
      toast.error("Erro ao duplicar lead");
    } finally {
      setDuplicating(false);
    }
  };

  if (loading) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary" />
      </div>
    );
  }

  if (semAcesso) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-xl border bg-card p-6 text-center space-y-3">
          <div className="mx-auto h-11 w-11 rounded-full bg-amber-100 dark:bg-amber-950/40 flex items-center justify-center">
            <Lock className="h-5 w-5 text-amber-600" />
          </div>
          <h2 className="text-base font-semibold">Você não tem acesso a este lead</h2>
          <p className="text-sm text-muted-foreground">
            {semAcesso.leadName ? <>O lead <strong className="text-foreground">{semAcesso.leadName}</strong> </> : "Este lead "}
            {semAcesso.ownerName
              ? <>está com <strong className="text-foreground">{semAcesso.ownerName}</strong>, não com você.</>
              : "não está atribuído a você."}
          </p>
          <p className="text-sm text-muted-foreground">
            Se este lead deveria estar com você, peça a transferência pelo botão abaixo ou fale com um administrador.
          </p>
          <div className="flex flex-col sm:flex-row gap-2 justify-center pt-1">
            <Button onClick={pedirLead} disabled={pedindoLead || leadPedido}>
              {pedindoLead ? "Enviando..." : leadPedido ? "Pedido enviado" : "Pedir este lead"}
            </Button>
            <Button variant="outline" onClick={() => navigate("/crm/pipeline")}>Voltar para o funil</Button>
          </div>
          {leadPedido && (
            <p className="text-xs text-muted-foreground">Avisamos o responsável e a gestão pelo WhatsApp. Assim que transferirem, este link abre normalmente.</p>
          )}
        </div>
      </div>
    );
  }

  if (!lead) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <p className="text-muted-foreground">Lead não encontrado</p>
      </div>
    );
  }

  const isClosed = lead.stage?.is_final;
  const originGroupName = lead.origin_rel?.group?.name || "Funis comerciais";
  const originName = lead.origin_rel?.name || lead.origin || "Funil";

  return (
    <div className="h-full flex flex-col">
      {/* Breadcrumb Header */}
      <div className="px-4 sm:px-6 py-2.5 border-b border-border flex items-center gap-1.5 text-sm min-w-0 overflow-hidden">
        <Link to="/crm/pipeline" className="text-muted-foreground hover:text-foreground truncate shrink-0 max-w-[180px]">
          {originGroupName}
        </Link>
        <span className="text-muted-foreground shrink-0">›</span>
        <Link to="/crm/pipeline" className="text-muted-foreground hover:text-foreground truncate shrink-0 max-w-[180px]">
          {originName}
        </Link>
        <span className="text-muted-foreground shrink-0">›</span>
        <span className="font-medium truncate">{lead.name}</span>
      </div>

      {/* Lead Header */}
      <div className="px-4 sm:px-6 py-3 sm:py-4 border-b border-border bg-gradient-to-r from-primary/5 via-transparent to-accent/5">
        {/* Row 1: Avatar + Name + Menu */}
        <div className="flex items-center gap-3">
          <Avatar className="h-10 w-10 sm:h-11 sm:w-11 shrink-0 ring-2 ring-primary/20">
            <AvatarFallback 
              className="text-sm sm:text-base font-semibold text-primary-foreground"
              style={{ 
                backgroundColor: lead.stage?.color || 'hsl(var(--primary))',
              }}
            >
              {lead.name.slice(0, 2).toUpperCase()}
            </AvatarFallback>
          </Avatar>

          <div className="min-w-0 flex-1">
            {/* Nome fantasia primeiro; a razão social só aparece quando o fantasia está vazio (08/12/2026) */}
            {(lead.trade_name?.trim() || lead.company) && (
              <span
                className="text-[10px] sm:text-[11px] text-primary/70 uppercase tracking-wide block truncate font-medium"
                title={lead.trade_name?.trim() && lead.company ? lead.company : undefined}
              >
                {lead.trade_name?.trim() || lead.company}
              </span>
            )}
            <h1 className="text-base sm:text-lg font-bold leading-tight truncate">{lead.name}</h1>
          </div>

          {/* Nav arrows: previous/next lead in same stage */}
          <div className="hidden sm:flex items-center border-l border-border ml-1 pl-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              disabled={!prevLeadId}
              onClick={() => prevLeadId && navigate(`/crm/leads/${prevLeadId}`)}
              title="Lead anterior na etapa"
            >
              <ChevronLeft className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              disabled={!nextLeadId}
              onClick={() => nextLeadId && navigate(`/crm/leads/${nextLeadId}`)}
              title="Próximo lead na etapa"
            >
              <ChevronRight className="h-4 w-4" />
            </Button>
          </div>
        </div>

        {/* Row 2: Quick Actions (scrollable on mobile) */}
        <div className="flex items-center gap-1 mt-2 overflow-x-auto pb-1 -mx-1 px-1">
          {/* Quick action icons */}
          <div className="flex items-center gap-0.5 shrink-0">
            {lead.phone && (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-emerald-500 hover:text-emerald-400"
                title="Ligar pelo discador (Twilio)"
                onClick={() => startCall({ id: lead.id, name: lead.company || lead.name, phone: lead.phone })}
              >
                <Phone className="h-4 w-4" />
              </Button>
            )}
            {lead.phone && (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8"
                title="Abrir a conversa no Atendimento"
                disabled={abrindoAtendimento}
                onClick={abrirNoAtendimento}
              >
                <MessageSquare className="h-4 w-4" />
              </Button>
            )}
            {lead.phone && (
              <Button
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-emerald-600 hover:text-emerald-500"
                title="Template pela API oficial do WhatsApp"
                onClick={() => setOfficialTemplateOpen(true)}
              >
                <ShieldCheck className="h-4 w-4" />
              </Button>
            )}
            {lead.email && (
              <Button variant="ghost" size="icon" className="h-8 w-8" asChild title="Email">
                <a href={`mailto:${lead.email}`}>
                  <Mail className="h-4 w-4" />
                </a>
              </Button>
            )}
            <Button variant="ghost" size="icon" className="h-8 w-8" title="Agenda do lead (todas as reuniões)" onClick={() => setLeadCalendarOpen(true)}>
              <Calendar className="h-4 w-4" />
            </Button>
            <Button 
              variant="ghost" 
              size="icon"
              className="h-8 w-8"
              onClick={() => setAddNoteDialogOpen(true)}
              title="Adicionar nota"
            >
              <StickyNote className="h-4 w-4" />
            </Button>
          </div>

          {/* Contract + extras */}
          <div className="flex items-center gap-1 shrink-0 ml-auto">
            {/* Ganho e Perda à mão, à esquerda do contrato (Fabrício, 20/10/2026: "pra facilitar").
                Mesmas janelas do menu "...": ganho pede produto/valor, perda pede o motivo. */}
            <Button
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 border-green-500/50 text-green-700 hover:bg-green-50 hover:text-green-800 dark:text-green-400 dark:hover:bg-green-950/40"
              onClick={abrirGanho}
              disabled={lead.stage?.final_type === 'won'}
              title={lead.stage?.final_type === 'won' ? "Este lead já está ganho" : "Marcar como ganho"}
            >
              <Trophy className="h-4 w-4" />
              <span className="hidden md:inline">Ganho</span>
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="h-9 gap-1.5 border-red-500/50 text-red-700 hover:bg-red-50 hover:text-red-800 dark:text-red-400 dark:hover:bg-red-950/40 mr-1"
              onClick={() => setLostDialogOpen(true)}
              disabled={lead.stage?.final_type === 'lost'}
              title={lead.stage?.final_type === 'lost' ? "Este lead já está perdido" : "Marcar como perdido"}
            >
              <XCircle className="h-4 w-4" />
              <span className="hidden md:inline">Perda</span>
            </Button>
            <SendContractButton
              leadId={lead.id}
              variant="full"
              onSuccess={loadLead}
            />

            <Button variant="ghost" size="icon" className="h-8 w-8 hidden sm:inline-flex" title="Emoji">
              <Smile className="h-4 w-4" />
            </Button>
            <Button 
              variant="ghost" 
              size="icon"
              className="h-8 w-8"
              onClick={() => navigate(`/contratos?lead_id=${lead.id}`)}
              title="Contratos"
            >
              <FileText className="h-4 w-4" />
            </Button>
            <OwnerSelector
              leadId={lead.id}
              currentOwnerId={lead.owner_staff_id}
              currentOwnerName={lead.owner?.name}
              currentOwnerAvatarUrl={lead.owner?.avatar_url}
              onOwnerChange={loadLead}
            />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" className="h-8 w-8">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="bg-popover">
                <DropdownMenuItem 
                  onClick={abrirGanho}
                  disabled={lead.stage?.final_type === 'won'}
                >
                  <Trophy className="h-4 w-4 mr-2 text-green-500" />
                  Marcar como Ganho
                </DropdownMenuItem>
                <DropdownMenuItem 
                  onClick={() => setLostDialogOpen(true)}
                  disabled={lead.stage?.final_type === 'lost'}
                >
                  <XCircle className="h-4 w-4 mr-2 text-red-500" />
                  Marcar como Perdido
                </DropdownMenuItem>
                <DropdownMenuItem 
                  onClick={() => setReopenDialogOpen(true)}
                  disabled={!isClosed}
                >
                  <Flag className="h-4 w-4 mr-2 text-blue-500" />
                  Marcar como em Aberto
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => setChangePipelineDialogOpen(true)}>
                  <ArrowRightLeft className="h-4 w-4 mr-2" />
                  Mudar de Funil
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setDuplicateDialogOpen(true)}>
                  <Copy className="h-4 w-4 mr-2" />
                  Duplicar Lead
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setConvertDialogOpen(true)}>
                  <Building2 className="h-4 w-4 mr-2 text-emerald-500" />
                  Converter em Empresa
                </DropdownMenuItem>
                {isAdmin && pipelinePerms.has("lead_delete") && pipelinePerms.permFor(lead.pipeline_id).can_delete && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem 
                      onClick={() => setDeleteDialogOpen(true)}
                      className="text-destructive focus:text-destructive"
                    >
                      <Trash2 className="h-4 w-4 mr-2" />
                      Excluir Lead
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Row 3 (19/10/2026, Fabrício): os mesmos ícones de reunião do card do kanban
            (Agendada, Realizada, No-show, Fora do ICP) pra marcar dentro do lead */}
        {lead.pipeline_id && lead.stage_id && (
          <div className="flex items-center gap-2 mt-1.5">
            <span className="text-[10px] uppercase tracking-wide text-muted-foreground">Reunião</span>
            <LeadMeetingActions
              leadId={lead.id}
              pipelineId={lead.pipeline_id}
              stageId={lead.stage_id}
              ownerStaffId={lead.owner_staff_id}
              showContractButton={false}
              onEventTracked={loadLead}
            />
          </div>
        )}

        {/* Tags */}
        <div className="flex items-center gap-2 mt-3">
          {lead.tags?.map(t => (
            <Badge
              key={t.tag.id}
              variant="secondary"
              className="gap-1 pr-1"
              style={{ backgroundColor: t.tag.color + "20", color: t.tag.color, borderColor: t.tag.color }}
            >
              {t.tag.name}
              <button
                onClick={() => handleRemoveTag(t.tag.id)}
                className="ml-1 hover:bg-black/10 rounded p-0.5"
              >
                <X className="h-3 w-3" />
              </button>
            </Badge>
          ))}
          <Popover open={tagPopoverOpen} onOpenChange={(open) => { setTagPopoverOpen(open); if (!open) setTagSearch(""); }}>
            <PopoverTrigger asChild>
              <Button variant="ghost" size="sm" className="h-6 px-2 text-muted-foreground">
                <Plus className="h-3 w-3" />
              </Button>
            </PopoverTrigger>
            <PopoverContent className="w-56 p-2" align="start">
              <p className="text-xs font-semibold text-muted-foreground mb-2 px-1">Adicionar etiqueta</p>
              <Input
                placeholder="Buscar etiqueta..."
                value={tagSearch}
                onChange={(e) => setTagSearch(e.target.value)}
                className="h-7 text-xs mb-2"
              />
              <div className="max-h-48 overflow-y-auto space-y-0.5">
                {allTags
                  .filter(tag => !lead.tags?.some(t => t.tag.id === tag.id))
                  .filter(tag => tag.name.toLowerCase().includes(tagSearch.toLowerCase()))
                  .map(tag => (
                    <button
                      key={tag.id}
                      onClick={() => handleAddTag(tag.id)}
                      className="flex items-center gap-2 w-full px-2 py-1.5 text-sm rounded hover:bg-muted transition-colors"
                    >
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: tag.color }}
                      />
                      {tag.name}
                    </button>
                  ))}
                {allTags.filter(tag => !lead.tags?.some(t => t.tag.id === tag.id)).length === 0 && (
                  <p className="text-xs text-muted-foreground text-center py-2">Todas etiquetas já aplicadas</p>
                )}
              </div>
              <div className="border-t mt-2 pt-2">
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const form = e.target as HTMLFormElement;
                    const nameInput = form.elements.namedItem("newTagName") as HTMLInputElement;
                    const colorInput = form.elements.namedItem("newTagColor") as HTMLInputElement;
                    const name = nameInput.value.trim();
                    const color = colorInput.value;
                    if (!name) return;
                    try {
                      const { data, error } = await supabase
                        .from("crm_tags")
                        .insert({ name, color })
                        .select("id, name, color")
                        .single();
                      if (error) throw error;
                      setAllTags(prev => [...prev, data].sort((a, b) => a.name.localeCompare(b.name)));
                      await handleAddTag(data.id);
                      nameInput.value = "";
                    } catch (err: any) {
                      toast.error("Erro ao criar etiqueta");
                    }
                  }}
                  className="flex items-center gap-1.5"
                >
                  <input
                    type="color"
                    name="newTagColor"
                    defaultValue="#6366f1"
                    className="w-6 h-6 rounded cursor-pointer border-0 p-0"
                  />
                  <Input
                    name="newTagName"
                    placeholder="Nova etiqueta..."
                    className="h-7 text-xs flex-1"
                  />
                  <Button type="submit" size="sm" variant="ghost" className="h-7 px-2">
                    <Plus className="h-3 w-3" />
                  </Button>
                </form>
              </div>
            </PopoverContent>
          </Popover>

        {lead.stage?.final_type === "won" && linkedProject?.id && (
          <Link
            to={`/onboarding/projects/${linkedProject.id}`}
            className="ml-auto"
            title="Abrir projeto"
          >
            <Badge variant="secondary" className="gap-1">
              Projeto
              <span className="text-muted-foreground">
                {linkedProject.product_name ? `• ${linkedProject.product_name}` : "• abrir"}
              </span>
            </Badge>
          </Link>
        )}
        </div>
      </div>

      {/* Observações (retrátil — fechada por padrão; sempre visível pra ser fácil de achar) */}
      <div className="px-4 sm:px-6 py-2">
        <div className="rounded-lg border border-amber-200/50 dark:border-amber-800/30 bg-amber-50/50 dark:bg-amber-950/20 p-3">
          <button
            type="button"
            onClick={() => setNotesOpen((v) => !v)}
            className="w-full flex items-center gap-1 text-[10px] uppercase tracking-wide text-amber-600 dark:text-amber-400 font-medium"
          >
            <StickyNote className="h-3 w-3" />
            Observações
            {!lead.notes && <span className="normal-case tracking-normal text-muted-foreground font-normal">(vazio)</span>}
            <ChevronRight className={`h-3.5 w-3.5 ml-auto transition-transform ${notesOpen ? "rotate-90" : ""}`} />
          </button>
          {notesOpen && (
            lead.notes
              ? <p className="text-sm text-foreground whitespace-pre-wrap mt-2">{lead.notes}</p>
              : <p className="text-sm text-muted-foreground mt-2">Nenhuma observação registrada neste lead.</p>
          )}
        </div>
      </div>

      {/* Rastreamento Meta Ads (retrátil, igual Observações; nomes resolvidos) */}
      {(lead.utm_source || lead.utm_medium || lead.utm_campaign || lead.utm_content || lead.utm_term || lead.fbclid || lead.ad_name || lead.adset_name || lead.campaign_name || lead.meta_ad_id) && (() => {
        // O lead guarda o ID do Meta em utm_campaign/utm_term/utm_content;
        // o nome vem do módulo de Tráfego (crm_meta_ads_*) via useMetaAdNames.
        const campaignName =
          (lead.utm_campaign && adNames.campaigns[lead.utm_campaign]) || lead.campaign_name ||
          (lead.meta_campaign_id && adNames.campaigns[lead.meta_campaign_id]) || lead.utm_campaign;
        const adsetName =
          (lead.utm_term && adNames.adsets[lead.utm_term]) || lead.adset_name ||
          (lead.meta_adset_id && adNames.adsets[lead.meta_adset_id]) || lead.utm_term;
        const adName =
          (lead.utm_content && adNames.ads[lead.utm_content]) || lead.ad_name ||
          (lead.meta_ad_id && adNames.ads[lead.meta_ad_id]) || lead.utm_content;
        const campaignId = lead.meta_campaign_id || (/^\d{6,}$/.test(lead.utm_campaign || "") ? lead.utm_campaign : null);
        const adsetId = lead.meta_adset_id || (/^\d{6,}$/.test(lead.utm_term || "") ? lead.utm_term : null);
        const adId = lead.meta_ad_id || (/^\d{6,}$/.test(lead.utm_content || "") ? lead.utm_content : null);
        const rows = [
          { icon: "📢", label: "Campanha", name: campaignName, id: campaignId },
          { icon: "🎯", label: "Conjunto de Anúncios", name: adsetName, id: adsetId },
          { icon: "📋", label: "Anúncio", name: adName, id: adId },
        ].filter((r) => r.name);

        return (
          <div className="px-4 sm:px-6 py-2">
            <div className="rounded-lg border border-blue-200/50 dark:border-blue-800/30 bg-blue-50/50 dark:bg-blue-950/20 p-3">
              <button
                type="button"
                onClick={() => setAdOriginOpen((v) => !v)}
                className="w-full flex items-center gap-1 text-[10px] uppercase tracking-wide text-blue-700 dark:text-blue-300 font-medium"
              >
                <Activity className="h-3 w-3" />
                Origem do Anúncio (Meta Ads)
                {!adOriginOpen && rows[rows.length - 1]?.name && (
                  <span className="normal-case tracking-normal text-muted-foreground font-normal truncate max-w-[45%]">
                    — {rows[rows.length - 1].name}
                  </span>
                )}
                <ChevronRight className={`h-3.5 w-3.5 ml-auto shrink-0 transition-transform ${adOriginOpen ? "rotate-90" : ""}`} />
              </button>

              {adOriginOpen && (
                <div className="mt-3 space-y-3">
                  {/* Hierarquia Campanha → Conjunto → Anúncio */}
                  <div className="space-y-2">
                    {rows.map((r) => (
                      <div key={r.label} className="flex items-start gap-2 p-2 rounded-md bg-background/70 border border-border/40">
                        <span className="text-base">{r.icon}</span>
                        <div className="min-w-0 flex-1">
                          <p className="text-[10px] uppercase tracking-wider text-muted-foreground font-semibold">{r.label}</p>
                          <p className="text-sm font-semibold truncate" title={r.name || ""}>{r.name}</p>
                          {r.id && r.id !== r.name && (
                            <p className="text-[10px] text-muted-foreground tabular-nums">ID: {r.id}</p>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  {/* UTMs auxiliares */}
                  {(lead.utm_source || lead.utm_medium || lead.fbclid) && (
                    <div className="flex flex-wrap gap-1.5 pt-2 border-t border-border/40">
                      {lead.utm_source && (
                        <Badge variant="outline" className="text-[10px] bg-background">Source: {lead.utm_source}</Badge>
                      )}
                      {lead.utm_medium && (
                        <Badge variant="outline" className="text-[10px] bg-background">Medium: {lead.utm_medium}</Badge>
                      )}
                      {lead.fbclid && (
                        <Badge variant="outline" className="text-[10px] bg-background text-muted-foreground">
                          FBCLID: {lead.fbclid.slice(0, 12)}…
                        </Badge>
                      )}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* Tabs */}
      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex-1 flex flex-col min-h-0">
        <div className="border-b border-border px-4 sm:px-6">
          <TabsList className="h-auto p-0 bg-transparent rounded-none flex flex-wrap w-full justify-start gap-y-0">
            {[
              { value: "summary", label: "Resumo", icon: Sparkles, color: "text-purple-500" },
              { value: "activities", label: "Atividades", icon: Activity, color: "text-blue-500" },
              { value: "conversations", label: "Conversas", icon: MessagesSquare, color: "text-emerald-500" },
              { value: "contact", label: "Contato", icon: User, color: "text-violet-500" },
              { value: "company", label: "Empresa", icon: Building2, color: "text-emerald-500" },
              { value: "deal", label: "Negócio", icon: Briefcase, color: "text-amber-500" },
              { value: "transcription", label: "Transcrição", icon: FileAudio, color: "text-pink-500" },
              { value: "proposal", label: "Proposta", icon: FileSignature, color: "text-blue-500" },
              { value: "payment", label: "Pagamento", icon: CreditCard, color: "text-green-600" },
              { value: "form_answers", label: "Respostas", icon: ClipboardList, color: "text-cyan-500" },
              { value: "scanner", label: "Scanner UNV", icon: ScanLine, color: "text-fuchsia-500" },
              { value: "meetings", label: "Reuniões", icon: Video, color: "text-indigo-500" },
              { value: "contract_data", label: "Dados Contratuais", icon: ScrollText, color: "text-orange-500" },
              { value: "files", label: "Arquivos", icon: FolderOpen, color: "text-teal-500" },
              { value: "history", label: "Percurso", icon: History, color: "text-rose-500" },
            ].map(tab => (
              <TabsTrigger
                key={tab.value}
                value={tab.value}
                className="rounded-none border-b-2 border-transparent data-[state=active]:border-primary data-[state=active]:bg-primary/5 px-3 sm:px-4 py-2.5 text-sm whitespace-nowrap gap-1.5"
              >
                <tab.icon className={`h-3.5 w-3.5 ${tab.color}`} />
                {tab.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        <TabsContent value="summary" className="flex-1 mt-0 overflow-hidden">
          <LeadSummaryTab leadId={lead.id} leadName={lead.name} />
        </TabsContent>

        <TabsContent value="activities" className="flex-1 mt-0 overflow-hidden">
          <LeadActivitiesTab
            leadId={lead.id}
            leadName={lead.name}
            leadEmail={lead.email}
            leadPhone={lead.phone}
            leadCompany={lead.company}
            stages={stages}
            currentStageId={lead.stage_id}
            stageName={lead.stage?.name}
            pipelineName={lead.pipeline?.name}
            ownerId={lead.owner_staff_id}
            ownerName={lead.owner?.name}
            activities={activities}
            onActivityComplete={handleActivityComplete}
            onStageChange={handleStageChange}
            onRefresh={loadLead}
          />
        </TabsContent>

        <TabsContent value="conversations" className="flex-1 mt-0 overflow-hidden">
          <LeadConversationsTab leadId={lead.id} leadPhone={lead.phone} leadName={lead.name} />
        </TabsContent>

        <TabsContent value="meetings" className="flex-1 mt-0 overflow-hidden">
          <LeadMeetingsPanel leadId={lead.id} leadName={lead.name} />
        </TabsContent>

        <TabsContent value="contract_data" className="flex-1 mt-0 overflow-hidden">
          <LeadContractDataTab leadId={lead.id} onUpdate={loadLead} />
        </TabsContent>

        <TabsContent value="payment" className="flex-1 mt-0 overflow-hidden">
          <LeadPaymentPanel leadId={lead.id} leadName={lead.name} opportunityValue={lead.opportunity_value} />
        </TabsContent>

        <TabsContent value="form_answers" className="flex-1 mt-0 overflow-auto">
          <LeadFormAnswersTab leadId={lead.id} />
        </TabsContent>

        <TabsContent value="scanner" className="flex-1 mt-0 overflow-auto">
          <LeadScannerTab leadId={lead.id} />
        </TabsContent>

        <TabsContent value="contact" className="flex-1 mt-0 overflow-auto">
          <LeadCustomFieldsTab
            leadId={lead.id}
            context="contact"
            leadData={lead}
            onUpdate={loadLead}
          />
        </TabsContent>

        <TabsContent value="company" className="flex-1 mt-0 overflow-auto">
          <LeadCustomFieldsTab
            leadId={lead.id}
            context="company"
            leadData={lead}
            onUpdate={loadLead}
          />
        </TabsContent>

        <TabsContent value="deal" className="flex-1 mt-0 overflow-auto">
          <LeadCustomFieldsTab
            leadId={lead.id}
            context="deal"
            leadData={lead}
            onUpdate={loadLead}
          />
        </TabsContent>

        <TabsContent value="files" className="flex-1 mt-0 overflow-hidden">
          <LeadFilesTab leadId={lead.id} />
        </TabsContent>

        <TabsContent value="transcription" className="flex-1 mt-0 overflow-hidden">
          <LeadTranscriptionTab
            leadId={lead.id}
            leadName={lead.name}
            companyName={lead.company}
            onBriefingGenerated={loadLead}
          />
        </TabsContent>

        <TabsContent value="proposal" className="flex-1 mt-0 overflow-hidden">
          <LeadProposalTab leadId={lead.id} leadName={lead.name} companyName={lead.company} />
        </TabsContent>

        <TabsContent value="history" className="flex-1 mt-0 overflow-hidden">
          <LeadHistoryTab
            leadId={lead.id}
            originName={originName}
            pipelineName={lead.pipeline?.name}
          />
        </TabsContent>
      </Tabs>

      {/* Won Dialog */}
      <AlertDialog open={wonDialogOpen} onOpenChange={setWonDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Marcar como Ganho?</AlertDialogTitle>
            <AlertDialogDescription>
              Este lead será marcado como ganho e movido para a etapa final. Escolha o produto vendido — ele alimenta as metas por produto e a comissão.
            </AlertDialogDescription>
          </AlertDialogHeader>
          {wonProducts.length > 0 && (
            <div className="py-1">
              <Label>Produto vendido *</Label>
              <Select value={wonProductId} onValueChange={setWonProductId}>
                <SelectTrigger className="mt-2">
                  <SelectValue placeholder="Selecione o produto" />
                </SelectTrigger>
                <SelectContent>
                  {wonProducts.map(p => (
                    <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                if (wonProducts.length > 0 && !wonProductId) {
                  e.preventDefault();
                  toast.error("Escolha o produto vendido antes de confirmar o ganho");
                  return;
                }
                handleMarkWon();
              }}
              className="bg-green-600 hover:bg-green-700"
            >
              Confirmar Ganho
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Lost Dialog */}
      <AlertDialog open={lostDialogOpen} onOpenChange={setLostDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Marcar como Perdido</AlertDialogTitle>
            <AlertDialogDescription>
              Selecione o motivo da perda deste lead.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="py-4">
            <Label>Motivo da perda</Label>
            <Select value={selectedLossReason} onValueChange={setSelectedLossReason}>
              <SelectTrigger className="mt-2">
                <SelectValue placeholder="Selecione um motivo" />
              </SelectTrigger>
              <SelectContent>
                {lossReasons.map(reason => (
                  <SelectItem key={reason.id} value={reason.id}>
                    {reason.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleMarkLost} className="bg-red-600 hover:bg-red-700">
              Confirmar Perda
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Reopen Dialog */}
      <AlertDialog open={reopenDialogOpen} onOpenChange={setReopenDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Reabrir Lead?</AlertDialogTitle>
            <AlertDialogDescription>
              Este lead será reaberto e movido para a primeira etapa do funil.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleReopenLead} className="bg-blue-600 hover:bg-blue-700">
              Reabrir Lead
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Dialog */}
      <AlertDialog open={deleteDialogOpen} onOpenChange={setDeleteDialogOpen}>
        <AlertDialogContent>
          {/* Pendências da trava de etapa */}
      <StageGateDialog
        open={!!stageGate}
        gate={stageGate?.result || null}
        targetStageName={stageGate?.targetStageName || ""}
        canOverride={isMaster || isAdmin}
        onCancel={() => setStageGate(null)}
        onResolved={() => {
          const g = stageGate;
          setStageGate(null);
          if (g) handleStageChange(g.targetStageId);
        }}
        onOverride={async () => {
          const g = stageGate;
          setStageGate(null);
          if (!g) return;
          await logGateOverride({ leadIds: [g.result.leadId], staffId, targetStageName: g.targetStageName, results: new Map([[g.result.leadId, g.result]]) });
          handleStageChange(g.targetStageId, { skipGate: true });
        }}
      />

      <AlertDialogHeader>
            <AlertDialogTitle>Excluir Lead</AlertDialogTitle>
            <AlertDialogDescription>
              Tem certeza que deseja excluir o lead "{lead.name}"? Ele vai pra Lixeira com as atividades, arquivos e histórico, e pode ser restaurado por um administrador em até 7 dias (Configurações, aba Lixeira). Depois disso a exclusão é definitiva.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction 
              onClick={handleDeleteLead} 
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              Excluir Lead
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Change Pipeline Dialog */}
      <AlertDialog open={changePipelineDialogOpen} onOpenChange={setChangePipelineDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Mudar de Funil</AlertDialogTitle>
            <AlertDialogDescription>
              Selecione o funil para onde deseja mover este lead. Ele será colocado na primeira etapa do novo funil.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="py-4">
            <Label>Novo Funil</Label>
            {/* com busca por nome (pedido 14/09/2026) */}
            <div className="mt-2">
              <SearchableSelect
                value={selectedPipelineId}
                onValueChange={setSelectedPipelineId}
                options={pipelines.filter(p => p.id !== lead.pipeline_id).map(p => ({ value: p.id, label: p.name }))}
                placeholder="Selecione um funil"
                emptyMessage="Nenhum funil com esse nome."
              />
            </div>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setSelectedPipelineId("")}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleChangePipeline}>
              Mover Lead
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Duplicate Dialog */}
      <AlertDialog open={duplicateDialogOpen} onOpenChange={setDuplicateDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Duplicar Lead</AlertDialogTitle>
            <AlertDialogDescription>
              Uma cópia deste lead será criada com todas as informações (exceto atividades e histórico). O novo lead começará na primeira etapa do funil.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={handleDuplicateLead} disabled={duplicating}>
              {duplicating ? "Duplicando..." : "Duplicar Lead"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Add Note Dialog */}
      <AddLeadNoteDialog
        open={addNoteDialogOpen}
        onOpenChange={setAddNoteDialogOpen}
        leadId={lead.id}
        onSuccess={loadLead}
      />

      <LeadCalendarDialog open={leadCalendarOpen} onOpenChange={setLeadCalendarOpen} leadId={lead.id} leadName={lead.name} />

      <OfficialTemplateSendDialog
        open={officialTemplateOpen}
        onOpenChange={setOfficialTemplateOpen}
        leads={[{ id: lead.id, name: lead.name, phone: lead.phone }]}
      />

      {/* Escolha da conversa/instância pra abrir no Atendimento (03/11/2026) */}
      <Dialog open={!!escolhaAtendimento} onOpenChange={(v) => { if (!v) setEscolhaAtendimento(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{escolhaAtendimento?.conversas.length ? "Qual conversa abrir?" : "Em qual número conversar?"}</DialogTitle>
            <DialogDescription>
              {escolhaAtendimento?.conversas.length
                ? "Este lead conversa em mais de um número. Escolha qual abrir no Atendimento."
                : "Este lead ainda não tem conversa no WhatsApp. Escolha o número pra abrir a conversa no Atendimento."}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5 max-h-[50vh] overflow-y-auto">
            {escolhaAtendimento?.conversas.length ? escolhaAtendimento.conversas.map((c) => (
              <button key={c.id} type="button" onClick={() => irParaConversa(c.id)}
                className="w-full text-left rounded-lg border border-border/60 bg-card p-3 hover:border-[#0D2B5E]/40 transition-colors">
                <p className="text-sm font-medium">{c.instancia} <span className="text-xs font-normal text-muted-foreground">· {c.canal}</span></p>
                <p className="text-[11px] text-muted-foreground">{c.ultima ? `última mensagem ${new Date(c.ultima).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}` : "sem mensagens ainda"}</p>
              </button>
            )) : authorizedInstances.length ? authorizedInstances.map((i) => (
              <button key={i.id} type="button" disabled={abrindoAtendimento} onClick={() => abrirNovaConversa(i.id)}
                className="w-full text-left rounded-lg border border-border/60 bg-card p-3 hover:border-[#0D2B5E]/40 transition-colors disabled:opacity-60">
                <p className="text-sm font-medium">{rotuloInst(i)}</p>
                <p className="text-[11px] text-muted-foreground">WhatsApp conectado</p>
              </button>
            )) : (
              <p className="text-sm text-muted-foreground py-4 text-center">Nenhum número de WhatsApp conectado liberado pra você.</p>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* WhatsApp Dialog */}
      {whatsappDialogOpen && lead.phone && (
        <WhatsAppMessageDialog
          phone={lead.phone}
          recipientName={lead.name}
          onClose={() => setWhatsappDialogOpen(false)}
          leadContext={{
            name: lead.name,
            company: lead.company || undefined,
            email: lead.email || undefined,
            phone: lead.phone || undefined,
            ownerName: lead.owner?.name || undefined,
          }}
          sending={sendingWhatsapp}
          instances={authorizedInstances}
          onSend={async (message, chosenInstanceId) => {
            setSendingWhatsapp(true);
            try {
              let instanceId = chosenInstanceId;

              // Fallback: resolve default instance by name (only if no list provided)
              if (!instanceId) {
                const instanceName = await getDefaultWhatsAppInstance();
                const { data: instance, error: instErr } = await supabase
                  .from("whatsapp_instances")
                  .select("id")
                  .eq("instance_name", instanceName)
                  .limit(1)
                  .maybeSingle();

                if (instErr) throw instErr;
                if (!instance) throw new Error("Instância WhatsApp não encontrada");
                instanceId = instance.id;
              }

              await sendLoggedWhatsAppText({
                instanceId,
                phoneRaw: lead.phone!,
                message,
                leadId: lead.id,
                leadName: lead.name,
                staffId: staffId || undefined,
              });
              toast.success("Mensagem enviada com sucesso!");
              setWhatsappDialogOpen(false);
            } catch (error: any) {
              toast.error(error.message || "Erro ao enviar mensagem");
            } finally {
              setSendingWhatsapp(false);
            }
          }}
        />
      )}

      {lead && (
        <ConvertLeadToCompanyDialog
          open={convertDialogOpen}
          onOpenChange={setConvertDialogOpen}
          lead={lead}
          onSuccess={loadLead}
        />
      )}

      {/* Follow-up OBRIGATÓRIO depois de marcar a reunião como realizada */}
      {tarefaObrigatoriaLeadId && (
        <AddActivityDialog
          open
          onOpenChange={(o) => {
            if (o) return;
            toast.error("Marque o follow-up com data e hora — reunião realizada não fica sem próximo passo");
          }}
          leadId={tarefaObrigatoriaLeadId}
          exigirDataHora
          tituloDialogo="Follow-up da reunião"
          aviso="A reunião foi marcada como realizada. Agende agora o próximo contato com data e hora — sem isso o lead sai da sua régua."
          tipoPadrao="followup"
          tituloPadrao="Follow-up pós-reunião"
          onSuccess={() => { setTarefaObrigatoriaLeadId(null); loadLead(); }}
        />
      )}
    </div>
  );
};
