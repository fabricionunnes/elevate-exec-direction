export type OrderStatus = "recebido" | "confirmado" | "em_producao" | "pronto" | "saiu_entrega" | "entregue" | "cancelado";
export type PaymentMethod = "pix" | "dinheiro" | "cartao";
export type Fulfillment = "entrega" | "retirada";

export interface Settings {
  id: 1;
  business_name: string;
  whatsapp: string;
  pix_key: string;
  pix_name: string;
  min_lead_days: number;
  pickup_enabled: boolean;
  pickup_address: string;
  payment_methods: PaymentMethod[];   // formas ligadas no site (Configurações)
  is_open: boolean;
  closed_message: string;
  logo_url: string;
  instagram: string;
  site_url: string;
  hero_title: string;
  hero_subtitle: string;
  /** Só na tabela completa (useSettings(true)); a view pública não traz. */
  review_auto_enabled: boolean;
  review_delay_hours: number;
  review_webhook_url: string;
  review_message: string;
  default_daily_capacity: number;
  cap_entregas: number | null;   // entregas por dia (vazio = sem limite)
  cap_retiradas: number | null;  // retiradas por dia
  /** Casa da Yasmim: ponto de partida das entregas (só na tabela completa). */
  origin_lat: number | null;
  origin_lng: number | null;
  /** Meta de faturamento do mês (R$). 0 = sem meta. */
  monthly_goal: number;
  /** Fatos e regras que a IA usa ao ler prints do WhatsApp. */
  read_order_notes: string;
}

export interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  weight_g: number | null;
  image_url: string | null;
  category: string;
  active: boolean;
  sort_order: number;
  /** pedido mínimo (pão de batata: 4). O preço é por unidade. */
  min_qty?: number;
  /** antecedência mínima em horas (panetone/sobremesa 24, pão 5). 0 = sem prazo próprio. */
  lead_hours?: number;
}

export interface Category {
  id: string;
  name: string;
  sort_order: number;
  active: boolean;
}

export interface DeliveryZone {
  id: string;
  name: string;
  fee: number;
  active: boolean;
  sort_order: number;
  notes: string;
  lat: number | null;
  lng: number | null;
}

export interface DeliveryWindow {
  id: string;
  label: string;
  start_time: string;   // "14:00:00"
  end_time: string;
  weekdays: number[];   // 0=dom … 6=sáb
  min_lead_minutes: number;
  applies_to: "ambos" | "entrega" | "retirada";
  active: boolean;
  sort_order: number;
  max_orders: number | null;   // limite de pedidos nesse horário por dia (null = sem limite)
}
export interface AvailableWindow {
  id: string;
  label: string;
  start_time: string;
  end_time: string;
  min_lead_minutes: number;
  applies_to: string;
  bookable: boolean;
  closes_at: string;
  max_orders: number | null;
  booked: number;
  remaining: number | null;
}

export interface CapacityDay {
  day: string;
  max_units: number;
  is_open: boolean;
  notes: string;
}

export interface Availability {
  day: string;
  max_units: number;
  is_open: boolean;
  booked_units: number;
  remaining: number;
  bookable: boolean;
  order_limit?: number | null;      // limite de entregas/retiradas do dia (availability_for)
  orders_booked?: number;
  orders_remaining?: number | null;
}

export interface Customer {
  id: string;
  name: string;
  phone: string;
  zone_id: string | null;
  address: string;
  reference: string;
  notes: string;
  kind: "lead" | "cliente";
  source: string;
  tags: string[];
  created_at: string;
  lat: number | null;
  lng: number | null;
  geo_address: string | null;
  bairro: string;
}

export interface CustomerStats {
  customer_id: string;
  orders_count: number;
  total_spent: number;
  avg_ticket: number;
  first_order_at: string | null;
  last_order_at: string | null;
  days_since_last: number | null;
}

export interface Order {
  id: string;
  code: string;
  tracking_token: string;
  customer_id: string | null;
  customer_name: string;
  customer_phone: string;
  fulfillment: Fulfillment;
  zone_id: string | null;
  zone_name: string | null;
  address: string;
  reference: string;
  delivery_fee: number;
  scheduled_date: string;
  window_id: string | null;
  window_label: string | null;
  items_total: number;
  addons_total: number;
  total: number;
  origin: "site" | "painel";
  payment_method: PaymentMethod;
  change_for: number | null;
  payment_status: "pendente" | "pago" | "estornado";
  status: OrderStatus;
  notes: string;
  cancel_reason: string | null;
  delivered_at: string | null;
  review_request_due_at: string | null;
  review_request_sent_at: string | null;
  lat: number | null;
  lng: number | null;
  geocoded_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string | null;
  product_name: string;
  unit_price: number;
  qty: number;
  line_total: number;
}

export interface OrderEvent {
  id: string;
  order_id: string;
  status: OrderStatus;
  note: string;
  created_at: string;
}

export interface Review {
  id: string;
  order_id: string;
  customer_id: string | null;
  customer_name: string;
  rating: number;
  comment: string;
  approved: boolean;
  reply: string;
  created_at: string;
}

export interface PublicReview {
  id: string;
  first_name: string;
  rating: number;
  comment: string;
  reply: string;
  created_at: string;
}

export interface Ingredient {
  id: string;
  name: string;
  unit: "g" | "kg" | "ml" | "l" | "un";
  qty_on_hand: number;
  min_qty: number;
  cost_per_unit: number;
  supplier: string;
  active: boolean;
  pack_size: number | null;   // quanto vem em cada embalagem (na unidade do insumo)
  pack_label: string;         // pacote, lata, dúzia…
}

export interface ProductIngredient {
  product_id: string;
  ingredient_id: string;
  qty: number;
}

export interface StockMovement {
  id: string;
  ingredient_id: string;
  type: "entrada" | "saida" | "ajuste" | "producao";
  qty: number;
  unit_cost: number | null;
  total_cost: number | null;
  transaction_id: string | null;
  supplier: string;
  note: string;
  order_id: string | null;
  created_at: string;
}

export interface Transaction {
  id: string;
  type: "receita" | "despesa";
  category: string;
  amount: number;
  occurred_on: string;
  description: string;
  payment_method: string | null;
  order_id: string | null;
  created_at: string;
}

export interface ProductCost {
  product_id: string;
  name: string;
  price: number;
  cost: number;
  margin: number;
  margin_pct: number;
}

export interface TrackedOrder {
  order: Order;
  items: OrderItem[];
  addons?: { name: string; qty: number; line_total: number }[];
  events: OrderEvent[];
  review: { rating: number; comment: string; reply: string } | null;
  settings: { business_name: string; whatsapp: string; pix_key: string; pix_name: string; pickup_address: string };
}

export interface ProductMedia {
  id: string;
  product_id: string;
  kind: "image" | "video";
  url: string;
  poster_url?: string | null;
  sort_order: number;
}

export interface Banner {
  id: string;
  title: string;
  subtitle: string;
  image_url: string;
  media_kind: "image" | "video";
  product_id: string | null;
  link_url: string | null;
  active: boolean;
  sort_order: number;
  starts_at: string | null;
  ends_at: string | null;
}

export interface Poll {
  id: string;
  question: string;
  description: string;
  active: boolean;
  show_results: boolean;
  closes_at: string | null;
  created_at: string;
}
export interface ShoppingItem {
  id: string;
  name: string;
  qty_text: string;
  note: string;
  ingredient_id: string | null;
  done: boolean;
  created_at: string;
}

export interface IngredientNeed {
  ingredient_id: string;
  name: string;
  unit: Ingredient["unit"];
  qty_on_hand: number;
  min_qty: number;
  pack_size: number | null;
  pack_label: string;
  supplier: string;
  cost_per_unit: number;
  needed_14d: number;
  shortage: number;
  packs_to_buy: number | null;
}

export interface PollOption { id: string; poll_id: string; label: string; sort_order: number }
export interface PollResult { poll_id: string; option_id: string; label: string; sort_order: number; votes: number }

/** Sugestão, reclamação ou elogio enviado pelo site ("Fale com a Yas"). */
export interface Feedback {
  id: string;
  kind: "sugestao" | "reclamacao" | "elogio";
  message: string;
  name: string;
  phone: string;
  anonymous: boolean;
  status: "novo" | "lido" | "resolvido";
  notes: string;
  created_at: string;
  read_at: string | null;
  resolved_at: string | null;
}

/** Adicional do pedido (vela, cartão, embalagem presente…), com preço que soma no total. */
export interface Addon {
  id: string;
  name: string;
  description: string;
  price: number;
  max_qty: number;
  product_ids: string[];   // vazio = vale pra qualquer pedido
  active: boolean;
  sort_order: number;
}
export interface OrderAddon {
  id: string;
  order_id: string;
  addon_id: string | null;
  name: string;
  unit_price: number;
  qty: number;
  line_total: number;
}
