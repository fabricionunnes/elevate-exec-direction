import { supabase } from "@/integrations/supabase/client";

export type MeetingOutcome = "scheduled" | "realized" | "no_show";

/**
 * Move o lead para a etapa que corresponde ao que aconteceu com a reunião (03/12/2026):
 *  - scheduled: "Agendado", "Reunião agendada", "Call agendada", "Agendou"...
 *  - realized:  "Realizado", "Reunião realizada"...
 *  - no_show:   "Reagendar" (regra do Fabrício); sem essa etapa no funil, usa "No show".
 *
 * Travas: lead em etapa de ganho nunca sai (sair de ganho apaga a venda); reunião finalizada ou
 * no-show não ressuscita lead perdido; e uma segunda reunião não puxa pra trás quem já está em
 * Realizado, Forecast, proposta ou negociação. O histórico de etapa é gravado pelo gatilho do banco.
 *
 * Devolve o nome da nova etapa, ou null quando não houve mudança.
 */
export async function moveLeadByMeeting(leadId: string, outcome: MeetingOutcome): Promise<string | null> {
  try {
    const { data: lead } = await supabase
      .from("crm_leads")
      .select("stage_id, pipeline_id")
      .eq("id", leadId)
      .maybeSingle();
    if (!lead?.pipeline_id) return null;

    const { data } = await supabase
      .from("crm_stages")
      .select("id, name, sort_order, final_type")
      .eq("pipeline_id", lead.pipeline_id)
      .order("sort_order");
    const stages = (data || []) as { id: string; name: string; sort_order: number; final_type: string | null }[];

    const target = findMeetingStage(stages, outcome);
    if (!target || target.id === lead.stage_id) return null;

    const current = stages.find((s) => s.id === lead.stage_id);
    if (current && !canMove(current, target, outcome)) return null;

    const { error } = await supabase.from("crm_leads").update({ stage_id: target.id }).eq("id", leadId);
    if (error) throw error;
    return target.name;
  } catch (err) {
    console.error("moveLeadByMeeting:", err);
    return null;
  }
}

type StageLike = { name: string; sort_order: number; final_type: string | null };

export function findMeetingStage<T extends StageLike>(stages: T[], outcome: MeetingOutcome): T | undefined {
  const open = stages.filter((s) => !s.final_type);
  if (outcome === "scheduled") return open.find((s) => /agendad|agendou/i.test(s.name) && !/reagend/i.test(s.name));
  if (outcome === "realized") return open.find((s) => /realizad/i.test(s.name) && !/\bn[ãa]o\b/i.test(s.name));
  return open.find((s) => /reagend/i.test(s.name)) || open.find((s) => /no[\s-]?show/i.test(s.name));
}

export function canMove(current: StageLike, target: StageLike, outcome: MeetingOutcome): boolean {
  if (current.final_type === "won") return false;
  if (outcome !== "scheduled" && current.final_type === "lost") return false;
  const depoisDaReuniao =
    /realizad|forecast|proposta|negocia|aprovad|assinad/i.test(current.name) && current.sort_order > target.sort_order;
  if (outcome !== "no_show" && depoisDaReuniao) return false;
  if (outcome === "realized" && /\bfui\b|\bfup\b|follow|repescagem|fora d|incorret/i.test(current.name)) return false;
  if (outcome === "no_show" && /fora d|incorret/i.test(current.name)) return false;
  return true;
}
