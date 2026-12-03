import padrao from "@/assets/logo-unv-nexus.png";
import natal from "@/assets/logo-unv-nexus-natal.png";

// Logo de Natal (gorro de Papai Noel) até 06/01/2027, pedido do Fabrício em 03/12/2026.
// A partir de 07/01/2027 volta sozinha pra logo padrão, sem precisar de commit.
export const FIM_NATAL = Date.parse("2027-01-07T00:00:00-03:00");
export const ehNatal = () => Date.now() < FIM_NATAL;
export const logoUnvNexus: string = ehNatal() ? natal : padrao;
