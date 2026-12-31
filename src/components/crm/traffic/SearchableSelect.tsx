import { useState } from "react";
import { Check, ChevronsUpDown } from "lucide-react";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import {
  Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList,
} from "@/components/ui/command";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";

export interface SearchableOption {
  value: string;
  label: string;
}

interface Props {
  value: string;
  onChange: (v: string) => void;
  options: SearchableOption[];
  placeholder?: string;
  emptyText?: string;
  className?: string;
}

export const SearchableSelect = ({
  value, onChange, options, placeholder = "Selecionar…", emptyText = "Nenhum resultado", className,
}: Props) => {
  const [open, setOpen] = useState(false);
  const selected = options.find((o) => o.value === value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          role="combobox"
          title={selected?.label}
          className={cn("h-9 w-full justify-between text-xs font-normal", className)}
        >
          <span className="truncate">{selected ? selected.label : placeholder}</span>
          <ChevronsUpDown className="ml-2 h-3.5 w-3.5 shrink-0 opacity-50" />
        </Button>
      </PopoverTrigger>
      {/* A lista abre na largura do nome mais comprido (até 560px) e o nome quebra em linhas em vez de cortar
          (Fabrício, 31/12/2026: "nos filtros tem que aparecer os nomes completos das campanhas"). */}
      <PopoverContent className="w-max min-w-[max(220px,var(--radix-popover-trigger-width))] max-w-[min(560px,92vw)] p-0" align="start">
        <Command>
          <CommandInput placeholder="Digite para buscar…" className="h-9" />
          <CommandList>
            <CommandEmpty>{emptyText}</CommandEmpty>
            <CommandGroup>
              {options.map((o) => (
                <CommandItem
                  key={o.value}
                  value={o.label}
                  onSelect={() => {
                    onChange(o.value);
                    setOpen(false);
                  }}
                >
                  <Check
                    className={cn(
                      "mr-2 h-4 w-4 shrink-0 self-start mt-0.5",
                      value === o.value ? "opacity-100" : "opacity-0",
                    )}
                  />
                  <span className="min-w-0 whitespace-normal break-words leading-snug">{o.label}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
};
