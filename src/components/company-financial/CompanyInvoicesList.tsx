import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { ReceivablePaymentDialog } from "@/components/financial/ReceivablePaymentDialog";
import { getPublicBaseUrl } from "@/lib/publicDomain";
import { WhatsAppSendButton } from "@/components/onboarding-tasks/WhatsAppSendButton";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { CurrencyInput } from "@/components/ui/currency-input";
import { Calendar as CalendarComponent } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Loader2, Receipt, Calendar, CheckCircle2, AlertTriangle, Clock, XCircle, RefreshCw, Copy, ExternalLink, Plus, Undo2, Trash2, Pencil, ChevronLeft, ChevronRight, Filter, Scale } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { cn } from "@/lib/utils";
import { toast } from "sonner";

interface Invoice {
  id: string;
  description: string;
  amount_cents: number;
  due_date: string;
  status: string;
  late_fee_cents: number;
  interest_cents: number;
  total_with_fees_cents: number;
  payment_link_url: string | null;
  public_token: string;
  installment_number: number;
  total_installments: number;
  paid_at: string | null;
  paid_amount_cents: number | null;
  discount_cents: number;
  late_fee_percent: number;
  daily_interest_percent: number;
  created_at: string;
  recurring_charge_id: string | null;
  send_whatsapp: boolean;
}

interface Props {
  companyId: string;
}

const STATUS_CONFIG: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline"; icon: typeof CheckCircle2 }> = {
  pending: { label: "Pendente", variant: "outline", icon: Clock },
  paid: { label: "Pago", variant: "default", icon: CheckCircle2 },
  overdue: { label: "Vencida", variant: "destructive", icon: AlertTriangle },
  cancelled: { label: "Cancelada", variant: "secondary", icon: XCircle },
};

const formatCurrency = (cents: number) =>
  `R$ ${(cents / 100).toFixed(2).replace(".", ",")}`;

export function CompanyInvoicesList({ companyId }: Props) {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [creating, setCreating] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const [editingDueDateId, setEditingDueDateId] = useState<string | null>(null);
  const [updatingDueDate, setUpdatingDueDate] = useState(false);
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [currentPage, setCurrentPage] = useState(1);
  const ITEMS_PER_PAGE = 10;
  const [form, setForm] = useState({
    description: "",
    amount: 0,
    dueDate: "",
  });
  const [companyPhone, setCompanyPhone] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [payInvoice, setPayInvoice] = useState<Invoice | null>(null);
  const [isPayDialogOpen, setIsPayDialogOpen] = useState(false);
  // Negativação por parcela (30/12/2026): situação vinda da função asaas-negativacoes.
  // negPodeVer fica falso para quem não tem acesso ao Financeiro, e aí o botão não aparece.
  const [negativacao, setNegativacao] = useState<Record<string, { status: string; motivo: string | null }>>({});
  const [negPodeVer, setNegPodeVer] = useState(false);
  const [negLoadingId, setNegLoadingId] = useState<string | null>(null);

  useEffect(() => {
    if (companyId) {
      fetchInvoices();
      supabase
        .from("onboarding_companies")
        .select("name, phone")
        .eq("id", companyId)
        .single()
        .then(({ data }) => {
          if (data) {
            setCompanyPhone((data as any).phone || "");
            setCompanyName((data as any).name || "");
          }
        });
    }
  }, [companyId]);

  // Liga ou desliga a negativação de uma parcela. Ligada, o Asaas envia ao Serasa no 5º dia de atraso
  // e só então cobra a taxa; paga antes disso, nada acontece.
  const alternarNegativacao = async (inv: Invoice) => {
    const ligada = negativacao[inv.id]?.status === "ativada";
    if (ligada && !window.confirm("Desligar a negativação desta parcela? Se ela já foi enviada ao Serasa, o envio é cancelado.")) return;
    // Parcela já vencida: o Asaas envia ao Serasa assim que ela completa 5 dias de atraso, o que pode ser na hora.
    if (!ligada && inv.due_date < format(new Date(), "yyyy-MM-dd") &&
      !window.confirm("Esta parcela já está vencida. Ligando agora, ela vai ao Serasa quando completar 5 dias de atraso, o que pode ser hoje mesmo, e a taxa é cobrada nesse envio. Continuar?")) return;
    setNegLoadingId(inv.id);
    try {
      const { data, error } = await supabase.functions.invoke("asaas-negativacoes", {
        body: { action: ligada ? "desativar_parcela" : "ativar_parcela", invoice_id: inv.id },
      });
      if (error) throw error;
      if (data?.status) setNegativacao((prev) => ({ ...prev, [inv.id]: { status: data.status, motivo: data.motivo || null } }));
      if (data?.ok) toast.success(ligada ? "Negativação desligada nesta parcela" : "Negativação ligada: se atrasar, a parcela vai ao Serasa no 5º dia de atraso");
      else toast.error(data?.motivo || "Não foi possível mudar a negativação desta parcela");
    } catch (e: any) {
      toast.error("Erro ao falar com o Asaas" + (e?.message ? `: ${e.message}` : ""));
    } finally {
      setNegLoadingId(null);
    }
  };

  const fetchInvoices = async () => {
    setLoading(true);

    // Fetch invoices immediately without waiting for fee update
    const { data, error } = await supabase
      .from("company_invoices")
      .select("*")
      .eq("company_id", companyId)
      .order("due_date", { ascending: true });

    if (!error) setInvoices((data as any) || []);
    setLoading(false);

    const abertas = ((data as any[]) || []).filter((i) => i.status === "pending" || i.status === "overdue").map((i) => i.id);
    if (abertas.length) {
      supabase.functions.invoke("asaas-negativacoes", { body: { action: "estado_parcelas", invoice_ids: abertas } })
        .then(({ data: neg, error: negErr }) => {
          if (negErr || !neg?.ok) { setNegPodeVer(false); return; }
          const mapa: Record<string, { status: string; motivo: string | null }> = {};
          for (const n of (neg.itens || []) as any[]) mapa[n.invoice_id] = { status: n.status, motivo: n.motivo || null };
          setNegativacao(mapa);
          setNegPodeVer(true);
        })
        .catch(() => setNegPodeVer(false));
    }

    // Update fees in background, then refresh if needed
    supabase.functions.invoke("generate-invoices", {
      body: { action: "update_fees" },
    }).then(async () => {
      const { data: updated } = await supabase
        .from("company_invoices")
        .select("*")
        .eq("company_id", companyId)
        .order("due_date", { ascending: true });
      if (updated) setInvoices(updated as any);
    });
  };

  const copyLink = (inv: Invoice) => {
    // Prefer Asaas URL if available, fallback to internal link using published domain
    const baseUrl = getPublicBaseUrl();
    const url = inv.payment_link_url || `${baseUrl}/#/fatura?token=${inv.public_token}`;
    navigator.clipboard.writeText(url);
    toast.success("Link copiado!");
  };

  const syncAsaasLinks = async () => {
    toast.info("Sincronizando links com Asaas...");
    try {
      const { data, error } = await supabase.functions.invoke("generate-invoices", {
        body: { action: "backfill_payment_links" },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      toast.success(`${data?.fixed || 0} links atualizados!`);
      fetchInvoices();
    } catch (err: any) {
      toast.error("Erro ao sincronizar: " + (err.message || "erro"));
    }
  };

  const markAsPaid = async (invoiceId: string) => {
    const todayStr = new Date().toLocaleDateString("en-CA");

    // First verify invoice is still pending/overdue in DB
    const { data: freshInvoice } = await supabase
      .from("company_invoices")
      .select("status, due_date, recurring_charge_id")
      .eq("id", invoiceId)
      .single();

    if ((freshInvoice as any)?.status === "paid") {
      toast.info("Fatura já está paga!");
      fetchInvoices();
      return;
    }


    const { error } = await supabase
      .from("company_invoices")
      .update({
        status: "paid",
        paid_at: new Date().toISOString(),
      } as any)
      .eq("id", invoiceId);

    if (error) {
      toast.error("Erro ao marcar como pago");
      return;
    }

    toast.success("Fatura marcada como paga!");

    // Sync with Asaas (non-blocking) - this will also store the Asaas payment ID on the invoice
    supabase.functions.invoke("asaas-confirm-payment", {
      body: { invoice_id: invoiceId, action: "confirm" },
    }).then(({ data, error: asaasErr }) => {
      if (asaasErr) {
        console.error("Asaas sync error:", asaasErr);
        toast.warning("Baixa local feita, mas houve erro ao sincronizar com Asaas");
      } else if (data?.skipped) {
        console.log("Asaas sync skipped:", data.reason);
      } else {
        toast.success("Baixa sincronizada com Asaas ✓");
      }
    });

    // Send WhatsApp payment confirmation (non-blocking)
    supabase.functions.invoke("notify-payment-confirmed", {
      body: { invoice_id: invoiceId },
    }).then(({ data, error: notifErr }) => {
      if (notifErr) {
        console.error("WhatsApp notify error:", notifErr);
      } else if (data?.skipped) {
        console.log("WhatsApp notify skipped:", data.reason);
      } else {
        toast.success("Cliente notificado via WhatsApp ✓");
      }
    });

    fetchInvoices();
  };

  const revertPaid = async (invoiceId: string, dueDate: string) => {
    // Compare date-only to avoid timezone issues - invoice is overdue only if due date is strictly before today
    const todayStr = new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD format
    const newStatus = dueDate < todayStr ? "overdue" : "pending";

    // Get invoice details before reverting (to know paid amount and fee for bank debit)
    const { data: invData } = await supabase
      .from("company_invoices")
      .select("paid_amount_cents, payment_fee_cents, description, installment_number, total_installments")
      .eq("id", invoiceId)
      .single();

    const { error } = await supabase
      .from("company_invoices")
      .update({
        status: newStatus,
        paid_at: null,
        paid_amount_cents: null,
      } as any)
      .eq("id", invoiceId);

    if (error) {
      toast.error("Erro ao estornar fatura");
      return;
    }

    // Debit bank balance: reverse the credit that was recorded
    if (invData?.paid_amount_cents) {
      try {
        const feeCents = invData.payment_fee_cents || 0;
        const netAmount = invData.paid_amount_cents - feeCents;

        // Find the bank that was credited for this invoice
        const { data: bankTx } = await supabase
          .from("financial_bank_transactions")
          .select("bank_id")
          .eq("reference_id", invoiceId)
          .eq("reference_type", "invoice")
          .eq("type", "credit")
          .order("created_at", { ascending: false })
          .limit(1);

        if (bankTx?.length && netAmount > 0) {
          const bankId = bankTx[0].bank_id;
          await (supabase.rpc as any)("increment_bank_balance", { p_bank_id: bankId, p_amount: -netAmount });
          await supabase.from("financial_bank_transactions").insert({
            bank_id: bankId,
            type: "debit",
            amount_cents: netAmount,
            description: `Estorno: ${invData.description || "Fatura"} (${invData.installment_number || 1}/${invData.total_installments || 1})`,
            reference_type: "invoice",
            reference_id: invoiceId,
          } as any);
        }
      } catch (bankErr) {
        console.error("Error reverting bank balance:", bankErr);
        toast.warning("Estorno feito, mas houve erro ao ajustar saldo bancário");
      }
    }

    toast.success("Baixa estornada com sucesso!");

    // Revert in Asaas (non-blocking)
    supabase.functions.invoke("asaas-confirm-payment", {
      body: { invoice_id: invoiceId, action: "revert" },
    }).then(({ data, error: asaasErr }) => {
      if (asaasErr) {
        console.error("Asaas revert error:", asaasErr);
        toast.warning("Estorno local feito, mas houve erro ao sincronizar com Asaas");
      } else if (!data?.skipped) {
        toast.success("Estorno sincronizado com Asaas ✓");
      }
    });

    fetchInvoices();
  };

  const updateDueDate = async (invoiceId: string, newDate: Date) => {
    setUpdatingDueDate(true);
    const newDueDateStr = format(newDate, "yyyy-MM-dd");
    try {
      const { data, error } = await supabase.functions.invoke("asaas-update-due-date", {
        body: { invoice_id: invoiceId, new_due_date: newDueDateStr },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      if (data?.asaas_synced) {
        toast.success("Vencimento atualizado e sincronizado com Asaas ✓");
      } else {
        toast.success("Vencimento atualizado localmente");
      }
      setEditingDueDateId(null);
      fetchInvoices();
    } catch (err: any) {
      toast.error("Erro ao atualizar vencimento: " + (err.message || "erro"));
    } finally {
      setUpdatingDueDate(false);
    }
  };

  const deleteInvoice = async (invoiceId: string) => {
    const { error } = await supabase
      .from("company_invoices")
      .delete()
      .eq("id", invoiceId);

    if (error) {
      toast.error("Erro ao excluir fatura");
    } else {
      toast.success("Fatura excluída!");
      fetchInvoices();
    }
  };

  const deleteBulk = async () => {
    if (selectedIds.size === 0) return;
    setDeleting(true);
    const { error } = await supabase
      .from("company_invoices")
      .delete()
      .in("id", Array.from(selectedIds));

    if (error) {
      toast.error("Erro ao excluir faturas");
    } else {
      toast.success(`${selectedIds.size} fatura(s) excluída(s)!`);
      setSelectedIds(new Set());
      fetchInvoices();
    }
    setDeleting(false);
  };

  const toggleSelect = (id: string) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectableInvoices = invoices.filter(i => !i.recurring_charge_id);
  const allSelectableSelected = selectableInvoices.length > 0 && selectableInvoices.every(i => selectedIds.has(i.id));

  const toggleSelectAll = () => {
    if (allSelectableSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(selectableInvoices.map(i => i.id)));
    }
  };

  // Sort: unpaid first (overdue, pending, partial), then paid; within each group by due_date desc
  const statusOrder: Record<string, number> = { overdue: 0, pending: 1, partial: 2, cancelled: 3, paid: 4 };
  const filteredInvoices = statusFilter === "all"
    ? invoices
    : invoices.filter(i => {
        if (statusFilter === "pending") return i.status === "pending" || i.status === "partial";
        if (statusFilter === "overdue") return i.status === "overdue" || (i.status === "partial" && i.due_date < new Date().toISOString().slice(0, 10));
        return i.status === statusFilter;
      });

  const sortedInvoices = [...filteredInvoices].sort((a, b) => {
    const orderA = statusOrder[a.status] ?? 3;
    const orderB = statusOrder[b.status] ?? 3;
    if (orderA !== orderB) return orderA - orderB;
    return a.due_date.localeCompare(b.due_date);
  });

  const totalPages = Math.max(1, Math.ceil(sortedInvoices.length / ITEMS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedInvoices = sortedInvoices.slice((safePage - 1) * ITEMS_PER_PAGE, safePage * ITEMS_PER_PAGE);

  const handleCreateManual = async () => {
    if (!form.description || !form.amount || !form.dueDate) {
      toast.error("Preencha todos os campos");
      return;
    }

    setCreating(true);
    try {
      const amountCents = Math.round(form.amount * 100);

      // 1. Create the invoice
      const { data: invoiceData, error } = await supabase.from("company_invoices").insert({
        company_id: companyId,
        description: form.description,
        amount_cents: amountCents,
        due_date: form.dueDate,
        installment_number: 1,
        total_installments: 1,
        status: "pending",
      } as any).select("id").single();

      if (error) throw error;

      // 2. Create a real payment_links record
      const encodedDesc = encodeURIComponent(form.description);
      const baseUrl = "https://elevate-exec-direction.lovable.app";
      
      const { data: linkData } = await supabase.from("payment_links").insert({
        description: form.description,
        amount_cents: amountCents,
        payment_method: "pix",
        installments: 1,
        url: "pending",
        company_id: companyId,
      } as any).select("id").single();

      if (linkData) {
        const fullUrl = `${baseUrl}/#/checkout?link_id=${linkData.id}&amount=${amountCents}&product=${encodedDesc}`;
        await supabase.from("payment_links").update({ url: fullUrl } as any).eq("id", linkData.id);
        await supabase.from("company_invoices").update({
          payment_link_id: linkData.id,
          payment_link_url: fullUrl,
        } as any).eq("id", (invoiceData as any).id);
      }

      toast.success("Fatura criada com sucesso!");
      setShowCreateDialog(false);
      setForm({ description: "", amount: 0, dueDate: "" });
      fetchInvoices();
    } catch (err: any) {
      toast.error(err.message || "Erro ao criar fatura");
    } finally {
      setCreating(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-8">
        <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const pendingInvoices = invoices.filter(i => i.status === "pending" || i.status === "overdue" || i.status === "partial");
  const paidInvoices = invoices.filter(i => i.status === "paid");
  const totalPending = pendingInvoices.reduce((sum, i) => {
    const isOverdueItem = i.status === "overdue";
    const baseAmount = isOverdueItem ? i.total_with_fees_cents : i.amount_cents;
    if (i.status === "partial" && i.paid_amount_cents) {
      return sum + Math.max(0, baseAmount - i.paid_amount_cents);
    }
    return sum + baseAmount;
  }, 0);
  const totalPaid = paidInvoices.reduce((sum, i) => sum + (i.paid_amount_cents || i.amount_cents), 0);

  return (
    <div className="space-y-4">
      {/* Summary */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Em Aberto</p>
            <p className="text-xl font-bold text-destructive">{formatCurrency(totalPending)}</p>
            <p className="text-xs text-muted-foreground">{pendingInvoices.length} fatura(s)</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Pago</p>
            <p className="text-xl font-bold text-green-600">{formatCurrency(totalPaid)}</p>
            <p className="text-xs text-muted-foreground">{paidInvoices.length} fatura(s)</p>
          </CardContent>
        </Card>
        <Card>
          <CardContent className="pt-4">
            <p className="text-sm text-muted-foreground">Total de Faturas</p>
            <p className="text-xl font-bold">{invoices.length}</p>
          </CardContent>
        </Card>
      </div>

      {/* Invoice list */}
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Receipt className="h-5 w-5 text-primary" />
                Faturas Geradas
              </CardTitle>
              <CardDescription>Parcelas e cobranças geradas para esta empresa</CardDescription>
            </div>
            <div className="flex gap-2">
              <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
                <DialogTrigger asChild>
                  <Button size="sm">
                    <Plus className="h-4 w-4 mr-2" />
                    Nova Fatura
                  </Button>
                </DialogTrigger>
                <DialogContent>
                  <DialogHeader>
                    <DialogTitle>Criar Fatura Manual</DialogTitle>
                  </DialogHeader>
                  <div className="space-y-4">
                    <div className="space-y-2">
                      <Label>Descrição</Label>
                      <Input
                        value={form.description}
                        onChange={(e) => setForm({ ...form, description: e.target.value })}
                        placeholder="Ex: Consultoria mensal"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-4">
                      <div className="space-y-2">
                        <Label>Valor (R$)</Label>
                        <CurrencyInput
                          value={form.amount}
                          onChange={(v) => setForm({ ...form, amount: v })}
                        />
                      </div>
                      <div className="space-y-2">
                        <Label>Vencimento</Label>
                        <Input
                          type="date"
                          value={form.dueDate}
                          onChange={(e) => setForm({ ...form, dueDate: e.target.value })}
                        />
                      </div>
                    </div>
                    <Button onClick={handleCreateManual} disabled={creating} className="w-full">
                      {creating && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                      Criar Fatura
                    </Button>
                  </div>
                </DialogContent>
              </Dialog>
              <Button variant="outline" size="sm" onClick={syncAsaasLinks} title="Sincronizar links de pagamento com Asaas">
                <ExternalLink className="h-4 w-4 mr-2" />
                Sync Asaas
              </Button>
              <Button variant="outline" size="sm" onClick={fetchInvoices}>
                <RefreshCw className="h-4 w-4 mr-2" />
                Atualizar
              </Button>
            </div>
          </div>
        </CardHeader>
        <CardContent>
          {invoices.length === 0 ? (
            <div className="text-center py-8 text-muted-foreground">
              <Receipt className="h-10 w-10 mx-auto mb-3 opacity-40" />
              <p>Nenhuma fatura gerada ainda</p>
              <p className="text-xs mt-1">Crie uma recorrência ou adicione manualmente</p>
            </div>
          ) : (
            <div className="space-y-3">
              {/* Status filter */}
              <div className="flex items-center gap-2">
                <Filter className="h-4 w-4 text-muted-foreground" />
                <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setCurrentPage(1); }}>
                  <SelectTrigger className="w-[180px] h-8 text-xs">
                    <SelectValue placeholder="Filtrar por status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">Todos ({invoices.length})</SelectItem>
                    <SelectItem value="pending">Pendentes ({invoices.filter(i => i.status === "pending" || i.status === "partial").length})</SelectItem>
                    <SelectItem value="overdue">Vencidas ({invoices.filter(i => i.status === "overdue").length})</SelectItem>
                    <SelectItem value="paid">Pagas ({invoices.filter(i => i.status === "paid").length})</SelectItem>
                    <SelectItem value="cancelled">Canceladas ({invoices.filter(i => i.status === "cancelled").length})</SelectItem>
                  </SelectContent>
                </Select>
                <span className="text-xs text-muted-foreground ml-auto">
                  {sortedInvoices.length} resultado(s)
                </span>
              </div>
              {/* Bulk actions bar */}
              {selectableInvoices.length > 0 && (
                <div className="flex items-center gap-3 p-3 rounded-lg border bg-muted/30">
                  <Checkbox
                    checked={allSelectableSelected}
                    onCheckedChange={toggleSelectAll}
                  />
                  <span className="text-sm text-muted-foreground">
                    {selectedIds.size > 0
                      ? `${selectedIds.size} selecionada(s)`
                      : "Selecionar todas (manuais)"}
                  </span>
                  {selectedIds.size > 0 && (
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button variant="destructive" size="sm" className="ml-auto h-7 text-xs" disabled={deleting}>
                          {deleting ? <Loader2 className="h-3 w-3 mr-1 animate-spin" /> : <Trash2 className="h-3 w-3 mr-1" />}
                          Excluir {selectedIds.size}
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Excluir {selectedIds.size} fatura(s)?</AlertDialogTitle>
                          <AlertDialogDescription>
                            Esta ação não pode ser desfeita. As faturas selecionadas serão removidas permanentemente.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancelar</AlertDialogCancel>
                          <AlertDialogAction onClick={deleteBulk} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                            Excluir
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  )}
                </div>
              )}
              {paginatedInvoices.map((inv) => {
                const isOverdue = inv.status === "overdue";
                const isPaid = inv.status === "paid";
                const isPartial = inv.status === "partial";
                const todayStr = new Date().toLocaleDateString("en-CA");
                const isDueToday = inv.due_date === todayStr && inv.status === "pending";
                const dueDate = new Date(inv.due_date + "T12:00:00");
                const displayAmount = isPartial && inv.paid_amount_cents
                  ? Math.max(0, (isOverdue ? inv.total_with_fees_cents : inv.amount_cents) - inv.paid_amount_cents)
                  : isOverdue ? inv.total_with_fees_cents : inv.amount_cents;

                // Determine badge display
                let badgeClass = "bg-blue-500/10 text-blue-600 border-blue-500/20";
                let badgeLabel = "Pendente";
                let BadgeIcon = Clock;
                if (isPaid) {
                  badgeClass = "bg-emerald-500/10 text-emerald-600 border-emerald-500/20";
                  badgeLabel = "Pago";
                  BadgeIcon = CheckCircle2;
                } else if (isPartial) {
                  badgeClass = "bg-amber-500/10 text-amber-600 border-amber-500/20";
                  badgeLabel = "Pago Parcial";
                  BadgeIcon = Clock;
                } else if (isOverdue) {
                  badgeClass = "bg-red-500/10 text-red-600 border-red-500/20";
                  badgeLabel = "Vencida";
                  BadgeIcon = AlertTriangle;
                } else if (isDueToday) {
                  badgeClass = "bg-amber-500/10 text-amber-600 border-amber-500/20";
                  badgeLabel = "Vence Hoje";
                  BadgeIcon = Clock;
                } else if (inv.status === "cancelled") {
                  badgeClass = "bg-gray-500/10 text-gray-600 border-gray-500/20";
                  badgeLabel = "Cancelada";
                  BadgeIcon = XCircle;
                }

                return (
                  <div
                    key={inv.id}
                    className={`p-4 rounded-lg border transition-colors ${
                      isOverdue ? "border-destructive/30 bg-destructive/5" :
                      isPaid ? "border-green-200 dark:border-green-800 bg-green-50/50 dark:bg-green-950/10" :
                      isDueToday ? "border-amber-300 dark:border-amber-700 bg-amber-50/50 dark:bg-amber-950/10" :
                      "bg-card"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      {!inv.recurring_charge_id && (
                        <div className="pt-1">
                          <Checkbox
                            checked={selectedIds.has(inv.id)}
                            onCheckedChange={() => toggleSelect(inv.id)}
                          />
                        </div>
                      )}
                      <div className="space-y-1 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="font-medium text-sm">{inv.description}</p>
                          <Badge className={`text-xs gap-1 ${badgeClass}`}>
                            <BadgeIcon className="h-3 w-3" />
                            {badgeLabel}
                          </Badge>
                          {inv.installment_number && inv.total_installments && (
                            <span className="text-xs text-muted-foreground">
                              {inv.installment_number}/{inv.total_installments}
                            </span>
                          )}
                          {!isPaid && inv.status !== "cancelled" && (
                            <Badge
                              variant={inv.send_whatsapp ? "default" : "secondary"}
                              className="text-xs cursor-pointer"
                              onClick={async (e) => {
                                e.stopPropagation();
                                const newVal = !inv.send_whatsapp;
                                await supabase
                                  .from("company_invoices")
                                  .update({ send_whatsapp: newVal } as any)
                                  .eq("id", inv.id);
                                toast.success(newVal ? "WhatsApp ativado para esta fatura" : "WhatsApp desativado para esta fatura");
                                fetchInvoices();
                              }}
                            >
                              {inv.send_whatsapp ? "📲 WhatsApp ✓" : "📲 WhatsApp ✗"}
                            </Badge>
                          )}
                          {negPodeVer && (inv.status === "pending" || inv.status === "overdue") && (() => {
                            const neg = negativacao[inv.id];
                            const ligada = neg?.status === "ativada";
                            const pendencia = !!neg && ["sem_dados", "sem_cobranca", "erro", "nao_permitida"].includes(neg.status);
                            return (
                              <Badge
                                variant={ligada ? "default" : pendencia ? "outline" : "secondary"}
                                className={cn("text-xs cursor-pointer gap-1", pendencia && "border-amber-500 text-amber-700", negLoadingId === inv.id && "opacity-60 pointer-events-none")}
                                title={ligada
                                  ? "Se esta parcela atrasar, vai ao Serasa no 5º dia de atraso. Clique para desligar."
                                  : pendencia ? `${neg?.motivo || "Não foi possível ligar"}. Clique para tentar de novo.`
                                  : "Clique para negativar esta parcela se ela atrasar. A taxa só é cobrada se for de fato ao Serasa."}
                                onClick={(e) => { e.stopPropagation(); alternarNegativacao(inv); }}
                              >
                                {negLoadingId === inv.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Scale className="h-3 w-3" />}
                                {ligada ? "Negativa se atrasar ✓" : pendencia ? "Negativação: pendência" : "Negativar se atrasar ✗"}
                              </Badge>
                            );
                          })()}
                        </div>
                        <div className="flex items-center gap-3 text-xs text-muted-foreground flex-wrap">
                          <span className="flex items-center gap-1">
                            <Calendar className="h-3 w-3" />
                            Vence: {format(dueDate, "dd/MM/yyyy")}
                            {!isPaid && inv.status !== "cancelled" && (
                              <Popover
                                open={editingDueDateId === inv.id}
                                onOpenChange={(open) => setEditingDueDateId(open ? inv.id : null)}
                              >
                                <PopoverTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    className="h-5 w-5 p-0 ml-1"
                                    title="Editar vencimento"
                                  >
                                    <Pencil className="h-3 w-3" />
                                  </Button>
                                </PopoverTrigger>
                                <PopoverContent className="w-auto p-0" align="start">
                                  <CalendarComponent
                                    mode="single"
                                    selected={dueDate}
                                    onSelect={(date) => {
                                      if (date) updateDueDate(inv.id, date);
                                    }}
                                    disabled={updatingDueDate}
                                    locale={ptBR}
                                    initialFocus
                                    className={cn("p-3 pointer-events-auto")}
                                  />
                                  {updatingDueDate && (
                                    <div className="flex items-center justify-center p-2 border-t">
                                      <Loader2 className="h-4 w-4 animate-spin mr-2" />
                                      <span className="text-xs">Atualizando...</span>
                                    </div>
                                  )}
                                </PopoverContent>
                              </Popover>
                            )}
                          </span>
                          <span>Valor: {formatCurrency(inv.amount_cents)}</span>
                          {isOverdue && (
                            <>
                              <span className="text-destructive">
                                Multa: {formatCurrency(inv.late_fee_cents)}
                              </span>
                              <span className="text-destructive">
                                Juros: {formatCurrency(inv.interest_cents)}
                              </span>
                            </>
                          )}
                        </div>
                        {isPaid && inv.paid_at && (
                          <div className="space-y-0.5">
                            <p className="text-xs text-green-600 flex items-center gap-1">
                              <CheckCircle2 className="h-3 w-3" />
                              Pago em {format(new Date(inv.paid_at), "dd/MM/yyyy")}
                            </p>
                            {inv.discount_cents > 0 && (
                              <p className="text-xs text-emerald-600 font-medium">
                                Desconto: -{formatCurrency(inv.discount_cents)}
                              </p>
                            )}
                          </div>
                        )}
                      </div>
                      <div className="flex flex-col items-end gap-2">
                        <p className={`font-bold text-sm ${isOverdue ? "text-destructive" : isPaid ? "text-green-600" : ""}`}>
                          {formatCurrency(displayAmount)}
                        </p>
                        {!isPaid && inv.status !== "cancelled" && (
                          <div className="flex gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="h-7 text-xs px-2"
                              onClick={() => copyLink(inv)}
                            >
                              <Copy className="h-3 w-3 mr-1" />
                              Link
                            </Button>
                            <Button
                              variant="outline"
                              size="sm"
                              className="h-7 text-xs px-2"
                              onClick={() => {
                                setPayInvoice(inv);
                                setIsPayDialogOpen(true);
                              }}
                            >
                              <CheckCircle2 className="h-3 w-3 mr-1" />
                              Dar Baixa
                            </Button>
                            {companyPhone && (
                              <WhatsAppSendButton
                                phone={companyPhone}
                                recipientName={companyName}
                                companyId={companyId}
                                variant="ghost"
                                /* instanceName will use default from DB */
                                className="h-7 text-xs px-2"
                                defaultMessage={(() => {
                                  const valor = formatCurrency(isOverdue ? inv.total_with_fees_cents : inv.amount_cents);
                                  const venc = format(dueDate, "dd/MM/yyyy");
                                  const baseUrl = getPublicBaseUrl();
                                  const link = inv.payment_link_url || `${baseUrl}/#/fatura?token=${inv.public_token}`;
                                  let msg = `Olá${companyName ? `, ${companyName}` : ""}! 👋\n\n`;
                                  msg += isOverdue
                                    ? `Identificamos que a fatura *${inv.description}* no valor de *${valor}* (com juros/multa) venceu em *${venc}* e está em aberto.\n\n`
                                    : `Segue o lembrete da fatura *${inv.description}* no valor de *${valor}*, com vencimento em *${venc}*.\n\n`;
                                  msg += `💳 Link para pagamento:\n${link}\n\n`;
                                  msg += `Qualquer dúvida, estamos à disposição!`;
                                  return msg;
                                })()}
                              />
                            )}
                            {inv.payment_link_url && (
                              <Button asChild variant="default" size="sm" className="h-7 text-xs px-3">
                                <a href={inv.payment_link_url} target="_blank" rel="noopener noreferrer">
                                  <ExternalLink className="h-3 w-3 mr-1" />
                                  Pagar
                                </a>
                              </Button>
                             )}
                            <AlertDialog>
                              <AlertDialogTrigger asChild>
                                <Button variant="ghost" size="sm" className="h-7 text-xs px-2 text-destructive hover:text-destructive">
                                  <Trash2 className="h-3 w-3 mr-1" />
                                  Excluir
                                </Button>
                              </AlertDialogTrigger>
                              <AlertDialogContent>
                                <AlertDialogHeader>
                                  <AlertDialogTitle>Excluir fatura?</AlertDialogTitle>
                                  <AlertDialogDescription>
                                    Esta ação não pode ser desfeita. A fatura será removida permanentemente.
                                  </AlertDialogDescription>
                                </AlertDialogHeader>
                                <AlertDialogFooter>
                                  <AlertDialogCancel>Cancelar</AlertDialogCancel>
                                  <AlertDialogAction onClick={() => deleteInvoice(inv.id)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                                    Excluir
                                  </AlertDialogAction>
                                </AlertDialogFooter>
                              </AlertDialogContent>
                            </AlertDialog>
                          </div>
                        )}
                        {isPaid && (
                          <AlertDialog>
                            <AlertDialogTrigger asChild>
                              <Button variant="ghost" size="sm" className="h-7 text-xs px-2 text-muted-foreground hover:text-destructive">
                                <Undo2 className="h-3 w-3 mr-1" />
                                Estornar
                              </Button>
                            </AlertDialogTrigger>
                            <AlertDialogContent>
                              <AlertDialogHeader>
                                <AlertDialogTitle>Estornar baixa?</AlertDialogTitle>
                                <AlertDialogDescription>
                                  A fatura voltará ao status pendente/vencida. Esta ação pode ser refeita depois.
                                </AlertDialogDescription>
                              </AlertDialogHeader>
                              <AlertDialogFooter>
                                <AlertDialogCancel>Cancelar</AlertDialogCancel>
                                <AlertDialogAction onClick={() => revertPaid(inv.id, inv.due_date)}>
                                  Estornar
                                </AlertDialogAction>
                              </AlertDialogFooter>
                            </AlertDialogContent>
                          </AlertDialog>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
              {/* Pagination */}
              {totalPages > 1 && (
                <div className="flex items-center justify-between pt-3 border-t">
                  <span className="text-xs text-muted-foreground">
                    Página {safePage} de {totalPages}
                  </span>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs px-2"
                      disabled={safePage <= 1}
                      onClick={() => setCurrentPage(safePage - 1)}
                    >
                      <ChevronLeft className="h-3 w-3 mr-1" />
                      Anterior
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 text-xs px-2"
                      disabled={safePage >= totalPages}
                      onClick={() => setCurrentPage(safePage + 1)}
                    >
                      Próxima
                      <ChevronRight className="h-3 w-3 ml-1" />
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Payment Dialog */}
      <ReceivablePaymentDialog
        open={isPayDialogOpen}
        onOpenChange={setIsPayDialogOpen}
        invoice={payInvoice}
        onSuccess={() => {
          setPayInvoice(null);
          fetchInvoices();
        }}
        onAsaasSync={(invoiceId) => {
          const todayStr = new Date().toLocaleDateString("en-CA");
          const currentInvoice = invoices.find((item) => item.id === invoiceId);

          if (currentInvoice?.due_date && currentInvoice.due_date > todayStr) {
            toast.info("Baixa local salva, sem sincronizar a integração para parcela futura.");
            return;
          }

          // Asaas sync (non-blocking)
          supabase.functions.invoke("asaas-confirm-payment", {
            body: { invoice_id: invoiceId, action: "confirm" },
          }).then(({ data, error: asaasErr }) => {
            if (asaasErr) {
              console.error("Asaas sync error:", asaasErr);
              toast.warning("Baixa local feita, mas houve erro ao sincronizar com Asaas");
            } else if (data?.skipped) {
              console.log("Asaas sync skipped:", data.reason);
            } else {
              toast.success("Baixa sincronizada com Asaas ✓");
            }
          });
          // WhatsApp notification (non-blocking)
          supabase.functions.invoke("notify-payment-confirmed", {
            body: { invoice_id: invoiceId },
          }).then(({ data, error: notifErr }) => {
            if (notifErr) console.error("WhatsApp notify error:", notifErr);
            else if (!data?.skipped) toast.success("Cliente notificado via WhatsApp ✓");
          });
        }}
      />
    </div>
  );
}
