import { useState, useEffect } from "react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Calendar, CheckCircle, XCircle, Loader2, FileSignature, AlertTriangle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { SendContractButton } from "./SendContractButton";
import { moveLeadByMeeting } from "./lead-detail/moveLeadByMeeting";

export type MeetingEventType = "scheduled" | "realized" | "no_show" | "out_of_icp";

interface LeadMeetingActionsProps {
  leadId: string;
  pipelineId: string;
  stageId: string;
  ownerStaffId: string | null;
  initialEvents?: string[];
  onEventTracked?: () => void;
  variant?: "icons" | "compact";
  showContractButton?: boolean;
  className?: string;
}

export const trackMeetingEvent = async (
  leadId: string,
  pipelineId: string,
  stageId: string,
  eventType: MeetingEventType,
  creditedStaffId: string,
  triggeredByStaffId: string
): Promise<boolean> => {
  try {
    // Check if event already exists
    const { data: existing } = await supabase
      .from("crm_meeting_events")
      .select("id")
      .eq("lead_id", leadId)
      .eq("event_type", eventType)
      .limit(1);

    if (existing && existing.length > 0) {
      return false; // Already tracked
    }

    // If scheduling, update lead with scheduler info
    if (eventType === "scheduled") {
      await supabase
        .from("crm_leads")
        .update({
          scheduled_by_staff_id: triggeredByStaffId,
          scheduled_at: new Date().toISOString(),
        })
        .eq("id", leadId);
    }

    const eventDate = new Date().toISOString();

    // --- ATTRIBUTION RULES ---
    // "scheduled": credit the SDR who triggered the scheduling (triggeredByStaffId)
    // "realized"/"no_show"/"out_of_icp": credit BOTH the closer (owner) AND the SDR who scheduled

    if (eventType === "scheduled") {
      // Rule: SDR gets 1 scheduling on the day they schedule
      // The person clicking "scheduled" IS the SDR
      const { error } = await supabase.from("crm_meeting_events").insert([{
        lead_id: leadId,
        pipeline_id: pipelineId,
        event_type: eventType,
        credited_staff_id: triggeredByStaffId,
        triggered_by_staff_id: triggeredByStaffId,
        stage_id: stageId,
        event_date: eventDate,
      }]);
      if (error) {
        console.error("Error tracking meeting event:", error);
        return false;
      }
    } else {
      // For realized/no_show/out_of_icp: create events for both closer AND SDR

      // Find the SDR who originally scheduled this lead
      const { data: leadData } = await supabase
        .from("crm_leads")
        .select("scheduled_by_staff_id, sdr_staff_id, owner_staff_id")
        .eq("id", leadId)
        .single();

      const closerId = creditedStaffId; // The closer/owner of the lead
      const sdrId = leadData?.scheduled_by_staff_id || leadData?.sdr_staff_id || null;

      const eventsToInsert: Array<{
        lead_id: string;
        pipeline_id: string;
        event_type: string;
        credited_staff_id: string;
        triggered_by_staff_id: string;
        stage_id: string;
        event_date: string;
      }> = [];

      // Event for the closer (person conducting the meeting)
      eventsToInsert.push({
        lead_id: leadId,
        pipeline_id: pipelineId,
        event_type: eventType,
        credited_staff_id: closerId,
        triggered_by_staff_id: triggeredByStaffId,
        stage_id: stageId,
        event_date: eventDate,
      });

      // Event for the SDR (person who scheduled), if different from closer
      if (sdrId && sdrId !== closerId) {
        eventsToInsert.push({
          lead_id: leadId,
          pipeline_id: pipelineId,
          event_type: eventType,
          credited_staff_id: sdrId,
          triggered_by_staff_id: triggeredByStaffId,
          stage_id: stageId,
          event_date: eventDate,
        });
      }

      // If the person triggering is different from both closer and SDR, also credit them
      if (triggeredByStaffId !== closerId && triggeredByStaffId !== sdrId) {
        eventsToInsert.push({
          lead_id: leadId,
          pipeline_id: pipelineId,
          event_type: eventType,
          credited_staff_id: triggeredByStaffId,
          triggered_by_staff_id: triggeredByStaffId,
          stage_id: stageId,
          event_date: eventDate,
        });
      }

      const { error } = await supabase.from("crm_meeting_events").insert(eventsToInsert);
      if (error) {
        console.error("Error tracking meeting event:", error);
        return false;
      }

      // When marking as realized, update meeting activities to completed
      if (eventType === "realized") {
        await supabase
          .from("crm_activities")
          .update({ status: "completed", completed_at: eventDate })
          .eq("lead_id", leadId)
          .eq("type", "meeting")
          .eq("status", "pending");
      }

      // When marking as no_show or out_of_icp, update activities to cancelled
      if (eventType === "no_show" || eventType === "out_of_icp") {
        await supabase
          .from("crm_activities")
          .update({ status: "cancelled" })
          .eq("lead_id", leadId)
          .eq("type", "meeting")
          .eq("status", "pending");
      }
    }

    return true;
  } catch (error) {
    console.error("Error in trackMeetingEvent:", error);
    return false;
  }
};

/** Desfaz o registro de um evento: apaga TODAS as linhas do tipo pro lead
 * (closer + SDR). Em "realized" apaga também o realized_out_of_icp gerado pelo
 * trigger de Fora do ICP, senão a reunião voltaria a contar ao remover o ICP. */
export const untrackMeetingEvent = async (
  leadId: string,
  eventType: MeetingEventType
): Promise<boolean> => {
  try {
    const types: string[] =
      eventType === "realized" ? ["realized", "realized_out_of_icp"] : [eventType];

    const { error } = await supabase
      .from("crm_meeting_events")
      .delete()
      .eq("lead_id", leadId)
      .in("event_type", types);

    if (error) {
      console.error("Error untracking meeting event:", error);
      return false;
    }

    // desfaz o efeito colateral nas atividades de reunião
    if (eventType === "realized") {
      await supabase
        .from("crm_activities")
        .update({ status: "pending", completed_at: null })
        .eq("lead_id", leadId)
        .eq("type", "meeting")
        .eq("status", "completed");
    }
    if (eventType === "no_show" || eventType === "out_of_icp") {
      await supabase
        .from("crm_activities")
        .update({ status: "pending" })
        .eq("lead_id", leadId)
        .eq("type", "meeting")
        .eq("status", "cancelled");
    }
    if (eventType === "scheduled") {
      await supabase
        .from("crm_leads")
        .update({ scheduled_by_staff_id: null, scheduled_at: null })
        .eq("id", leadId);
    }

    return true;
  } catch (error) {
    console.error("Error in untrackMeetingEvent:", error);
    return false;
  }
};

export const getCurrentStaffId = async (): Promise<string | null> => {
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return null;

  const { data: staff } = await supabase
    .from("onboarding_staff")
    .select("id")
    .eq("user_id", user.id)
    .eq("is_active", true)
    .single();

  return staff?.id || null;
};

export function LeadMeetingActions({
  leadId,
  pipelineId,
  stageId,
  ownerStaffId,
  initialEvents = [],
  onEventTracked,
  variant = "icons",
  showContractButton = true,
  className,
}: LeadMeetingActionsProps) {
  const [loading, setLoading] = useState<MeetingEventType | null>(null);
  const [trackedEvents, setTrackedEvents] = useState<Set<MeetingEventType>>(
    () => new Set(initialEvents as MeetingEventType[])
  );

  useEffect(() => {
    if (initialEvents.length > 0) {
      setTrackedEvents(new Set(initialEvents as MeetingEventType[]));
      return;
    }

    const loadExistingEvents = async () => {
      const { data } = await supabase
        .from("crm_meeting_events")
        .select("event_type")
        .eq("lead_id", leadId);

      if (data && data.length > 0) {
        const existingTypes = new Set<MeetingEventType>(
          data.map((e) => e.event_type as MeetingEventType)
        );
        setTrackedEvents(existingTypes);
      }
    };

    loadExistingEvents();
  }, [leadId, initialEvents]);

  const handleTrackEvent = async (
    e: React.MouseEvent,
    eventType: MeetingEventType
  ) => {
    e.preventDefault();
    e.stopPropagation();

    if (loading) return;

    // já marcado: clicar de novo DESMARCA (para de contar na métrica)
    if (trackedEvents.has(eventType)) {
      setLoading(eventType);
      try {
        const removed = await untrackMeetingEvent(leadId, eventType);
        if (removed) {
          setTrackedEvents((prev) => {
            const next = new Set(prev);
            next.delete(eventType);
            return next;
          });
          const undoLabels: Record<MeetingEventType, string> = {
            scheduled: "Agendamento desmarcado",
            realized: "Reunião realizada desmarcada",
            no_show: "No show desmarcado",
            out_of_icp: "Fora do ICP desmarcado",
          };
          // No-show desmarcado: a reunião volta a valer, o lead volta pra etapa de agendado
          if (eventType === "no_show") await moveLeadByMeeting(leadId, "scheduled");
          toast.success(undoLabels[eventType]);
          onEventTracked?.();
        } else {
          toast.error("Erro ao desmarcar o evento");
        }
      } finally {
        setLoading(null);
      }
      return;
    }

    setLoading(eventType);

    try {
      const triggeredByStaffId = await getCurrentStaffId();
      if (!triggeredByStaffId) {
        toast.error("Erro: usuário não identificado");
        return;
      }

      // Always credit the owner (closer) for scheduled and realized events
      // The owner is the person responsible for the lead's meetings
      const creditedStaffId = ownerStaffId || triggeredByStaffId;

      const success = await trackMeetingEvent(
        leadId,
        pipelineId,
        stageId,
        eventType,
        creditedStaffId,
        triggeredByStaffId
      );

      if (success) {
        setTrackedEvents((prev) => new Set(prev).add(eventType));
        const labels: Record<MeetingEventType, string> = {
          scheduled: "Reunião agendada registrada!",
          realized: "Reunião realizada registrada!",
          no_show: "No show registrado!",
          out_of_icp: "Fora do ICP registrado!",
        };
        const novaEtapa = eventType === "out_of_icp" ? null : await moveLeadByMeeting(leadId, eventType);
        toast.success(novaEtapa ? `${labels[eventType]} Lead movido para ${novaEtapa}.` : labels[eventType]);
        onEventTracked?.();
      } else {
        // Already tracked by someone else
        setTrackedEvents((prev) => new Set(prev).add(eventType));
        toast.info("Este evento já foi registrado para este lead");
      }
    } catch (error) {
      console.error("Error tracking event:", error);
      toast.error("Erro ao registrar evento");
    } finally {
      setLoading(null);
    }
  };

  if (variant === "compact") {
    return (
      <div
        className={cn("flex items-center gap-1", className)}
        onClick={(e) => e.stopPropagation()}
      >
        <Button
          variant="ghost"
          size="icon"
          className={cn(
            "h-6 w-6 rounded-full",
            trackedEvents.has("scheduled") && "text-blue-500 bg-blue-50"
          )}
          onClick={(e) => handleTrackEvent(e, "scheduled")}
          disabled={loading !== null}
          title={trackedEvents.has("scheduled") ? "Clique para desmarcar o agendamento" : "Reunião Agendada"}
        >
          {loading === "scheduled" ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Calendar className="h-3 w-3" />
          )}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className={cn(
            "h-6 w-6 rounded-full",
            trackedEvents.has("realized") && "text-green-500 bg-green-50"
          )}
          onClick={(e) => handleTrackEvent(e, "realized")}
          disabled={loading !== null}
          title={trackedEvents.has("realized") ? "Clique para desmarcar (para de contar)" : "Reunião Realizada"}
        >
          {loading === "realized" ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <CheckCircle className="h-3 w-3" />
          )}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className={cn(
            "h-6 w-6 rounded-full",
            trackedEvents.has("no_show") && "text-red-500 bg-red-50"
          )}
          onClick={(e) => handleTrackEvent(e, "no_show")}
          disabled={loading !== null}
          title={trackedEvents.has("no_show") ? "Clique para desmarcar o no show" : "No Show"}
        >
          {loading === "no_show" ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <XCircle className="h-3 w-3" />
          )}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className={cn(
            "h-6 w-6 rounded-full",
            trackedEvents.has("out_of_icp") && "text-amber-500 bg-amber-50"
          )}
          onClick={(e) => handleTrackEvent(e, "out_of_icp")}
          disabled={loading !== null}
          title={trackedEvents.has("out_of_icp") ? "Clique para desmarcar o Fora do ICP" : "Fora do ICP"}
        >
          {loading === "out_of_icp" ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <AlertTriangle className="h-3 w-3" />
          )}
        </Button>
        {showContractButton && (
          <SendContractButton
            leadId={leadId}
            variant="icon"
            className="h-6 w-6"
            onSuccess={onEventTracked}
          />
        )}
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={100}>
      <div
        className={cn("flex items-center gap-0.5", className)}
        onClick={(e) => e.stopPropagation()}
      >
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className={cn(
                "h-7 w-7 rounded-md hover:bg-blue-100 hover:text-blue-600",
                trackedEvents.has("scheduled") &&
                  "text-blue-500 bg-blue-50 border border-blue-200"
              )}
              onClick={(e) => handleTrackEvent(e, "scheduled")}
              disabled={loading !== null}
            >
              {loading === "scheduled" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Calendar className="h-3.5 w-3.5" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" className="text-xs">
            {trackedEvents.has("scheduled") ? "Clique para desmarcar o agendamento" : "Reunião Agendada"}
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className={cn(
                "h-7 w-7 rounded-md hover:bg-green-100 hover:text-green-600",
                trackedEvents.has("realized") &&
                  "text-green-500 bg-green-50 border border-green-200"
              )}
              onClick={(e) => handleTrackEvent(e, "realized")}
              disabled={loading !== null}
            >
              {loading === "realized" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <CheckCircle className="h-3.5 w-3.5" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" className="text-xs">
            {trackedEvents.has("realized") ? "Clique para desmarcar (para de contar)" : "Reunião Realizada"}
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className={cn(
                "h-7 w-7 rounded-md hover:bg-red-100 hover:text-red-600",
                trackedEvents.has("no_show") &&
                  "text-red-500 bg-red-50 border border-red-200"
              )}
              onClick={(e) => handleTrackEvent(e, "no_show")}
              disabled={loading !== null}
            >
              {loading === "no_show" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <XCircle className="h-3.5 w-3.5" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" className="text-xs">
            {trackedEvents.has("no_show") ? "Clique para desmarcar o no show" : "No Show"}
          </TooltipContent>
        </Tooltip>

        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon"
              className={cn(
                "h-7 w-7 rounded-md hover:bg-amber-100 hover:text-amber-600",
                trackedEvents.has("out_of_icp") &&
                  "text-amber-500 bg-amber-50 border border-amber-200"
              )}
              onClick={(e) => handleTrackEvent(e, "out_of_icp")}
              disabled={loading !== null}
            >
              {loading === "out_of_icp" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <AlertTriangle className="h-3.5 w-3.5" />
              )}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" className="text-xs">
            {trackedEvents.has("out_of_icp") ? "Clique para desmarcar o Fora do ICP" : "Fora do ICP"}
          </TooltipContent>
        </Tooltip>

        {showContractButton && (
          <SendContractButton
            leadId={leadId}
            variant="icon"
            onSuccess={onEventTracked}
          />
        )}
      </div>
    </TooltipProvider>
  );
}
