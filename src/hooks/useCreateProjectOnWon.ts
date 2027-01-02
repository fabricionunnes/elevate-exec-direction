import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

interface LeadData {
  id: string;
  name: string;
  company: string | null;
  phone: string | null;
  email: string | null;
  document: string | null;
  opportunity_value: number | null;
  product_id: string | null;
  plan_id: string | null;
  city?: string | null;
  state?: string | null;
  segment?: string | null;
  address?: string | null;
  zipcode?: string | null;
  trade_name?: string | null;
  legal_representative_name?: string | null;
  cpf?: string | null;
  rg?: string | null;
  marital_status?: string | null;
  address_number?: string | null;
  address_complement?: string | null;
  address_neighborhood?: string | null;
}

interface CreateProjectResult {
  success: boolean;
  projectId?: string;
  companyId?: string;
  error?: string;
}

/**
 * Função que busca os dados completos do lead incluindo campos customizados
 */
async function fetchLeadWithCustomFields(leadId: string): Promise<{
  lead: LeadData | null;
  paymentMethod: string | null;
  error: string | null;
}> {
  // Buscar dados do lead
  const { data: leadData, error: leadError } = await supabase
    .from("crm_leads")
    .select("id, name, company, phone, email, document, opportunity_value, product_id, plan_id, city, state, segment, address, zipcode, trade_name, legal_representative_name, cpf, rg, marital_status, address_number, address_complement, address_neighborhood, instagram")
    .eq("id", leadId)
    .single();

  if (leadError || !leadData) {
    return { lead: null, paymentMethod: null, error: "Lead não encontrado" };
  }

  // Buscar campo customizado de forma de pagamento
  const { data: customFields } = await supabase
    .from("crm_custom_field_values")
    .select(`
      field_id,
      value,
      field:crm_custom_fields!inner(field_name)
    `)
    .eq("lead_id", leadId);

  let paymentMethod: string | null = null;
  if (customFields) {
    const paymentField = customFields.find(
      (cf: any) => cf.field?.field_name === "payment_method"
    );
    if (paymentField) {
      paymentMethod = paymentField.value;
    }
  }

  return { lead: leadData as LeadData, paymentMethod, error: null };
}

/**
 * Cria uma empresa e projeto automaticamente quando um lead é marcado como Ganho
 */
export async function createProjectFromWonLead(leadId: string): Promise<CreateProjectResult> {
  try {
    // Buscar dados do lead e campos customizados
    const { lead, paymentMethod, error: fetchError } = await fetchLeadWithCustomFields(leadId);
    
    if (fetchError || !lead) {
      console.error("Erro ao buscar lead:", fetchError);
      return { success: false, error: fetchError || "Lead não encontrado" };
    }

    // Validar campos obrigatórios
    if (!lead.company) {
      console.warn("Lead sem empresa definida, pulando criação de projeto");
      return { success: false, error: "Lead não tem empresa definida" };
    }

    // Buscar serviço se product_id existir (opcional para criação de empresa)
    let serviceData: { id: string; name: string; slug: string } | null = null;
    if (lead.product_id) {
      const { data: service } = await supabase
        .from("onboarding_services")
        .select("id, name, slug")
        .eq("id", lead.product_id)
        .single();
      serviceData = service;
    }

    // Buscar nome do plano
    let planName: string | null = null;
    if (lead.plan_id) {
      const { data: planData } = await supabase
        .from("crm_plans")
        .select("name")
        .eq("id", lead.plan_id)
        .single();
      
      if (planData) {
        planName = planData.name;
      }
    }

    // Nome da empresa: prioriza nome fantasia (trade_name) dos dados contratuais
    const companyDisplayName = (lead.trade_name && lead.trade_name.trim())
      ? lead.trade_name.trim()
      : lead.company;

    // Verificar se já existe uma empresa com esse CNPJ (normalizando — só dígitos)
    let existingCompany: { id: string } | null = null;
    const cleanedDoc = (lead.document || "").replace(/\D/g, "");
    if (cleanedDoc.length >= 11) {
      // Busca ampla e filtra em JS para lidar com variações de máscara
      const { data: candidates } = await supabase
        .from("onboarding_companies")
        .select("id, cnpj")
        .not("cnpj", "is", null);
      if (candidates) {
        const match = candidates.find(c => (c.cnpj || "").replace(/\D/g, "") === cleanedDoc);
        if (match) existingCompany = { id: match.id };
      }
    }

    let companyId: string;

    if (existingCompany) {
      // Usar empresa existente e atualizar dados
      companyId = existingCompany.id;
      console.log("Usando empresa existente (por CNPJ):", companyId);
      
      await supabase
        .from("onboarding_companies")
        .update({
          name: companyDisplayName,
          phone: lead.phone,
          email: lead.email,
          cnpj: lead.document,
          segment: lead.segment,
          contract_value: lead.opportunity_value,
          payment_method: paymentMethod,
          status: "active",
          contract_start_date: new Date().toISOString().split("T")[0],
          address: lead.address,
          address_number: lead.address_number,
          address_complement: lead.address_complement,
          address_neighborhood: lead.address_neighborhood,
          address_city: lead.city,
          address_state: lead.state,
          address_zipcode: lead.zipcode,
          owner_name: lead.legal_representative_name,
          owner_cpf: lead.cpf,
          owner_rg: lead.rg,
          owner_marital_status: lead.marital_status,
          // Instagram do lead vai pro briefing (só quando o lead tem, pra não apagar o da empresa)
          ...((lead as any).instagram ? { instagram: (lead as any).instagram } : {}),
        })
        .eq("id", companyId);
    } else {
      // Criar nova empresa
      const { data: newCompany, error: companyError } = await supabase
        .from("onboarding_companies")
        .insert({
          name: companyDisplayName,
          phone: lead.phone,
          email: lead.email,
          cnpj: lead.document,
          segment: lead.segment,
          contract_value: lead.opportunity_value,
          payment_method: paymentMethod,
          status: "active",
          contract_start_date: new Date().toISOString().split("T")[0],
          address: lead.address,
          address_number: lead.address_number,
          address_complement: lead.address_complement,
          address_neighborhood: lead.address_neighborhood,
          address_city: lead.city,
          address_state: lead.state,
          address_zipcode: lead.zipcode,
          owner_name: lead.legal_representative_name,
          owner_cpf: lead.cpf,
          owner_rg: lead.rg,
          owner_marital_status: lead.marital_status,
          instagram: (lead as any).instagram || null,
        })
        .select("id")
        .single();

      if (companyError || !newCompany) {
        console.error("Erro ao criar empresa:", companyError);
        return { success: false, error: "Erro ao criar empresa" };
      }

      companyId = newCompany.id;
      console.log("Empresa criada:", companyId);
    }

    // Representante legal do lead vira sócio da empresa (nome + data de nascimento)
    try {
      await (supabase as any).rpc("socio_do_lead_para_empresa", { p_lead: leadId, p_company: companyId });
    } catch (e) {
      console.error("Erro ao copiar sócio do lead:", e);
    }

    // Pix Automático pago ainda como lead: a recorrência e as parcelas passam pro financeiro da empresa
    // (sem isso a empresa nascia sem cobrança e o pagamento ficava como "Empresa desconhecida").
    try {
      await (supabase as any).rpc("pix_automatico_lead_para_empresa", { p_lead: leadId, p_company: companyId });
    } catch (e) {
      console.error("Pix Automático do lead não foi levado pra empresa:", e);
    }

    // Calcular data de término do contrato baseado no plano
    let contractEndDate: string | null = null;
    const startDate = new Date();
    
    if (planName) {
      const planLower = planName.toLowerCase();
      if (planLower.includes("mensal")) {
        startDate.setMonth(startDate.getMonth() + 1);
      } else if (planLower.includes("trimestral")) {
        startDate.setMonth(startDate.getMonth() + 3);
      } else if (planLower.includes("semestral")) {
        startDate.setMonth(startDate.getMonth() + 6);
      } else if (planLower.includes("anual")) {
        startDate.setFullYear(startDate.getFullYear() + 1);
      }
      contractEndDate = startDate.toISOString().split("T")[0];
    }

    // Atualizar empresa com data de término se calculada
    if (contractEndDate) {
      await supabase
        .from("onboarding_companies")
        .update({ contract_end_date: contractEndDate })
        .eq("id", companyId);
    }

    // Se não tem serviço definido, retornar sucesso com apenas a empresa criada
    if (!serviceData) {
      console.log("Empresa criada/atualizada, mas sem produto definido para criar projeto");
      
      // Registrar no histórico do lead
      await supabase
        .from("crm_lead_history")
        .insert({
          lead_id: leadId,
          action: "company_created",
          notes: `Empresa "${lead.company}" criada/atualizada automaticamente (sem projeto - produto não definido)`,
          new_value: companyId,
        });

      return {
        success: true,
        companyId: companyId,
      };
    }

    // Check for duplicate project (same company + same product)
    const { data: existingProject } = await supabase
      .from("onboarding_projects")
      .select("id")
      .eq("onboarding_company_id", companyId)
      .eq("product_id", serviceData.slug || serviceData.id)
      .maybeSingle();

    if (existingProject) {
      console.log("Projeto duplicado encontrado, pulando criação:", existingProject.id);
      return {
        success: true,
        projectId: existingProject.id,
        companyId: companyId,
      };
    }

    // Criar projeto
    const { data: project, error: projectError } = await supabase
      .from("onboarding_projects")
      .insert({
        product_id: serviceData.slug || serviceData.id,
        product_name: serviceData.name,
        onboarding_company_id: companyId,
        status: "active",
      })
      .select("id")
      .single();

    if (projectError || !project) {
      console.error("Erro ao criar projeto:", projectError);
      return { success: false, error: "Erro ao criar projeto" };
    }

    console.log("Projeto criado:", project.id);

    // Buscar templates específicos do produto selecionado
    const { data: templates, error: templatesError } = await supabase
      .from("onboarding_task_templates")
      .select(
        "id, title, description, priority, sort_order, default_days_offset, duration_days, phase, recurrence, phase_order, is_internal"
      )
      .eq("product_id", serviceData.slug || serviceData.id)
      .order("phase_order", { ascending: true })
      .order("sort_order", { ascending: true });

    if (templatesError) {
      console.error("Erro ao buscar templates:", templatesError);
    }

    if (templates && templates.length > 0) {
      const today = new Date();
      const tasksToInsert = templates.map((tpl, idx) => {
        let dueDate: string | null = null;
        const offset = (tpl.default_days_offset ?? 0) + (tpl.duration_days ?? 0);
        if (offset > 0) {
          const due = new Date(today);
          due.setDate(due.getDate() + offset);
          dueDate = due.toISOString().split("T")[0];
        }

        return {
          project_id: project.id,
          template_id: tpl.id,
          title: tpl.title,
          description: tpl.description,
          priority: tpl.priority || "medium",
          status: "pending" as const,
          due_date: dueDate,
          sort_order: tpl.sort_order ?? idx,
          tags: tpl.phase ? [tpl.phase] : null,
          recurrence: tpl.recurrence ?? null,
          is_internal: tpl.is_internal ?? false,
        };
      });

      const { error: insertError } = await supabase
        .from("onboarding_tasks")
        .insert(tasksToInsert);
      
      if (insertError) {
        console.error("Erro ao inserir tarefas:", insertError);
      } else {
        console.log(`${templates.length} tarefas criadas a partir dos templates`);
      }
    }

    // Atualizar o lead com referência ao projeto criado
    await supabase
      .from("crm_lead_history")
      .insert({
        lead_id: leadId,
        action: "project_created",
        notes: `Projeto "${serviceData.name}" criado automaticamente para empresa "${lead.company}"`,
        new_value: project.id,
      });

    return {
      success: true,
      projectId: project.id,
      companyId: companyId,
    };
  } catch (error) {
    console.error("Erro ao criar projeto do lead ganho:", error);
    return { success: false, error: "Erro inesperado ao criar projeto" };
  }
}

/**
 * Hook para criar projeto quando lead é marcado como ganho
 */
export function useCreateProjectOnWon() {
  const createProject = async (leadId: string): Promise<CreateProjectResult> => {
    const result = await createProjectFromWonLead(leadId);
    
    if (result.success) {
      toast.success("🎉 Projeto criado automaticamente!");
    } else if (result.error && !result.error.includes("não tem")) {
      // Só mostra erro se não for falta de dados opcionais
      toast.error(`Erro ao criar projeto: ${result.error}`);
    }
    
    return result;
  };

  return { createProject };
}
