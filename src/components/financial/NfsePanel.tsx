import { useState, useEffect } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Card, CardContent } from "@/components/ui/card";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { SearchableSelect } from "@/components/ui/searchable-select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { CurrencyInput } from "@/components/ui/currency-input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useVisualizarAnexo } from "@/components/anexos/VisualizarAnexo";
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { FiscalCertificateCard } from "./FiscalCertificateCard";
import { NfseGovDialog, type NfseInicial } from "./NfseGovDialog";
import { NfConciliacao } from "./NfConciliacao";
import { NfPainel } from "./NfPainel";
import { Loader2, FileText, Plus, RefreshCw, XCircle, Download, CheckCircle2, Clock, AlertTriangle, Receipt, Trash2, ChevronsUpDown, Check } from "lucide-react";
 import { MessageSquare } from "lucide-react";
import { useStaffPermissions } from "@/hooks/useStaffPermissions";
import { toast } from "sonner";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { parseDateLocal } from "@/lib/dateUtils";

interface NfseRecord {
  id: string;
  company_id: string;
  invoice_id: string | null;
  nfeio_id: string | null;
  number: string | null;
  status: string;
  amount_cents: number;
  service_description: string | null;
  tomador_name: string | null;
  tomador_document: string | null;
  tomador_email: string | null;
  pdf_url: string | null;
  xml_url: string | null;
  error_message: string | null;
  issued_at: string | null;
  cancelled_at: string | null;
  created_at: string;
  chave_acesso?: string | null;
  origem?: string | null;
  environment?: string | null;
}

interface NfeioCompany {
  id: string;
  name: string;
  federalTaxNumber: string;
  taxRegime?: string;
  municipalTaxDetermination?: string;
  issRate?: number;
}

interface CompanyInvoice {
  id: string;
  description: string;
  amount_cents: number;
  due_date: string;
  status: string;
  paid_at: string | null;
}

const STATUS_CONFIG: Record<string, { label: string; color: string; icon: typeof CheckCircle2 }> = {
  pending: { label: "Pendente", color: "bg-yellow-500/10 text-yellow-600 border-yellow-500/20", icon: Clock },
  processing: { label: "Processando", color: "bg-blue-500/10 text-blue-600 border-blue-500/20", icon: RefreshCw },
  authorized: { label: "Autorizada", color: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20", icon: CheckCircle2 },
  issued: { label: "Emitida", color: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20", icon: CheckCircle2 },
  cancelled: { label: "Cancelada", color: "bg-destructive/10 text-destructive border-destructive/20", icon: XCircle },
  error: { label: "Erro", color: "bg-destructive/10 text-destructive border-destructive/20", icon: AlertTriangle },
  cancelling: { label: "Cancelando", color: "bg-orange-500/10 text-orange-600 border-orange-500/20", icon: RefreshCw },
};

const INVOICE_STATUS_MAP: Record<string, { label: string; color: string }> = {
  pending: { label: "A vencer", color: "bg-yellow-500/10 text-yellow-600 border-yellow-500/20" },
  overdue: { label: "Atrasada", color: "bg-destructive/10 text-destructive border-destructive/20" },
  paid: { label: "Paga", color: "bg-emerald-500/10 text-emerald-600 border-emerald-500/20" },
  partial: { label: "Parcial", color: "bg-orange-500/10 text-orange-600 border-orange-500/20" },
};

export function NfsePanel() {
  // Visualizar a nota antes de baixar (Fabrício, 04/11/2026): mesma janela dos anexos do Nexus
  const visor = useVisualizarAnexo();
  const [records, setRecords] = useState<NfseRecord[]>([]);
  const [companies, setCompanies] = useState<NfeioCompany[]>([]);
  const [onboardingCompanies, setOnboardingCompanies] = useState<any[]>([]);
  const [companyInvoices, setCompanyInvoices] = useState<CompanyInvoice[]>([]);
  const [loadingInvoices, setLoadingInvoices] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadingCompanies, setLoadingCompanies] = useState(false);
  // Diagnóstico da emissão: sem isso a tela ficava vazia sem dizer o motivo
  const [conexao, setConexao] = useState<any>({ carregando: true });
  const [certStatus, setCertStatus] = useState<any>(null);
  const [govDialog, setGovDialog] = useState(false);
  // Conferência do mês (Fabrício, 17/12/2026): recebimentos com e sem nota, e pagamentos pra anexar a NF.
  // O painel é a primeira tela: "quero um dashboard que vai ser a primeira tela, pra mostrar o valor que emiti
  // de NF, o valor que não emiti, o imposto a pagar".
  const [visao, setVisao] = useState<"painel" | "notas" | "recebimentos" | "pagamentos">("painel");
  const [confInicio, setConfInicio] = useState<{ mes?: string; filtro?: "sem"; criterio?: "pago" }>({});
  const [govInicial, setGovInicial] = useState<NfseInicial | null>(null);
  const [versaoConf, setVersaoConf] = useState(0);
  const [emitDialogOpen, setEmitDialogOpen] = useState(false);
  const [emitting, setEmitting] = useState(false);
  const [selectedCompanyFilter, setSelectedCompanyFilter] = useState<string>("all");
  const [selectedInvoiceId, setSelectedInvoiceId] = useState<string>("");
  const { currentStaff, isMaster } = useStaffPermissions();
  const isAdmin = isMaster || currentStaff?.role === "admin";
  const [companySearchOpen, setCompanySearchOpen] = useState(false);
   const [sendingWhatsApp, setSendingWhatsApp] = useState<string | null>(null);
  // cancelamento da nota no Emissor Nacional (evento enviado ao gov, não é só apagar o registro)
  const [cancelGov, setCancelGov] = useState<NfseRecord | null>(null);
  const [cancelMotivo, setCancelMotivo] = useState("1");
  const [cancelJust, setCancelJust] = useState("");
  const [cancelando, setCancelando] = useState(false);

  const DEFAULT_CITY_SERVICE_CODE = "170601";
  const DEFAULT_NBS_CODE = "";

  const [form, setForm] = useState({
    companyId: "",
    nfeioCompanyId: "",
    serviceDescription: "",
    amountCents: 0,
    tomadorName: "",
    tomadorDocument: "",
    tomadorEmail: "",
    tomadorStreet: "",
    tomadorNumber: "",
    tomadorComplement: "",
    tomadorNeighborhood: "",
    tomadorCity: "",
    tomadorState: "",
    tomadorPostalCode: "",
    cityServiceCode: DEFAULT_CITY_SERVICE_CODE,
    nbsCode: DEFAULT_NBS_CODE,
  });

  useEffect(() => {
    loadRecords();
    loadOnboardingCompanies();
    loadNfeioCompanies();
  }, []);

  const loadOnboardingCompanies = async () => {
    const { data } = await supabase
      .from("onboarding_companies")
      .select("id, name, cnpj, email, address, address_number, address_complement, address_neighborhood, address_city, address_state, address_zipcode")
      .eq("status", "active")
      .order("name");
    if (data) setOnboardingCompanies(data);
  };

  const loadCompanyInvoices = async (companyId: string) => {
    setLoadingInvoices(true);
    setCompanyInvoices([]);
    setSelectedInvoiceId("");
    try {
      const { data, error } = await supabase
        .from("company_invoices")
        .select("id, description, amount_cents, due_date, status, paid_at")
        .eq("company_id", companyId)
        .order("due_date", { ascending: true });
      if (error) throw error;
      setCompanyInvoices(data || []);
    } catch (err) {
      console.error("Error loading invoices:", err);
    } finally {
      setLoadingInvoices(false);
    }
  };

  const handleCompanySelect = (companyId: string) => {
    const company = onboardingCompanies.find((c: any) => c.id === companyId);
    if (company) {
      setForm((prev) => ({
        ...prev,
        companyId,
        tomadorName: company.name || prev.tomadorName,
        tomadorDocument: company.cnpj || prev.tomadorDocument,
        tomadorEmail: company.email || prev.tomadorEmail,
        tomadorStreet: company.address || prev.tomadorStreet,
        tomadorNumber: company.address_number || prev.tomadorNumber,
        tomadorComplement: company.address_complement || prev.tomadorComplement,
        tomadorNeighborhood: company.address_neighborhood || prev.tomadorNeighborhood,
        tomadorCity: company.address_city || prev.tomadorCity,
        tomadorState: company.address_state || prev.tomadorState,
        tomadorPostalCode: company.address_zipcode || prev.tomadorPostalCode,
      }));
      loadCompanyInvoices(companyId);
    } else {
      setForm((prev) => ({ ...prev, companyId }));
      setCompanyInvoices([]);
    }
  };

  const handleInvoiceSelect = (invoiceId: string) => {
    setSelectedInvoiceId(invoiceId);
    if (invoiceId === "none") {
      return;
    }
    const invoice = companyInvoices.find((i) => i.id === invoiceId);
    if (invoice) {
      setForm((prev) => ({
        ...prev,
        serviceDescription: prev.serviceDescription || invoice.description,
        amountCents: invoice.amount_cents / 100,
      }));
    }
  };

  const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

  const sanitizeStringValue = (value: unknown) => {
    if (typeof value !== "string") return null;
    const normalized = value.trim();
    if (!normalized || normalized === "undefined" || normalized === "null") {
      return null;
    }
    return normalized;
  };

  const sanitizeUuidLikeValue = (value: unknown) => {
    const normalized = sanitizeStringValue(value);
    if (!normalized) return null;
    return UUID_PATTERN.test(normalized) ? normalized : null;
  };

  const normalizeNfseRequestBody = (body: Record<string, unknown>) => ({
    ...body,
    companyId: sanitizeUuidLikeValue(body.companyId),
    invoiceId: sanitizeUuidLikeValue(body.invoiceId),
    recordId: sanitizeUuidLikeValue(body.recordId),
    nfeioCompanyId: sanitizeStringValue(body.nfeioCompanyId),
    nfeioId: sanitizeStringValue(body.nfeioId),
  });

  const getDefaultNfeioCompanyId = () =>
    sanitizeStringValue(form.nfeioCompanyId) ?? sanitizeStringValue(companies[0]?.id);

  const invokeNfseFunction = async (body: Record<string, unknown>) => {
    const session = (await supabase.auth.getSession()).data.session;
    if (!session?.access_token) {
      throw new Error("Sua sessão expirou. Faça login novamente.");
    }

    const projectId = import.meta.env.VITE_SUPABASE_PROJECT_ID;
    const anonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (!projectId || !anonKey) {
      throw new Error("Configuração do backend de NFS-e ausente.");
    }

    const response = await fetch(`https://${projectId}.supabase.co/functions/v1/nfeio-nfse`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${session.access_token}`,
        apikey: anonKey,
      },
      body: JSON.stringify(normalizeNfseRequestBody(body)),
    });

    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(result?.error || "Erro ao comunicar com o backend de NFS-e.");
    }

    return result;
  };

  const verificarConexao = async () => {
    setConexao({ carregando: true });
    try {
      const d = await invokeNfseFunction({ action: "connection-status" });
      setConexao({ carregando: false, ...d });
    } catch (e: any) {
      setConexao({ carregando: false, connected: false, reason: "erro", message: e?.message || "Não consegui verificar a conexão" });
    }
  };

  const loadNfeioCompanies = async () => {
    setLoadingCompanies(true);
    try {
      const data = await invokeNfseFunction({ action: "list-companies" });
      const list = data?.companies || data?.data || [];
      setCompanies(Array.isArray(list) ? list : []);
    } catch (err: any) {
      console.error("Error loading NFE.io companies:", err);
    } finally {
      setLoadingCompanies(false);
    }
  };

  const loadRecords = async () => {
    setLoading(true);
    try {
      const data = await invokeNfseFunction({ action: "list" });
      setRecords(Array.isArray(data?.records) ? data.records : []);
    } catch (err: any) {
      console.error("Error loading NFS-e records:", err);
      setRecords([]);
    } finally {
      setLoading(false);
    }
  };

  const resetForm = () => {
    setForm({
      companyId: "",
      nfeioCompanyId: "",
      serviceDescription: "",
      amountCents: 0,
      tomadorName: "",
      tomadorDocument: "",
      tomadorEmail: "",
      tomadorStreet: "",
      tomadorNumber: "",
      tomadorComplement: "",
      tomadorNeighborhood: "",
      tomadorCity: "",
      tomadorState: "",
      tomadorPostalCode: "",
      cityServiceCode: DEFAULT_CITY_SERVICE_CODE,
      nbsCode: DEFAULT_NBS_CODE,
    });
    setCompanyInvoices([]);
    setSelectedInvoiceId("");
  };

  const handleEmit = async () => {
    const companyId = sanitizeUuidLikeValue(form.companyId);
    const nfeioCompanyId = sanitizeStringValue(form.nfeioCompanyId);
    const invoiceId = selectedInvoiceId && selectedInvoiceId !== "none"
      ? sanitizeUuidLikeValue(selectedInvoiceId)
      : null;

    const selectedCompany = onboardingCompanies.find((company: any) => company.id === companyId);
    const effectiveTomadorName = sanitizeStringValue(selectedCompany?.name) ?? sanitizeStringValue(form.tomadorName);

    if (!companyId || !nfeioCompanyId || !form.serviceDescription || !form.amountCents || !effectiveTomadorName) {
      toast.error("Preencha todos os campos obrigatórios com valores válidos.");
      return;
    }

    const cleanCep = (form.tomadorPostalCode || "").replace(/\D/g, "");
    if (!cleanCep || cleanCep.length !== 8) {
      toast.error("CEP do tomador é obrigatório para emissão de NFS-e.");
      return;
    }

    if (selectedInvoiceId && selectedInvoiceId !== "none" && !invoiceId) {
      toast.error("A fatura selecionada é inválida. Selecione novamente.");
      return;
    }

    setEmitting(true);
    try {
      await invokeNfseFunction({
        action: "emit",
        ...form,
        companyId,
        nfeioCompanyId,
        invoiceId,
      });
      toast.success("NFS-e enviada com sucesso! Aguarde o processamento.");
      setEmitDialogOpen(false);
      resetForm();
      await loadRecords();
    } catch (err: any) {
      toast.error("Erro ao emitir NFS-e: " + err.message);
    } finally {
      setEmitting(false);
    }
  };
  const handleRefreshStatus = async (record: NfseRecord) => {
    const nfeioId = sanitizeStringValue(record.nfeio_id);
    const recordId = sanitizeUuidLikeValue(record.id);
    const nfeioCompanyId = getDefaultNfeioCompanyId();

    if (!nfeioId || !recordId || !nfeioCompanyId) {
      toast.error("Não foi possível atualizar: dados da NFS-e inválidos.");
      return;
    }

    try {
      await invokeNfseFunction({ action: "status", nfeioCompanyId, nfeioId, recordId });
      toast.success("Status atualizado");
      await loadRecords();
    } catch (err: any) {
      toast.error("Erro ao atualizar status: " + err.message);
    }
  };

  const handleCancel = async (record: NfseRecord) => {
    const nfeioId = sanitizeStringValue(record.nfeio_id);
    const recordId = sanitizeUuidLikeValue(record.id);
    const nfeioCompanyId = getDefaultNfeioCompanyId();

    if (!nfeioId || !recordId || !nfeioCompanyId) {
      toast.error("Não foi possível cancelar: dados da NFS-e inválidos.");
      return;
    }

    if (!confirm("Deseja realmente cancelar esta NFS-e?")) return;

    try {
      await invokeNfseFunction({ action: "cancel", nfeioCompanyId, nfeioId, recordId });
      toast.success("NFS-e cancelada");
      await loadRecords();
    } catch (err: any) {
      toast.error("Erro ao cancelar: " + err.message);
    }
  };

  // Cancela a nota no gov (Emissor Nacional). Excluir o registro NÃO cancela: a nota continua valendo.
  const handleCancelGov = async () => {
    if (!cancelGov) return;
    const just = cancelJust.replace(/\s+/g, " ").trim();
    if (just.length < 15) { toast.error("Escreva a justificativa com pelo menos 15 caracteres."); return; }
    setCancelando(true);
    try {
      const { data, error } = await supabase.functions.invoke("nfse-emitir", {
        body: { action: "cancelar", record_id: cancelGov.id, motivo: cancelMotivo, justificativa: just },
      });
      if (error) {
        const det = await (error as any).context?.json?.().catch(() => null);
        throw new Error(det?.error || error.message);
      }
      if ((data as any)?.error) throw new Error((data as any).error);
      if ((data as any)?.aviso) toast.warning((data as any).aviso);
      else toast.success(`NFS-e${cancelGov.number ? ` #${cancelGov.number}` : ""} cancelada no gov`);
      setCancelGov(null);
      await loadRecords();
    } catch (err: any) {
      toast.error("O gov não aceitou o cancelamento: " + err.message, { duration: 12000 });
    } finally {
      setCancelando(false);
    }
  };

  const handleDelete = async (record: NfseRecord) => {
    try {
      const { error } = await supabase
        .from("nfse_records" as any)
        .delete()
        .eq("id", record.id);
      if (error) throw error;
      toast.success("Registro de NFS-e excluído com sucesso");
      loadRecords();
    } catch (err: any) {
      toast.error("Erro ao excluir: " + err.message);
    }
  };

  // PDF de uma nota do Emissor Nacional. O gov deixou de entregar o PDF em 03/08/2026 (NT 008/2026): o
  // DANFSe agora é gerado pelo próprio sistema, no modelo nacional, a partir do XML autorizado.
  // fonte: "danfse" = DANFSe no modelo nacional (padrão); "espelho" = espelho no visual do Nexus.
  const obterPdfGov = async (record: NfseRecord, fonte?: "danfse" | "espelho"): Promise<{ blob: Blob; nome: string; fonte: string } | null> => {
    if (!record.chave_acesso) { toast.error("Nota sem chave de acesso guardada."); return null; }
    try {
      toast.info(fonte === "espelho" ? "Gerando o espelho..." : "Gerando o DANFSe...");
      const { data, error } = await supabase.functions.invoke("nfse-emitir", {
        body: { action: "danfse", chave_acesso: record.chave_acesso, ambiente: record.environment, fonte: fonte || undefined },
      });
      if (error) {
        const det = await (error as any).context?.json?.().catch(() => null);
        throw new Error(det?.error || error.message);
      }
      if ((data as any)?.error) throw new Error((data as any).error);
      const d = data as any;
      const bytes = Uint8Array.from(atob(d.pdf_base64), (c) => c.charCodeAt(0));
      const blob = new Blob([bytes], { type: "application/pdf" });
      return { blob, fonte: d.fonte, nome: `${d.fonte === "espelho" ? "NFSe" : "DANFSe"}-${record.number || record.chave_acesso.slice(-8)}${d.fonte === "espelho" ? "-espelho" : ""}.pdf` };
    } catch (e: any) {
      toast.error(e?.message || "Não consegui obter o PDF");
      return null;
    }
  };

  const handleVerPdf = async (record: NfseRecord, fonte?: "danfse" | "espelho") => {
    if (record.origem === "gov") {
      const r = await obterPdfGov(record, fonte);
      if (r) visor.abrir({ nome: r.nome, tipo: "application/pdf", url: URL.createObjectURL(r.blob) });
      return;
    }
    if (record.pdf_url) { visor.abrir({ nome: `NFSe-${record.number || ""}.pdf`, tipo: "application/pdf", url: record.pdf_url }); return; }
    toast.error("Esta nota não tem PDF guardado pra visualizar. Use o download.");
  };

  const handleDownloadPdf = async (record: NfseRecord, fonte?: "danfse" | "espelho") => {
    if (record.origem === "gov") {
      const r = await obterPdfGov(record, fonte);
      if (!r) return;
      const a = document.createElement("a");
      a.href = URL.createObjectURL(r.blob);
      a.download = r.nome;
      a.click();
      return;
    }
    const nfeioId = sanitizeStringValue(record.nfeio_id);
    const nfeioCompanyId = getDefaultNfeioCompanyId();

    if (!nfeioId || !nfeioCompanyId) {
      toast.error("Não foi possível baixar o PDF: dados da NFS-e inválidos.");
      return;
    }

    try {
      toast.info("Baixando PDF...");
      const projectId = import.meta.env.VITE_SUPABASE_PROJECT_ID;
      const anonKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY;
      const session = (await supabase.auth.getSession()).data.session;

      if (!projectId || !anonKey || !session?.access_token) {
        throw new Error("Sessão inválida para baixar o PDF.");
      }

      const res = await fetch(
        `https://${projectId}.supabase.co/functions/v1/nfeio-nfse`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
            apikey: anonKey,
          },
          body: JSON.stringify(normalizeNfseRequestBody({
            action: "download-pdf",
            nfeioCompanyId,
            nfeioId,
          })),
        }
      );

      if (!res.ok) {
        const errText = await res.text();
        throw new Error(errText);
      }

      const arrayBuffer = await res.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);
      const pdfSignature = new TextDecoder().decode(bytes.slice(0, 5));
      const contentType = res.headers.get("content-type") || "";

      if (bytes.length === 0 || (!contentType.includes("application/pdf") && pdfSignature !== "%PDF-")) {
        throw new Error("O arquivo retornado não é um PDF válido");
      }

      const blob = new Blob([arrayBuffer], { type: "application/pdf" });
      const url = URL.createObjectURL(blob);
      const fileName = `nfse-${record.number || nfeioId}.pdf`;

      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.rel = "noopener";
      a.style.display = "none";
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      setTimeout(() => URL.revokeObjectURL(url), 60000);
      toast.success("Download do PDF iniciado.");
    } catch (err: any) {
      toast.error("Erro ao baixar PDF: " + err.message);
    }
  };

   const handleSendWhatsApp = async (record: NfseRecord) => {
     const nfeioId = sanitizeStringValue(record.nfeio_id);
     const nfeioCompanyId = getDefaultNfeioCompanyId();

     // nota do gov não tem id da NFE.io — o envio dela segue outro caminho
     if (record.origem !== "gov" && (!nfeioId || !nfeioCompanyId)) {
       toast.error("Dados da NFS-e inválidos para envio.");
       return;
     }
     if (record.origem === "gov" && !record.chave_acesso) {
       toast.error("Nota sem chave de acesso guardada.");
       return;
     }

     // Get company phone from onboarding_companies via the nfse record's company_id
     let phone = "";
     if (record.company_id) {
       const { data: company } = await supabase
         .from("onboarding_companies")
         .select("phone")
         .eq("id", record.company_id)
         .maybeSingle();
       phone = company?.phone || "";
     }

     if (!phone) {
       toast.error("Telefone do cliente não encontrado. Verifique o cadastro da empresa.");
       return;
     }

     setSendingWhatsApp(record.id);
     try {
       if (record.origem === "gov") {
         const { data, error } = await supabase.functions.invoke("nfse-emitir", {
           body: {
             action: "enviar-whatsapp",
             chave_acesso: record.chave_acesso,
             phone,
             tomador_nome: record.tomador_name || "Cliente",
             numero_nota: record.number || "",
             ambiente: record.environment,
           },
         });
         if (error) {
           const det = await (error as any).context?.json?.().catch(() => null);
           throw new Error(det?.error || error.message);
         }
         if ((data as any)?.error) throw new Error((data as any).error);
         toast.success("NFS-e enviada via WhatsApp!");
         setSendingWhatsApp(null);
         return;
       }
       await invokeNfseFunction({
         action: "send-whatsapp",
         nfeioCompanyId,
         nfeioId,
         phone,
         tomadorName: record.tomador_name || "Cliente",
         nfseNumber: record.number || "",
       });
       toast.success("NFS-e enviada via WhatsApp com sucesso!");
     } catch (err: any) {
       toast.error("Erro ao enviar via WhatsApp: " + err.message);
     } finally {
       setSendingWhatsApp(null);
     }
   };

  const formatCurrency = (cents: number) =>
    (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

  const filteredRecords = selectedCompanyFilter === "all"
    ? records
    : records.filter((r) => r.company_id === selectedCompanyFilter);

  const getInvoiceStatusInfo = (invoice: CompanyInvoice) => {
    const today = new Date();
    const dueDate = parseDateLocal(invoice.due_date);
    if (invoice.status === "paid") return INVOICE_STATUS_MAP.paid;
    if (invoice.status === "partial") return INVOICE_STATUS_MAP.partial;
    if (dueDate < today) return INVOICE_STATUS_MAP.overdue;
    return INVOICE_STATUS_MAP.pending;
  };

  return (
    <div className="space-y-6">
      {visor.janela}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold">Notas Fiscais de Serviço (NFS-e)</h2>
          <p className="text-muted-foreground">Emissão direta no Emissor Nacional (gov.br), com o certificado da empresa</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={loadRecords}>
            <RefreshCw className="h-4 w-4 mr-2" />
            Atualizar
          </Button>
          <Button size="sm" onClick={() => { setGovInicial(null); setGovDialog(true); }}>
            <Plus className="h-4 w-4 mr-2" />
            Emitir NFS-e
          </Button>
          <NfseGovDialog aberto={govDialog} onOpenChange={setGovDialog} inicial={govInicial} onEmitida={() => { loadRecords(); setVersaoConf((v) => v + 1); }} />
          <Dialog open={emitDialogOpen} onOpenChange={(open) => { setEmitDialogOpen(open); if (!open) resetForm(); }}>
            <DialogTrigger asChild><span className="hidden" /></DialogTrigger>
             <DialogContent className="max-w-lg max-h-[90vh] flex flex-col">
              <DialogHeader>
                <DialogTitle>Emitir NFS-e</DialogTitle>
              </DialogHeader>
              <ScrollArea className="flex-1 overflow-auto pr-4" style={{ maxHeight: 'calc(90vh - 80px)' }}>
                <div className="space-y-4 pb-2">
                  <div>
                    <Label>Empresa Emissora (NFE.io) *</Label>
                    <Select value={form.nfeioCompanyId} onValueChange={(v) => setForm({ ...form, nfeioCompanyId: v })}>
                      <SelectTrigger>
                        <SelectValue placeholder={loadingCompanies ? "Carregando..." : "Selecione"} />
                      </SelectTrigger>
                      <SelectContent>
                        {companies.map((c) => {
                          const isSimples = c.taxRegime === "SimplesNacional" || c.municipalTaxDetermination === "SimplesNacional";
                          return (
                            <SelectItem key={c.id} value={c.id}>
                              {c.name} ({c.federalTaxNumber}){isSimples ? " • Simples Nacional" : ""}
                            </SelectItem>
                          );
                        })}
                      </SelectContent>
                    </Select>
                  </div>

                  <div>
                    <Label>Empresa (Sistema)</Label>
                    <Popover open={companySearchOpen} onOpenChange={setCompanySearchOpen}>
                      <PopoverTrigger asChild>
                        <Button
                          variant="outline"
                          role="combobox"
                          aria-expanded={companySearchOpen}
                          className="w-full justify-between font-normal"
                        >
                          {form.companyId
                            ? onboardingCompanies.find((c: any) => c.id === form.companyId)?.name || "Selecione"
                            : "Vincular a empresa (opcional)"}
                          <ChevronsUpDown className="ml-2 h-4 w-4 shrink-0 opacity-50" />
                        </Button>
                      </PopoverTrigger>
                      <PopoverContent className="w-[400px] p-0" align="start">
                        <Command>
                          <CommandInput placeholder="Buscar empresa pelo nome..." />
                          <CommandList>
                            <CommandEmpty>Nenhuma empresa encontrada.</CommandEmpty>
                            <CommandGroup>
                              {onboardingCompanies.map((c: any) => (
                                <CommandItem
                                  key={c.id}
                                  value={c.name}
                                  onSelect={() => {
                                    handleCompanySelect(c.id);
                                    setCompanySearchOpen(false);
                                  }}
                                >
                                  <Check className={`mr-2 h-4 w-4 ${form.companyId === c.id ? "opacity-100" : "opacity-0"}`} />
                                  {c.name}
                                </CommandItem>
                              ))}
                            </CommandGroup>
                          </CommandList>
                        </Command>
                      </PopoverContent>
                    </Popover>
                  </div>

                  {/* Invoice selector */}
                  {form.companyId && (
                    <div>
                      <Label>Fatura vinculada</Label>
                      {loadingInvoices ? (
                        <div className="flex items-center gap-2 py-2 text-sm text-muted-foreground">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          Carregando faturas...
                        </div>
                      ) : companyInvoices.length === 0 ? (
                        <p className="text-sm text-muted-foreground py-2">Nenhuma fatura encontrada para esta empresa.</p>
                      ) : (
                        <Select value={selectedInvoiceId} onValueChange={handleInvoiceSelect}>
                          <SelectTrigger>
                            <SelectValue placeholder="Selecione a fatura (opcional)" />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="none">Nenhuma (manual)</SelectItem>
                            {companyInvoices.map((inv) => {
                              const statusInfo = getInvoiceStatusInfo(inv);
                              return (
                                <SelectItem key={inv.id} value={inv.id}>
                                  <div className="flex items-center gap-2">
                                    <span className="truncate max-w-[200px]">{inv.description}</span>
                                    <span className="text-xs font-medium">{formatCurrency(inv.amount_cents)}</span>
                                    <Badge variant="outline" className={`text-[10px] px-1 py-0 ${statusInfo.color}`}>
                                      {statusInfo.label}
                                    </Badge>
                                    <span className="text-xs text-muted-foreground">
                                      {format(parseDateLocal(inv.due_date), "dd/MM/yy")}
                                    </span>
                                  </div>
                                </SelectItem>
                              );
                            })}
                          </SelectContent>
                        </Select>
                      )}
                    </div>
                  )}

                  <div>
                    <Label>Descrição do Serviço *</Label>
                    <Textarea
                      value={form.serviceDescription}
                      onChange={(e) => setForm({ ...form, serviceDescription: e.target.value })}
                      placeholder="Descreva o serviço prestado..."
                      rows={3}
                    />
                  </div>

                  <div>
                    <Label>Valor *</Label>
                    <CurrencyInput
                      value={form.amountCents}
                      onChange={(v) => setForm({ ...form, amountCents: v })}
                    />
                  </div>

                  <div>
                    <Label>Nome do Tomador *</Label>
                    <Input
                      value={form.tomadorName}
                      onChange={(e) => setForm({ ...form, tomadorName: e.target.value })}
                      placeholder="Nome/Razão Social"
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>CPF/CNPJ</Label>
                      <Input
                        value={form.tomadorDocument}
                        onChange={(e) => setForm({ ...form, tomadorDocument: e.target.value })}
                        placeholder="000.000.000-00"
                      />
                    </div>
                    <div>
                      <Label>E-mail</Label>
                      <Input
                        value={form.tomadorEmail}
                        onChange={(e) => setForm({ ...form, tomadorEmail: e.target.value })}
                        placeholder="email@exemplo.com"
                      />
                    </div>
                  </div>

                  {/* Alerta de CEP ausente */}
                  {form.companyId && !form.tomadorPostalCode?.replace(/\D/g, "") && (
                    <Alert variant="destructive" className="border-yellow-500/30 bg-yellow-500/10 text-yellow-700">
                      <AlertTriangle className="h-4 w-4 !text-yellow-600" />
                      <AlertDescription className="flex items-center gap-1 text-sm">
                        Esta empresa não possui CEP cadastrado.{" "}
                        <a
                          href={`/onboarding-tasks/companies/${form.companyId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="underline font-medium text-primary hover:text-primary/80"
                        >
                          Clique aqui para cadastrar o endereço
                        </a>
                      </AlertDescription>
                    </Alert>
                  )}

                  {/* Endereço do Tomador */}
                  <div className="grid grid-cols-3 gap-3">
                    <div>
                      <Label>CEP *</Label>
                      <Input
                        value={form.tomadorPostalCode}
                        onChange={(e) => {
                          const raw = e.target.value.replace(/\D/g, "");
                          let masked = raw;
                          if (raw.length > 5) masked = raw.slice(0, 5) + "-" + raw.slice(5, 8);
                          setForm({ ...form, tomadorPostalCode: masked });
                          if (raw.length === 8) {
                            fetch(`https://viacep.com.br/ws/${raw}/json/`)
                              .then(r => r.json())
                              .then(d => {
                                if (!d.erro) {
                                  setForm(prev => ({
                                    ...prev,
                                    tomadorPostalCode: masked,
                                    tomadorStreet: d.logradouro || prev.tomadorStreet,
                                    tomadorNeighborhood: d.bairro || prev.tomadorNeighborhood,
                                    tomadorCity: d.localidade || prev.tomadorCity,
                                    tomadorState: d.uf || prev.tomadorState,
                                  }));
                                }
                              })
                              .catch(() => {});
                          }
                        }}
                        placeholder="00000-000"
                        maxLength={9}
                      />
                    </div>
                    <div>
                      <Label>Cidade</Label>
                      <Input
                        value={form.tomadorCity}
                        onChange={(e) => setForm({ ...form, tomadorCity: e.target.value })}
                        placeholder="Cidade"
                      />
                    </div>
                    <div>
                      <Label>UF</Label>
                      <Input
                        value={form.tomadorState}
                        onChange={(e) => setForm({ ...form, tomadorState: e.target.value })}
                        placeholder="SP"
                        maxLength={2}
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-4 gap-3">
                    <div className="col-span-3">
                      <Label>Endereço</Label>
                      <Input
                        value={form.tomadorStreet}
                        onChange={(e) => setForm({ ...form, tomadorStreet: e.target.value })}
                        placeholder="Rua, Avenida..."
                      />
                    </div>
                    <div>
                      <Label>Número</Label>
                      <Input
                        value={form.tomadorNumber}
                        onChange={(e) => setForm({ ...form, tomadorNumber: e.target.value })}
                        placeholder="Nº"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <Label>Complemento</Label>
                      <Input
                        value={form.tomadorComplement}
                        onChange={(e) => setForm({ ...form, tomadorComplement: e.target.value })}
                        placeholder="Sala, Andar..."
                      />
                    </div>
                    <div>
                      <Label>Bairro</Label>
                      <Input
                        value={form.tomadorNeighborhood}
                        onChange={(e) => setForm({ ...form, tomadorNeighborhood: e.target.value })}
                        placeholder="Bairro"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-4">
                    <div>
                      <Label>Código do Serviço Municipal</Label>
                      <Input
                        value={form.cityServiceCode}
                        onChange={(e) => setForm({ ...form, cityServiceCode: e.target.value })}
                        placeholder="170601"
                      />
                    </div>
                    <div>
                      <Label>NBS (opcional)</Label>
                      <Input
                        value={form.nbsCode}
                        onChange={(e) => setForm({ ...form, nbsCode: e.target.value.replace(/\D/g, "") })}
                        placeholder="Preencha só se tiver o código válido"
                      />
                    </div>
                  </div>

                  <Button onClick={handleEmit} disabled={emitting} className="w-full">
                    {emitting ? <Loader2 className="h-4 w-4 mr-2 animate-spin" /> : <FileText className="h-4 w-4 mr-2" />}
                    Emitir NFS-e
                  </Button>
                </div>
              </ScrollArea>
            </DialogContent>
          </Dialog>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-1 rounded-xl border bg-card p-1 sm:inline-grid sm:grid-cols-4">
        {([
          { id: "painel", nome: "Visão geral" },
          { id: "notas", nome: "Notas emitidas" },
          { id: "recebimentos", nome: "Recebimentos do mês" },
          { id: "pagamentos", nome: "Pagamentos do mês" },
        ] as const).map((v) => (
          <button
            key={v.id}
            type="button"
            onClick={() => { setConfInicio({}); setVisao(v.id); }}
            className={
              "rounded-lg px-4 py-2 text-sm font-medium transition-colors " +
              (visao === v.id ? "bg-[#082B48] text-white shadow-[inset_0_-3px_0_#F40505] dark:bg-white/10" : "text-muted-foreground hover:bg-muted")
            }
          >
            {v.nome}
          </button>
        ))}
      </div>

      {visao === "painel" && (
        <NfPainel
          versao={versaoConf}
          onVerRecebimentos={(mes) => { setConfInicio({ mes, filtro: "sem", criterio: "pago" }); setVisao("recebimentos"); }}
          onVerPagamentos={(mes) => { setConfInicio({ mes, filtro: "sem" }); setVisao("pagamentos"); }}
        />
      )}

      {(visao === "recebimentos" || visao === "pagamentos") && (
        <NfConciliacao
          key={`${visao}-${confInicio.mes || ""}-${confInicio.filtro || ""}`}
          visao={visao}
          versao={versaoConf}
          mesInicial={confInicio.mes}
          filtroInicial={confInicio.filtro}
          criterioInicial={confInicio.criterio}
          onEmitir={(ini) => { setGovInicial(ini); setGovDialog(true); }}
          onVerNota={(n) => handleVerPdf(n as NfseRecord)}
        />
      )}

      <div className={visao === "notas" ? "space-y-6" : "hidden"}>
      <FiscalCertificateCard onStatus={setCertStatus} />

      {/* Situação da emissão */}
      {certStatus?.tem_certificado && !certStatus?.vencido && (
        <div className="rounded-lg border border-sky-500/40 bg-sky-500/5 p-4">
          <p className="font-semibold text-sky-800">Emissão pelo Emissor Nacional</p>
          <p className="text-sm text-muted-foreground mt-1">
            O certificado da empresa é aceito pelo gov e a nota sai daqui, sem intermediário.
            Confira os dados fiscais (código do serviço e alíquota) antes da primeira nota real —
            o ambiente começa em homologação, que serve para testar sem valor fiscal.
          </p>
        </div>
      )}

      {/* Filter */}
      <div className="flex gap-3 items-center">
        <Label>Filtrar por empresa:</Label>
        <SearchableSelect
          value={selectedCompanyFilter}
          onValueChange={setSelectedCompanyFilter}
          options={[
            { value: "all", label: "Todas as empresas" },
            ...onboardingCompanies.map(c => ({ value: c.id, label: c.name })),
          ]}
          placeholder="Empresa"
          className="w-64"
        />
      </div>

      {/* Records list */}
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <Loader2 className="h-8 w-8 animate-spin text-muted-foreground" />
        </div>
      ) : filteredRecords.length === 0 ? (
        <Card>
          <CardContent className="py-12 text-center text-muted-foreground">
            <FileText className="h-12 w-12 mx-auto mb-4 opacity-50" />
            <p>Nenhuma NFS-e encontrada</p>
            <p className="text-sm">Clique em "Emitir NFS-e" para começar</p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {filteredRecords.map((record) => {
            const statusCfg = STATUS_CONFIG[record.status] || STATUS_CONFIG.pending;
            const StatusIcon = statusCfg.icon;
            return (
              <Card key={record.id}>
                <CardContent className="p-4">
                  <div className="flex items-start justify-between gap-4">
                    <div className="flex-1 min-w-0 space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-medium truncate">
                          {record.number ? `NFS-e #${record.number}` : "NFS-e (processando)"}
                        </span>
                        <Badge className={statusCfg.color}>
                          <StatusIcon className="h-3 w-3 mr-1" />
                          {statusCfg.label}
                        </Badge>
                      </div>
                      <p className="text-sm text-muted-foreground truncate">
                        {record.tomador_name} — {record.service_description}
                      </p>
                      <div className="flex gap-4 text-xs text-muted-foreground">
                        <span>{formatCurrency(record.amount_cents)}</span>
                        <span>
                          {format(new Date(record.created_at), "dd/MM/yyyy HH:mm", { locale: ptBR })}
                        </span>
                        {record.tomador_document && <span>Doc: {record.tomador_document}</span>}
                      </div>
                      {record.error_message && (
                        <p className="text-xs text-destructive">{record.error_message}</p>
                      )}
                    </div>
                    <div className="flex gap-1 shrink-0">
                      {record.nfeio_id && record.status !== "cancelled" && (
                        <Button variant="ghost" size="icon" onClick={() => handleRefreshStatus(record)} title="Atualizar status">
                          <RefreshCw className="h-4 w-4" />
                        </Button>
                      )}
                      {record.origem === "gov" && record.chave_acesso && record.status !== "cancelled" ? (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button type="button" variant="ghost" size="icon" title="Baixar PDF">
                              <Download className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-72">
                            <DropdownMenuLabel className="text-xs text-muted-foreground">Visualizar NFS-e {record.number ? `nº ${record.number}` : ""}</DropdownMenuLabel>
                            <DropdownMenuItem onClick={() => handleVerPdf(record, "danfse")}>
                              <div>
                                <p className="text-sm font-medium">Ver DANFSe (modelo oficial)</p>
                                <p className="text-[11px] text-muted-foreground">Abre na tela, sem baixar.</p>
                              </div>
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleVerPdf(record, "espelho")}>
                              <div>
                                <p className="text-sm font-medium">Ver espelho do Nexus</p>
                                <p className="text-[11px] text-muted-foreground">Abre na tela, sem baixar.</p>
                              </div>
                            </DropdownMenuItem>
                            <DropdownMenuSeparator />
                            <DropdownMenuLabel className="text-xs text-muted-foreground">Baixar</DropdownMenuLabel>
                            <DropdownMenuItem onClick={() => handleDownloadPdf(record, "danfse")}>
                              <div>
                                <p className="text-sm font-medium">DANFSe (modelo oficial)</p>
                                <p className="text-[11px] text-muted-foreground">Documento auxiliar no padrão nacional, com QR Code de consulta. O governo parou de fornecer o PDF em 03/08/2026; agora ele é gerado aqui, do XML autorizado.</p>
                              </div>
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => handleDownloadPdf(record, "espelho")}>
                              <div>
                                <p className="text-sm font-medium">Espelho do Nexus</p>
                                <p className="text-[11px] text-muted-foreground">Gerado na hora a partir do XML autorizado, no padrão visual da UNV.</p>
                              </div>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : (record.status === "authorized" && record.nfeio_id) ? (
                        <Button type="button" variant="ghost" size="icon" onClick={() => handleDownloadPdf(record)} title="Baixar PDF">
                          <Download className="h-4 w-4" />
                        </Button>
                      ) : null}
                       {((record.status === "authorized" && record.nfeio_id) || (record.origem === "gov" && record.chave_acesso && record.status !== "cancelled")) && (
                         <Button
                           type="button"
                           variant="ghost"
                           size="icon"
                           onClick={() => handleSendWhatsApp(record)}
                           disabled={sendingWhatsApp === record.id}
                           title="Enviar NFS-e via WhatsApp"
                         >
                           {sendingWhatsApp === record.id ? (
                             <Loader2 className="h-4 w-4 animate-spin" />
                           ) : (
                             <MessageSquare className="h-4 w-4 text-green-600" />
                           )}
                         </Button>
                       )}
                      {record.status === "authorized" && record.nfeio_id && (
                        <Button variant="ghost" size="icon" onClick={() => handleCancel(record)} title="Cancelar NFS-e">
                          <XCircle className="h-4 w-4 text-destructive" />
                        </Button>
                      )}
                      {isAdmin && record.origem === "gov" && record.chave_acesso && record.status !== "cancelled" && (
                        <Button variant="ghost" size="icon" onClick={() => { setCancelGov(record); setCancelMotivo("1"); setCancelJust(""); }} title="Cancelar NFS-e no gov">
                          <XCircle className="h-4 w-4 text-destructive" />
                        </Button>
                      )}
                      {isAdmin && (
                        <AlertDialog>
                          <AlertDialogTrigger asChild>
                            <Button variant="ghost" size="icon" title="Excluir registro do Nexus (não cancela a nota)">
                              <Trash2 className="h-4 w-4 text-destructive" />
                            </Button>
                          </AlertDialogTrigger>
                          <AlertDialogContent>
                            <AlertDialogHeader>
                              <AlertDialogTitle>Excluir NFS-e</AlertDialogTitle>
                              <AlertDialogDescription>
                                Tem certeza que deseja excluir este registro de NFS-e{record.number ? ` #${record.number}` : ""}? Esta ação não pode ser desfeita.
                                {record.origem === "gov" && record.status !== "cancelled" && (
                                  <span className="mt-2 block font-medium text-destructive">
                                    Excluir só tira o registro do Nexus. A nota continua válida no gov e o imposto continua devido. Pra cancelar a nota, use o botão Cancelar NFS-e no gov.
                                  </span>
                                )}
                              </AlertDialogDescription>
                            </AlertDialogHeader>
                            <AlertDialogFooter>
                              <AlertDialogCancel>Cancelar</AlertDialogCancel>
                              <AlertDialogAction onClick={() => handleDelete(record)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
                                Excluir
                              </AlertDialogAction>
                            </AlertDialogFooter>
                          </AlertDialogContent>
                        </AlertDialog>
                      )}
                    </div>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}

      <Dialog open={!!cancelGov} onOpenChange={(o) => { if (!o && !cancelando) setCancelGov(null); }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Cancelar NFS-e{cancelGov?.number ? ` #${cancelGov.number}` : ""} no gov</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {cancelGov?.tomador_name || "Tomador não informado"} · {((cancelGov?.amount_cents || 0) / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
            </p>
            <div className="rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive">
              O cancelamento é enviado ao Emissor Nacional e não pode ser desfeito. Se o gov recusar (prazo do município vencido, por exemplo), a nota continua como está e o motivo aparece na tela.
            </div>
            <div className="space-y-1.5">
              <Label>Motivo</Label>
              <Select value={cancelMotivo} onValueChange={setCancelMotivo}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="1">Erro na emissão</SelectItem>
                  <SelectItem value="2">Serviço não prestado</SelectItem>
                  <SelectItem value="9">Outros</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Justificativa</Label>
              <Textarea value={cancelJust} onChange={(e) => setCancelJust(e.target.value.slice(0, 255))} rows={3} placeholder="Explique o motivo do cancelamento (mínimo de 15 caracteres)" />
              <p className="text-xs text-muted-foreground">{cancelJust.trim().length} de 255 caracteres</p>
            </div>
            <div className="flex justify-end gap-2">
              <Button variant="outline" onClick={() => setCancelGov(null)} disabled={cancelando}>Voltar</Button>
              <Button variant="destructive" onClick={handleCancelGov} disabled={cancelando || cancelJust.replace(/\s+/g, " ").trim().length < 15}>
                {cancelando ? <><Loader2 className="mr-2 h-4 w-4 animate-spin" /> Cancelando no gov...</> : "Cancelar a nota"}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
      </div>
    </div>
  );
}
