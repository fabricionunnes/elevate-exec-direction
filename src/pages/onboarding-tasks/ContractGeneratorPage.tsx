import { useState, useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Separator } from "@/components/ui/separator";
import { ArrowLeft, FileText, Download, CheckCircle2, Home, History, Eye, Calendar, DollarSign, RefreshCw, Copy, Pencil, Send, Loader2, Clock, ExternalLink, Check, XCircle, Trash2, Search, ChevronLeft, ChevronRight, Settings , Paperclip } from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import { ptBR } from "date-fns/locale";
import { supabase } from "@/integrations/supabase/client";
import { mergePdfBlobs } from "@/lib/pdf/mergePdfs";
import ContractForm, { type ContractFormData } from "@/components/contract-generator/ContractForm";
import ContractPreview from "@/components/contract-generator/ContractPreview";
import ClausesEditor, { getDefaultEditableClauses, getEditableClausesWithSavedTemplate, type EditableClause } from "@/components/contract-generator/ClausesEditor";
import { rescisaoClause, buildInvestimentoContent, contractClauses } from "@/data/contractTemplate";
import { isAlpha, buildAlphaFormato, ALPHA_VIGENCIA } from "@/data/alphaContrato";
import { isCockpitDiretor, buildCockpitFormato, COCKPIT_VIGENCIA, COCKPIT_PRECO_MENSAL } from "@/data/cockpitDiretor";
import TemplateEditorDialog from "@/components/contract-generator/TemplateEditorDialog";
import { generateContractPDF, downloadContractPDF } from "@/components/contract-generator/generateContractPDF";
import { productDetails } from "@/data/productDetails";
import { formatCurrencyBR } from "@/lib/numberToWords";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { parseDateLocal } from "@/lib/dateUtils";

interface EnvelopeSigner {
  name: string;
  email: string;
  status: string;
  signed_at: string | null;
  id?: string;
}

// Lê o endereço salvo no contrato de volta pros campos do formulário (Fabrício, 12/11/2026: "na edição não está
// o CEP e nem o estado civil preenchidos"). O endereço é um texto só e existe em dois formatos:
//  - gerador:        "Rua, nº 28, [Complemento,] Bairro, Cidade - UF, CEP 00000-000"
//  - enviado do CRM: "Rua, nº 28, [Complemento,] Bairro, Cidade, UF, 00000-000"
// A leitura antiga só entendia o primeiro, sem complemento: com um pedaço a mais os campos escorregavam e o
// CEP e o estado ficavam vazios.
const UFS_BR = ["AC","AL","AP","AM","BA","CE","DF","ES","GO","MA","MT","MS","MG","PA","PB","PR","PE","PI","RJ","RN","RS","RO","RR","SC","SP","SE","TO"];
function lerEnderecoDoContrato(endereco: string | null | undefined) {
  const r = { street: "", number: "", complement: "", neighborhood: "", city: "", state: "", cep: "" };
  let partes = String(endereco || "").split(",").map((p) => p.trim()).filter(Boolean);
  if (!partes.length) return r;
  // CEP: último pedaço com 8 dígitos (com ou sem "CEP" na frente)
  const iCep = partes.findIndex((p) => /^(CEP\s*)?\d{5}-?\d{3}$/i.test(p));
  if (iCep >= 0) {
    const d = partes[iCep].replace(/\D/g, "");
    r.cep = `${d.slice(0, 5)}-${d.slice(5)}`;
    partes.splice(iCep, 1);
  }
  r.street = partes.shift() || "";
  if (partes.length) {
    const n = partes.shift() || "";
    r.number = n.replace(/^n[ºo°.]?\s*/i, "").trim() || n;
  }
  // cidade e UF: "Cidade - UF" no último pedaço, ou "Cidade", "UF" nos dois últimos
  if (partes.length) {
    const ultimo = partes[partes.length - 1];
    const m = ultimo.match(/^(.+?)\s*[-\/]\s*([A-Za-z]{2})$/);
    if (m && UFS_BR.includes(m[2].toUpperCase())) {
      r.city = m[1].trim(); r.state = m[2].toUpperCase(); partes.pop();
    } else if (UFS_BR.includes(ultimo.toUpperCase())) {
      r.state = ultimo.toUpperCase(); partes.pop();
      r.city = partes.pop() || "";
    } else {
      r.city = partes.pop() || "";
    }
  }
  // o que sobrou entre o número e a cidade: bairro, ou complemento + bairro
  if (partes.length >= 2) { r.complement = partes.slice(0, -1).join(", "); r.neighborhood = partes[partes.length - 1]; }
  else if (partes.length === 1) r.neighborhood = partes[0];
  return r;
}
// O formulário usa "divorciado(a)" em minúsculas; o contrato enviado do CRM grava "Divorciado(a)".
const ESTADOS_CIVIS = ["solteiro(a)", "casado(a)", "divorciado(a)", "viúvo(a)", "união estável"];
function estadoCivilDoFormulario(valor: string | null | undefined): string {
  const limpo = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\(a\)|\s+/g, "").replace(/[ao]$/, "");
  const v = limpo(String(valor || ""));
  if (!v) return "";
  return ESTADOS_CIVIS.find((o) => limpo(o) === v) || String(valor || "");
}

interface SavedContract {
  id: string;
  created_at: string;
  client_name: string;
  client_document: string;
  client_address: string | null;
  client_email: string | null;
  client_phone: string | null;
  legal_rep_name: string | null;
  legal_rep_cpf: string | null;
  legal_rep_rg: string | null;
  legal_rep_marital_status: string | null;
  legal_rep_nationality: string | null;
  legal_rep_profession: string | null;
  product_id: string;
  product_name: string;
  contract_value: number;
  payment_method: string;
  installments: number | null;
  is_recurring: boolean;
  start_date: string | null;
  due_date: string | null;
  pdf_url: string | null;
  zapsign_document_token: string | null;
  zapsign_document_url: string | null;
  zapsign_signers: unknown;
  zapsign_sent_at: string | null;
  envelope_id: string | null;
  envelope_status?: string | null;
  clauses_snapshot: unknown;
}

const defaultFormData: ContractFormData = {
  clientName: "",
  clientDocument: "",
  clientCep: "",
  clientStreet: "",
  clientNumber: "",
  clientComplement: "",
  clientNeighborhood: "",
  clientCity: "",
  clientState: "",
  clientEmail: "",
  clientPhone: "",
  legalRepName: "",
  legalRepCpf: "",
  legalRepRg: "",
  legalRepMaritalStatus: "",
  legalRepNationality: "brasileiro(a)",
  legalRepProfession: "",
  productId: "",
  contractValue: 0,
  paymentMethod: "pix",
  installments: 1,
  isRecurring: false,
  dueDay: undefined,
  startDate: new Date(),
};

const CEO_EMAIL = "fabricio@universidadevendas.com.br";

const toISODate = (date: Date) => format(date, "yyyy-MM-dd");

const computeDueDateISO = (startDate: Date, dueDay: number) => {
  // Base: same month/year as startDate with chosen day
  const base = new Date(startDate);
  base.setHours(12, 0, 0, 0);
  base.setDate(dueDay);

  // If the chosen day already passed in the start month, move to next month
  if (base < startDate) {
    base.setMonth(base.getMonth() + 1);
  }

  return toISODate(base);
};

export default function ContractGeneratorPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatedBlob, setGeneratedBlob] = useState<Blob | null>(null);
  const [showSuccessDialog, setShowSuccessDialog] = useState(false);
  const [showHistory, setShowHistory] = useState(() => searchParams.get("history") === "true");
  const [savedContracts, setSavedContracts] = useState<SavedContract[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [selectedContract, setSelectedContract] = useState<SavedContract | null>(null);
  const [showContractDialog, setShowContractDialog] = useState(false);
  const [currentUserEmail, setCurrentUserEmail] = useState<string | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [lastSavedContractId, setLastSavedContractId] = useState<string | null>(null);
  
  // Editing mode: track the contract being edited and its old ZapSign token
  const [editingContractId, setEditingContractId] = useState<string | null>(null);
  const [editingOldZapSignToken, setEditingOldZapSignToken] = useState<string | null>(null);
  
  // ZapSign integration states
  const [isSendingToZapSign, setIsSendingToZapSign] = useState(false);
  // Anexos (PDF) que entram no MESMO envelope de assinatura, mesclados ao contrato
  const [signatureAttachments, setSignatureAttachments] = useState<File[]>([]);

  const addSignatureAttachments = (files: FileList | null) => {
    if (!files) return;
    const pdfs = Array.from(files).filter((f) => f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf"));
    if (pdfs.length !== files.length) toast.error("Só PDFs podem ser assinados junto ao contrato");
    if (pdfs.some((f) => f.size > 15 * 1024 * 1024)) { toast.error("Anexo acima de 15MB"); return; }
    setSignatureAttachments((prev) => [...prev, ...pdfs]);
  };

  // Bloco de anexos pro envelope (usado no pós-geração e no histórico)
  const renderAttachmentPicker = () => (
    <div className="space-y-1.5">
      <label className="text-xs font-medium flex items-center gap-1.5">
        <Paperclip className="h-3.5 w-3.5" /> Anexos assinados junto (opcional, PDF)
      </label>
      <input
        type="file"
        accept="application/pdf,.pdf"
        multiple
        className="block w-full text-xs text-muted-foreground file:mr-2 file:rounded-md file:border file:border-input file:bg-background file:px-2.5 file:py-1 file:text-xs hover:file:bg-muted"
        onChange={(e) => { addSignatureAttachments(e.target.files); e.target.value = ""; }}
      />
      {signatureAttachments.length > 0 && (
        <ul className="space-y-1">
          {signatureAttachments.map((f, i) => (
            <li key={`${f.name}-${i}`} className="flex items-center justify-between text-xs bg-muted/50 rounded px-2 py-1">
              <span className="truncate">{f.name} <span className="text-muted-foreground">({(f.size / 1024).toFixed(0)} KB)</span></span>
              <button type="button" className="text-destructive ml-2" onClick={() => setSignatureAttachments((prev) => prev.filter((_, x) => x !== i))}>
                remover
              </button>
            </li>
          ))}
        </ul>
      )}
      <p className="text-[11px] text-muted-foreground">O anexo vira páginas extras do mesmo documento — o cliente assina tudo de uma vez.</p>
    </div>
  );

  const [zapSignSent, setZapSignSent] = useState(false);
  const [lastGeneratedPdfUrl, setLastGeneratedPdfUrl] = useState<string | null>(null);
  const [historyZapSignSent, setHistoryZapSignSent] = useState(false);
  const [isLoadingSignatures, setIsLoadingSignatures] = useState(false);
  const [signatureStatus, setSignatureStatus] = useState<{
    signers: EnvelopeSigner[];
    allSigned: boolean;
    signedFileUrl: string | null;
  } | null>(null);
  const [wasEditMode, setWasEditMode] = useState(false); // Track if last generation was an edit
  
  // E-mail fixo da empresa contratada
  const COMPANY_SIGNER_EMAIL = "fabricio@universidadevendas.com.br";
  const COMPANY_SIGNER_NAME = "Universidade de Vendas";
  
  const canDeleteContracts = currentUserEmail === CEO_EMAIL;
  const canEditTemplate = currentUserEmail === CEO_EMAIL;

  const [formData, setFormData] = useState<ContractFormData>(defaultFormData);
  const [editableClauses, setEditableClauses] = useState<EditableClause[]>(getDefaultEditableClauses());
  const [showTemplateEditor, setShowTemplateEditor] = useState(false);
  
  // History filter and pagination states
  const [historySearchClient, setHistorySearchClient] = useState("");
  const [historyFilterService, setHistoryFilterService] = useState<string>("all");
  const [historyFilterSignStatus, setHistoryFilterSignStatus] = useState<string>("all");
  const [historyCurrentPage, setHistoryCurrentPage] = useState(1);
  const contractsPerPage = 12;

  const fetchContractById = async (id: string): Promise<SavedContract | null> => {
    try {
      const { data, error } = await supabase
        .from("generated_contracts")
        .select("*")
        .eq("id", id)
        .single();

      if (error) throw error;
      return (data as unknown as SavedContract) || null;
    } catch (error) {
      console.error("Erro ao buscar contrato atualizado:", error);
      return null;
    }
  };

  const downloadFileFromUrl = async (url: string, filename: string) => {
    try {
      const res = await fetch(url, { method: "GET" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);

      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);

      const a = document.createElement("a");
      a.href = blobUrl;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);

      // Cleanup
      setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
    } catch (e) {
      console.error("Erro ao baixar arquivo:", e);
      toast.error("Não consegui baixar o arquivo assinado. Clique em Atualizar e tente novamente.");
    }
  };

  const loadContracts = async () => {
    setLoadingHistory(true);
    try {
      const { data, error } = await supabase
        .from("generated_contracts")
        .select("*")
        .order("created_at", { ascending: false })
        .limit(50);

      if (error) throw error;
      // Reordena pela data mais recente (envio ao ZapSign ou criação) para que
      // contratos reenviados subam ao topo do histórico
      const contracts = (data || []).slice().sort((a: any, b: any) => {
        const aDate = new Date(a.zapsign_sent_at || a.created_at).getTime();
        const bDate = new Date(b.zapsign_sent_at || b.created_at).getTime();
        return bDate - aDate;
      });
      // Batch-fetch envelope status for contracts using the internal system
      const envelopeIds = contracts
        .filter((c: any) => c.envelope_id)
        .map((c: any) => c.envelope_id as string);

      let envelopeStatusMap: Record<string, string> = {};
      if (envelopeIds.length > 0) {
        const { data: envelopes } = await supabase
          .from("envelopes")
          .select("id, status")
          .in("id", envelopeIds);
        envelopeStatusMap = Object.fromEntries(
          (envelopes || []).map((e: any) => [e.id, e.status])
        );
      }

      const contractsWithStatus = contracts.map((c: any) => ({
        ...c,
        envelope_status: c.envelope_id ? (envelopeStatusMap[c.envelope_id] ?? null) : null,
      }));
      setSavedContracts(contractsWithStatus);

      // Legacy: Batch-check ZapSign status for old contracts that used zapsign_document_token
      const contractsWithZapSign = contractsWithStatus.filter((c: any) => c.zapsign_document_token && !c.envelope_id);
      if (contractsWithZapSign.length > 0) {
        refreshZapSignStatuses(contractsWithZapSign);
      }
    } catch (error) {
      console.error("Erro ao carregar contratos:", error);
      toast.error("Erro ao carregar histórico de contratos");
    } finally {
      setLoadingHistory(false);
    }
  };

  const refreshZapSignStatuses = async (contracts: SavedContract[]) => {
    const batchSize = 5;
    for (let i = 0; i < contracts.length; i += batchSize) {
      const batch = contracts.slice(i, i + batchSize);
      const results = await Promise.allSettled(
        batch.map(async (contract) => {
          try {
            const { data, error } = await supabase.functions.invoke("check-zapsign-status", {
              body: { documentToken: contract.zapsign_document_token },
            });
            if (error || !data?.signers) return null;

            const signersChanged = JSON.stringify(data.signers.map((s: any) => s.status)) !== 
              JSON.stringify((contract.zapsign_signers as any[] || []).map((s: any) => s.status));
            
            if (signersChanged) {
              await supabase
                .from("generated_contracts")
                .update({ zapsign_signers: data.signers })
                .eq("id", contract.id);
            }

            return { id: contract.id, signers: data.signers };
          } catch {
            return null;
          }
        })
      );

      const updates = results
        .filter((r): r is PromiseFulfilledResult<{ id: string; signers: any[] } | null> => r.status === "fulfilled")
        .map(r => r.value)
        .filter(Boolean) as { id: string; signers: any[] }[];

      if (updates.length > 0) {
        setSavedContracts(prev => prev.map(c => {
          const update = updates.find(u => u.id === c.id);
          return update ? { ...c, zapsign_signers: update.signers } : c;
        }));
      }
    }
  };

  // Guarda o último texto gerado da CLÁUSULA 5, para distinguir edição manual de regeneração automática
  const lastGenInvestimentoRef = useRef<string>("");
  const baseClauseTextRef = useRef<Record<string, string>>(
    Object.fromEntries(contractClauses.filter((c) => c.id === "formato" || c.id === "vigencia").map((c) => [c.id, c.content]))
  );
  const lastAlphaTextRef = useRef<Record<string, string>>({});

  // Texto "parece gerado" se, tirando números (valor, parcelas, dia, valor
  // por extenso), bate com alguma variante que o gerador produz. Comparar com os
  // números atuais falhava quando valor e forma de pagamento mudavam juntos —
  // o texto antigo trazia o valor antigo, caía como "manual" e só regenerava
  // na 2ª edição.
  const shape = (t: string) => t.replace(/[\d.,]+/g, "#").replace(/\([^)]*\)/g, "()").replace(/\s+/g, " ").trim();
  const looksAutoGenerated = (text: string): boolean => {
    const target = shape(text);
    const base = {
      isRecurring: formData.isRecurring, installments: formData.installments,
      contractValue: formData.contractValue, dueDay: formData.dueDay,
      commissionValue: formData.commissionValue,
      alpha: isAlpha(formData.productId),
    };
    for (const pm of ["card", "pix", "boleto"] as const) {
      for (const com of [false, true]) {
        for (const rec of [true, false]) {
          for (const inst of [1, formData.installments || 1]) {
            if (shape(buildInvestimentoContent({ ...base, paymentMethod: pm, isCommissioned: com, isRecurring: rec, installments: inst })) === target) return true;
          }
        }
      }
    }
    return false;
  };

  const buildCurrentInvestimento = () =>
    buildInvestimentoContent({
      paymentMethod: formData.paymentMethod,
      isRecurring: formData.isRecurring,
      installments: formData.installments,
      contractValue: formData.contractValue,
      dueDay: formData.dueDay,
      isCommissioned: formData.isCommissioned,
      commissionValue: formData.commissionValue,
      alpha: isAlpha(formData.productId),
    });

  // Load saved template clauses
  const loadSavedTemplateClauses = async () => {
    const clauses = await getEditableClausesWithSavedTemplate();
    for (const c of clauses) {
      if (c.id === "formato" || c.id === "vigencia") baseClauseTextRef.current[c.id] = c.content;
    }
    const generated = buildCurrentInvestimento();
    lastGenInvestimentoRef.current = generated;
    setEditableClauses(
      clauses.map((c) =>
        c.id === "investimento" &&
        c.content.includes("conforme especificado nas condições comerciais")
          ? { ...c, content: generated }
          : c
      )
    );
  };

  // Helper: inject or remove the rescisão clause based on payment conditions
  const applyRescisaoClause = (
    base: EditableClause[],
    paymentMethod: string,
    isRecurring: boolean,
    installments: number
  ): EditableClause[] => {
    const needsRescisao =
      (paymentMethod === "pix" || paymentMethod === "boleto") &&
      (isRecurring || installments > 1);

    // Remove any existing rescisão clause and revert numbering first
    const renumberRevert: Record<string, string> = {
      confidencialidade: "CLÁUSULA 6ª - CONFIDENCIALIDADE E DIREITOS AUTORAIS",
      conduta: "CLÁUSULA 7ª - CONDUTA E ÉTICA",
      disposicoes: "CLÁUSULA 8ª - DISPOSIÇÕES GERAIS",
    };
    const without = base
      .filter((c) => c.id !== "rescisao")
      .map((c) => (renumberRevert[c.id] ? { ...c, title: renumberRevert[c.id] } : c));

    if (!needsRescisao) return without;

    // Inject rescisão and renumber
    const renumberWith: Record<string, string> = {
      confidencialidade: "CLÁUSULA 7ª - CONFIDENCIALIDADE E DIREITOS AUTORAIS",
      conduta: "CLÁUSULA 8ª - CONDUTA E ÉTICA",
      disposicoes: "CLÁUSULA 9ª - DISPOSIÇÕES GERAIS",
    };
    const rescisaoEditable: EditableClause = {
      id: rescisaoClause.id,
      title: rescisaoClause.title,
      content: rescisaoClause.content,
      originalContent: rescisaoClause.content,
    };
    return without.flatMap((c) => {
      if (c.id === "confidencialidade") {
        return [rescisaoEditable, { ...c, title: renumberWith[c.id] || c.title }];
      }
      if (renumberWith[c.id]) return [{ ...c, title: renumberWith[c.id] }];
      return [c];
    });
  };

  // Re-inject/remove rescisão clause whenever payment conditions change
  useEffect(() => {
    setEditableClauses((prev) =>
      applyRescisaoClause(prev, formData.paymentMethod, formData.isRecurring, formData.installments)
    );
  }, [formData.paymentMethod, formData.isRecurring, formData.installments]);

  // Regenera o texto da CLÁUSULA 5 (valor, forma de pagamento, item V) quando o formulário muda.
  // Só sobrescreve se o consultor não tiver editado a cláusula manualmente desde a última geração.
  useEffect(() => {
    const generated = buildCurrentInvestimento();
    setEditableClauses((prev) =>
      prev.map((c) => {
        if (c.id !== "investimento") return c;
        // Edição MANUAL do consultor nunca é sobrescrita (flag explícita —
        // a heurística por texto atropelava edições que mantinham a frase padrão).
        // Exceção: se o texto atual é EXATAMENTE o que o gerador produz para
        // alguma combinação de forma de pagamento/comissão, ninguém editou nada
        // de verdade — a flag ficou presa por um clique no editor (foi assim que
        // um contrato PIX saiu com a cláusula V de cartão e sem comissão).
        if (c.manuallyEdited && !looksAutoGenerated(c.content)) return c;
        const untouched =
          c.content === lastGenInvestimentoRef.current ||
          c.content.includes("conforme especificado nas condições comerciais") ||
          /O valor (total )?do presente contrato será de/i.test(c.content);
        return untouched ? { ...c, content: generated } : c;
      })
    );
    lastGenInvestimentoRef.current = generated;
  }, [
    formData.paymentMethod,
    formData.isRecurring,
    formData.installments,
    formData.contractValue,
    formData.dueDay,
    formData.isCommissioned,
    formData.commissionValue,
    formData.productId,
  ]);

  // Mastermind Alpha: cláusulas 3ª (formato) e 4ª (vigência) próprias. Só troca texto
  // que ainda é o do modelo geral ou o último gerado para o Alpha: edição manual e
  // contrato antigo carregado do histórico ficam como estão.
  // Cockpit do Diretor (24/12/2026): mesma troca, com a cláusula de dados e prazo/entrada em aberto.
  useEffect(() => {
    const alpha = isAlpha(formData.productId);
    const cockpit = isCockpitDiretor(formData.productId);
    const alvo: Record<string, string> = alpha
      ? { formato: buildAlphaFormato(formData.alphaSegmento), vigencia: ALPHA_VIGENCIA }
      : cockpit
        ? { formato: buildCockpitFormato(), vigencia: COCKPIT_VIGENCIA }
        : {};
    setEditableClauses((prev) =>
      prev.map((c) => {
        if (c.id !== "formato" && c.id !== "vigencia") return c;
        const base = baseClauseTextRef.current[c.id];
        const ultimoAlpha = lastAlphaTextRef.current[c.id];
        const intocada = c.content === base || (!!ultimoAlpha && c.content === ultimoAlpha);
        if (!intocada) return c;
        const novo = alpha || cockpit ? alvo[c.id] : base;
        if (!novo || novo === c.content) return c;
        return { ...c, content: novo, originalContent: novo, manuallyEdited: false };
      })
    );
    lastAlphaTextRef.current = alvo;
  }, [formData.productId, formData.alphaSegmento, editableClauses.length]);

  // Cockpit do Diretor: preço fechado em R$ 790/mês no Pix. Só preenche se o valor ainda está vazio,
  // para não passar por cima de contrato carregado do histórico ou valor digitado.
  useEffect(() => {
    if (!isCockpitDiretor(formData.productId) || Number(formData.contractValue) > 0) return;
    setFormData((prev) => ({ ...prev, contractValue: COCKPIT_PRECO_MENSAL, paymentMethod: "pix", isRecurring: true }));
  }, [formData.productId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    loadContracts();
    loadSavedTemplateClauses();
    
    // Get current user email
    const getCurrentUser = async () => {
      const { data: { user } } = await supabase.auth.getUser();
      setCurrentUserEmail(user?.email || null);
    };
    getCurrentUser();
  }, []);

  const uploadPDF = async (blob: Blob, clientName: string): Promise<string | null> => {
    try {
      const fileName = `contrato-${clientName.replace(/[^a-zA-Z0-9]/g, "-")}-${Date.now()}.pdf`;
      const filePath = `contracts/${fileName}`;
      
      const { data, error } = await supabase.storage
        .from("contract-pdfs")
        .upload(filePath, blob, {
          contentType: "application/pdf",
          upsert: false,
        });

      if (error) {
        console.error("Erro ao fazer upload do PDF:", error);
        return null;
      }

      // Get public URL
      const { data: publicUrl } = supabase.storage
        .from("contract-pdfs")
        .getPublicUrl(filePath);

      return publicUrl.publicUrl;
    } catch (error) {
      console.error("Erro ao fazer upload do PDF:", error);
      return null;
    }
  };

  // Cancel old envelope when editing
  const cancelOldEnvelope = async (envelopeId: string) => {
    try {
      console.log("Cancelling old envelope:", envelopeId);
      const { error } = await supabase
        .from("envelopes")
        .update({ status: "cancelled" })
        .eq("id", envelopeId);
      if (error) {
        console.error("Error cancelling envelope:", error);
      } else {
        toast.info("Envelope anterior cancelado.");
      }
    } catch (err) {
      console.error("Failed to cancel envelope:", err);
      // Don't block the flow
    }
  };

  const saveContract = async (pdfUrl: string | null): Promise<string> => {
    const selectedProduct = productDetails[formData.productId];

    // due_date is a DATE column in the backend. We must store an ISO date (yyyy-MM-dd), not just the day number.
    const dueDate =
      formData.paymentMethod === "card" || !formData.dueDay || !formData.startDate
        ? null
        : computeDueDateISO(formData.startDate, formData.dueDay);

    // Snapshot the current clauses for future editing
    const clausesSnapshot = editableClauses.map((c) => ({
      id: c.id,
      title: c.title,
      content: c.content,
      isDynamic: c.isDynamic,
    }));

    const contractData = {
      client_name: formData.clientName,
      client_document: formData.clientDocument,
      // com o complemento, quando houver (antes ele se perdia ao salvar e não voltava na edição)
      client_address: `${formData.clientStreet}, nº ${formData.clientNumber}${formData.clientComplement?.trim() ? `, ${formData.clientComplement.trim()}` : ""}, ${formData.clientNeighborhood}, ${formData.clientCity} - ${formData.clientState}, CEP ${formData.clientCep}`,
      client_email: formData.clientEmail,
      client_phone: formData.clientPhone,
      legal_rep_name: formData.legalRepName,
      legal_rep_cpf: formData.legalRepCpf,
      legal_rep_rg: formData.legalRepRg,
      legal_rep_marital_status: formData.legalRepMaritalStatus,
      legal_rep_nationality: formData.legalRepNationality,
      legal_rep_profession: formData.legalRepProfession,
      product_id: formData.productId,
      product_name: selectedProduct?.name || formData.productId,
      contract_value: formData.contractValue,
      payment_method: formData.paymentMethod,
      installments: formData.isRecurring ? null : formData.installments,
      is_recurring: formData.isRecurring,
      due_date: dueDate,
      start_date: formData.startDate ? toISODate(formData.startDate) : null,
      pdf_url: pdfUrl,
      clauses_snapshot: clausesSnapshot,
    };

    try {
      let contractId: string;
      let isNewContract = true;

      // If editing an existing contract, update it and cancel old envelope
      if (editingContractId) {
        isNewContract = false;

        // Cancel old envelope if it exists
        if (editingOldZapSignToken) {
          // editingOldZapSignToken now stores envelope_id for new contracts
          // For legacy contracts it may hold zapsign token — we just skip cancellation
          const isUUID = /^[0-9a-f-]{36}$/.test(editingOldZapSignToken);
          if (isUUID) {
            await cancelOldEnvelope(editingOldZapSignToken);
          }
        }

        // Update existing contract and clear envelope/ZapSign data (new document will be sent)
        const { error } = await supabase
          .from("generated_contracts")
          .update({
            ...contractData,
            // Clear envelope and ZapSign data since document was cancelled
            envelope_id: null,
            zapsign_document_token: null,
            zapsign_document_url: null,
            zapsign_signers: null,
            zapsign_sent_at: null,
          })
          .eq("id", editingContractId);

        if (error) throw error;
        contractId = editingContractId;

        // Clear editing state
        setEditingContractId(null);
        setEditingOldZapSignToken(null);
      } else {
        // Insert new contract
        const { data, error } = await supabase
          .from("generated_contracts")
          .insert(contractData)
          .select("id")
          .single();

        if (error) throw error;
        if (!data?.id) throw new Error("Contrato não retornou ID após salvar.");
        contractId = data.id;
      }

      // Reload contracts list
      loadContracts();

      // Notify Fabrício about contract (new or updated)
      const FABRICIO_STAFF_ID = "6e007dbe-bfcb-4252-a6fc-80769a4e9b5e";
      const contractLink = `${window.location.origin}/#/contratos?history=true&contractId=${contractId}`;
      
      try {
        await supabase.from("onboarding_notifications").insert({
          staff_id: FABRICIO_STAFF_ID,
          type: "contract",
          title: isNewContract ? "📄 Novo contrato para assinar" : "📝 Contrato atualizado para assinar",
          message: `Contrato ${isNewContract ? "gerado" : "atualizado"} para ${formData.clientName} - ${selectedProduct?.name || formData.productId}. Clique para visualizar e assinar.`,
          reference_id: contractId,
          reference_type: "contract",
          is_read: false,
        });
      } catch (notifyError) {
        console.warn("Falha ao notificar sobre contrato:", notifyError);
        // Don't fail the whole operation if notification fails
      }

      return contractId;
    } catch (error) {
      console.error("Erro ao salvar contrato:", error);
      toast.error("Não consegui salvar o contrato no histórico. Verifique os campos e tente novamente.");
      throw error;
    }
  };

  const handleGenerate = async () => {
    // Trava contra contrato com valor zerado (evita PDF saindo "R$ 0,00")
    if (!formData.contractValue || formData.contractValue <= 0) {
      toast.error("Defina o valor total do contrato (maior que zero) antes de gerar.");
      return;
    }

    setIsGenerating(true);
    setZapSignSent(false);
    setLastSavedContractId(null);
    setSignatureAttachments([]);

    // Track if this is an edit (before saveContract clears the state)
    const isEditMode = !!editingContractId;
    setWasEditMode(isEditMode);
    
    try {
      // Convert editable clauses to format expected by PDF generator
      const customClauses = editableClauses.map((c) => ({
        id: c.id,
        title: c.title,
        content: c.content,
        isDynamic: c.isDynamic,
        manuallyEdited: c.manuallyEdited,
      }));
      
      const blob = await generateContractPDF({ formData, customClauses });
      setGeneratedBlob(blob);
      
      // Upload PDF to storage
      const pdfUrl = await uploadPDF(blob, formData.clientName);
      setLastGeneratedPdfUrl(pdfUrl);
      
      // Save contract to database with PDF URL (will cancel old ZapSign if editing)
      const savedId = await saveContract(pdfUrl);
      setLastSavedContractId(savedId);
      
      setShowSuccessDialog(true);
      toast.success(isEditMode ? "Contrato atualizado com sucesso!" : "Contrato gerado com sucesso!");
    } catch (error) {
      console.error("Erro ao gerar contrato:", error);
      toast.error("Erro ao gerar o contrato. Tente novamente.");
    } finally {
      setIsGenerating(false);
    }
  };

  const handleSendToEnvelope = async () => {
    if (!generatedBlob && !lastGeneratedPdfUrl) {
      toast.error("PDF não disponível. Gere o contrato novamente.");
      return;
    }

    if (!formData.clientEmail) {
      toast.error("E-mail do cliente (contratante) é obrigatório para envio para assinatura.");
      return;
    }

    setIsSendingToZapSign(true);
    try {
      const selectedProduct = productDetails[formData.productId];
      const documentName = `Contrato - ${formData.clientName} - ${selectedProduct?.name || formData.productId}`;

      // Use in-memory blob if available, otherwise fetch from storage URL
      let pdfBlob: Blob;
      if (generatedBlob) {
        pdfBlob = generatedBlob;
      } else {
        const pdfRes = await fetch(lastGeneratedPdfUrl!);
        if (!pdfRes.ok) throw new Error(`Erro ao baixar PDF: HTTP ${pdfRes.status}`);
        pdfBlob = await pdfRes.blob();
      }

      // Anexos assinados junto: mescla ao contrato num único PDF
      if (signatureAttachments.length) {
        pdfBlob = await mergePdfBlobs(pdfBlob, signatureAttachments);
      }

      // Build FormData for create-envelope
      const session = (await supabase.auth.getSession()).data.session;
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;

      const formDataEnvelope = new FormData();
      formDataEnvelope.append("title", documentName);
      formDataEnvelope.append("message", "Por favor, assine o contrato abaixo.");
      formDataEnvelope.append("signers", JSON.stringify([
        { name: COMPANY_SIGNER_NAME, email: COMPANY_SIGNER_EMAIL, order_index: 0 },
        { name: formData.clientName, email: formData.clientEmail, order_index: 1 },
      ]));
      formDataEnvelope.append("expires_in_days", "60");
      formDataEnvelope.append("pdf", new File([pdfBlob], "contrato.pdf", { type: "application/pdf" }));

      const createRes = await fetch(`${supabaseUrl}/functions/v1/create-envelope`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session?.access_token}` },
        body: formDataEnvelope,
      });
      const createData = await createRes.json();
      if (!createRes.ok) throw new Error(createData.error || createData.data?.error || "Erro ao criar envelope");

      // Send envelope
      const { error: sendError } = await supabase.functions.invoke("send-envelope", {
        body: { envelope_id: createData.data?.envelope_id },
      });
      if (sendError) throw sendError;

      // Persist envelope_id and mark as sent
      if (lastSavedContractId) {
        const { error: updateError } = await supabase
          .from("generated_contracts")
          .update({
            envelope_id: createData.data?.envelope_id,
            zapsign_sent_at: new Date().toISOString(),
          })
          .eq("id", lastSavedContractId);

        if (updateError) {
          console.error("Erro ao salvar envelope_id no contrato:", updateError);
        } else {
          loadContracts();
        }
      }

      setZapSignSent(true);
      setSignatureAttachments([]);
      toast.success("Contrato enviado para assinatura!");
    } catch (error: any) {
      console.error("Erro ao enviar para assinatura:", error);
      toast.error(error?.message || "Erro ao enviar para assinatura. Tente novamente.");
    } finally {
      setIsSendingToZapSign(false);
    }
  };

  const handleSendToEnvelopeFromHistory = async () => {
    if (!selectedContract?.pdf_url) {
      toast.error("PDF não disponível para este contrato.");
      return;
    }

    if (!selectedContract.client_email) {
      toast.error("E-mail do cliente (contratante) não foi informado neste contrato.");
      return;
    }

    setIsSendingToZapSign(true);
    try {
      const documentName = `Contrato - ${selectedContract.client_name} - ${selectedContract.product_name}`;

      // Fetch PDF blob
      const pdfRes = await fetch(selectedContract.pdf_url);
      if (!pdfRes.ok) throw new Error(`Erro ao baixar PDF: HTTP ${pdfRes.status}`);
      let pdfBlob: Blob = await pdfRes.blob();

      // Anexos assinados junto: mescla ao contrato num único PDF
      if (signatureAttachments.length) {
        pdfBlob = await mergePdfBlobs(pdfBlob, signatureAttachments);
      }

      const session = (await supabase.auth.getSession()).data.session;
      const supabaseUrl = import.meta.env.VITE_SUPABASE_URL;

      const formDataEnvelope = new FormData();
      formDataEnvelope.append("title", documentName);
      formDataEnvelope.append("message", "Por favor, assine o contrato abaixo.");
      formDataEnvelope.append("signers", JSON.stringify([
        { name: COMPANY_SIGNER_NAME, email: COMPANY_SIGNER_EMAIL, order_index: 0 },
        { name: selectedContract.client_name, email: selectedContract.client_email, order_index: 1 },
      ]));
      formDataEnvelope.append("expires_in_days", "60");
      formDataEnvelope.append("pdf", new File([pdfBlob], "contrato.pdf", { type: "application/pdf" }));

      const createRes = await fetch(`${supabaseUrl}/functions/v1/create-envelope`, {
        method: "POST",
        headers: { Authorization: `Bearer ${session?.access_token}` },
        body: formDataEnvelope,
      });
      const createData = await createRes.json();
      if (!createRes.ok) throw new Error(createData.error || createData.data?.error || "Erro ao criar envelope");

      const { error: sendError } = await supabase.functions.invoke("send-envelope", {
        body: { envelope_id: createData.data?.envelope_id },
      });
      if (sendError) throw sendError;

      // Update contract in database with envelope_id
      const { error: updateError } = await supabase
        .from("generated_contracts")
        .update({
          envelope_id: createData.data?.envelope_id,
          zapsign_sent_at: new Date().toISOString(),
        })
        .eq("id", selectedContract.id);

      if (updateError) {
        console.error("Erro ao atualizar contrato no banco:", updateError);
        toast.error("Não consegui salvar o envio para assinatura. Recarregue a página e tente novamente.");
        return;
      }

      // Fetch fresh contract from DB to ensure persistence/UI consistency
      const fresh = await fetchContractById(selectedContract.id);
      setSelectedContract(
        fresh || {
          ...selectedContract,
          envelope_id: createData.data?.envelope_id,
          zapsign_sent_at: new Date().toISOString(),
        }
      );

      setHistoryZapSignSent(true);
      setSignatureAttachments([]);
      // Refresh signature status from internal system
      await checkSignatureStatus(createData.data?.envelope_id);
      await loadContracts();
      toast.success("Contrato enviado para assinatura!");
    } catch (error) {
      console.error("Erro ao enviar para assinatura:", error);
      toast.error("Erro ao enviar para assinatura. Tente novamente.");
    } finally {
      setIsSendingToZapSign(false);
    }
  };

  const checkSignatureStatus = async (envelopeId: string) => {
    setIsLoadingSignatures(true);
    try {
      const [signersRes, envelopeRes] = await Promise.all([
        supabase
          .from("signers")
          .select("id, name, email, status, signed_at")
          .eq("envelope_id", envelopeId),
        supabase
          .from("envelopes")
          .select("status, final_file_path")
          .eq("id", envelopeId)
          .maybeSingle(),
      ]);

      if (signersRes.error) {
        console.error("Erro ao verificar status:", signersRes.error);
        return;
      }

      const signers: EnvelopeSigner[] = (signersRes.data || []).map((s: any) => ({
        id: s.id,
        name: s.name,
        email: s.email,
        status: s.status,
        signed_at: s.signed_at,
      }));
      const allSigned = signers.length > 0 && signers.every((s) => s.status === "signed");

      // Se o envelope está completed e tem final_file_path, gera URL de download
      let signedFileUrl: string | null = null;
      const envelope = envelopeRes.data;
      if (envelope?.status === "completed" && envelope.final_file_path) {
        const { data: urlData } = await supabase.storage
          .from("envelopes")
          .createSignedUrl(envelope.final_file_path, 3600); // 1h
        signedFileUrl = urlData?.signedUrl ?? null;
      }

      setSignatureStatus({ signers, allSigned, signedFileUrl });
    } catch (error) {
      console.error("Erro ao verificar status:", error);
    } finally {
      setIsLoadingSignatures(false);
    }
  };

  const handleDownload = () => {
    if (generatedBlob) {
      downloadContractPDF(generatedBlob, formData.clientName);
    }
  };

  const handleNewContract = () => {
    setShowSuccessDialog(false);
    setGeneratedBlob(null);
    setFormData(defaultFormData);
    setEditableClauses(getDefaultEditableClauses());
    setZapSignSent(false);
    setLastGeneratedPdfUrl(null);
  };

  const handleContractClick = async (contract: SavedContract) => {
    setShowContractDialog(true);
    setSignatureStatus(null);

    // Always refetch the contract to avoid stale history list data
    const fresh = await fetchContractById(contract.id);
    const effective = fresh || contract;

    setSelectedContract(effective);
    setHistoryZapSignSent(!!effective.envelope_id || !!effective.zapsign_sent_at);

    // Check current signature status — prefer internal envelope, fall back to legacy ZapSign
    if (effective.envelope_id) {
      await checkSignatureStatus(effective.envelope_id);
    }
  };

  const handleDeleteContract = async () => {
    if (!selectedContract || !canDeleteContracts) return;
    
    const confirmDelete = window.confirm(
      `Tem certeza que deseja excluir o contrato de ${selectedContract.client_name}? Esta ação não pode ser desfeita.`
    );
    
    if (!confirmDelete) return;
    
    setIsDeleting(true);
    try {
      // Delete PDF from storage if exists
      if (selectedContract.pdf_url) {
        const urlParts = selectedContract.pdf_url.split("/");
        const fileName = urlParts.slice(-2).join("/"); // "contracts/filename.pdf"
        await supabase.storage.from("contract-pdfs").remove([fileName]);
      }
      
      // Delete from database
      const { error } = await supabase
        .from("generated_contracts")
        .delete()
        .eq("id", selectedContract.id);
      
      if (error) throw error;
      
      toast.success("Contrato excluído com sucesso!");
      setShowContractDialog(false);
      setSelectedContract(null);
      loadContracts();
    } catch (error) {
      console.error("Erro ao excluir contrato:", error);
      toast.error("Erro ao excluir contrato. Tente novamente.");
    } finally {
      setIsDeleting(false);
    }
  };

  const handleViewPDF = () => {
    if (selectedContract?.pdf_url) {
      window.open(selectedContract.pdf_url, "_blank");
    } else {
      toast.error("PDF não disponível para este contrato");
    }
  };

  const handleDownloadFromHistory = () => {
    if (selectedContract?.pdf_url) {
      const link = document.createElement("a");
      link.href = selectedContract.pdf_url;
      link.download = `contrato-${selectedContract.client_name}.pdf`;
      link.target = "_blank";
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
    } else {
      toast.error("PDF não disponível para este contrato");
    }
  };

  const handleDuplicateContract = () => {
    if (!selectedContract) return;
    
    // Parse address parts from saved address if available
    // Address format: "Rua, nº 123, Bairro, Cidade - UF, CEP 00000-000"
    const addressParts = lerEnderecoDoContrato(selectedContract.client_address);
    
    // Pre-fill form with all client and legal rep data, but clear contract/payment details
    setFormData({
      // Company/Client data - all filled
      clientName: selectedContract.client_name || "",
      clientDocument: selectedContract.client_document || "",
      clientCep: addressParts.cep,
      clientStreet: addressParts.street,
      clientNumber: addressParts.number,
      clientComplement: addressParts.complement,
      clientNeighborhood: addressParts.neighborhood,
      clientCity: addressParts.city,
      clientState: addressParts.state,
      clientEmail: selectedContract.client_email || "",
      clientPhone: selectedContract.client_phone || "",
      
      // Legal representative data - all filled
      legalRepName: selectedContract.legal_rep_name || "",
      legalRepCpf: selectedContract.legal_rep_cpf || "",
      legalRepRg: selectedContract.legal_rep_rg || "",
      legalRepMaritalStatus: estadoCivilDoFormulario(selectedContract.legal_rep_marital_status),
      legalRepNationality: selectedContract.legal_rep_nationality || "brasileiro(a)",
      legalRepProfession: selectedContract.legal_rep_profession || "",
      
      // Contract data - EMPTY for user to fill new values
      productId: "",
      contractValue: 0,
      paymentMethod: "pix",
      installments: 1,
      isRecurring: false,
      dueDay: undefined,
      startDate: new Date(),
    });
    
    setShowContractDialog(false);
    setShowHistory(false);
    toast.success("Dados do cliente e responsável legal carregados. Preencha os dados do contrato.");
  };

  const handleEditContract = () => {
    if (!selectedContract) return;
    
    // Store the contract ID and envelope_id (or legacy zapsign token) for editing mode
    setEditingContractId(selectedContract.id);
    setEditingOldZapSignToken(selectedContract.envelope_id || selectedContract.zapsign_document_token || null);
    
    // Parse address parts from saved address if available
    const addressParts = lerEnderecoDoContrato(selectedContract.client_address);
    
    // Pre-fill form with ALL contract data for editing
    setFormData({
      clientName: selectedContract.client_name || "",
      clientDocument: selectedContract.client_document || "",
      clientCep: addressParts.cep,
      clientStreet: addressParts.street,
      clientNumber: addressParts.number,
      clientComplement: addressParts.complement,
      clientNeighborhood: addressParts.neighborhood,
      clientCity: addressParts.city,
      clientState: addressParts.state,
      clientEmail: selectedContract.client_email || "",
      clientPhone: selectedContract.client_phone || "",
      legalRepName: selectedContract.legal_rep_name || "",
      legalRepCpf: selectedContract.legal_rep_cpf || "",
      legalRepRg: selectedContract.legal_rep_rg || "",
      legalRepMaritalStatus: estadoCivilDoFormulario(selectedContract.legal_rep_marital_status),
      legalRepNationality: selectedContract.legal_rep_nationality || "brasileiro(a)",
      legalRepProfession: selectedContract.legal_rep_profession || "",
      // Contract data - ALL filled for editing
      productId: selectedContract.product_id || "",
      contractValue: selectedContract.contract_value || 0,
      paymentMethod: (selectedContract.payment_method as "card" | "pix" | "boleto") || "pix",
      installments: selectedContract.installments || 1,
      isRecurring: selectedContract.is_recurring || false,
      // due_date é DATA ISO (yyyy-mm-dd): parseInt pegava o ANO ("Vencimento: todo dia 2032")
      dueDay: selectedContract.due_date ? new Date(selectedContract.due_date + "T12:00:00").getDate() : undefined,
      startDate: selectedContract.start_date ? parseDateLocal(selectedContract.start_date) : new Date(),
    });
    
    // Restore saved clauses snapshot if available, otherwise use current template
    if (selectedContract.clauses_snapshot && Array.isArray(selectedContract.clauses_snapshot)) {
      const snapshot = selectedContract.clauses_snapshot as Array<{
        id: string;
        title: string;
        content: string;
        isDynamic?: boolean;
      }>;
      setEditableClauses(
        snapshot.map((c) => ({
          id: c.id,
          title: c.title,
          content: c.content,
          originalContent: c.content,
          isDynamic: c.isDynamic,
        }))
      );
    }

    setShowContractDialog(false);
    setShowHistory(false);
    
    const hasEnvelope = !!selectedContract.envelope_id || !!selectedContract.zapsign_document_token;
    toast.success(
      hasEnvelope
        ? "Contrato carregado para edição. Ao gerar o novo PDF, o envelope anterior será cancelado."
        : "Contrato carregado para edição. Faça as alterações necessárias e gere um novo PDF."
    );
  };

  const getPaymentMethodLabel = (method: string) => {
    const labels: Record<string, string> = {
      card: "Cartão",
      pix: "PIX",
      boleto: "Boleto",
    };
    // Check if it's a known payment method
    if (labels[method]) {
      return labels[method];
    }
    // Check if it's a UUID (invalid/legacy data) - show "Não informado"
    const isUUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(method);
    if (isUUID) {
      return "Não informado";
    }
    return method || "Não informado";
  };

  return (
    <div className="min-h-screen bg-background overflow-x-hidden">
      {/* Header */}
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-4">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => navigate("/onboarding-tasks")}
              >
                <Home className="h-5 w-5" />
              </Button>
              <div>
                <h1 className="text-xl font-bold flex items-center gap-2">
                  <FileText className="h-5 w-5 text-primary" />
                  Gerador de Contratos
                </h1>
                <p className="text-sm text-muted-foreground">
                  Gere contratos profissionais com valores por extenso
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1 sm:gap-2 flex-wrap justify-end">
              {canEditTemplate && (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setShowTemplateEditor(true)}
                  title="Editar Template Padrão"
                >
                  <Settings className="h-5 w-5" />
                </Button>
              )}
              {editingContractId && !showHistory && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setEditingContractId(null);
                    setEditingOldZapSignToken(null);
                    setFormData(defaultFormData);
                    toast.info("Modo edição cancelado. Você pode criar um novo contrato.");
                  }}
                  className="text-destructive hover:text-destructive gap-1"
                >
                  <XCircle className="h-4 w-4" />
                  Cancelar Edição
                </Button>
              )}
              <Button
                variant="outline"
                onClick={() => {
                  if (showHistory) {
                    // Going to "Novo Contrato" - clear editing state
                    setEditingContractId(null);
                    setEditingOldZapSignToken(null);
                    setFormData(defaultFormData);
                  }
                  setShowHistory(!showHistory);
                }}
                className="gap-1 sm:gap-2 text-xs sm:text-sm px-2 sm:px-3"
              >
                <History className="h-4 w-4" />
                <span className="hidden sm:inline">{showHistory ? "Novo Contrato" : "Contratos"}</span>
              </Button>
              {(currentUserEmail === CEO_EMAIL || currentUserEmail === "yasmim@universidadevendas.com.br") && (
                <Button
                  variant="outline"
                  onClick={() => navigate("/contratos/colaboradores")}
                  className="gap-1 sm:gap-2 text-xs sm:text-sm px-2 sm:px-3"
                >
                  <FileText className="h-4 w-4" />
                  <span className="hidden sm:inline">Colaboradores</span>
                </Button>
              )}
              <Button
                variant="outline"
                onClick={() => navigate("/distrato")}
                className="gap-1 sm:gap-2 text-xs sm:text-sm px-2 sm:px-3"
              >
                <FileText className="h-4 w-4" />
                <span className="hidden sm:inline">Distrato</span>
              </Button>
              <Button
                variant="outline"
                onClick={() => navigate("/distratos")}
                className="gap-1 sm:gap-2 text-xs sm:text-sm px-2 sm:px-3"
              >
                <FileText className="h-4 w-4" />
                <span className="hidden sm:inline">Histórico Distratos</span>
              </Button>
            </div>
          </div>
        </div>
      </header>

      {/* Template Editor Dialog - Only for Fabrício */}
      <TemplateEditorDialog
        open={showTemplateEditor}
        onOpenChange={setShowTemplateEditor}
        onSave={loadSavedTemplateClauses}
      />

      {/* Content */}
      <main className="container mx-auto px-4 py-6">
        {showHistory ? (
          // History View
          <div className="space-y-4">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <h2 className="text-lg font-semibold">Contratos Gerados</h2>
              <Button variant="ghost" size="sm" onClick={loadContracts} disabled={loadingHistory}>
                <RefreshCw className={`h-4 w-4 mr-2 ${loadingHistory ? "animate-spin" : ""}`} />
                Atualizar
              </Button>
            </div>
            
            {/* Filters */}
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Buscar por razão social..."
                  value={historySearchClient}
                  onChange={(e) => setHistorySearchClient(e.target.value)}
                  className="pl-9"
                />
              </div>
              <Select value={historyFilterService} onValueChange={setHistoryFilterService}>
                <SelectTrigger className="w-full sm:w-[180px]">
                  <SelectValue placeholder="Filtrar por serviço" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos os serviços</SelectItem>
                  {Array.from(new Set(savedContracts.map(c => c.product_name))).sort().map((productName) => (
                    <SelectItem key={productName} value={productName}>
                      {productName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select value={historyFilterSignStatus} onValueChange={setHistoryFilterSignStatus}>
                <SelectTrigger className="w-full sm:w-[180px]">
                  <SelectValue placeholder="Status assinatura" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">Todos os status</SelectItem>
                  <SelectItem value="signed">✅ Assinados</SelectItem>
                  <SelectItem value="in_progress">🔄 Em andamento</SelectItem>
                  <SelectItem value="pending">⏳ Pendentes</SelectItem>
                  <SelectItem value="not_sent">Não enviados</SelectItem>
                </SelectContent>
              </Select>
            </div>
            
            {savedContracts.length === 0 ? (
              <Card>
                <CardContent className="py-12 text-center text-muted-foreground">
                  <FileText className="h-12 w-12 mx-auto mb-4 opacity-50" />
                  <p>Nenhum contrato gerado ainda.</p>
                  <Button 
                    variant="link" 
                    onClick={() => setShowHistory(false)}
                    className="mt-2"
                  >
                    Gerar primeiro contrato
                  </Button>
                </CardContent>
              </Card>
            ) : (
              (() => {
                // Filter contracts first (applies across all pages)
                const filteredContracts = savedContracts.filter((contract) => {
                  const matchesClient = historySearchClient === "" || 
                    contract.client_name.toLowerCase().includes(historySearchClient.toLowerCase());
                  const matchesService = historyFilterService === "all" || 
                    contract.product_name === historyFilterService;
                  
                  let matchesSignStatus = true;
                  if (historyFilterSignStatus === "signed") {
                    matchesSignStatus = !!contract.zapsign_sent_at && 
                      Array.isArray(contract.zapsign_signers) && 
                      (contract.zapsign_signers as any[]).every((s: any) => s.status === "signed");
                  } else if (historyFilterSignStatus === "in_progress") {
                    matchesSignStatus = !!contract.zapsign_sent_at && 
                      Array.isArray(contract.zapsign_signers) && 
                      (contract.zapsign_signers as any[]).some((s: any) => s.status === "signed") &&
                      !(contract.zapsign_signers as any[]).every((s: any) => s.status === "signed");
                  } else if (historyFilterSignStatus === "pending") {
                    matchesSignStatus = !!contract.zapsign_sent_at && 
                      Array.isArray(contract.zapsign_signers) && 
                      !(contract.zapsign_signers as any[]).some((s: any) => s.status === "signed");
                  } else if (historyFilterSignStatus === "not_sent") {
                    matchesSignStatus = !contract.zapsign_sent_at;
                  }
                  
                  return matchesClient && matchesService && matchesSignStatus;
                });
                
                // Pagination logic
                const totalPages = Math.ceil(filteredContracts.length / contractsPerPage);
                const startIndex = (historyCurrentPage - 1) * contractsPerPage;
                const paginatedContracts = filteredContracts.slice(startIndex, startIndex + contractsPerPage);
                
                // Reset to page 1 if current page exceeds total pages (e.g., after filtering)
                if (historyCurrentPage > totalPages && totalPages > 0) {
                  setHistoryCurrentPage(1);
                }
                
                return (
                  <div className="space-y-4">
                    {/* Results count */}
                    <p className="text-sm text-muted-foreground">
                      Exibindo {paginatedContracts.length} de {filteredContracts.length} contratos
                      {filteredContracts.length !== savedContracts.length && ` (${savedContracts.length} total)`}
                    </p>
                    
                    {/* Contracts grid */}
                    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                      {paginatedContracts.map((contract) => (
                        <Card 
                          key={contract.id} 
                          className="hover:shadow-md transition-shadow cursor-pointer"
                          onClick={() => handleContractClick(contract)}
                        >
                          <CardHeader className="pb-2">
                            <div className="flex items-start justify-between">
                              <CardTitle className="text-base font-medium line-clamp-1">
                                {contract.client_name}
                              </CardTitle>
                              <div className="flex gap-1 flex-wrap">
                                {contract.pdf_url && (
                                  <Badge variant="default" className="text-xs bg-green-600">
                                    PDF
                                  </Badge>
                                )}
                                {contract.is_recurring && (
                                  <Badge variant="secondary" className="text-xs">
                                    Recorrente
                                  </Badge>
                                )}
                                {(contract.zapsign_sent_at || contract.envelope_id) && (() => {
                                  // Contratos novos (sistema interno): usa envelope_status
                                  if (contract.envelope_id) {
                                    const st = contract.envelope_status;
                                    if (st === "completed") return (
                                      <Badge variant="outline" className="text-xs border-green-500 text-green-700 bg-green-50">✅ Assinado</Badge>
                                    );
                                    if (st === "partially_signed") return (
                                      <Badge variant="outline" className="text-xs border-blue-500 text-blue-700 bg-blue-50">🔄 Em andamento</Badge>
                                    );
                                    if (st === "cancelled") return (
                                      <Badge variant="outline" className="text-xs border-red-400 text-red-600 bg-red-50">❌ Cancelado</Badge>
                                    );
                                    return (
                                      <Badge variant="outline" className="text-xs border-yellow-500 text-yellow-700 bg-yellow-50">⏳ Pendente</Badge>
                                    );
                                  }
                                  // Contratos legados (ZapSign): usa zapsign_signers
                                  const signers = Array.isArray(contract.zapsign_signers) ? contract.zapsign_signers as any[] : [];
                                  const allSigned = signers.length > 0 && signers.every((s: any) => s.status === "signed");
                                  const someSigned = signers.some((s: any) => s.status === "signed");
                                  if (allSigned) return (
                                    <Badge variant="outline" className="text-xs border-green-500 text-green-700 bg-green-50">✅ Assinado</Badge>
                                  );
                                  if (someSigned) return (
                                    <Badge variant="outline" className="text-xs border-blue-500 text-blue-700 bg-blue-50">🔄 Em andamento</Badge>
                                  );
                                  return (
                                    <Badge variant="outline" className="text-xs border-yellow-500 text-yellow-700 bg-yellow-50">⏳ Pendente</Badge>
                                  );
                                })()}
                              </div>
                            </div>
                            <p className="text-xs text-muted-foreground">
                              {contract.client_document}
                            </p>
                          </CardHeader>
                          <CardContent className="space-y-3">
                            <div>
                              <p className="text-sm font-medium text-primary">
                                {contract.product_name}
                              </p>
                            </div>
                            
                            <div className="flex items-center gap-4 text-sm text-muted-foreground">
                              <span className="flex items-center gap-1">
                                <DollarSign className="h-3 w-3" />
                                {formatCurrencyBR(contract.contract_value)}
                              </span>
                              <span>
                                {contract.is_recurring 
                                  ? "Mensal" 
                                  : `${contract.installments}x`}
                              </span>
                            </div>
                            
                            <Separator />
                            
                            <div className="flex items-center justify-between text-xs text-muted-foreground">
                              <span className="flex items-center gap-1">
                                <Calendar className="h-3 w-3" />
                                {format(new Date(contract.created_at), "dd/MM/yyyy HH:mm", { locale: ptBR })}
                              </span>
                              <Badge variant="outline" className="text-xs">
                                {getPaymentMethodLabel(contract.payment_method)}
                              </Badge>
                            </div>
                          </CardContent>
                        </Card>
                      ))}
                    </div>
                    
                    {/* Pagination controls */}
                    {totalPages > 1 && (
                      <div className="flex items-center justify-center gap-2 pt-4">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setHistoryCurrentPage(p => Math.max(1, p - 1))}
                          disabled={historyCurrentPage === 1}
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </Button>
                        <div className="flex items-center gap-1">
                          {Array.from({ length: totalPages }, (_, i) => i + 1)
                            .filter(page => {
                              // Show first, last, current, and adjacent pages
                              return page === 1 || 
                                     page === totalPages || 
                                     Math.abs(page - historyCurrentPage) <= 1;
                            })
                            .map((page, idx, arr) => (
                              <span key={page} className="flex items-center">
                                {idx > 0 && arr[idx - 1] !== page - 1 && (
                                  <span className="px-2 text-muted-foreground">...</span>
                                )}
                                <Button
                                  variant={historyCurrentPage === page ? "default" : "outline"}
                                  size="sm"
                                  className="w-8 h-8 p-0"
                                  onClick={() => setHistoryCurrentPage(page)}
                                >
                                  {page}
                                </Button>
                              </span>
                            ))}
                        </div>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setHistoryCurrentPage(p => Math.min(totalPages, p + 1))}
                          disabled={historyCurrentPage === totalPages}
                        >
                          <ChevronRight className="h-4 w-4" />
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })()
            )}
          </div>
        ) : (
          // Form View
          <div className="space-y-6">
            {/* Edit Mode Banner */}
            {editingContractId && (
              <div className="bg-amber-50 border border-amber-200 rounded-lg p-4 flex items-start gap-3">
                <Pencil className="h-5 w-5 text-amber-600 mt-0.5" />
                <div className="flex-1">
                  <h3 className="font-medium text-amber-900">Modo Edição</h3>
                  <p className="text-sm text-amber-700">
                    Você está editando um contrato existente. Ao gerar o novo PDF, o envelope anterior será cancelado
                    e você poderá enviar o novo contrato para assinatura.
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setEditingContractId(null);
                    setEditingOldZapSignToken(null);
                    setFormData(defaultFormData);
                    toast.info("Modo edição cancelado.");
                  }}
                  className="text-amber-600 hover:text-amber-800 hover:bg-amber-100"
                >
                  <XCircle className="h-4 w-4 mr-1" />
                  Cancelar
                </Button>
              </div>
            )}
            
            <div className="grid lg:grid-cols-3 gap-6">
            {/* Form + Clauses Editor - 2 columns */}
            <div className="lg:col-span-2 space-y-6">
              <ContractForm
                formData={formData}
                onChange={setFormData}
                onGenerate={handleGenerate}
                isGenerating={isGenerating}
              />
              
              {/* Clauses Editor */}
              <ClausesEditor
                clauses={editableClauses}
                onChange={setEditableClauses}
              />
            </div>

            {/* Preview - 1 column */}
            <div className="lg:col-span-1">
              <div className="sticky top-6">
                <ContractPreview formData={formData} />
              </div>
            </div>
          </div>
          </div>
        )}
      </main>

      {/* Success Dialog */}
      <Dialog open={showSuccessDialog} onOpenChange={setShowSuccessDialog}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-green-500" />
              {wasEditMode ? "Contrato Atualizado com Sucesso!" : "Contrato Gerado com Sucesso!"}
            </DialogTitle>
            <DialogDescription>
              {wasEditMode
                ? "O contrato foi atualizado e o envelope anterior foi cancelado. Você pode baixá-lo ou enviar para nova assinatura digital."
                : "O contrato foi gerado e salvo no histórico. Você pode baixá-lo ou enviar para assinatura digital."
              }
            </DialogDescription>
          </DialogHeader>
          
          {/* ZapSign Integration Section */}
          <div className="space-y-4 py-2">
            <Separator />
            <div className="space-y-3">
              <h4 className="text-sm font-medium flex items-center gap-2">
                <Send className="h-4 w-4 text-primary" />
                Enviar para Assinatura Digital
              </h4>
              
              {zapSignSent ? (
                <div className="bg-green-50 border border-green-200 rounded-lg p-3 text-sm text-green-800">
                  <CheckCircle2 className="h-4 w-4 inline mr-2" />
                  Contrato enviado! Os signatários receberão um e-mail com o link para assinatura.
                </div>
              ) : (
                <>
                  <div className="text-xs text-muted-foreground space-y-1">
                    <p><strong>Contratada:</strong> {COMPANY_SIGNER_EMAIL}</p>
                    <p><strong>Contratante:</strong> {formData.clientEmail || "e-mail não informado"}</p>
                  </div>
                  
                  {renderAttachmentPicker()}

                  <Button
                    onClick={handleSendToEnvelope}
                    disabled={isSendingToZapSign || !formData.clientEmail}
                    className="w-full"
                    variant="secondary"
                  >
                    {isSendingToZapSign ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        Enviando...
                      </>
                    ) : (
                      <>
                        <Send className="h-4 w-4 mr-2" />
                        Enviar para Assinatura
                      </>
                    )}
                  </Button>
                  
                  {!formData.clientEmail && (
                    <p className="text-xs text-destructive">
                      E-mail do cliente não informado no formulário.
                    </p>
                  )}
                </>
              )}
            </div>
            <Separator />
          </div>
          
          <DialogFooter className="flex-col sm:flex-row gap-2">
            <Button variant="outline" onClick={handleNewContract} className="flex-1">
              Novo Contrato
            </Button>
            <Button onClick={handleDownload} className="flex-1">
              <Download className="h-4 w-4 mr-2" />
              Baixar PDF
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Contract Details Dialog */}
      <Dialog open={showContractDialog} onOpenChange={setShowContractDialog}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FileText className="h-5 w-5 text-primary" />
              Detalhes do Contrato
            </DialogTitle>
          </DialogHeader>
          
          {selectedContract && (
            <div className="space-y-5">
              {/* Contract Info Grid */}
              <div className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground mb-0.5">Cliente</p>
                  <p className="font-medium">{selectedContract.client_name}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-0.5">Documento</p>
                  <p className="font-medium">{selectedContract.client_document}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-0.5">Produto</p>
                  <p className="font-medium text-primary">{selectedContract.product_name}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-0.5">Valor</p>
                  <p className="font-medium">{formatCurrencyBR(selectedContract.contract_value)}</p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-0.5">Pagamento</p>
                  <p className="font-medium">
                    {selectedContract.is_recurring 
                      ? "Recorrente Mensal" 
                      : `${selectedContract.installments}x`} via {getPaymentMethodLabel(selectedContract.payment_method)}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground mb-0.5">Gerado em</p>
                  <p className="font-medium">
                    {format(new Date(selectedContract.created_at), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })}
                  </p>
                </div>
              </div>
              
              {/* Action Buttons - Grouped in 2 rows */}
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-2">
                  <Button 
                    variant="outline" 
                    onClick={handleEditContract} 
                    className="w-full"
                    size="sm"
                  >
                    <Pencil className="h-4 w-4 mr-2" />
                    Editar
                  </Button>
                  <Button 
                    variant="outline" 
                    onClick={handleDuplicateContract} 
                    className="w-full"
                    size="sm"
                  >
                    <Copy className="h-4 w-4 mr-2" />
                    Duplicar
                  </Button>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Button 
                    variant="outline" 
                    onClick={handleViewPDF} 
                    className="w-full"
                    size="sm"
                    disabled={!selectedContract.pdf_url}
                  >
                    <Eye className="h-4 w-4 mr-2" />
                    Visualizar
                  </Button>
                  <Button 
                    onClick={handleDownloadFromHistory} 
                    className="w-full"
                    size="sm"
                    disabled={!selectedContract.pdf_url}
                  >
                    <Download className="h-4 w-4 mr-2" />
                    Baixar PDF
                  </Button>
                </div>
              </div>
              
              {!selectedContract.pdf_url && (
                <div className="text-center space-y-2">
                  <p className="text-xs text-muted-foreground">
                    Este contrato precisa ser editado para gerar o PDF.
                  </p>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleEditContract}
                  >
                    <Pencil className="h-4 w-4 mr-2" />
                    Editar e Gerar PDF
                  </Button>
                </div>
              )}

              {/* ZapSign Integration Section */}
              {selectedContract.pdf_url && (
                <>
                  <Separator />
                  <div className="space-y-4">
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-medium flex items-center gap-2">
                        <Send className="h-4 w-4 text-primary" />
                        Assinatura Digital
                      </h4>
                      {selectedContract.envelope_id && (
                        <Button
                          variant="ghost"
                          size="sm"
                          onClick={() => checkSignatureStatus(selectedContract.envelope_id!)}
                          disabled={isLoadingSignatures}
                        >
                          <RefreshCw className={`h-3 w-3 ${isLoadingSignatures ? "animate-spin" : ""}`} />
                        </Button>
                      )}
                    </div>
                    
                    {/* Signature Status Display */}
                    {isLoadingSignatures ? (
                      <div className="flex items-center justify-center py-4">
                        <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
                        <span className="ml-2 text-sm text-muted-foreground">Verificando assinaturas...</span>
                      </div>
                    ) : signatureStatus ? (
                      <div className="space-y-3">
                        {/* Signers List */}
                        <div className="space-y-2">
                          {signatureStatus.signers.map((signer, index) => (
                            <div 
                              key={index} 
                              className={`flex items-center justify-between p-3 rounded-lg border ${
                                signer.status === 'signed' 
                                  ? 'bg-green-50 dark:bg-green-950/30 border-green-200 dark:border-green-900' 
                                  : 'bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900'
                              }`}
                            >
                              <div className="flex items-center gap-2">
                                {signer.status === 'signed' ? (
                                  <Check className="h-4 w-4 text-green-600" />
                                ) : (
                                  <Clock className="h-4 w-4 text-amber-600" />
                                )}
                                <div>
                                  <p className="text-sm font-medium">{signer.name}</p>
                                  <p className="text-xs text-muted-foreground">{signer.email}</p>
                                </div>
                              </div>
                              <div className="flex items-center gap-2">
                                {signer.status === 'signed' ? (
                                  <Badge variant="default" className="bg-green-600">
                                    Assinado
                                  </Badge>
                                ) : (
                                  <>
                                    <Badge variant="secondary" className="bg-amber-100 text-amber-800 dark:bg-amber-900 dark:text-amber-200">
                                      Pendente
                                    </Badge>
                                    {signer.id && (
                                      <Button
                                        variant="outline"
                                        size="sm"
                                        className="h-7 text-xs gap-1"
                                        onClick={async () => {
                                          try {
                                            const { data, error } = await supabase.functions.invoke("get-signing-link", {
                                              body: { signer_id: signer.id },
                                            });
                                            if (error) {
                                              // functions.invoke esconde o motivo; lê o corpo da resposta
                                              let msg = error.message || "Erro ao gerar link";
                                              try { const b = await (error as any).context?.json?.(); msg = b?.error || b?.message || msg; } catch { /* corpo não é JSON */ }
                                              throw new Error(msg);
                                            }
                                            const url = data?.data?.signing_url ?? data?.signing_url;
                                            if (!url) throw new Error("Link não retornado pela função");
                                            // Fallback para ambientes onde clipboard API não funciona
                                            try {
                                              await navigator.clipboard.writeText(url);
                                            } catch {
                                              const el = document.createElement("textarea");
                                              el.value = url;
                                              el.style.position = "fixed";
                                              el.style.opacity = "0";
                                              document.body.appendChild(el);
                                              el.select();
                                              document.execCommand("copy");
                                              document.body.removeChild(el);
                                            }
                                            toast.success(`Link copiado para ${signer.name}!`, { description: url });
                                          } catch (e: any) {
                                            toast.error(e.message || "Erro ao copiar link");
                                          }
                                        }}
                                      >
                                        <Copy className="h-3 w-3" />
                                        Copiar link
                                      </Button>
                                    )}
                                  </>
                                )}
                              </div>
                            </div>
                          ))}
                        </div>
                        
                        {/* All Signed - Download Button */}
                        {signatureStatus.allSigned && signatureStatus.signedFileUrl && (
                          <div className="bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-900 rounded-lg p-4">
                            <div className="flex items-center gap-2 mb-3">
                              <CheckCircle2 className="h-5 w-5 text-green-600" />
                              <span className="text-sm font-medium text-green-800 dark:text-green-300">
                                Todas as partes assinaram!
                              </span>
                            </div>
                            <Button
                              onClick={() =>
                                downloadFileFromUrl(
                                  signatureStatus.signedFileUrl!,
                                  `${selectedContract.product_name} - ${selectedContract.client_name}.pdf`
                                )
                              }
                              className="w-full bg-green-600 hover:bg-green-700"
                              size="sm"
                            >
                              <Download className="h-4 w-4 mr-2" />
                              Baixar Contrato Assinado
                            </Button>
                          </div>
                        )}
                      </div>
                    ) : (selectedContract.envelope_id || selectedContract.zapsign_document_token) ? (
                      <div className="text-sm text-muted-foreground text-center py-2">
                        Contrato enviado para assinatura em{" "}
                        {selectedContract.zapsign_sent_at
                          ? format(new Date(selectedContract.zapsign_sent_at), "dd/MM/yyyy 'às' HH:mm", { locale: ptBR })
                          : "data desconhecida"
                        }
                      </div>
                    ) : historyZapSignSent ? (
                      <div className="bg-green-50 dark:bg-green-950/30 border border-green-200 dark:border-green-900 rounded-lg p-3 text-sm text-green-800 dark:text-green-300">
                        <CheckCircle2 className="h-4 w-4 inline mr-2" />
                        Contrato enviado! Os signatários receberão um e-mail.
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div className="text-xs text-muted-foreground space-y-1">
                          <p><strong>Contratada:</strong> {COMPANY_SIGNER_EMAIL}</p>
                          <p><strong>Contratante:</strong> {selectedContract.client_email || "E-mail não informado"}</p>
                        </div>
                        
                        {renderAttachmentPicker()}

                        <Button
                          onClick={handleSendToEnvelopeFromHistory}
                          disabled={isSendingToZapSign || !selectedContract.client_email}
                          className="w-full"
                          size="sm"
                        >
                          {isSendingToZapSign ? (
                            <>
                              <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                              Enviando...
                            </>
                          ) : (
                            <>
                              <Send className="h-4 w-4 mr-2" />
                              Enviar para Assinatura
                            </>
                          )}
                        </Button>
                        
                        {!selectedContract.client_email && (
                          <p className="text-xs text-destructive">
                            E-mail do cliente não foi informado neste contrato.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </>
              )}
              
              {/* Delete Button - Only for Fabrício */}
              {canDeleteContracts && (
                <>
                  <Separator />
                  <Button
                    variant="destructive"
                    onClick={handleDeleteContract}
                    disabled={isDeleting}
                    className="w-full"
                    size="sm"
                  >
                    {isDeleting ? (
                      <>
                        <Loader2 className="h-4 w-4 mr-2 animate-spin" />
                        Excluindo...
                      </>
                    ) : (
                      <>
                        <Trash2 className="h-4 w-4 mr-2" />
                        Excluir Contrato
                      </>
                    )}
                  </Button>
                </>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
