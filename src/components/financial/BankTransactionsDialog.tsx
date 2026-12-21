import { useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { format, startOfMonth, endOfMonth } from "date-fns";
import { ClassificarExtratoDialog, buscarEntradasDoExtrato, type EntradaExtrato } from "./ExtratoSemConta";
import { ptBR } from "date-fns/locale";
import {
  Loader2,
  TrendingUp,
  TrendingDown,
  Landmark,
  Search,
  ArrowLeft,
  ArrowRight,
  Trash2,
  Link2,
  ArrowUpCircle,
  ArrowDownCircle,
} from "lucide-react";
import { toast } from "sonner";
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

interface BankTransaction {
  id: string;
  bank_id: string;
  type: string;
  amount_cents: number;
  description: string | null;
  reference_type: string | null;
  reference_id: string | null;
  created_at: string;
  company_name?: string | null;
}

interface FinancialBank {
  id: string;
  name: string;
  bank_code: string | null;
  agency: string | null;
  account_number: string | null;
  initial_balance_cents: number;
  current_balance_cents: number;
}

interface Props {
  bank: FinancialBank | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  formatCurrencyCents: (cents: number) => string;
  /** Chamado quando um lançamento é excluído e o saldo da conta muda (a tela pai recarrega os saldos). */
  onChanged?: () => void;
}

// Origem do lançamento em português. Sem isso a coluna Tipo mostra o nome da
// coluna no banco ("statement_entry") e ninguém entende de onde veio o dinheiro.
const ORIGEM: Record<string, string> = {
  invoice: "Fatura",
  receivable: "A receber",
  payable: "A pagar",
  transfer: "Transferência",
  statement_entry: "Extrato Asaas",
  crm_lead_payment: "Pagamento de lead",
  asaas_balance_reconciliation: "Ajuste de saldo",
  asaas_saldo_residuo: "Resíduo da conciliação",
};
const origem = (r: string | null) => (r ? ORIGEM[r] || r : "-");

export function BankTransactionsDialog({ bank, open, onOpenChange, formatCurrencyCents, onChanged }: Props) {
  const [transactions, setTransactions] = useState<BankTransaction[]>([]);
  // Saldo mostrado no cabeçalho. Vem da tela pai, mas é ajustado aqui na hora
  // quando um lançamento é excluído, pra não ficar com o número velho na tela.
  const [saldoCents, setSaldoCents] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [search, setSearch] = useState("");
  const [currentMonth, setCurrentMonth] = useState(new Date());
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState<BankTransaction | null>(null);
  // Lançamentos "Extrato Asaas" que ainda não têm conta a pagar/receber: dá pra
  // vincular ou lançar daqui mesmo, sem ir até a tela de Conciliação.
  const [semConta, setSemConta] = useState<Map<string, EntradaExtrato>>(new Map());
  const [classificando, setClassificando] = useState<EntradaExtrato | null>(null);

  useEffect(() => {
    if (bank) setSaldoCents(Number(bank.current_balance_cents || 0));
  }, [bank]);

  useEffect(() => {
    if (open && bank) {
      loadTransactions();
    }
  }, [open, bank, currentMonth]);

  const loadTransactions = async () => {
    if (!bank) return;
    setIsLoading(true);
    try {
      const from = format(startOfMonth(currentMonth), "yyyy-MM-dd");
      const to = format(endOfMonth(currentMonth), "yyyy-MM-dd");

      const { data, error } = await supabase
        .from("financial_bank_transactions")
        .select("*")
        .eq("bank_id", bank.id)
        .gte("created_at", from + "T00:00:00")
        .lte("created_at", to + "T23:59:59")
        .order("created_at", { ascending: false });

      if (error) throw error;
      setTransactions((data || []) as BankTransaction[]);
      const idsExtrato = ((data || []) as BankTransaction[])
        .filter((t) => t.reference_type === "statement_entry" && t.reference_id).map((t) => t.reference_id as string);
      const pendentes = idsExtrato.length ? await buscarEntradasDoExtrato(idsExtrato) : [];
      setSemConta(new Map(pendentes.map((e) => [e.id, e])));
    } catch (err) {
      console.error("Error loading bank transactions:", err);
    } finally {
      setIsLoading(false);
    }
  };

  const handleDeleteReconciliation = async (t: BankTransaction) => {
    setDeletingId(t.id);
    try {
      const note = "Criado automaticamente pela conciliação bancária. Edite o fornecedor, descrição, categoria e centro de custo conforme necessário.";
      const amount = t.amount_cents / 100;
      const today = new Date().toISOString().slice(0, 10);

      if (t.type === "debit") {
        await supabase.from("financial_payables").insert({
          supplier_name: "Asaas",
          description: t.description || "Ajuste automático Asaas",
          amount,
          due_date: today,
          status: "paid",
          paid_date: today,
          paid_amount: amount,
          notes: note,
        });
      } else {
        await supabase.from("financial_receivables").insert({
          custom_receiver_name: "Asaas",
          description: t.description || "Ajuste automático Asaas",
          amount,
          due_date: today,
          status: "paid",
          paid_date: today,
          paid_amount: amount,
          notes: note,
        });
      }

      await supabase.from("financial_bank_transactions").delete().eq("id", t.id);
      toast.success(`Movido para ${t.type === "debit" ? "Contas a Pagar" : "Contas a Receber"} para categorização`);
      await loadTransactions();
    } catch (err) {
      toast.error("Erro ao mover lançamento");
      console.error(err);
    } finally {
      setDeletingId(null);
    }
  };

  // Excluir um lançamento do extrato TEM que desfazer o efeito dele no saldo:
  // o saldo da conta (financial_banks.current_balance_cents) é um número guardado
  // que cada lançamento soma ou subtrai via increment_bank_balance. Até 06/10/2026
  // a exclusão apagava só a linha e o saldo ficava com o valor do lançamento
  // apagado dentro (caso ACEVIC: recebimento duplicado pela conciliação e pela
  // fatura, excluiu um e o saldo continuou R$1.000 acima do Asaas).
  const handleDeleteAny = async (t: BankTransaction) => {
    setDeletingId(t.id);
    try {
      const { error: delErr } = await supabase.from("financial_bank_transactions").delete().eq("id", t.id);
      if (delErr) throw delErr;
      const reverso = t.type === "credit" ? -Number(t.amount_cents) : Number(t.amount_cents);
      const { error: balErr } = await supabase.rpc("increment_bank_balance" as any, { p_bank_id: t.bank_id, p_amount: reverso });
      if (balErr) {
        console.error("[extrato] lançamento excluído mas o saldo não foi ajustado:", balErr);
        toast.warning("Lançamento excluído, mas o saldo da conta não foi ajustado. Confira o saldo.");
      } else {
        setSaldoCents((s) => s + reverso);
        toast.success(`Lançamento excluído. Saldo ${reverso < 0 ? "reduzido" : "aumentado"} em ${formatCurrencyCents(Math.abs(reverso))}.`);
      }
      onChanged?.();
      await loadTransactions();
    } catch (err) {
      toast.error("Erro ao excluir lançamento");
      console.error(err);
    } finally {
      setDeletingId(null);
      setConfirmDelete(null);
    }
  };

  const filteredTransactions = transactions.filter(t =>
    !search || (t.description || "").toLowerCase().includes(search.toLowerCase())
  );

  const totalCredits = filteredTransactions
    .filter(t => t.type === "credit")
    .reduce((s, t) => s + t.amount_cents, 0);
  const totalDebits = filteredTransactions
    .filter(t => t.type === "debit")
    .reduce((s, t) => s + t.amount_cents, 0);

  const monthLabel = format(currentMonth, "MMMM yyyy", { locale: ptBR }).replace(/^./, c => c.toUpperCase());

  const prevMonth = () => {
    setCurrentMonth(prev => new Date(prev.getFullYear(), prev.getMonth() - 1, 1));
  };

  const nextMonth = () => {
    setCurrentMonth(prev => new Date(prev.getFullYear(), prev.getMonth() + 1, 1));
  };

  if (!bank) return null;

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-4xl max-h-[90vh] flex flex-col p-0">
        <DialogHeader className="px-4 pt-4 sm:px-6 sm:pt-6 pb-0">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-primary/10 rounded-lg">
              <Landmark className="h-5 w-5 text-primary" />
            </div>
            <div>
              <DialogTitle className="text-lg">{bank.name}</DialogTitle>
              <p className="text-sm text-muted-foreground">
                {bank.bank_code && `Banco ${bank.bank_code}`}
                {bank.agency && bank.account_number && ` • Ag ${bank.agency} / CC ${bank.account_number}`}
                {!bank.bank_code && !bank.agency && "Extrato de movimentações"}
              </p>
            </div>
          </div>
        </DialogHeader>

        <div className="flex-1 overflow-hidden flex flex-col px-4 sm:px-6 pb-4 sm:pb-6 gap-4">
          {/* Summary cards */}
          <div className="grid grid-cols-3 gap-2 sm:gap-4">
            <div className="rounded-lg border p-2 sm:p-3 text-center">
              <p className="text-[10px] sm:text-xs text-muted-foreground">Entradas</p>
              <p className="text-sm sm:text-lg font-bold text-emerald-600">{formatCurrencyCents(totalCredits)}</p>
            </div>
            <div className="rounded-lg border p-2 sm:p-3 text-center">
              <p className="text-[10px] sm:text-xs text-muted-foreground">Saídas</p>
              <p className="text-sm sm:text-lg font-bold text-destructive">{formatCurrencyCents(totalDebits)}</p>
            </div>
            <div className="rounded-lg border p-2 sm:p-3 text-center">
              <p className="text-[10px] sm:text-xs text-muted-foreground">Saldo Atual</p>
              <p className={`text-sm sm:text-lg font-bold ${saldoCents >= 0 ? "text-emerald-600" : "text-destructive"}`}>
                {formatCurrencyCents(saldoCents)}
              </p>
            </div>
          </div>

          {/* Month nav + search */}
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <div className="flex items-center gap-1">
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={prevMonth}>
                <ArrowLeft className="h-4 w-4" />
              </Button>
              <span className="text-sm font-medium min-w-[130px] text-center">{monthLabel}</span>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={nextMonth}>
                <ArrowRight className="h-4 w-4" />
              </Button>
            </div>
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                placeholder="Buscar descrição..."
                value={search}
                onChange={(e) => { setSearch(e.target.value); }}
                className="pl-9 h-9"
              />
            </div>
          </div>

          {/* Transactions */}
          {isLoading ? (
            <div className="flex items-center justify-center py-12">
              <Loader2 className="h-6 w-6 animate-spin text-primary" />
            </div>
          ) : filteredTransactions.length === 0 ? (
            <div className="text-center py-12 text-muted-foreground text-sm">
              Nenhum lançamento encontrado neste período.
            </div>
          ) : (
            <>
              <div className="flex-1 min-h-0 max-h-[50vh] overflow-y-auto pr-2">
                {/* Mobile cards */}
                <div className="sm:hidden space-y-2">
                  {filteredTransactions.map((t) => (
                    <div key={t.id} className="border rounded-lg p-3 flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {t.type === "credit" ? (
                          <TrendingUp className="h-4 w-4 text-emerald-500 shrink-0" />
                        ) : (
                          <TrendingDown className="h-4 w-4 text-destructive shrink-0" />

                        )}
                        <div className="min-w-0">
                          <p className="text-sm truncate">{t.description || "Sem descrição"}</p>
                          {t.company_name && (
                            <p className="text-xs font-medium text-primary truncate">{t.company_name}</p>
                          )}
                          <p className="text-xs text-muted-foreground">
                            {format(new Date(t.created_at), "dd/MM/yyyy HH:mm")}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-1">
                        <span className={`text-sm font-medium whitespace-nowrap ${t.type === "credit" ? "text-emerald-600" : "text-destructive"}`}>
                          {t.type === "credit" ? "+" : "-"}{formatCurrencyCents(t.amount_cents)}
                        </span>
                        {t.reference_type === "asaas_balance_reconciliation" && (
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 shrink-0"
                            disabled={deletingId === t.id}
                            onClick={() => handleDeleteReconciliation(t)}
                          >
                            {deletingId === t.id
                              ? <Loader2 className="h-3 w-3 animate-spin" />
                              : t.type === "debit"
                                ? <ArrowDownCircle className="h-3 w-3 text-amber-500" />
                                : <ArrowUpCircle className="h-3 w-3 text-emerald-500" />
                            }
                          </Button>
                        )}
                      </div>
                    </div>
                  ))}
                </div>

                {/* Desktop table */}
                <Table className="hidden sm:table">
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-[140px]">Data</TableHead>
                      <TableHead>Descrição</TableHead>
                      <TableHead>Cliente/Fornecedor</TableHead>
                      <TableHead className="w-[80px]">Tipo</TableHead>
                      <TableHead className="text-right w-[130px]">Valor</TableHead>
                      <TableHead className="w-[50px]"></TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredTransactions.map((t) => (
                      <TableRow key={t.id}>
                        <TableCell className="text-sm">
                          {format(new Date(t.created_at), "dd/MM/yyyy HH:mm")}
                        </TableCell>
                        <TableCell className="text-sm">{t.description || "-"}</TableCell>
                        <TableCell className="text-sm font-medium">{t.company_name || "-"}</TableCell>
                        <TableCell className="text-sm">
                          {origem(t.reference_type)}
                          {t.reference_type === "statement_entry" && t.reference_id && semConta.has(t.reference_id) && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="mt-1 h-7 gap-1 px-2 text-xs"
                              title={`Vincular a uma conta ${t.type === "debit" ? "a pagar" : "a receber"} ou lançar uma nova`}
                              onClick={() => setClassificando(semConta.get(t.reference_id as string) || null)}
                            >
                              <Link2 className="h-3 w-3" /> Vincular ou lançar
                            </Button>
                          )}
                        </TableCell>
                        <TableCell className={`text-right text-sm font-medium whitespace-nowrap ${t.type === "credit" ? "text-emerald-600" : "text-destructive"}`}>
                          {t.type === "credit" ? "+" : "-"}{formatCurrencyCents(t.amount_cents)}
                        </TableCell>
                        <TableCell>
                          {t.reference_type === "asaas_balance_reconciliation" ? (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              title={`Mover para ${t.type === "debit" ? "Contas a Pagar" : "Contas a Receber"}`}
                              disabled={deletingId === t.id}
                              onClick={() => handleDeleteReconciliation(t)}
                            >
                              {deletingId === t.id
                                ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                : t.type === "debit"
                                  ? <ArrowDownCircle className="h-3.5 w-3.5 text-amber-500" />
                                  : <ArrowUpCircle className="h-3.5 w-3.5 text-emerald-500" />
                              }
                            </Button>
                          ) : (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7"
                              title="Excluir lançamento"
                              disabled={deletingId === t.id}
                              onClick={() => setConfirmDelete(t)}
                            >
                              {deletingId === t.id
                                ? <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                : <Trash2 className="h-3.5 w-3.5 text-muted-foreground hover:text-destructive" />
                              }
                            </Button>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              <div className="flex items-center justify-between pt-1">
                <p className="text-xs text-muted-foreground">
                  {filteredTransactions.length} lançamento(s)
                </p>
              </div>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>

    <ClassificarExtratoDialog entry={classificando} onClose={() => setClassificando(null)}
      onDone={() => { setClassificando(null); loadTransactions(); onChanged?.(); }} />

    <AlertDialog open={!!confirmDelete} onOpenChange={(o) => !o && setConfirmDelete(null)}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Excluir lançamento do extrato?</AlertDialogTitle>
          <AlertDialogDescription>
            Remove a linha do extrato e desfaz o efeito dela no saldo da conta ({confirmDelete ? (confirmDelete.type === "credit" ? "o saldo diminui" : "o saldo aumenta") : ""} {confirmDelete ? formatCurrencyCents(confirmDelete.amount_cents) : ""}). O título de origem (conta a pagar/receber ou fatura) continua como está.
            <br /><br />
            <strong>{confirmDelete?.description}</strong> — {confirmDelete ? (confirmDelete.type === "credit" ? "+" : "-") : ""}{confirmDelete ? formatCurrencyCents(confirmDelete.amount_cents) : ""}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            onClick={() => confirmDelete && handleDeleteAny(confirmDelete)}
          >
            Excluir
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
    </>
  );
}
