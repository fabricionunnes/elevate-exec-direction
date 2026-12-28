import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import {
  ManagerV2,
  isManagerV2Url,
  normalizeManagerV2Status,
  normalizeManagerV2Qr,
} from "./_manager_v2.ts";

// Version tag for debugging deployments
const EVOLUTION_API_FUNC_VERSION = "2026-04-28-mgr-v2";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version',
};

// Route prefixes to try (Evolution API v2.x sometimes uses different base paths)
const ROUTE_PREFIXES = ['', '/api/v1', '/api/v2', '/v1', '/v2'];

function buildHandledEvolutionError(message: string, status: number | undefined, details: any, extra: Record<string, unknown> = {}) {
  const detailsText = JSON.stringify(details || {}).toLowerCase();
  const isUnauthorized = status === 401 || detailsText.includes('unauthorized');
  return {
    success: false,
    error: message,
    errorType: isUnauthorized ? 'STEVO_UNAUTHORIZED' : 'STEVO_API_ERROR',
    userMessage: isUnauthorized
      ? 'A API da STEVO recusou essa chave. Use a API Key/Hash da instância no servidor Evolution, não a chave do Manager V2.'
      : 'Não foi possível completar a chamada na API da STEVO. Confira URL, chave e permissões da instância.',
    status,
    details,
    handled: true,
    _version: EVOLUTION_API_FUNC_VERSION,
    ...extra,
  };
}

function normalizeBaseUrl(input: string) {
  return input.replace(/\/manager\/?$/i, '').replace(/\/+$/g, '');
}

function isStevoManagerV2Url(input?: string | null) {
  return isManagerV2Url(input);
}

function getStevoManagerUrlError(input: string) {
  try {
    const parsed = new URL(input.replace(/\/manager\/?$/i, '').replace(/\/+$/g, ''));
    const hostname = parsed.hostname.toLowerCase();
    if (hostname.startsWith('sm-') && hostname.endsWith('.stevo.chat')) {
      return null;
    }
  } catch {
    return null;
  }
  return null;
}

// Build headers that work across different Evolution/STEVO installs.
// Some expect "apikey", others expect "Authorization: Bearer <key>".
function buildEvolutionHeaders(apiKey: string) {
  return {
    'Content-Type': 'application/json',
    apikey: apiKey,
    Authorization: `Bearer ${apiKey}`,
    'x-api-key': apiKey,
  };
}

function buildEvolutionHeaderVariants(apiKey: string) {
  const contentType = { 'Content-Type': 'application/json' };
  return [
    { name: 'apikey', headers: { ...contentType, apikey: apiKey } },
    { name: 'x-api-key', headers: { ...contentType, 'x-api-key': apiKey } },
    { name: 'authorization-bearer', headers: { ...contentType, Authorization: `Bearer ${apiKey}` } },
    { name: 'authorization-raw', headers: { ...contentType, Authorization: apiKey } },
    { name: 'combined', headers: buildEvolutionHeaders(apiKey) },
  ];
}

function extractInstancesFromPayload(payload: any) {
  const rawInstances = Array.isArray(payload)
    ? payload
    : Array.isArray(payload?.instances)
      ? payload.instances
      : Array.isArray(payload?.data)
        ? payload.data
        : Array.isArray(payload?.data?.instances)
          ? payload.data.instances
          : [];

  return rawInstances.map((inst: any) => ({
    ...inst,
    instanceName: inst.instanceName || inst.name,
    name: inst.name || inst.instanceName,
    connectionStatus: inst.connectionStatus || inst.status || (inst.connected ? 'open' : inst.connected === false ? 'close' : undefined),
    ownerJid: inst.ownerJid || inst.jid,
    profileName: inst.profileName || inst.name || inst.instanceName,
    number: inst.number || (inst.ownerJid || inst.jid ? String(inst.ownerJid || inst.jid).split('@')[0] : undefined),
    token: inst.token || inst.apikey,
  })).filter((inst: any) => inst.instanceName || inst.name);
}

function normalizeInstanceKey(value?: string | null) {
  return String(value || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[\s_]+/g, '-')
    .replace(/[^a-z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function normalizeGroupPhone(groupId?: string | null) {
  return String(groupId || '').replace(/@g\.us$/i, '').trim();
}

function mapFetchedGroups(data: any) {
  // Support multiple response shapes:
  //   Evolution: array of { id, subject, creation }
  //   Evolution wrapped: { groups: [...] }
  //   Manager V2: array of { ID, Name/Subject } OR { data: [...] }
  const rawGroups = Array.isArray(data)
    ? data
    : Array.isArray(data?.groups)
      ? data.groups
      : Array.isArray(data?.data)
        ? data.data
        : [];

  return rawGroups
    .map((group: any) => ({
      id: group.id || group.ID || group.jid || group.JID || group.groupId,
      subject: group.subject || group.Subject || group.name || group.Name || group.groupName || null,
      creation: group.creation || group.Creation,
    }))
    .filter((group: any) => group.id && group.subject);  // only keep groups with a real name
}

async function fetchGroupsFromInstance(apiBaseUrl: string, apiHeaders: HeadersInit, instanceName: string) {
  const endpoints = [
    `/group/fetchAllGroups/${encodeURIComponent(instanceName)}?getParticipants=false`,
    `/group/list/${encodeURIComponent(instanceName)}`,
    `/chat/fetchGroups/${encodeURIComponent(instanceName)}`,
  ];

  let lastRes: Response | null = null;
  let lastData: any = null;

  for (const endpoint of endpoints) {
    const controller = new AbortController();
    // fetchAllGroups leva ~22s numa conta com muitos grupos — com 8s ele abortava
    // sempre, caía nos endpoints seguintes (que não existem) e devolvia 404.
    const timer = setTimeout(() => controller.abort(), 60000);
    try {
      const response = await fetch(`${apiBaseUrl}${endpoint}`, {
        method: 'GET',
        headers: apiHeaders,
        signal: controller.signal,
      });

      lastRes = response;
      const rawText = await response.text();
      try {
        lastData = rawText ? JSON.parse(rawText) : null;
      } catch {
        lastData = { error: 'Invalid JSON from Evolution API', raw: rawText.slice(0, 200) };
      }

      if (response.ok && (Array.isArray(lastData) || Array.isArray(lastData?.groups))) {
        console.log(`[evolution-api] fetchGroups succeeded with endpoint: ${endpoint}`);
        break;
      }

      console.log(`[evolution-api] fetchGroups failed with endpoint ${endpoint}: ${response.status}`);
    } catch (err) {
      console.error(`[evolution-api] fetchGroups network error for ${endpoint}:`, err);
      lastData = { error: `Network error: ${String(err)}` };
    } finally {
      clearTimeout(timer);
    }
  }

  return { lastRes, lastData };
}

async function getStaffByUserId(supabaseService: any, userId: string) {
  const { data: staff } = await supabaseService
    .from('onboarding_staff')
    .select('id, role')
    .eq('user_id', userId)
    .eq('is_active', true)
    .maybeSingle();

  return staff;
}

async function userCanViewWhatsAppInstance(supabaseService: any, userId: string, instanceId: string) {
  const staff = await getStaffByUserId(supabaseService, userId);

  if (!staff) return false;
  if (String(staff.role || '').toLowerCase() === 'master') return true;

  const { data: access } = await supabaseService
    .from('whatsapp_instance_access')
    .select('id')
    .eq('staff_id', staff.id)
    .eq('instance_id', instanceId)
    .eq('can_view', true)
    .maybeSingle();

  return !!access;
}

async function syncGroupsToConversations(supabaseService: any, instanceId: string, groupsPayload: any) {
  const groups = mapFetchedGroups(groupsPayload)
    .map((group: any) => ({
      instanceId,
      phone: normalizeGroupPhone(group.id),
      name: group.subject,
      createdAt: group.creation
        ? new Date(group.creation * 1000).toISOString()
        : new Date().toISOString(),
    }))
    .filter((group: any) => group.phone);

  if (groups.length === 0) {
    return {
      groupsFound: 0,
      contactsInserted: 0,
      contactsUpdated: 0,
      conversationsInserted: 0,
    };
  }

  const uniquePhones = Array.from(new Set(groups.map((group: any) => group.phone)));
  const { data: existingContacts, error: contactsError } = await supabaseService
    .from('crm_whatsapp_contacts')
    .select('id, phone, name')
    .in('phone', uniquePhones);

  if (contactsError) throw contactsError;

  const contactMap = new Map<string, any>((existingContacts || []).map((contact: any) => [contact.phone, contact]));

  const contactsToInsert = groups
    .filter((group: any) => !contactMap.has(group.phone))
    .map((group: any) => ({
      phone: group.phone,
      name: group.name,
    }));

  let contactsInserted = 0;
  if (contactsToInsert.length > 0) {
    const { data: insertedContacts, error: insertContactsError } = await supabaseService
      .from('crm_whatsapp_contacts')
      .insert(contactsToInsert)
      .select('id, phone, name');

    if (insertContactsError) throw insertContactsError;

    contactsInserted = (insertedContacts || []).length;
    (insertedContacts || []).forEach((contact: any) => contactMap.set(contact.phone, contact));
  }

  const contactsToRename = groups.filter((group: any) => {
    const existingContact = contactMap.get(group.phone);
    if (!existingContact || !group.name) return false;
    // Update if: name is still the phone number, or name is "Grupo sem nome", or name differs from group subject
    const nameIsUnresolved = existingContact.name === existingContact.phone || existingContact.name === 'Grupo sem nome';
    return nameIsUnresolved && existingContact.name !== group.name;
  });

  if (contactsToRename.length > 0) {
    await Promise.all(
      contactsToRename.map((group: any) =>
        supabaseService
          .from('crm_whatsapp_contacts')
          .update({ name: group.name })
          .eq('id', contactMap.get(group.phone)?.id)
      )
    );
  }

  const contactIds = Array.from(new Set(groups.map((group: any) => contactMap.get(group.phone)?.id).filter(Boolean)));
  if (contactIds.length === 0) {
    return {
      groupsFound: groups.length,
      contactsInserted,
      contactsUpdated: contactsToRename.length,
      conversationsInserted: 0,
    };
  }

  const { data: existingConversations, error: conversationsError } = await supabaseService
    .from('crm_whatsapp_conversations')
    .select('id, instance_id, contact_id')
    .eq('instance_id', instanceId)
    .in('contact_id', contactIds);

  if (conversationsError) throw conversationsError;

  const existingConversationKeys = new Set(
    (existingConversations || []).map((conversation: any) => `${conversation.instance_id}:${conversation.contact_id}`)
  );

  const conversationsToInsert = groups
    .map((group: any) => ({
      instance_id: group.instanceId,
      contact_id: contactMap.get(group.phone)?.id,
      status: 'open',
      last_message: '[Grupo sincronizado]',
      last_message_at: group.createdAt,
    }))
    .filter(
      (conversation: any) =>
        conversation.contact_id &&
        !existingConversationKeys.has(`${conversation.instance_id}:${conversation.contact_id}`)
    );

  let conversationsInserted = 0;
  if (conversationsToInsert.length > 0) {
    const { error: insertConversationsError } = await supabaseService
      .from('crm_whatsapp_conversations')
      .insert(conversationsToInsert);

    if (insertConversationsError) throw insertConversationsError;
    conversationsInserted = conversationsToInsert.length;
  }

  return {
    groupsFound: groups.length,
    contactsInserted,
    contactsUpdated: contactsToRename.length,
    conversationsInserted,
  };
}

Deno.serve(async (req) => {
  console.log(`[evolution-api] Version: ${EVOLUTION_API_FUNC_VERSION}`);

  // Handle CORS preflight requests
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const EVOLUTION_API_URL = Deno.env.get('EVOLUTION_API_URL');
    const EVOLUTION_API_KEY = Deno.env.get('EVOLUTION_API_KEY');

    if (!EVOLUTION_API_URL || !EVOLUTION_API_KEY) {
      console.error('Evolution API credentials not configured');
      return new Response(
        JSON.stringify({ error: 'Evolution API credentials not configured' }),
        { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // IMPORTANT:
    // Some installs expose the web UI under "/manager" (e.g. http://host:8080/manager),
    // but the HTTP API base should be http://host:8080.
    // To avoid misconfiguration breaking everything, normalize the base URL here.
    const evolutionBaseUrl = normalizeBaseUrl(EVOLUTION_API_URL);

    if (evolutionBaseUrl !== EVOLUTION_API_URL) {
      console.log(`[evolution-api] Normalized EVOLUTION_API_URL from "${EVOLUTION_API_URL}" to "${evolutionBaseUrl}"`);
    }

    // Validate JWT
    const authHeader = req.headers.get('Authorization');
    if (!authHeader?.startsWith('Bearer ')) {
      return new Response(
        JSON.stringify({ error: 'Unauthorized' }),
        { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const token = authHeader.replace('Bearer ', '');

    const supabase = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_ANON_KEY')!,
      { global: { headers: { Authorization: authHeader } } }
    );

    // Try getClaims first (fast, no network call), fallback to getUser
    let userId: string | undefined;
    try {
      const { data: claimsData, error: claimsError } = await supabase.auth.getClaims(token);
      if (!claimsError && claimsData?.claims?.sub) {
        userId = claimsData.claims.sub as string;
      }
    } catch (e) {
      console.warn('[evolution-api] getClaims failed, trying getUser fallback:', e);
    }

    if (!userId) {
      // Fallback to getUser (handles token refresh edge cases)
      const { data: userData, error: userError } = await supabase.auth.getUser(token);
      if (userError || !userData?.user) {
        console.error('[evolution-api] Auth failed (both getClaims and getUser):', userError?.message);
        return new Response(
          JSON.stringify({ error: 'Unauthorized' }),
          { status: 401, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }
      userId = userData.user.id;
    }

    const user = { id: userId };

    const url = new URL(req.url);
    // Action can come from query param OR from body (frontend sends in body)
    let action = url.searchParams.get('action');

    const evolutionHeaders = buildEvolutionHeaders(EVOLUTION_API_KEY);
    const supabaseService = createClient(
      Deno.env.get('SUPABASE_URL')!,
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
    );

    const resolveEvolutionCredentials = async (instanceName?: string) => {
      // Detect if the global EVOLUTION_API_URL is a Manager V2 (stevo.chat) URL
      const globalProviderType: 'evolution' | 'manager_v2' = isManagerV2Url(evolutionBaseUrl)
        ? 'manager_v2'
        : 'evolution';
      const defaultTarget = {
        baseUrl: evolutionBaseUrl,
        headers: evolutionHeaders,
        apiKey: EVOLUTION_API_KEY,
        providerType: globalProviderType,
        source: 'global-env',
      };

      try {
        const { data: configuredInstances, error: configuredInstancesError } = await supabaseService
          .from('whatsapp_instances')
          .select('instance_name, api_url, api_key, provider_type')
          .not('api_url', 'is', null)
          .not('api_key', 'is', null);

        if (configuredInstancesError) {
          console.error('[evolution-api] Failed to load whatsapp_instances credentials:', configuredInstancesError.message);
        }

        const normalizedTarget = normalizeInstanceKey(instanceName);
        const matchedInstance = normalizedTarget
          ? (configuredInstances || []).find((item: any) => normalizeInstanceKey(item.instance_name) === normalizedTarget)
          : null;

        if (matchedInstance?.api_url && matchedInstance?.api_key) {
          const cleanUrl = normalizeBaseUrl(matchedInstance.api_url);
          const provider = (matchedInstance.provider_type === 'manager_v2' || isManagerV2Url(cleanUrl))
            ? 'manager_v2' as const
            : 'evolution' as const;
          return {
            baseUrl: cleanUrl,
            headers: buildEvolutionHeaders(matchedInstance.api_key),
            apiKey: matchedInstance.api_key,
            providerType: provider,
            source: `whatsapp_instances:${matchedInstance.instance_name}`,
          };
        }

        const { data: defaultConfig } = await supabaseService
          .from('whatsapp_default_config')
          .select('setting_value')
          .eq('setting_key', 'default_instance')
          .maybeSingle();

        const defaultInstance = (configuredInstances || []).find(
          (item: any) => item.instance_name === defaultConfig?.setting_value
        );

        if (defaultInstance?.api_url && defaultInstance?.api_key) {
          const cleanUrl = normalizeBaseUrl(defaultInstance.api_url);
          const provider = (defaultInstance.provider_type === 'manager_v2' || isManagerV2Url(cleanUrl))
            ? 'manager_v2' as const
            : 'evolution' as const;
          return {
            baseUrl: cleanUrl,
            headers: buildEvolutionHeaders(defaultInstance.api_key),
            apiKey: defaultInstance.api_key,
            providerType: provider,
            source: `default-instance:${defaultInstance.instance_name}`,
          };
        }

        const { data: clientConfig, error: clientConfigError } = await supabaseService
          .from('client_crm_whatsapp_config')
          .select('server_url, api_key')
          .limit(1)
          .maybeSingle();

        if (clientConfigError) {
          console.error('[evolution-api] Failed to load client_crm_whatsapp_config:', clientConfigError.message);
        }

        if (clientConfig?.server_url && clientConfig?.api_key) {
          const cleanUrl = normalizeBaseUrl(clientConfig.server_url);
          const provider = isManagerV2Url(cleanUrl) ? 'manager_v2' as const : 'evolution' as const;
          return {
            baseUrl: cleanUrl,
            headers: buildEvolutionHeaders(clientConfig.api_key),
            apiKey: clientConfig.api_key,
            providerType: provider,
            source: 'client-crm-config',
          };
        }
      } catch (error) {
        console.error('[evolution-api] Failed to resolve custom Evolution credentials:', error);
      }

      return defaultTarget;
    };

    // Helper to load instance row + provider info from DB by id
    const loadInstanceById = async (instanceId: string) => {
      const { data: instance, error: instanceError } = await supabaseService
        .from('whatsapp_instances')
        .select('instance_name, api_url, api_key, provider_type')
        .eq('id', instanceId)
        .single();

      if (instanceError || !instance) return null;

      const apiBaseUrl = instance.api_url ? normalizeBaseUrl(instance.api_url) : evolutionBaseUrl;
      const apiKey = instance.api_key || EVOLUTION_API_KEY;
      const apiHeaders = instance.api_key ? buildEvolutionHeaders(instance.api_key) : evolutionHeaders;
      const providerType: 'evolution' | 'manager_v2' =
        instance.provider_type === 'manager_v2' || isManagerV2Url(apiBaseUrl)
          ? 'manager_v2'
          : 'evolution';

      return { ...instance, apiBaseUrl, apiKey, apiHeaders, providerType };
    };

    // Make a raw fetch to any URL with Evolution headers
    const fetchEvolutionRaw = async (fullUrl: string, init?: RequestInit) => {
      console.log(`[evolution-api] Calling: ${init?.method || 'GET'} ${fullUrl}`);

      try {
        const res = await fetch(fullUrl, {
          ...init,
          headers: { ...evolutionHeaders, ...(init?.headers || {}) },
        });

        const text = await res.text();
        let json: any = null;
        try {
          json = text ? JSON.parse(text) : null;
        } catch {
          json = { raw: text };
        }

        console.log(`[evolution-api] Response status: ${res.status}`);
        console.log(`[evolution-api] Response body:`, JSON.stringify(json).substring(0, 500));

        return { res, json };
      } catch (err) {
        // When the VPS is offline / port blocked, fetch throws (ECONNREFUSED).
        // Return a controlled 503 instead of crashing the function (which causes blank screens in the app).
        console.error('[evolution-api] Network error calling Evolution API:', err);

        const json = {
          error: 'Evolution API offline',
          hint: 'O servidor do WhatsApp parece estar offline ou inacessível. Tente novamente mais tarde.',
          details: String(err),
          _version: EVOLUTION_API_FUNC_VERSION,
        };

        const res = new Response(JSON.stringify(json), {
          status: 503,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });

        return { res, json };
      }
    };

    const fetchEvolutionJson = async (endpoint: string, init?: RequestInit) => {
      const fullUrl = `${evolutionBaseUrl}${endpoint}`;
      return fetchEvolutionRaw(fullUrl, init);
    };

    // Custom API helpers (user-provided baseUrl/apiKey) ----------------------
    const fetchCustomWithPrefixes = async (
      baseUrl: string,
      path: string,
      apiKey: string,
      init?: RequestInit
    ): Promise<{ res: Response; json: any; prefix: string; tried: Array<{ url: string; method: string; status?: number; authFormat?: string }> }> => {
      const cleanBaseUrl = normalizeBaseUrl(baseUrl);
      const headerVariants = buildEvolutionHeaderVariants(apiKey);
      const tried: Array<{ url: string; method: string; status?: number; authFormat?: string }> = [];

      for (const prefix of ROUTE_PREFIXES) {
        const endpoint = `${prefix}${path}`;
        const fullUrl = `${cleanBaseUrl}${endpoint}`;
        const method = (init?.method || 'GET').toUpperCase();

        for (const variant of headerVariants) {
          console.log(`[evolution-api] [custom] Calling: ${method} ${fullUrl} auth=${variant.name}`);
          try {
            const res = await fetch(fullUrl, {
              ...init,
              headers: { ...variant.headers, ...(init?.headers || {}) },
            });

            const text = await res.text();
            let json: any = null;
            try {
              json = text ? JSON.parse(text) : null;
            } catch {
              json = { raw: text };
            }

            tried.push({ url: fullUrl, method, status: res.status, authFormat: variant.name });
            // For discovery, keep trying 401/404/405 because Manager V2 and Evolution use different auth/path shapes.
            if (res.ok || ![401, 404, 405].includes(res.status)) {
              return { res, json, prefix, tried };
            }
          } catch (err) {
            console.error('[evolution-api] [custom] Network error calling Evolution API:', err);
            tried.push({ url: fullUrl, method, authFormat: variant.name });
          }
        }
      }

      // If all prefixes were 404/405, return a synthetic 404 with tried list
      const res = new Response(JSON.stringify({ error: 'Not Found' }), {
        status: 404,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
      return { res, json: { error: 'Not Found' }, prefix: '', tried };
    };

    // Try multiple route prefixes to find the working one
    const fetchWithPrefixes = async (path: string, init?: RequestInit): Promise<{ res: Response; json: any; prefix: string }> => {
      for (const prefix of ROUTE_PREFIXES) {
        const endpoint = `${prefix}${path}`;
        const { res, json } = await fetchEvolutionJson(endpoint, init);
        if (res.ok || (res.status !== 404 && res.status !== 405)) {
          return { res, json, prefix };
        }
        console.log(`[evolution-api] Prefix "${prefix}" returned ${res.status}, trying next...`);
      }
      // Return last attempt result
      const endpoint = `${ROUTE_PREFIXES[0]}${path}`;
      const { res, json } = await fetchEvolutionJson(endpoint, init);
      return { res, json, prefix: '' };
    };

    // Helper to fetch all instances from Evolution (tries multiple prefixes)
    const fetchEvolutionInstances = async () => {
      const { res, json, prefix } = await fetchWithPrefixes('/instance/fetchInstances', { method: 'GET' });
      if (res.ok && Array.isArray(json)) {
        console.log(`[evolution-api] Found instances using prefix: "${prefix}"`);
        return json;
      }
      return [];
    };

    let body: any = {};
    if (req.method === 'POST') {
      try {
        const text = await req.text();
        body = text ? JSON.parse(text) : {};
      } catch {
        body = {};
      }
      // If action not in query params, check body
      if (!action && body.action) {
        action = body.action;
      }
    }

    console.log(`[evolution-api] Action: ${action}`, JSON.stringify(body).substring(0, 200));

    // Instância pessoal (regra de 28/12/2026): só o dono mexe nela ou envia por ela.
    {
      const alvoId = body?.instanceId ? String(body.instanceId) : '';
      const alvoNome = String(url.searchParams.get('instanceName') || body?.instanceName || body?.instance_name || '').trim();
      if (alvoId || alvoNome) {
        let consulta = supabaseService.from('whatsapp_instances').select('id').eq('is_personal', true);
        consulta = alvoId ? consulta.eq('id', alvoId) : consulta.eq('instance_name', alvoNome);
        const { data: pessoal } = await consulta.maybeSingle();
        if (pessoal) {
          const { data: dono } = await supabaseService.rpc('wa_dono_instancia_pessoal', { p_instance_id: pessoal.id });
          const staffAtual = await getStaffByUserId(supabaseService, user.id as string);
          if (!dono || !staffAtual || staffAtual.id !== dono) {
            return new Response(
              JSON.stringify({ error: 'Instância pessoal: só o dono tem acesso' }),
              { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
          }
        }
      }
    }

    // Quem pode usar esta função (regra de 28/12/2026). Antes bastava estar logado, então um
    // usuário do portal do cliente conseguia enviar pelos números da casa.
    //  - equipe da casa (staff ativo, sem tenant): usa as instâncias; ações administrativas só master e admin;
    //  - equipe de tenant: só instância do próprio tenant (ou credencial própria nas ações "-custom");
    //  - usuário do portal do cliente: só instância do próprio projeto;
    //  - qualquer outro caso: 403.
    {
      const jsonHeaders = { ...corsHeaders, 'Content-Type': 'application/json' };
      const negar = (motivo: string) =>
        new Response(JSON.stringify({ error: motivo }), { status: 403, headers: jsonHeaders });
      const acao = String(action || '');
      const ACOES_ADMIN = new Set([
        'create-instance', 'delete-instance', 'setInstanceCredentials', 'set-webhook',
        'list-instances', 'diagnose', 'debugInstance',
      ]);
      const ACOES_CREDENCIAL_PROPRIA = new Set(['list-instances-custom', 'set-webhook-custom']);

      const { data: staffRows, error: staffErr } = await supabaseService
        .from('onboarding_staff')
        .select('id, role, tenant_id')
        .eq('user_id', user.id as string)
        .eq('is_active', true)
        .limit(1);
      if (staffErr) {
        console.error('[evolution-api] não deu para validar o acesso:', staffErr.message);
        return new Response(
          JSON.stringify({ error: 'Não foi possível validar o acesso. Tente de novo.' }),
          { status: 500, headers: jsonHeaders }
        );
      }
      const staffAtual: any = staffRows?.[0] ?? null;
      const papel = String(staffAtual?.role || '').toLowerCase();
      const gestor = papel === 'master' || papel === 'admin';

      if (staffAtual && !staffAtual.tenant_id) {
        if (ACOES_ADMIN.has(acao) && !gestor) {
          console.warn(`[evolution-api] 403 ação administrativa "${acao}" por staff ${staffAtual.id} (${papel})`);
          return negar('Ação restrita a master e admin');
        }
      } else {
        let liberado = false;
        if (staffAtual?.tenant_id && ACOES_CREDENCIAL_PROPRIA.has(acao)) {
          liberado = true;
        } else {
          try {
            // instância alvo: por id, por nome, pela conversa ou pela mensagem
            let alvoId = body?.instanceId ? String(body.instanceId) : '';
            const alvoNome = String(url.searchParams.get('instanceName') || body?.instanceName || body?.instance_name || '').trim();
            if (!alvoId && !alvoNome) {
              let conversaId = body?.conversationId ? String(body.conversationId) : '';
              if (!conversaId && body?.messageId) {
                const { data: m } = await supabaseService.from('crm_whatsapp_messages')
                  .select('conversation_id').eq('id', String(body.messageId)).limit(1);
                conversaId = m?.[0]?.conversation_id ? String(m[0].conversation_id) : '';
              }
              if (conversaId) {
                const { data: c } = await supabaseService.from('crm_whatsapp_conversations')
                  .select('instance_id').eq('id', conversaId).limit(1);
                alvoId = c?.[0]?.instance_id ? String(c[0].instance_id) : '';
              }
            }
            if (alvoId || alvoNome) {
              let q = supabaseService.from('whatsapp_instances').select('id, tenant_id, project_id');
              q = alvoId ? q.eq('id', alvoId) : q.eq('instance_name', alvoNome);
              const { data: alvos } = await q.limit(1);
              const alvo: any = alvos?.[0] ?? null;
              if (alvo && staffAtual?.tenant_id) {
                liberado = alvo.tenant_id === staffAtual.tenant_id && (!ACOES_ADMIN.has(acao) || gestor);
              } else if (alvo && !staffAtual && alvo.project_id && !ACOES_ADMIN.has(acao)) {
                const { data: vinculo } = await supabaseService.from('onboarding_users')
                  .select('id').eq('user_id', user.id as string).eq('project_id', alvo.project_id).limit(1);
                liberado = !!vinculo?.[0];
              }
            }
          } catch (e) {
            console.error('[evolution-api] erro ao validar a instância alvo:', e);
            liberado = false;
          }
        }
        if (!liberado) {
          console.warn(`[evolution-api] 403 ação "${acao}" por usuário ${user.id} (staff=${staffAtual?.id || 'não'}, tenant=${staffAtual?.tenant_id || 'não'})`);
          return negar('Sem acesso a esta instância');
        }
      }
    }

    switch (action) {
      case 'create-instance': {
        // Create a new WhatsApp instance
        const {
          instanceName,
          token: instanceToken,
          number,
          qrcode = true,
          integration = 'WHATSAPP-BAILEYS',
          webhookUrl,
        } = body;

        if (!instanceName) {
          return new Response(
            JSON.stringify({ error: 'instanceName is required' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        // Prepare instance creation payload
        const createPayload: any = {
          instanceName,
          token: instanceToken,
          number,
          qrcode,
          integration,
        };

        // If webhook URL is provided, include webhook configuration
        if (webhookUrl) {
          createPayload.webhook = {
            url: webhookUrl,
            webhook_by_events: true,
            webhook_base64: false,
            events: [
              'MESSAGES_UPSERT',
              'MESSAGES_UPDATE', 
              'CONNECTION_UPDATE',
              'QRCODE_UPDATED',
            ],
          };
        }

        const createTarget = await resolveEvolutionCredentials(instanceName);
        const createWithPrefixes = async (path: string, init?: RequestInit): Promise<{ res: Response; json: any; prefix: string }> => {
          for (const prefix of ROUTE_PREFIXES) {
            const endpoint = `${prefix}${path}`;
            const fullUrl = `${createTarget.baseUrl}${endpoint}`;
            const { res, json } = await fetchEvolutionRaw(fullUrl, {
              ...init,
              headers: { ...createTarget.headers, ...(init?.headers || {}) },
            });
            if (res.ok || (res.status !== 404 && res.status !== 405)) {
              return { res, json, prefix };
            }
          }
          const endpoint = `${ROUTE_PREFIXES[0]}${path}`;
          const fullUrl = `${createTarget.baseUrl}${endpoint}`;
          const { res, json } = await fetchEvolutionRaw(fullUrl, {
            ...init,
            headers: { ...createTarget.headers, ...(init?.headers || {}) },
          });
          return { res, json, prefix: '' };
        };

        // Evolution API route can vary by install/version; try common prefixes
        const { res, json, prefix } = await createWithPrefixes('/instance/create', {
          method: 'POST',
          body: JSON.stringify(createPayload),
        });

        console.log(`[evolution-api] create-instance used prefix: "${prefix}" via ${createTarget.source}`);

        if (!res.ok) {
          return new Response(
            JSON.stringify({ error: 'Evolution create-instance failed', status: res.status, details: json }),
            { status: 502, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        return new Response(
          JSON.stringify(json),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      case 'set-webhook': {
        // Set webhook for an existing instance
        // Evolution API v2.x expects the webhook config nested inside a "webhook" property
        const { instanceName, webhookUrl, events } = body;

        if (!instanceName || !webhookUrl) {
          return new Response(
            JSON.stringify({ error: 'instanceName and webhookUrl are required' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        // Evolution API v2.x format - webhook config wrapped in "webhook" object
        const webhookPayload = {
          webhook: {
            enabled: true,
            url: webhookUrl,
            webhookByEvents: true,
            webhookBase64: false,
            events: events || [
              'MESSAGES_UPSERT',
              'MESSAGES_UPDATE',
              'CONNECTION_UPDATE',
              'QRCODE_UPDATED',
            ],
          },
        };

        // Try multiple endpoint formats for different Evolution API versions
        const endpoints = [
          `/webhook/set/${encodeURIComponent(instanceName)}`,
          `/instance/update/${encodeURIComponent(instanceName)}`,
        ];

        let lastRes: Response | null = null;
        let lastJson: any = null;

        for (const endpoint of endpoints) {
          const { res, json } = await fetchEvolutionJson(endpoint, {
            method: 'POST',
            body: JSON.stringify(webhookPayload),
          });
          
          lastRes = res;
          lastJson = json;

          if (res.ok) {
            console.log(`[evolution-api] Set webhook succeeded with endpoint: ${endpoint}`);
            break;
          }
          console.log(`[evolution-api] Set webhook failed with endpoint ${endpoint}: ${res.status}`, json);
        }

        console.log('[evolution-api] Set webhook final response:', lastJson);

        return new Response(
          JSON.stringify({ ...lastJson, _version: EVOLUTION_API_FUNC_VERSION }),
          { status: lastRes?.status || 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      case 'deleteMessage': {
        // Apagar para todos (pedido do Fabrício, 19/09/2026). Só mensagem NOSSA, enviada por número
        // conectado via Evolution. A API oficial da Meta e o Instagram não permitem apagar.
        const { messageId, staffId } = body;
        const jr = (o: any) => new Response(JSON.stringify(o), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        try {
          const { data: msg } = await supabaseService.from('crm_whatsapp_messages')
            .select('id, remote_id, direction, conversation_id, deleted_at').eq('id', messageId).maybeSingle();
          if (!msg) return jr({ ok: false, error: 'Mensagem não encontrada.' });
          if (msg.deleted_at) return jr({ ok: true, already: true });
          if (msg.direction !== 'outbound') return jr({ ok: false, error: 'Só dá para apagar mensagem enviada por nós.' });
          if (!msg.remote_id) return jr({ ok: false, error: 'Esta mensagem não tem o identificador do WhatsApp, então não dá para apagar no aparelho do contato.' });
          const { data: cv } = await supabaseService.from('crm_whatsapp_conversations')
            .select('id, instance_id, official_instance_id, contact:crm_whatsapp_contacts(phone)').eq('id', msg.conversation_id).maybeSingle();
          if (!cv?.instance_id) return jr({ ok: false, error: 'A API oficial do WhatsApp não permite apagar mensagem já enviada.' });
          const instance = await loadInstanceById(cv.instance_id);
          if (!instance || instance.providerType === 'manager_v2') return jr({ ok: false, error: 'Este número não permite apagar mensagem pelo sistema.' });
          const rawPhone = String((cv as any)?.contact?.phone || '');
          const dg = rawPhone.replace(/\D/g, '');
          const remoteJid = rawPhone.includes('@') ? rawPhone : (dg.startsWith('120363') && dg.length > 15 ? `${dg}@g.us` : `${dg}@s.whatsapp.net`);
          const response = await fetch(`${instance.apiBaseUrl}/chat/deleteMessageForEveryone/${instance.instance_name}`, {
            method: 'DELETE', headers: instance.apiHeaders,
            body: JSON.stringify({ id: msg.remote_id, remoteJid, fromMe: true }),
          });
          const txt = await response.text();
          console.log(`[evolution-api] deleteMessage msg=${messageId} status=${response.status} ${txt.slice(0, 200)}`);
          if (!response.ok) return jr({ ok: false, error: 'O WhatsApp não aceitou apagar. Mensagens antigas (mais de 2 dias) não podem mais ser apagadas para todos.' });
          await supabaseService.from('crm_whatsapp_messages').update({ deleted_at: new Date().toISOString(), deleted_by: staffId || null }).eq('id', messageId);
          return jr({ ok: true });
        } catch (e) {
          console.error('[evolution-api] deleteMessage erro:', e);
          return jr({ ok: false, error: 'Não consegui apagar agora. Tente de novo.' });
        }
      }

      case 'markRead': {
        // Avisa o WhatsApp que a conversa foi lida no Atendimento (tiques azuis + some o
        // contador no celular). Falha aqui nunca pode atrapalhar a tela: responde 200.
        const { conversationId } = body;
        try {
          const { data: cv } = await supabaseService
            .from('crm_whatsapp_conversations')
            .select('id, instance_id, contact:crm_whatsapp_contacts(phone)')
            .eq('id', conversationId).maybeSingle();
          const rawPhone = String((cv as any)?.contact?.phone || '');
          if (!cv?.instance_id || !rawPhone) return new Response(JSON.stringify({ ok: true, skip: 'sem instância' }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
          const instance = await loadInstanceById(cv.instance_id);
          if (!instance || instance.providerType === 'manager_v2') return new Response(JSON.stringify({ ok: true, skip: 'provedor sem suporte' }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
          const { data: msgs } = await supabaseService
            .from('crm_whatsapp_messages')
            .select('remote_id')
            .eq('conversation_id', conversationId).eq('direction', 'inbound')
            .not('remote_id', 'is', null)
            .order('created_at', { ascending: false }).limit(20);
          const ids = (msgs || []).map((m: any) => m.remote_id).filter(Boolean);
          if (!ids.length) return new Response(JSON.stringify({ ok: true, skip: 'sem mensagens' }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
          const remoteJid = rawPhone.includes('@') ? rawPhone
            : (rawPhone.replace(/\D/g, '').startsWith('120363') && rawPhone.replace(/\D/g, '').length > 15
              ? `${rawPhone.replace(/\D/g, '')}@g.us` : `${rawPhone.replace(/\D/g, '')}@s.whatsapp.net`);
          const response = await fetch(`${instance.apiBaseUrl}/chat/markMessageAsRead/${instance.instance_name}`, {
            method: 'POST', headers: instance.apiHeaders,
            body: JSON.stringify({ readMessages: ids.map((id: string) => ({ remoteJid, fromMe: false, id })) }),
          });
          console.log(`[evolution-api] markRead conv=${conversationId} msgs=${ids.length} status=${response.status}`);
          return new Response(JSON.stringify({ ok: response.ok, status: response.status }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        } catch (e) {
          console.error('[evolution-api] markRead erro:', e);
          return new Response(JSON.stringify({ ok: false }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
        }
      }

      case 'sendText': {
        // Send text message (alias for send-text, used by frontend)
        const { instanceId, phone, message, mentioned } = body;
        const digitsOnlyPhone = String(phone || '').replace(/\D/g, '');

        // Detect group JIDs (LID format starts with 120363 and is long)
        const isGroup = digitsOnlyPhone.startsWith('120363') && digitsOnlyPhone.length > 15;
        const numberToSend = isGroup ? `${digitsOnlyPhone}@g.us` : digitsOnlyPhone;

        const instance = await loadInstanceById(instanceId);
        if (!instance) {
          return new Response(
            JSON.stringify({ error: 'Instance not found' }),
            { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        console.log(`[evolution-api] sendText provider=${instance.providerType} instance=${instance.instance_name}, isGroup=${isGroup}, mentioned=${mentioned?.length || 0}`);

        const mentionedJids = Array.isArray(mentioned) && mentioned.length > 0
          ? mentioned.map((p: string) => `${String(p).replace(/\D/g, '')}@s.whatsapp.net`)
          : undefined;

        let status: number;
        let ok: boolean;
        let data: any;

        if (instance.providerType === 'manager_v2') {
          const result = await ManagerV2.sendText(
            { baseUrl: instance.apiBaseUrl, apiKey: instance.apiKey },
            { number: numberToSend, text: message, mentioned: mentionedJids } as any
          );
          status = result.status; ok = result.ok; data = result.data;
        } else {
          const payload: any = { number: numberToSend, text: message };
          if (mentionedJids) payload.mentioned = mentionedJids;
          const response = await fetch(`${instance.apiBaseUrl}/message/sendText/${instance.instance_name}`, {
            method: 'POST',
            headers: instance.apiHeaders,
            body: JSON.stringify(payload),
          });
          status = response.status; ok = response.ok; data = await response.json();
        }

        console.log('[evolution-api] SendText response:', JSON.stringify(data).substring(0, 300));

        // Detect "Connection Closed" — instance disconnected on STEVO
        const dataStr = JSON.stringify(data);
        if (!ok && dataStr.toLowerCase().includes('connection closed')) {
          console.error('[evolution-api] WhatsApp instance connection closed');
          return new Response(
            JSON.stringify({
              error: 'Instância WhatsApp desconectada no servidor. Reconecte a instância antes de enviar mensagens.',
              connection_closed: true,
            }),
            { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        // If the number doesn't exist on WhatsApp, return a friendly error
        if (!ok) {
          if (dataStr.includes('"exists":false') || dataStr.includes('"exists": false')) {
            return new Response(
              JSON.stringify({
                error: 'Este número não possui WhatsApp. Verifique se o telefone está correto.',
                number_not_found: true,
              }),
              { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
          }
          return new Response(
            JSON.stringify({ error: data?.message || data?.error || 'Erro ao enviar mensagem', details: data }),
            { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        return new Response(
          JSON.stringify(data),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      case 'sendMedia': {
        // Send media message (image, video, audio, document) - uses instance-specific credentials
        const { instanceId, phone, mediaType, mediaUrl, caption, fileName } = body;
        
        if (!instanceId || !phone || !mediaType || !mediaUrl) {
          return new Response(
            JSON.stringify({ error: 'instanceId, phone, mediaType, and mediaUrl are required' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        // Get instance name AND custom API credentials from database
        const supabaseService = createClient(
          Deno.env.get('SUPABASE_URL')!,
          Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
        );

        const { data: instance, error: instanceError } = await supabaseService
          .from('whatsapp_instances')
          .select('instance_name, api_url, api_key')
          .eq('id', instanceId)
          .single();

        if (instanceError || !instance) {
          return new Response(
            JSON.stringify({ error: 'Instance not found' }),
            { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        // Use instance-specific API credentials if available
        const apiBaseUrl = instance.api_url ? normalizeBaseUrl(instance.api_url) : evolutionBaseUrl;
        const apiHeaders = instance.api_key ? buildEvolutionHeaders(instance.api_key) : evolutionHeaders;

        console.log(`[evolution-api] sendMedia using ${instance.api_url ? 'custom' : 'global'} credentials for instance ${instance.instance_name}`);

        // Map mediaType to Evolution API mediatype
        const mediatypeMap: Record<string, string> = {
          image: 'image',
          video: 'video',
          audio: 'audio',
          document: 'document',
        };

        // Detect group JIDs
        const phoneDigits = String(phone || '').replace(/\D/g, '');
        const isGroup = phoneDigits.startsWith('120363') && phoneDigits.length > 15;
        const numberToSend = isGroup 
          ? `${phoneDigits}@g.us` 
          : (phone.includes('@') ? phone : `${phoneDigits}@s.whatsapp.net`);

        const response = await fetch(`${apiBaseUrl}/message/sendMedia/${instance.instance_name}`, {
          method: 'POST',
          headers: apiHeaders,
          body: JSON.stringify({
            number: numberToSend,
            mediatype: mediatypeMap[mediaType] || 'document',
            media: mediaUrl,
            caption: caption || '',
            fileName: fileName || '',
          }),
        });

        const data = await response.json();
        console.log('[evolution-api] sendMedia response:', data);

        return new Response(
          JSON.stringify(data),
          { status: response.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      case 'sendGroupText': {
        // Send text message to a WhatsApp group
        const { instanceId, groupId, message } = body;
        
        if (!instanceId || !groupId || !message) {
          return new Response(
            JSON.stringify({ error: 'instanceId, groupId, and message are required' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        // Get instance name AND custom API credentials from database
        const supabaseService = createClient(
          Deno.env.get('SUPABASE_URL')!,
          Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
        );

        const { data: instance, error: instanceError } = await supabaseService
          .from('whatsapp_instances')
          .select('instance_name, api_url, api_key')
          .eq('id', instanceId)
          .single();

        if (instanceError || !instance) {
          return new Response(
            JSON.stringify({ error: 'Instance not found' }),
            { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        // Use instance-specific API credentials if available
        const apiBaseUrl = instance.api_url ? normalizeBaseUrl(instance.api_url) : evolutionBaseUrl;
        const apiKey = instance.api_key || EVOLUTION_API_KEY;
        const apiHeaders = buildEvolutionHeaders(apiKey);
        const isManagerV2 = isManagerV2Url(apiBaseUrl);

        console.log(`[evolution-api] sendGroupText using ${isManagerV2 ? 'Manager V2' : 'Evolution'} for instance ${instance.instance_name}`);
        console.log(`[evolution-api] sendGroupText to group: ${groupId}`);

        // Ensure groupId has the correct format (should end with @g.us)
        const formattedGroupId = groupId.includes('@g.us') ? groupId : `${groupId}@g.us`;

        let response: Response;
        if (isManagerV2) {
          // Manager V2 (Stevo) uses /send/text
          const result = await ManagerV2.sendText(
            { baseUrl: apiBaseUrl, apiKey },
            { number: formattedGroupId, text: message }
          );
          return new Response(
            JSON.stringify(result.data ?? result),
            { status: result.ok !== false ? 200 : 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        } else {
          // Standard Evolution API uses /message/sendText/{instanceName}
          response = await fetch(`${apiBaseUrl}/message/sendText/${instance.instance_name}`, {
            method: 'POST',
            headers: apiHeaders,
            body: JSON.stringify({
              number: formattedGroupId,
              text: message,
            }),
          });
        }

        const data = await response.json();
        console.log('[evolution-api] sendGroupText response:', JSON.stringify(data).substring(0, 500));

        return new Response(
          JSON.stringify(data),
          { status: response.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      case 'registerWebhook': {
        // Re-register webhook URL on an already-connected instance (no QR needed)
        const instanceName = url.searchParams.get('instanceName') || body.instanceName;
        if (!instanceName) {
          return new Response(
            JSON.stringify({ error: 'instanceName is required' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }
        const webhookUrl = `${Deno.env.get('SUPABASE_URL')}/functions/v1/evolution-webhook`;
        const target = await resolveEvolutionCredentials(instanceName);

        if (target.providerType === 'manager_v2') {
          const result = await ManagerV2.connect(
            { baseUrl: target.baseUrl, apiKey: target.apiKey },
            { webhookUrl, subscribe: ['Message', 'Connected', 'Disconnected', 'QR'], immediate: true }
          );
          console.log(`[evolution-api] registerWebhook mgr-v2 result: ${result.status} ${JSON.stringify(result.data).substring(0, 200)}`);

          // After (re)connect, check live status and update DB so UI reflects real state
          try {
            const statusResult = await ManagerV2.status({ baseUrl: target.baseUrl, apiKey: target.apiKey });
            const normalized = normalizeManagerV2Status(statusResult.data);
            const isConnected = normalized?.instance?.state === 'open';
            const { data: inst } = await supabaseService
              .from('whatsapp_instances')
              .select('id')
              .eq('instance_name', instanceName)
              .maybeSingle();
            if (inst) {
              await supabaseService
                .from('whatsapp_instances')
                .update({ status: isConnected ? 'connected' : 'connecting' })
                .eq('id', inst.id);
            }
          } catch (e) {
            console.log('[evolution-api] registerWebhook status check failed (non-critical):', e);
          }

          return new Response(
            JSON.stringify({ success: result.ok, webhookUrl, status: result.status, data: result.data }),
            { status: result.ok ? 200 : result.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        // Evolution API: set webhook via /webhook/set/{instance}
        const webhookPayload = {
          url: webhookUrl,
          enabled: true,
          events: ['MESSAGES_UPSERT', 'MESSAGES_UPDATE', 'CONNECTION_UPDATE', 'QRCODE_UPDATED'],
          webhookByEvents: false,
          webhookBase64: false,
        };
        const { res: webhookRes, json: webhookJson } = await fetchEvolutionRaw(
          `${target.baseUrl}/webhook/set/${encodeURIComponent(instanceName)}`,
          { method: 'POST', headers: target.headers, body: JSON.stringify(webhookPayload) }
        );
        console.log(`[evolution-api] registerWebhook evolution result: ${webhookRes.status} ${JSON.stringify(webhookJson).substring(0, 200)}`);
        return new Response(
          JSON.stringify({ success: webhookRes.ok, webhookUrl, data: webhookJson }),
          { status: webhookRes.ok ? 200 : webhookRes.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      case 'connect':
      case 'qr-code': {
        // Generate and return QR/pairing payload for WhatsApp connection.
        // Evolution API endpoints vary by version; we try multiple variants.
        // IMPORTANT: We ONLY use instanceName (string), NEVER UUID
        const instanceName = url.searchParams.get('instanceName') || body.instanceName;
        const number = url.searchParams.get('number') || body.number;

        if (!instanceName) {
          return new Response(
            JSON.stringify({ error: 'instanceName is required (query param or body)' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        console.log(`[evolution-api] Connect request - instanceName: "${instanceName}", number: "${number}"`);

        const looksLikePhone = typeof number === 'string' && number.replace(/\D/g, '').length >= 10;
        const phoneDigits = typeof number === 'string' ? number.replace(/\D/g, '') : undefined;
        const connectTarget = await resolveEvolutionCredentials(instanceName);

        if (connectTarget.providerType === 'manager_v2') {
          const webhookUrl = `${Deno.env.get('SUPABASE_URL')}/functions/v1/evolution-webhook`;
          const result = action === 'qr-code'
            ? await ManagerV2.qr({ baseUrl: connectTarget.baseUrl, apiKey: connectTarget.apiKey })
            : await ManagerV2.connect(
                { baseUrl: connectTarget.baseUrl, apiKey: connectTarget.apiKey },
                { webhookUrl, phone: phoneDigits }
              );
          const normalized = normalizeManagerV2Qr(result.data);
          return new Response(
            JSON.stringify({ ...normalized, _version: EVOLUTION_API_FUNC_VERSION }),
            { status: result.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        const hasQrPayload = (payload: any) => {
          if (!payload) return false;

          const directString = (v: any) => typeof v === 'string' && v.trim().length > 0;

          return !!(
            // most common
            payload?.code ||
            payload?.pairingCode ||

            // base64 wrappers
            payload?.base64 ||
            payload?.qrcode?.base64 ||
            payload?.qrcode?.code ||
            payload?.qrCode?.base64 ||
            payload?.qr?.base64 ||

            // some installs return QR directly as string
            directString(payload?.qr) ||
            directString(payload?.qrCode) ||
            directString(payload?.qrcode) ||

            // nested variants we already saw in the wild
            directString(payload?.qrcode?.qr) ||
            directString(payload?.qrcode?.image) ||
            directString(payload?.qr?.image)
          );
        };

        const qrCountFrom = (payload: any) => payload?.qrcode?.count ?? payload?.count ?? null;

        // Helper to rank responses for "best" selection
        // Priority: hasQr > higher qrCount > uses number param (when provided)
        const rankResponse = (json: any, attemptName: string): number => {
          let score = 0;
          if (hasQrPayload(json)) score += 1000;
          const count = qrCountFrom(json);
          if (typeof count === 'number') score += count * 10;
          // Prefer attempts with number when number was provided
          if (looksLikePhone && attemptName.includes('number')) score += 5;
          return score;
        };

        // Some versions respond with { instance: { state }, qrcode: { base64/code } }
        // Others respond with { base64 } / { code } / { pairingCode } directly.
        const attempts: Array<{ name: string; endpoint: string; init?: RequestInit }> = [];

        // Some installs use root connect endpoints (no instanceName in path)
        // Docs usually: GET /instance/connect/{instanceName}?number=... but we add fallbacks.
        if (looksLikePhone && phoneDigits) {
          attempts.push({
            name: 'connect_root_post_body_instance_number',
            endpoint: `/instance/connect`,
            init: { method: 'POST', body: JSON.stringify({ instanceName, number: phoneDigits }) },
          });
          attempts.push({
            name: 'connect_root_get_query_instance_number',
            endpoint: `/instance/connect?instanceName=${encodeURIComponent(instanceName)}&number=${encodeURIComponent(phoneDigits)}`,
            init: { method: 'GET' },
          });
        }
        attempts.push({
          name: 'connect_root_get_query_instance',
          endpoint: `/instance/connect?instanceName=${encodeURIComponent(instanceName)}`,
          init: { method: 'GET' },
        });

        // Connect variants (GET/POST, number in query/body)
        if (looksLikePhone && phoneDigits) {
          attempts.push({
            name: 'connect_get_query_number',
            endpoint: `/instance/connect/${encodeURIComponent(instanceName)}?number=${encodeURIComponent(phoneDigits)}`,
            init: { method: 'GET' },
          });
          attempts.push({
            name: 'connect_post_body_number',
            endpoint: `/instance/connect/${encodeURIComponent(instanceName)}`,
            init: { method: 'POST', body: JSON.stringify({ number: phoneDigits }) },
          });
        }

        attempts.push({
          name: 'connect_get_no_number',
          endpoint: `/instance/connect/${encodeURIComponent(instanceName)}`,
          init: { method: 'GET' },
        });
        attempts.push({
          name: 'connect_post_empty',
          endpoint: `/instance/connect/${encodeURIComponent(instanceName)}`,
          init: { method: 'POST', body: JSON.stringify({}) },
        });

        // QR-only variants that some Evolution setups expose
        attempts.push({
          name: 'qr_instance_qr',
          endpoint: `/instance/qr/${encodeURIComponent(instanceName)}`,
          init: { method: 'GET' },
        });
        attempts.push({
          name: 'qr_instance_qrcode',
          endpoint: `/instance/qrcode/${encodeURIComponent(instanceName)}`,
          init: { method: 'GET' },
        });
        attempts.push({
          name: 'qr_instance_qrCode',
          endpoint: `/instance/qrCode/${encodeURIComponent(instanceName)}`,
          init: { method: 'GET' },
        });

        let last: { res: Response; json: any; attemptName: string } | null = null;
        let bestOk: { json: any; attemptName: string; score: number } | null = null;

        for (const a of attempts) {
          const { res, json } = await fetchEvolutionJson(a.endpoint, a.init);
          last = { res, json, attemptName: a.name };

          // if instance not found, try resolving instanceName
          if (res.status === 404 && a.name.startsWith('connect_')) {
            console.log('[evolution-api] Connect returned 404, fetching all instances...');
            const allInstances = await fetchEvolutionInstances();
            const instanceNames = allInstances.map((x: any) => x?.name || x?.instanceName);
            console.log('[evolution-api] Available instances:', instanceNames);

            const match = allInstances.find((x: any) => x?.name === instanceName || x?.instanceName === instanceName);
            if (!match) {
              return new Response(
                JSON.stringify({
                  error: `Instância "${instanceName}" não encontrada na Evolution API. Apague e recrie a instância.`,
                  availableInstances: instanceNames,
                  tip: 'Verifique se o nome da instância está correto ou crie uma nova instância.'
                }),
                { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
              );
            }

            const matchName = match.name || match.instanceName;
            console.log(`[evolution-api] Found instance, retrying with name: "${matchName}"`);

            // Re-run the same attempt but with the resolved name
            const rerunEndpoint = a.endpoint.replace(
              `/instance/connect/${encodeURIComponent(instanceName)}`,
              `/instance/connect/${encodeURIComponent(matchName)}`
            );
            const rerun = await fetchEvolutionJson(rerunEndpoint, a.init);
            last = { res: rerun.res, json: rerun.json, attemptName: `${a.name}_resolved` };
          }

          const okish = last?.res.ok;
          const hasQr = hasQrPayload(last?.json);
          const qrCount = qrCountFrom(last?.json);
          const score = rankResponse(last!.json, last!.attemptName);

          console.log(`[evolution-api] Attempt ${last?.attemptName} -> ok: ${okish}, hasQr: ${hasQr}, count: ${qrCount}, score: ${score}`);

          // Success conditions:
          // - hasQr payload
          // - or Evolution returns count=1 meaning QR ready (even if fields are nested differently)
          if (okish && (hasQr || qrCount === 1)) {
            return new Response(
              JSON.stringify({
                ...last!.json,
                _source: last!.attemptName,
                _version: EVOLUTION_API_FUNC_VERSION,
              }),
              { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
          }

          // Track best OK response by score (not just overwrite)
          if (okish && (!bestOk || score > bestOk.score)) {
            bestOk = { json: last!.json, attemptName: last!.attemptName, score };
          }
        }

        // If we never got a QR payload, fetch connectionState for diagnostics and return best OK
        if (bestOk) {
          // Fetch current connectionState to help frontend diagnose
          let connectionState: any = null;
          try {
            const stateResult = await fetchEvolutionJson(
              `/instance/connectionState/${encodeURIComponent(instanceName)}`,
              { method: 'GET' }
            );
            if (stateResult.res.ok) {
              connectionState = stateResult.json?.instance ?? stateResult.json;
            }
          } catch (e) {
            console.log('[evolution-api] Failed to fetch connectionState:', e);
          }

          return new Response(
            JSON.stringify({
              ...bestOk.json,
              _source: bestOk.attemptName,
              _connectionState: connectionState,
              _version: EVOLUTION_API_FUNC_VERSION,
            }),
            { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        // Otherwise return last error
        const status = last?.res.status ?? 502;
        return new Response(
          JSON.stringify({
            ...(last?.json ?? { error: 'No response' }),
            _source: last?.attemptName ?? 'none',
            _version: EVOLUTION_API_FUNC_VERSION,
          }),
          { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      case 'status': {
        // Check instance status
        const instanceName = url.searchParams.get('instanceName') || body.instanceName;

        if (!instanceName) {
          return new Response(
            JSON.stringify({ error: 'instanceName is required (query param or body)' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        const statusTarget = await resolveEvolutionCredentials(instanceName);

        if (statusTarget.providerType === 'manager_v2') {
          const result = await ManagerV2.status({ baseUrl: statusTarget.baseUrl, apiKey: statusTarget.apiKey });
          const normalized = normalizeManagerV2Status(result.data);
          return new Response(
            JSON.stringify({ ...normalized, _version: EVOLUTION_API_FUNC_VERSION }),
            { status: result.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        const { res, json } = await fetchEvolutionRaw(
          `${statusTarget.baseUrl}/instance/connectionState/${encodeURIComponent(instanceName)}`,
          { method: 'GET', headers: statusTarget.headers }
        );

        return new Response(
          JSON.stringify({ ...json, _version: EVOLUTION_API_FUNC_VERSION }),
          { status: res.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      case 'list-instances': {
        // List all instances (tries multiple prefixes)
        const instances = await fetchEvolutionInstances();
        return new Response(
          JSON.stringify(instances),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      case 'list-instances-custom': {
        const { apiUrl, apiKey } = body;
        if (!apiUrl || !apiKey) {
          return new Response(
            JSON.stringify({ error: 'apiUrl and apiKey are required' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        const managerUrlError = getStevoManagerUrlError(apiUrl);
        if (managerUrlError) {
          return new Response(
            JSON.stringify(managerUrlError),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        const cleanApiUrl = normalizeBaseUrl(apiUrl);
        const isManagerV2 = isStevoManagerV2Url(cleanApiUrl);
        const listPaths = isManagerV2
          ? ['/instance/all', '/instance/fetchInstances', '/instance']
          : ['/instance/fetchInstances', '/instance/all', '/instance'];

        let lastResult: { res: Response; json: any; prefix: string; tried: any[] } | null = null;
        let instances: any[] = [];

        for (const path of listPaths) {
          const result = await fetchCustomWithPrefixes(cleanApiUrl, path, apiKey, { method: 'GET' });
          lastResult = result;
          if (result.res.ok) {
            instances = extractInstancesFromPayload(result.json);
            if (instances.length > 0 || path === '/instance/all') {
              return new Response(
                JSON.stringify({ instances, prefix: result.prefix, mode: isManagerV2 ? 'manager-v2' : 'evolution', _version: EVOLUTION_API_FUNC_VERSION }),
                { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
              );
            }
          }
        }

        return new Response(
          JSON.stringify(buildHandledEvolutionError(
            'Unable to list instances on custom Evolution API',
            lastResult?.res.status,
            lastResult?.json,
            { tried: lastResult?.tried, prefix: lastResult?.prefix, mode: isManagerV2 ? 'manager-v2' : 'evolution' }
          )),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      case 'set-webhook-custom': {
        const { apiUrl, apiKey, instanceApiKey, instanceName, webhookUrl, events } = body;
        if (!apiUrl || !apiKey || !instanceName || !webhookUrl) {
          return new Response(
            JSON.stringify({ error: 'apiUrl, apiKey, instanceName and webhookUrl are required' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        const managerUrlError = getStevoManagerUrlError(apiUrl);
        if (managerUrlError) {
          return new Response(
            JSON.stringify(managerUrlError),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        const cleanApiUrl = normalizeBaseUrl(apiUrl);
        const effectiveApiKey = instanceApiKey || apiKey;
        const isManagerV2 = isStevoManagerV2Url(cleanApiUrl);

        if (isManagerV2) {
          const managerPayload = {
            webhookUrl,
            subscribe: events || ['ALL'],
            rabbitmqEnable: '',
            websocketEnable: '',
            natsEnable: '',
          };
          const managerResult = await fetchCustomWithPrefixes(cleanApiUrl, '/instance/connect', effectiveApiKey, {
            method: 'POST',
            body: JSON.stringify(managerPayload),
          });

          if (managerResult.res.ok) {
            return new Response(
              JSON.stringify({ success: true, prefix: managerResult.prefix, mode: 'manager-v2', _version: EVOLUTION_API_FUNC_VERSION }),
              { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
          }
        }

        const webhookPayload = {
          webhook: {
            enabled: true,
            url: webhookUrl,
            webhookByEvents: true,
            webhookBase64: false,
            events: events || [
              'MESSAGES_UPSERT',
              'MESSAGES_UPDATE',
              'CONNECTION_UPDATE',
              'QRCODE_UPDATED',
            ],
          },
        };

        const encName = encodeURIComponent(instanceName);

        // Different installs expose different endpoints; try a small, safe set.
        // NOTE: We keep POST as default and fallback to PUT for v2 installs.
        const attempts: Array<{ path: string; method: 'POST' | 'PUT' }> = [
          { path: `/webhook/set/${encName}`, method: 'POST' },
          { path: `/webhook/set/${encName}`, method: 'PUT' },
          { path: `/instance/update/${encName}`, method: 'POST' },
          { path: `/instance/update/${encName}`, method: 'PUT' },
        ];

        let last: { res: Response; json: any; prefix: string; tried: any[] } | null = null;
        for (const a of attempts) {
          const result = await fetchCustomWithPrefixes(cleanApiUrl, a.path, effectiveApiKey, {
            method: a.method,
            body: JSON.stringify(webhookPayload),
          });

          last = result;
          if (result.res.ok) {
            return new Response(
              JSON.stringify({ success: true, prefix: result.prefix, _version: EVOLUTION_API_FUNC_VERSION }),
              { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
          }
        }

        return new Response(
          JSON.stringify(buildHandledEvolutionError(
            'Unable to set webhook on custom Evolution API',
            last?.res.status,
            last?.json,
            { tried: last?.tried, prefix: last?.prefix }
          )),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      case 'diagnose': {
        // Diagnose Evolution API configuration by testing multiple endpoints and prefixes
        const diagBaseUrl = body.customApiUrl ? normalizeBaseUrl(body.customApiUrl) : evolutionBaseUrl;
        const diagApiKey = body.customApiKey || EVOLUTION_API_KEY;
        console.log(`[evolution-api] Running diagnostics on ${diagBaseUrl}`);
        console.log(`[evolution-api] Using key prefix: ${diagApiKey?.substring(0, 6)}... (len=${diagApiKey?.length})`);
        
        const diagnostics: any = {
          baseUrl: diagBaseUrl,
          version: EVOLUTION_API_FUNC_VERSION,
          apiKeyPresent: !!diagApiKey,
          apiKeyPrefix: diagApiKey?.substring(0, 6),
          apiKeyLength: diagApiKey?.length,
          tests: [],
          authTests: [],
        };

        // Test root endpoint (no auth needed typically)
        try {
          const rootRes = await fetch(diagBaseUrl, { headers: { 'Content-Type': 'application/json' } });
          diagnostics.tests.push({
            endpoint: '/',
            status: rootRes.status,
            ok: rootRes.ok,
          });
          await rootRes.text();
        } catch (e) {
          diagnostics.tests.push({ endpoint: '/', error: String(e) });
        }

        // Test different auth header formats individually
        const authFormats = [
          { name: 'apikey-only', headers: { 'Content-Type': 'application/json', apikey: diagApiKey! } },
          { name: 'bearer-only', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${diagApiKey}` } },
          { name: 'x-api-key-only', headers: { 'Content-Type': 'application/json', 'x-api-key': diagApiKey! } },
          { name: 'all-combined', headers: buildEvolutionHeaders(diagApiKey!) },
        ];

        for (const fmt of authFormats) {
          const testUrl = `${diagBaseUrl}/instance/fetchInstances`;
          try {
            const res = await fetch(testUrl, { method: 'GET', headers: fmt.headers });
            const text = await res.text();
            let parsed: any = null;
            try { parsed = JSON.parse(text); } catch { parsed = text.substring(0, 200); }
            diagnostics.authTests.push({
              format: fmt.name,
              status: res.status,
              ok: res.ok,
              isArray: Array.isArray(parsed),
              preview: typeof parsed === 'object' ? JSON.stringify(parsed).substring(0, 300) : String(parsed).substring(0, 300),
            });
          } catch (e) {
            diagnostics.authTests.push({ format: fmt.name, error: String(e) });
          }
        }

        // Test different route prefixes with fetchInstances
        const diagHeaders = buildEvolutionHeaders(diagApiKey!);
        for (const prefix of ROUTE_PREFIXES) {
          const testEndpoint = `${diagBaseUrl}${prefix}/instance/fetchInstances`;
          try {
            const res = await fetch(testEndpoint, { method: 'GET', headers: diagHeaders });
            const text = await res.text();
            let parsed: any = null;
            try { parsed = JSON.parse(text); } catch { parsed = text.substring(0, 200); }
            
            diagnostics.tests.push({
              endpoint: `${prefix}/instance/fetchInstances`,
              status: res.status,
              ok: res.ok,
              isArray: Array.isArray(parsed),
              preview: typeof parsed === 'object' ? JSON.stringify(parsed).substring(0, 200) : parsed,
            });
            
            if (res.ok && Array.isArray(parsed)) {
              diagnostics.workingPrefix = prefix;
              diagnostics.instances = parsed.map((i: any) => ({
                name: i.name || i.instanceName,
                state: i.connectionStatus || i.state,
              }));
            }
          } catch (e) {
            diagnostics.tests.push({ endpoint: `${prefix}/instance/fetchInstances`, error: String(e) });
          }
        }

        // Also try /instance/list endpoint
        for (const prefix of ROUTE_PREFIXES) {
          const testEndpoint = `${diagBaseUrl}${prefix}/instance/list`;
          try {
            const res = await fetch(testEndpoint, { method: 'GET', headers: diagHeaders });
            diagnostics.tests.push({
              endpoint: `${prefix}/instance/list`,
              status: res.status,
              ok: res.ok,
            });
            if (res.ok && !diagnostics.workingPrefix) {
              diagnostics.workingPrefix = prefix;
            }
            await res.text();
          } catch (e) {
            diagnostics.tests.push({ endpoint: `${prefix}/instance/list`, error: String(e) });
          }
        }

        return new Response(
          JSON.stringify(diagnostics),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      case 'send-text': {
        // Send text message
        const { instanceName, text, delay } = body;
        // Normalize BR phone: ensure 55 prefix
        const rawNumber = String(body.number || '').replace(/\D/g, '');
        const number = rawNumber.startsWith('55') ? rawNumber : `55${rawNumber}`;
        
        if (!instanceName || !rawNumber || !text) {
          return new Response(
            JSON.stringify({ error: 'instanceName, number, and text are required' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        const sendTextTarget = await resolveEvolutionCredentials(instanceName);
        console.log(`[evolution-api] send-text provider=${sendTextTarget.providerType} source=${sendTextTarget.source} instance=${instanceName}`);

        let respStatus: number;
        let respOk: boolean;
        let data: any;

        if (sendTextTarget.providerType === 'manager_v2') {
          // Manager V2 has its own timeout/abort handling internally
          const result = await ManagerV2.sendText(
            { baseUrl: sendTextTarget.baseUrl, apiKey: sendTextTarget.apiKey },
            { number, text, delay: delay || 0 }
          );
          respStatus = result.status; respOk = result.ok; data = result.data;
        } else {
          const sendTextController = new AbortController();
          const sendTextTimeout = setTimeout(() => sendTextController.abort(), 25000);
          let response: Response;
          try {
            response = await fetch(`${sendTextTarget.baseUrl}/message/sendText/${instanceName}`, {
              method: 'POST',
              headers: sendTextTarget.headers,
              signal: sendTextController.signal,
              body: JSON.stringify({ number, text, delay: delay || 0 }),
            });
          } catch (fetchErr: any) {
            clearTimeout(sendTextTimeout);
            if (fetchErr.name === 'AbortError') {
              console.error('[evolution-api] send-text timed out after 25s');
              return new Response(
                JSON.stringify({
                  accepted: true,
                  pending: true,
                  timed_out: true,
                  instanceName,
                  number,
                  message: 'Timeout: o servidor WhatsApp não respondeu a tempo. A mensagem pode ter sido enviada.',
                }),
                { status: 202, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
              );
            }
            throw fetchErr;
          }
          clearTimeout(sendTextTimeout);
          respStatus = response.status; respOk = response.ok; data = await response.json();
        }

        console.log('[evolution-api] Send text response:', JSON.stringify(data).substring(0, 300));

        const dataStr = JSON.stringify(data);
        if (!respOk && dataStr.toLowerCase().includes('connection closed')) {
          console.error('[evolution-api] WhatsApp instance connection closed');
          return new Response(
            JSON.stringify({
              error: 'Instância WhatsApp desconectada no servidor. Reconecte a instância antes de enviar mensagens.',
              connection_closed: true,
            }),
            { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        return new Response(
          JSON.stringify(data),
          { status: respOk ? 200 : respStatus, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      case 'send-media': {
        // Send media (image, document, etc.)
        const { instanceName, number, mediatype, media, caption, fileName } = body;
        
        if (!instanceName || !number || !mediatype || !media) {
          return new Response(
            JSON.stringify({ error: 'instanceName, number, mediatype, and media are required' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        const sendMediaTarget = await resolveEvolutionCredentials(instanceName);
        const response = await fetch(`${sendMediaTarget.baseUrl}/message/sendMedia/${instanceName}`, {
          method: 'POST',
          headers: sendMediaTarget.headers,
          body: JSON.stringify({
            number,
            mediatype,
            media,
            caption: caption || '',
            fileName: fileName || '',
          }),
        });

        const data = await response.json();
        console.log('[evolution-api] Send media response:', data);

        return new Response(
          JSON.stringify(data),
          { status: response.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      case 'delete-instance': {
        // Delete an instance
        const { instanceName } = body;
        
        if (!instanceName) {
          return new Response(
            JSON.stringify({ error: 'instanceName is required' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        const deleteTarget = await resolveEvolutionCredentials(instanceName);
        const deleteBaseUrl = deleteTarget.baseUrl;
        const deleteHeaders = deleteTarget.headers;

        const response = await fetch(`${deleteBaseUrl}/instance/delete/${instanceName}`, {
          method: 'DELETE',
          headers: deleteHeaders,
        });

        const data = await response.json();
        console.log('[evolution-api] Delete instance response:', data);

        // If instance doesn't exist in Evolution API (404) or auth fails (401/403), still return success
        // This allows cleaning up stale DB records when credentials are invalid
        if (response.status === 404 || response.status === 401 || response.status === 403) {
          console.log(`[evolution-api] Instance returned ${response.status}, returning success for DB cleanup`);
          return new Response(
            JSON.stringify({ 
              status: 'SUCCESS', 
              message: `Evolution API returned ${response.status}. Instance can be deleted from DB.`,
              canDeleteFromDB: true 
            }),
            { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        return new Response(
          JSON.stringify(data),
          { status: response.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      case 'logout': {
        // Logout from an instance (endpoint varies by Evolution version)
        const { instanceName } = body;

        if (!instanceName) {
          return new Response(
            JSON.stringify({ error: 'instanceName is required' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        // Try common variants
        const attempts: Array<{ endpoint: string; init: RequestInit }> = [
          { endpoint: `/instance/logout/${encodeURIComponent(instanceName)}`, init: { method: 'DELETE' } },
          { endpoint: `/instance/logout/${encodeURIComponent(instanceName)}`, init: { method: 'POST' } },
          { endpoint: `/instance/logout`, init: { method: 'POST', body: JSON.stringify({ instanceName }) } },
        ];

        let last: { res: Response; json: any } | null = null;
        for (const a of attempts) {
          last = await fetchEvolutionJson(a.endpoint, a.init);
          if (last.res.ok) break;
        }

        const status = last?.res.status ?? 502;
        const data = last?.json ?? { error: 'No response' };
        console.log('[evolution-api] Logout response:', data);

        return new Response(
          JSON.stringify({ ...data, _version: EVOLUTION_API_FUNC_VERSION }),
          { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      case 'restart': {
        // Restart an instance (endpoint varies by Evolution version)
        const { instanceName } = body;

        if (!instanceName) {
          return new Response(
            JSON.stringify({ error: 'instanceName is required' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        const attempts: Array<{ endpoint: string; init: RequestInit }> = [
          { endpoint: `/instance/restart/${encodeURIComponent(instanceName)}`, init: { method: 'PUT' } },
          { endpoint: `/instance/restart/${encodeURIComponent(instanceName)}`, init: { method: 'POST' } },
          { endpoint: `/instance/restart`, init: { method: 'POST', body: JSON.stringify({ instanceName }) } },
        ];

        let last: { res: Response; json: any } | null = null;
        for (const a of attempts) {
          last = await fetchEvolutionJson(a.endpoint, a.init);
          if (last.res.ok) break;
        }

        const status = last?.res.status ?? 502;
        const data = last?.json ?? { error: 'No response' };
        console.log('[evolution-api] Restart response:', data);

        return new Response(
          JSON.stringify({ ...data, _version: EVOLUTION_API_FUNC_VERSION }),
          { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      case 'fetchGroups': {
        // Fetch all groups from a WhatsApp instance
        const { instanceId } = body;

        if (!instanceId) {
          return new Response(
            JSON.stringify({ error: 'instanceId is required' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        // Get instance_name by ID
        const { data: instRow, error: instErr } = await supabaseService
          .from('whatsapp_instances')
          .select('instance_name, api_url, api_key, provider_type')
          .eq('id', instanceId)
          .single();

        if (instErr || !instRow) {
          return new Response(
            JSON.stringify({ error: 'Instance not found', detail: instErr?.message }),
            { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        // resolveEvolutionCredentials has a full fallback chain:
        //   1. whatsapp_instances (by instance_name, where api_url+api_key non-null)
        //   2. whatsapp_default_config default_instance
        //   3. client_crm_whatsapp_config (detects Manager V2 by URL pattern)
        //   4. global env vars
        // This is the same chain registerWebhook uses, so it finds the right credentials.
        const fetchGroupsTarget = await resolveEvolutionCredentials(instRow.instance_name);

        // Also check the raw base URL — global env var could be a stevo URL too
        const resolvedIsManagerV2 =
          fetchGroupsTarget.providerType === 'manager_v2' ||
          isStevoManagerV2Url(fetchGroupsTarget.baseUrl);

        console.log(`[evolution-api] fetchGroups instance=${instRow.instance_name} db_provider=${instRow.provider_type} db_api_url=${instRow.api_url} resolved_provider=${fetchGroupsTarget.providerType} resolvedIsManagerV2=${resolvedIsManagerV2} source=${fetchGroupsTarget.source}`);

        if (resolvedIsManagerV2) {
          const result = await ManagerV2.listGroups({ baseUrl: fetchGroupsTarget.baseUrl, apiKey: fetchGroupsTarget.apiKey });
          const rawSnippet = JSON.stringify(result.data).substring(0, 500);
          console.log(`[evolution-api] fetchGroups mgr-v2: url=${fetchGroupsTarget.baseUrl} status=${result.status} ok=${result.ok} data=${rawSnippet}`);

          if (!result.ok) {
            // Return 200 so frontend can display the actual error
            return new Response(
              JSON.stringify({ error: `Manager V2 /group/list falhou (${result.status})`, detail: result.data, _debug: { url: fetchGroupsTarget.baseUrl, source: fetchGroupsTarget.source } }),
              { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
          }

          const raw = result.data;
          const firstItem = Array.isArray(raw) ? raw[0] : Array.isArray(raw?.data) ? raw.data[0] : null;
          console.log(`[evolution-api] fetchGroups mgr-v2 first item keys: ${firstItem ? Object.keys(firstItem).join(',') : 'none'}`);

          const groups = mapFetchedGroups(Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : raw);
          console.log(`[evolution-api] fetchGroups mgr-v2 mapped ${groups.length} groups`);

          return new Response(
            JSON.stringify(groups.map((g: any) => ({ id: g.id, subject: g.subject, name: g.subject, size: 0 }))),
            { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        // Standard Evolution API path
        console.log(`[evolution-api] fetchGroups evolution url=${fetchGroupsTarget.baseUrl} instance=${instRow.instance_name}`);
        const { lastRes, lastData } = await fetchGroupsFromInstance(fetchGroupsTarget.baseUrl, fetchGroupsTarget.headers, instRow.instance_name);
        console.log('[evolution-api] fetchGroups evo response:', JSON.stringify(lastData).substring(0, 500));

        return new Response(
          JSON.stringify(lastData || { error: 'Failed to fetch groups' }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      case 'setInstanceCredentials': {
        // Admin-only: update api_url, api_key, provider_type for an existing instance
        const { instanceId, apiUrl: newApiUrl, apiKey: newApiKey, providerType: newProviderType } = body;
        if (!instanceId || !newApiUrl || !newApiKey) {
          return new Response(
            JSON.stringify({ error: 'instanceId, apiUrl and apiKey are required' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }
        const { error: updateErr } = await supabaseService
          .from('whatsapp_instances')
          .update({
            api_url: String(newApiUrl).replace(/\/+$/, ''),
            api_key: String(newApiKey),
            provider_type: newProviderType || 'manager_v2',
          })
          .eq('id', instanceId);
        if (updateErr) {
          return new Response(
            JSON.stringify({ error: 'DB update failed', detail: updateErr.message }),
            { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({ success: true, message: 'Credentials updated' }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      case 'debugInstance': {
        // Diagnostic: returns raw DB data for an instance without external calls
        const { instanceId } = body;
        if (!instanceId) return new Response(JSON.stringify({ error: 'instanceId required' }), { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });

        const { data: dbInst } = await supabaseService
          .from('whatsapp_instances')
          .select('id, instance_name, api_url, api_key, provider_type, status')
          .eq('id', instanceId)
          .single();

        const { data: allConfigured } = await supabaseService
          .from('whatsapp_instances')
          .select('instance_name, api_url, provider_type')
          .not('api_url', 'is', null);

        const { data: defaultConf } = await supabaseService
          .from('whatsapp_default_config')
          .select('setting_key, setting_value')
          .eq('setting_key', 'default_instance')
          .maybeSingle();

        const { data: crmConf } = await supabaseService
          .from('client_crm_whatsapp_config')
          .select('server_url, api_key')
          .limit(1)
          .maybeSingle();

        const resolved = dbInst ? await resolveEvolutionCredentials(dbInst.instance_name) : null;

        return new Response(JSON.stringify({
          dbInstance: { ...dbInst, api_key: dbInst?.api_key ? '***set***' : null },
          configuredInstances: (allConfigured || []).map(i => ({ instance_name: i.instance_name, api_url: i.api_url, provider_type: i.provider_type })),
          defaultConfig: defaultConf,
          crmConfig: crmConf ? { server_url: crmConf.server_url, api_key: crmConf.api_key ? '***set***' : null } : null,
          resolved: resolved ? { providerType: resolved.providerType, source: resolved.source, baseUrl: resolved.baseUrl, hasKey: !!resolved.apiKey } : null,
          globalEvolutionUrl: evolutionBaseUrl,
          isGlobalStevo: isStevoManagerV2Url(evolutionBaseUrl),
        }), { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      }

      case 'syncGroups': {
        const { instanceId } = body;

        if (!instanceId) {
          return new Response(
            JSON.stringify({ error: 'instanceId is required' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        const canView = await userCanViewWhatsAppInstance(supabaseService, user.id, instanceId);
        if (!canView) {
          return new Response(
            JSON.stringify({ error: 'Forbidden' }),
            { status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        const { data: syncInstRow, error: syncInstErr } = await supabaseService
          .from('whatsapp_instances')
          .select('instance_name')
          .eq('id', instanceId)
          .single();

        if (syncInstErr || !syncInstRow) {
          return new Response(
            JSON.stringify({ error: 'Instance not found' }),
            { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        const syncTarget = await resolveEvolutionCredentials(syncInstRow.instance_name);
        console.log(`[evolution-api] syncGroups provider=${syncTarget.providerType} source=${syncTarget.source} instance=${syncInstRow.instance_name}`);

        let groupsPayload: any = null;
        let fetchError: string | null = null;

        if (syncTarget.providerType === 'manager_v2') {
          const result = await ManagerV2.listGroups({ baseUrl: syncTarget.baseUrl, apiKey: syncTarget.apiKey });
          if (!result.ok) {
            fetchError = `Manager V2 /group/list failed: ${result.status} ${JSON.stringify(result.data).substring(0, 200)}`;
          } else {
            const raw = result.data;
            groupsPayload = Array.isArray(raw) ? raw : Array.isArray(raw?.data) ? raw.data : raw;
          }
        } else {
          const { lastRes, lastData } = await fetchGroupsFromInstance(syncTarget.baseUrl, syncTarget.headers, syncInstRow.instance_name);
          if (!lastRes?.ok) {
            fetchError = `Evolution API failed: ${lastRes?.status} ${JSON.stringify(lastData).substring(0, 200)}`;
          } else {
            groupsPayload = lastData;
          }
        }

        if (fetchError) {
          console.error(`[evolution-api] syncGroups fetchError: ${fetchError}`);
          return new Response(
            JSON.stringify({ error: fetchError }),
            { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        const syncResult = await syncGroupsToConversations(supabaseService, instanceId, groupsPayload);

        return new Response(
          JSON.stringify({ success: true, ...syncResult }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      case 'fetchGroupParticipants': {
        const { instanceId, groupJid } = body;
        if (!instanceId || !groupJid) {
          return new Response(
            JSON.stringify({ error: 'instanceId and groupJid are required' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        const supabaseService2 = createClient(
          Deno.env.get('SUPABASE_URL')!,
          Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
        );

        const { data: instance, error: instanceError } = await supabaseService2
          .from('whatsapp_instances')
          .select('instance_name, api_url, api_key')
          .eq('id', instanceId)
          .single();

        if (instanceError || !instance) {
          return new Response(
            JSON.stringify({ error: 'Instance not found' }),
            { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        const apiBaseUrl = instance.api_url ? normalizeBaseUrl(instance.api_url) : evolutionBaseUrl;
        const apiHeaders = instance.api_key ? buildEvolutionHeaders(instance.api_key) : evolutionHeaders;

        // Try multiple endpoint variants used by Evolution API versions
        const attempts = [
          { method: 'GET',  url: `${apiBaseUrl}/group/participants/${instance.instance_name}?groupJid=${encodeURIComponent(groupJid)}` },
          { method: 'POST', url: `${apiBaseUrl}/group/participants/${instance.instance_name}`, body: JSON.stringify({ groupJid }) },
          { method: 'GET',  url: `${apiBaseUrl}/group/findGroupInfos/${instance.instance_name}?groupJid=${encodeURIComponent(groupJid)}` },
        ];

        let lastStatus = 500;
        let lastBody: any = null;
        for (const a of attempts) {
          try {
            const res = await fetch(a.url, {
              method: a.method,
              headers: { ...apiHeaders, 'Content-Type': 'application/json' },
              body: a.body,
            });
            const text = await res.text();
            let parsed: any = null;
            try { parsed = JSON.parse(text); } catch { parsed = text; }
            lastStatus = res.status;
            lastBody = parsed;
            console.log(`[evolution-api] fetchGroupParticipants ${a.method} ${a.url} -> ${res.status}`);
            if (res.ok) {
              const participants = Array.isArray(parsed?.participants)
                ? parsed.participants
                : (Array.isArray(parsed) ? parsed : (parsed?.data?.participants ?? []));
              return new Response(
                JSON.stringify({ participants, raw: parsed }),
                { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
              );
            }
          } catch (e) {
            console.error('[evolution-api] fetchGroupParticipants attempt error:', e);
          }
        }

        return new Response(
          JSON.stringify({ error: 'Failed to fetch participants', detail: lastBody }),
          { status: lastStatus, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      case 'sendGroupText': {
        // Send text message to a WhatsApp group
        const { instanceId, groupJid, message } = body;
        
        if (!instanceId || !groupJid || !message) {
          return new Response(
            JSON.stringify({ error: 'instanceId, groupJid, and message are required' }),
            { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        // Get instance credentials from database
        const supabaseService = createClient(
          Deno.env.get('SUPABASE_URL')!,
          Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
        );

        const { data: instance, error: instanceError } = await supabaseService
          .from('whatsapp_instances')
          .select('instance_name, api_url, api_key')
          .eq('id', instanceId)
          .single();

        if (instanceError || !instance) {
          return new Response(
            JSON.stringify({ error: 'Instance not found' }),
            { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
          );
        }

        // Use instance-specific API credentials if available
        const apiBaseUrl = instance.api_url ? normalizeBaseUrl(instance.api_url) : evolutionBaseUrl;
        const apiHeaders = instance.api_key ? buildEvolutionHeaders(instance.api_key) : evolutionHeaders;

        console.log(`[evolution-api] sendGroupText to ${groupJid} using ${instance.api_url ? 'custom' : 'global'} credentials`);

        // Format groupJid - ensure it has @g.us suffix
        const formattedJid = groupJid.includes('@') ? groupJid : `${groupJid}@g.us`;

        const response = await fetch(`${apiBaseUrl}/message/sendText/${instance.instance_name}`, {
          method: 'POST',
          headers: apiHeaders,
          body: JSON.stringify({
            number: formattedJid,
            text: message,
          }),
        });

        const data = await response.json();
        console.log('[evolution-api] sendGroupText response:', data);

        return new Response(
          JSON.stringify(data),
          { status: response.status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      default:
        return new Response(
          JSON.stringify({ 
            error: 'Invalid action',
            availableActions: [
              'create-instance',
              'connect',
              'qr-code',
              'status',
              'list-instances',
              'list-instances-custom',
              'set-webhook-custom',
              'send-text',
              'sendText',
              'send-media',
              'set-webhook',
              'delete-instance',
              'logout',
              'restart',
              'diagnose',
              'fetchGroups',
              'syncGroups',
              'sendGroupText'
            ],
            _version: EVOLUTION_API_FUNC_VERSION
          }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
    }
  } catch (error) {
    console.error('[evolution-api] Error:', error);
    return new Response(
      JSON.stringify({ 
        error: error instanceof Error ? error.message : 'Unknown error',
        _version: EVOLUTION_API_FUNC_VERSION
      }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
