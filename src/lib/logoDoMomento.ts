import padrao from "@/assets/logo-unv-nexus.png";
import natal from "@/assets/logo-unv-nexus-natal.png";

// Logo de Natal (gorro de Papai Noel) até 25/12/2026, pedido do Fabrício em 03/12 (fim antecipado em 04/12).
// A partir de 26/12/2026 volta sozinha pra logo padrão, sem precisar de commit.
export const FIM_NATAL = Date.parse("2026-12-26T00:00:00-03:00");
export const ehNatal = () => Date.now() < FIM_NATAL;
export const logoUnvNexus: string = ehNatal() ? natal : padrao;
