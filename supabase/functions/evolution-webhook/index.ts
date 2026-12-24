import { createClient } from "@supabase/supabase-js";
import { registrarWhisper } from "../_consumo/registroConsumo.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

// Evolution API v2.x sometimes uses different base paths.
const ROUTE_PREFIXES = ['', '/api/v1', '/api/v2', '/v1', '/v2'];

function normalizeBaseUrl(input: string) {
  return input.replace(/\/manager\/?$/i, '').replace(/\/+$/g, '');
}

// Some installs expect "apikey", others expect "Authorization: Bearer <key>".
function buildEvolutionHeaders(apiKey: string) {
  return {
    'Content-Type': 'application/json',
    apikey: apiKey,
    Authorization: `Bearer ${apiKey}`,
    'x-api-key': apiKey,
  };
}

// Transcreve áudio de WhatsApp (Whisper) pra o agente de IA e o time "ouvirem"
// a mensagem como texto. Falha silenciosa: sem transcrição, segue como [Áudio].
async function transcribeAudio(base64: string, mimetype: string): Promise<string | null> {
  try {
    const OPENAI_API_KEY = Deno.env.get('OPENAI_API_KEY');
    if (!OPENAI_API_KEY) return null;
    let b64 = base64;
    if (b64.includes('base64,')) b64 = b64.split('base64,').pop() || '';
    const binary = atob(b64);
    if (binary.length > 24 * 1024 * 1024) return null; // limite do Whisper ~25MB
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    const ext = mimetype.includes('mp4') ? 'm4a' : mimetype.includes('mpeg') ? 'mp3' : 'ogg';
    const form = new FormData();
    form.append('file', new Blob([bytes], { type: mimetype || 'audio/ogg' }), `audio.${ext}`);
    form.append('model', 'whisper-1');
    form.append('language', 'pt');
    const resp = await fetch('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${OPENAI_API_KEY}` },
      body: form,
      signal: AbortSignal.timeout(45000),
    });
    if (!resp.ok) {
      console.error('Whisper falhou:', resp.status, (await resp.text()).slice(0, 200));
      return null;
    }
    const out = await resp.json();
    registrarWhisper('evolution-webhook (áudio)', out, { audioBytes: bytes.length, audioTipo: mimetype || 'audio/ogg' });
    const text = String(out?.text || '').trim();
    return text || null;
  } catch (e) {
    console.error('Erro na transcrição de áudio:', e);
    return null;
  }
}

// Helper to download media from Evolution API and upload to Supabase Storage
async function downloadAndStoreMedia(
  supabase: any,
  instanceName: string,
  messageId: string,
  mediaType: string,
  mimetype: string,
  evolutionBaseUrlOverride?: string | null,
  evolutionApiKeyOverride?: string | null,
): Promise<string | null> {
  try {
    const EVOLUTION_API_URL = Deno.env.get('EVOLUTION_API_URL');
    const EVOLUTION_API_KEY = Deno.env.get('EVOLUTION_API_KEY');

    const apiBaseUrlRaw = (evolutionBaseUrlOverride || EVOLUTION_API_URL) ?? '';
    const apiKey = (evolutionApiKeyOverride || EVOLUTION_API_KEY) ?? '';

    if (!apiBaseUrlRaw || !apiKey) {
      console.error('Evolution API credentials not configured for media download');
      return null;
    }

    const baseUrl = normalizeBaseUrl(apiBaseUrlRaw);
    const headers = buildEvolutionHeaders(apiKey);

    const fetchWithPrefixes = async (path: string, init?: RequestInit) => {
      for (const prefix of ROUTE_PREFIXES) {
        const url = `${baseUrl}${prefix}${path}`;
        const response = await fetch(url, {
          ...init,
          headers: { ...headers, ...(init?.headers || {}) },
        });
        // Stop early on success OR on non-404/405 to surface auth errors quickly.
        if (response.ok || (response.status !== 404 && response.status !== 405)) {
          return response;
        }
      }
      // fallback
      return fetch(`${baseUrl}${ROUTE_PREFIXES[0]}${path}`, {
        ...init,
        headers: { ...headers, ...(init?.headers || {}) },
      });
    };

    // Call Evolution API to get base64 media
    const response = await fetchWithPrefixes(`/chat/getBase64FromMediaMessage/${instanceName}`, {
      method: 'POST',
      body: JSON.stringify({
        message: { key: { id: messageId } },
        convertToMp4: mediaType === 'audio', // Convert audio to mp4 for better compatibility
      }),
    });

    if (!response.ok) {
      console.error('Failed to get base64 from Evolution:', response.status, await response.text());
      return null;
    }

    const data = await response.json();
    let base64Data: string | null = data.base64 || null;

    // Some providers return "data:<mime>;base64,<...>".
    if (base64Data?.includes('base64,')) {
      base64Data = base64Data.split('base64,').pop() || null;
    }

    if (!base64Data) {
      console.error('No base64 data returned from Evolution API');
      return null;
    }

    // Determine file extension
    const extMap: Record<string, string> = {
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
      'image/gif': 'gif',
      'video/mp4': 'mp4',
      'video/3gpp': '3gp',
      'audio/ogg; codecs=opus': 'ogg',
      'audio/mpeg': 'mp3',
      'audio/mp4': 'm4a',
      'application/pdf': 'pdf',
    };
    const ext = extMap[mimetype] || mimetype.split('/')[1] || 'bin';
    const fileName = `${messageId}.${ext}`;
    const storagePath = `whatsapp/${mediaType}/${fileName}`;

    // Convert base64 to Uint8Array
    const binaryString = atob(base64Data);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) {
      bytes[i] = binaryString.charCodeAt(i);
    }

    // Upload to Supabase Storage
    const { error: uploadError } = await supabase.storage
      .from('whatsapp-media')
      .upload(storagePath, bytes, {
        contentType: mimetype,
        upsert: true,
      });

    if (uploadError) {
      console.error('Error uploading to storage:', uploadError);
      return null;
    }

    // Get public URL
    const { data: urlData } = supabase.storage
      .from('whatsapp-media')
      .getPublicUrl(storagePath);

    console.log('Media stored successfully:', urlData.publicUrl);
    return urlData.publicUrl;

  } catch (error) {
    console.error('Error downloading/storing media:', error);
    return null;
  }
}

// Salva mídia que o Stevo JÁ manda embutida no webhook (campo base64) — sem
// precisar chamar getBase64FromMediaMessage (que dá 404 no servidor atual).
// Essa é a razão dos áudios ficarem sem media_url: o download por API quebrou,
// mas o arquivo já vinha no payload o tempo todo.
async function storeBase64Media(
  supabase: any,
  base64Raw: string,
  messageId: string,
  mediaType: string,
  mimetype: string,
): Promise<string | null> {
  try {
    let base64Data = base64Raw;
    if (base64Data.includes('base64,')) base64Data = base64Data.split('base64,').pop() || '';
    base64Data = base64Data.replace(/\s/g, '');
    if (!base64Data) return null;
    const extMap: Record<string, string> = {
      'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif',
      'video/mp4': 'mp4', 'video/3gpp': '3gp',
      'audio/ogg; codecs=opus': 'ogg', 'audio/ogg': 'ogg', 'audio/mpeg': 'mp3', 'audio/mp4': 'm4a',
      'application/pdf': 'pdf',
    };
    const ext = extMap[mimetype] || mimetype.split(';')[0].split('/')[1] || 'bin';
    const storagePath = `whatsapp/${mediaType}/${messageId}.${ext}`;
    const binaryString = atob(base64Data);
    const bytes = new Uint8Array(binaryString.length);
    for (let i = 0; i < binaryString.length; i++) bytes[i] = binaryString.charCodeAt(i);
    const { error: uploadError } = await supabase.storage
      .from('whatsapp-media')
      .upload(storagePath, bytes, { contentType: mimetype, upsert: true });
    if (uploadError) { console.error('storeBase64Media upload error:', uploadError); return null; }
    const { data: urlData } = supabase.storage.from('whatsapp-media').getPublicUrl(storagePath);
    return urlData.publicUrl;
  } catch (e) {
    console.error('storeBase64Media error:', e);
    return null;
  }
}

// vCard do WhatsApp -> "Nome\n+55 31 99999-9999" (usa o waid quando vem, que é o número certo)
function vcardParaTexto(displayName: string | null | undefined, vcard: string | null | undefined): string {
  const v = String(vcard || '');
  const fn = v.match(/^FN:(.+)$/m)?.[1]?.trim();
  const fones: string[] = [];
  for (const m of v.matchAll(/^TEL[^:]*?(?:waid=(\d+))?[^:]*:(.+)$/gm)) {
    const f = m[1] ? `+${m[1]}` : m[2].trim();
    if (f && !fones.includes(f)) fones.push(f);
  }
  return [displayName || fn || 'Contato', ...fones].join('\n');
}

Deno.serve(async (req) => {
  // Handle CORS preflight
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const supabase = createClient(
      Deno.env.get('SUPABASE_URL') ?? '',
      Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
    );

    const body = await req.json();
    
    let event = body.event;
    // Manager V2 uses `instanceName` (camelCase); Evolution uses `instance`
    let instanceName = body.instance || body.instanceName;
    let data = body.data;

    // ============ Manager V2 adapter ============
    // Manager V2 sends: Message (inbound), SendMessage (outbound), Receipt (delivery), ReadReceipt
    // Structure: { event, instanceName, instanceId, data: { Info: {...}, Message: {...} } }
    const isManagerV2 = !!body.instanceName && !body.instance;
    if (isManagerV2) {
      console.log(`[webhook][mgrV2] raw event=${event} instance=${instanceName}`);
      if (event === 'Message' || event === 'SendMessage' || event === 'HistorySync') {
        // Normalize to Evolution's messages.upsert format
        const info = data?.Info || {};
        const msg = data?.Message || {};
        // Extract text from various message formats
        const text =
          msg.conversation ||
          msg.extendedTextMessage?.text ||
          msg.imageMessage?.caption ||
          msg.videoMessage?.caption ||
          msg.documentMessage?.caption ||
          '';
        // Determine media type
        let messageType = 'conversation';
        let mediaPayload: any = null;
        if (msg.imageMessage) { messageType = 'imageMessage'; mediaPayload = msg.imageMessage; }
        else if (msg.audioMessage) { messageType = 'audioMessage'; mediaPayload = msg.audioMessage; }
        else if (msg.videoMessage) { messageType = 'videoMessage'; mediaPayload = msg.videoMessage; }
        else if (msg.documentMessage) { messageType = 'documentMessage'; mediaPayload = msg.documentMessage; }
        else if (msg.stickerMessage) { messageType = 'stickerMessage'; mediaPayload = msg.stickerMessage; }
        else if (msg.extendedTextMessage) { messageType = 'extendedTextMessage'; }

        // Normalize JIDs - strip device suffix (e.g. "553189840003:85@s.whatsapp.net" -> "553189840003@s.whatsapp.net")
        const stripDevice = (jid: string) => {
          if (!jid) return jid;
          return jid.replace(/:\d+@/, '@');
        };
        const remoteJid = stripDevice(info.Chat || '');
        const senderJid = stripDevice(info.Sender || '');
        const fromMe = info.IsFromMe === true;
        const isGroup = info.IsGroup === true || remoteJid.endsWith('@g.us');

        data = {
          key: {
            remoteJid,
            fromMe,
            id: info.ID || '',
            participant: isGroup ? senderJid : undefined,
          },
          message: msg,
          messageType,
          messageTimestamp: info.Timestamp
            ? Math.floor(new Date(info.Timestamp).getTime() / 1000)
            : Math.floor(Date.now() / 1000),
          pushName: info.PushName || '',
          // include media payload at top level for downstream handlers if any
          mediaPayload,
          _text: text,
        };
        event = 'messages.upsert';
      } else if (event === 'Receipt' || event === 'ReadReceipt') {
        // Map to status update — for now just log and return ok
        console.log(`[webhook][mgrV2] receipt event ignored (status update)`);
        return new Response(JSON.stringify({ success: true, ignored: 'receipt' }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      } else if (event === 'Connected' || event === 'Disconnected' || event === 'LoggedOut' || event === 'PairSuccess' || event === 'QR') {
        // connection updates — minimal handling
        const status = (event === 'Connected' || event === 'PairSuccess') ? 'connected' : 'disconnected';
        data = { state: status };
        event = 'connection.update';
      } else {
        console.log(`[webhook][mgrV2] unhandled event=${event}`);
        return new Response(JSON.stringify({ success: true, unhandled: event }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }
    // ============ End Manager V2 adapter ============

    // TEMPORARY: Log ALL incoming webhook payloads to debug missing group messages
    const remoteJid = data?.key?.remoteJid || data?.remoteJid || '';
    const isGroupEvent = remoteJid.includes('@g.us');
    const participant = data?.key?.participant || '';
    console.log(`[webhook] event=${event} instance=${instanceName} jid=${remoteJid} isGroup=${isGroupEvent} participant=${participant}`);
    
    if (event === 'messages.upsert' || isGroupEvent || !['messages.update', 'connection.update'].includes(event)) {
      console.log('[webhook] Full payload (post-adapter):', JSON.stringify({ event, instanceName, data }, null, 2));
    }

    // Get instance from database (also fetch instance-specific API credentials)
    const { data: instance } = await supabase
      .from('whatsapp_instances')
      .select('id, status, api_url, api_key')
      .eq('instance_name', instanceName)
      .single();

    if (!instance) {
      console.log('Instance not found:', instanceName);
      return new Response(JSON.stringify({ success: false, error: 'Instance not found' }), {
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        status: 404,
      });
    }

    switch (event) {
      case 'messages.upsert':
      case 'message':
      case 'messages':
      case 'message.new':
        await handleIncomingMessage(
          supabase,
          instance.id,
          instanceName,
          data,
          instance.api_url ?? null,
          instance.api_key ?? null,
        );
        break;
      
      case 'messages.update':
        await handleMessageStatusUpdate(supabase, data);
        break;

      // Conversa aberta/lida no celular: zera o "não lidas" do Atendimento.
      case 'chats.update':
      case 'chats.upsert':
        await handleChatsRead(supabase, instance.id, data);
        break;
      
      case 'connection.update':
        await handleConnectionUpdate(supabase, instance.id, instanceName, data);
        break;
      
      case 'qrcode.updated':
        await handleQRCodeUpdate(supabase, instance.id, data);
        break;

      default:
        console.log('[webhook] Unhandled event:', event, '- payload keys:', Object.keys(body).join(','));
    }

    return new Response(JSON.stringify({ success: true }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });

  } catch (error: unknown) {
    console.error('Webhook error:', error);
    const errorMessage = error instanceof Error ? error.message : 'Unknown error';
    return new Response(JSON.stringify({ success: false, error: errorMessage }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      status: 500,
    });
  }
});

async function handleIncomingMessage(
  supabase: any,
  instanceId: string,
  instanceName: string,
  data: any,
  instanceApiUrl: string | null,
  instanceApiKey: string | null,
) {
  console.log('Processing incoming message:', JSON.stringify(data, null, 2));

  const message = data.message || data;
  const key = data.key || message.key;
  
  if (!key) {
    console.log('No message key found');
    return;
  }

  // Get the correct phone/group JID:
  // - remoteJid usually has the phone@s.whatsapp.net or groupId@g.us format
  // - remoteJidAlt may have @lid format (new WhatsApp format)
  // - Some newer versions use phone:N@s.whatsapp.net format (colon separator)
  let remoteJid = key.remoteJid || '';
  const remoteJidAlt = key.remoteJidAlt || '';
  const isGroup = remoteJid.includes('@g.us');
  
  console.log(`[webhook] JID analysis: remoteJid=${remoteJid}, remoteJidAlt=${remoteJidAlt}, isGroup=${isGroup}`);
  
  // If remoteJid is @lid format, try to use remoteJidAlt instead
  if (remoteJid.endsWith('@lid')) {
    if (remoteJidAlt.includes('@s.whatsapp.net') || remoteJidAlt.includes('@g.us')) {
      remoteJid = remoteJidAlt;
    } else {
      // For @lid without a valid alt, try to find phone from participant field (group messages)
      const participant = key.participant || '';
      if (participant.includes('@s.whatsapp.net')) {
        // This is a group message where remoteJid is LID but we have participant info
        // We can't determine the group, so skip
        console.log('Skipping @lid message without valid alt JID, participant:', participant);
        return;
      }
      console.log('Skipping message - @lid format without valid alternative:', remoteJid);
      return;
    }
  }
  
  // Clean up colon-separated JIDs (e.g., "553195575428:8@s.whatsapp.net" -> "553195575428@s.whatsapp.net")
  if (!isGroup && remoteJid.includes(':') && remoteJid.includes('@')) {
    const colonClean = remoteJid.replace(/:\d+@/, '@');
    console.log(`[webhook] Cleaned colon JID: ${remoteJid} -> ${colonClean}`);
    remoteJid = colonClean;
  }
  
  const fromMe = key.fromMe;
  const messageId = key.id;

  // Skip status messages
  if (remoteJid === 'status@broadcast') {
    console.log('Skipping status broadcast');
    return;
  }

  // Skip if we can't extract a valid identifier
  if (!remoteJid.includes('@')) {
    console.log('Skipping message - no @ in JID:', remoteJid);
    return;
  }

  // Extract phone number from JID
  const phone = remoteJid.replace('@s.whatsapp.net', '').replace('@g.us', '');
  
  if (!phone || phone.length < 8) {
    console.log('Invalid phone number extracted:', phone);
    return;
  }

  console.log('Extracted phone:', phone, 'fromMe:', fromMe);

  // Conversas ignoradas (grupos de promoção etc., Fabrício 17/09/2026): não entram no
  // Atendimento nem ocupam banco. Lista em crm_whatsapp_ignored_chats (menu ⋮ da conversa).
  const { data: ignorado } = await supabase.from('crm_whatsapp_ignored_chats').select('phone').eq('phone', phone).maybeSingle();
  if (ignorado) {
    // Exceção (13/11/2026): a conversa do número do financeiro com o dono é por onde ele responde os
    // pedidos do agente de cobrança ("9 pode tirar os juros"). O Fabrício ignorou o próprio número no
    // Atendimento em 19/09 e, desde então, as respostas dele eram descartadas aqui: o agente perguntava
    // e nunca via a resposta. Essa conversa nunca é descartada. O número do financeiro não aparece no
    // Atendimento, então a conversa continua fora da tela.
    let respostaDoDono = false;
    try {
      const { data: cob } = await supabase.from('billing_agent_config').select('instance_id, owner_phone').limit(1).maybeSingle();
      const fim8 = (v: unknown) => String(v ?? '').replace(/\D/g, '').slice(-8);
      respostaDoDono = !!cob?.instance_id && cob.instance_id === instanceId && fim8(cob.owner_phone).length === 8 && fim8(cob.owner_phone) === fim8(phone);
    } catch (_e) { /* sem configuração do agente: segue ignorando */ }
    if (!respostaDoDono) {
      console.log('Conversa ignorada, descartando:', phone);
      return;
    }
    console.log('Conversa ignorada, mas é o dono falando com o agente de cobrança: mantida', phone);
  }
  
  // Get or create contact - use pushName from data level
  // IMPORTANT: Only use pushName when message is NOT from me (fromMe: false)
  // When fromMe is true, pushName is the device owner's name, not the contact's name
  const pushName = fromMe ? undefined : (data.pushName || message.pushName);
  let contact = await getOrCreateContact(supabase, phone, pushName);

  // Foto de perfil do WhatsApp (Fabrício, 04/11/2026): busca na Evolution quando o contato
  // ainda não tem foto ou a última checagem passou de 7 dias (o link do WhatsApp expira em ~10).
  if (!isGroup) {
    await atualizarFotoDoContato(supabase, instanceApiUrl, instanceApiKey, instanceName, contact, phone);
  }

  // Get or create conversation
  let conversation = await getOrCreateConversation(supabase, instanceId, contact.id);
  
  // Determine message content and type
  let content = '';
  let type = 'text';
  let mediaUrl = null;
  let mediaMimetype = null;
  let mediaBase64: string | null = null;
  let reactionTargetRemoteId: string | null = null;

  // Evolution payload formats vary. Common cases:
  // 1) data.message.message => { conversation | extendedTextMessage | imageMessage | ... }
  // 2) data.message => { conversation | imageMessage | audioMessage | ... } (no nested .message)
  // 3) data => { message: { ... }, key: { ... } }
  const msgContainer = data?.data?.message || data?.message || message;
  const msg = msgContainer?.message ?? msgContainer;
  // Stevo (manager_v2) manda o arquivo de mídia embutido no webhook como base64.
  mediaBase64 = (msg as any)?.base64 || (msgContainer as any)?.base64 || (data as any)?.base64 || (data as any)?.data?.base64 || null;
  
  if (msg) {
    // Text messages - check all possible text fields
    if (msg.conversation) {
      content = msg.conversation;
    } else if (msg.extendedTextMessage?.text) {
      content = msg.extendedTextMessage.text;
    } else if (msg.buttonsResponseMessage?.selectedButtonId) {
      content = msg.buttonsResponseMessage.selectedDisplayText || msg.buttonsResponseMessage.selectedButtonId;
    } else if (msg.listResponseMessage?.title) {
      content = msg.listResponseMessage.title;
    } else if (msg.templateButtonReplyMessage?.selectedDisplayText) {
      content = msg.templateButtonReplyMessage.selectedDisplayText;
    } else if (msg.imageMessage) {
      type = 'image';
      content = msg.imageMessage.caption || '[Imagem]';
      mediaMimetype = msg.imageMessage.mimetype;
      mediaUrl = msg.imageMessage.url;
    } else if (msg.audioMessage) {
      type = 'audio';
      content = '[Áudio]';
      mediaMimetype = msg.audioMessage.mimetype;
      mediaUrl = msg.audioMessage.url;
    } else if (msg.videoMessage) {
      type = 'video';
      content = msg.videoMessage.caption || '[Vídeo]';
      mediaMimetype = msg.videoMessage.mimetype;
      mediaUrl = msg.videoMessage.url;
    } else if (msg.documentMessage) {
      type = 'document';
      content = msg.documentMessage.fileName || '[Documento]';
      mediaMimetype = msg.documentMessage.mimetype;
      mediaUrl = msg.documentMessage.url;
    } else if (msg.stickerMessage) {
      type = 'sticker';
      content = '[Sticker]';
      mediaMimetype = msg.stickerMessage.mimetype || 'image/webp';
      mediaUrl = msg.stickerMessage.url;
    } else if (msg.contactMessage || msg.contactsArrayMessage) {
      // Cartão de contato: nome + telefones lidos do vCard, em texto, pra aparecer
      // no Atendimento e a IA conseguir ler (22/09/2026).
      type = 'contact';
      const cards = msg.contactsArrayMessage?.contacts?.length ? msg.contactsArrayMessage.contacts : [msg.contactMessage];
      content = cards.map((c: any) => vcardParaTexto(c?.displayName, c?.vcard)).filter(Boolean).join('\n\n') || '[Contato]';
    } else if (msg.locationMessage) {
      type = 'location';
      content = '[Localização]';
    } else if (msg.reactionMessage) {
      // Reação (❤️ 👍): grava apontando pra mensagem reagida e o Atendimento mostra
      // o emoji embaixo dela (14/09/2026). Texto vazio = a pessoa removeu a reação.
      type = 'reaction';
      content = String(msg.reactionMessage.text || '');
      reactionTargetRemoteId = msg.reactionMessage.key?.id || null;
    } else if (msg.protocolMessage || msg.senderKeyDistributionMessage) {
      // Skip protocol/system messages - they're not user content
      console.log('Skipping protocol/system message');
      return;
    } else if (msg.templateMessage) {
      // Handle template messages (WhatsApp Business)
      type = 'template';
      const template = msg.templateMessage?.interactiveMessageTemplate || msg.templateMessage?.hydratedFourRowTemplate;
      content = template?.body?.text || '[Mensagem de Template]';
    }
  }

  // If we still have no content, skip safely (no substring on undefined)
  if (!content && type === 'text') {
    const messageType = data.messageType || message.messageType;
    console.log('Skipping message with no content. MessageType:', messageType);
    return;
  }

  // Check for duplicate message
  const { data: existingMessage } = await supabase
    .from('crm_whatsapp_messages')
    .select('id')
    .eq('remote_id', messageId)
    .maybeSingle();

  if (existingMessage) {
    console.log('Message already exists, skipping:', messageId);
    return;
  }

  // If this is a media message, store it in Supabase Storage.
  let storedMediaUrl = mediaUrl;
  if (['image', 'video', 'audio', 'document', 'sticker'].includes(type)) {
    if (mediaBase64) {
      // Caminho principal (Stevo): o arquivo já veio embutido no webhook.
      console.log(`Storing inline base64 ${type} for message ${messageId}...`);
      const url = await storeBase64Media(supabase, mediaBase64, messageId, type, mediaMimetype || 'application/octet-stream');
      if (url) { storedMediaUrl = url; console.log(`Media stored (base64): ${url}`); }
      // Áudio recebido: transcreve pra virar texto no histórico — o agente de IA
      // responde ao conteúdo e o time lê sem precisar ouvir.
      if (type === 'audio' && !fromMe) {
        const transcript = await transcribeAudio(mediaBase64, mediaMimetype || 'audio/ogg');
        if (transcript) {
          content = `🎙️ ${transcript}`;
          console.log(`Áudio transcrito (${transcript.length} chars)`);
        }
      }
    } else if (mediaUrl) {
      // Fallback: baixa pela API (Evolution legado).
      console.log(`Downloading ${type} media for message ${messageId}...`);
      const downloadedUrl = await downloadAndStoreMedia(
        supabase, instanceName, messageId, type,
        mediaMimetype || 'application/octet-stream',
        instanceApiUrl, instanceApiKey,
      );
      if (downloadedUrl) { storedMediaUrl = downloadedUrl; console.log(`Media stored at: ${storedMediaUrl}`); }
      else console.log('Failed to download media, keeping original URL (may expire)');
    }
  }

  // Extract sender info for group messages (from participant field)
  let senderPhone: string | null = null;
  let senderName: string | null = null;
  if (isGroup && !fromMe) {
    const participantRaw = key.participant || key.participantAlt || '';
    const participantClean = participantRaw
      .replace(/:\d+@/, '@')
      .replace('@s.whatsapp.net', '')
      .replace('@lid', '');
    if (participantClean && /^\d+$/.test(participantClean)) {
      senderPhone = participantClean;
    }
    senderName = data.pushName || message.pushName || null;
  }

  // Id do WhatsApp da mensagem respondida (reply) ou reagida: é o mesmo pra todo mundo do
  // grupo, então dá pra casar com o que a gente enviou de qualquer número (aprovação de criativo)
  const ctxOf = (m: any) => m?.contextInfo || m?.ContextInfo || null;
  const ctx = msg ? (ctxOf(msg.extendedTextMessage) || ctxOf(msg.imageMessage) || ctxOf(msg.videoMessage) ||
    ctxOf(msg.audioMessage) || ctxOf(msg.documentMessage) || ctxOf(msg.stickerMessage) ||
    ctxOf(msg.ExtendedTextMessage) || (data as any)?.contextInfo) : null;
  const quotedRemoteId: string | null = type === 'reaction'
    ? reactionTargetRemoteId
    : (ctx?.stanzaId || ctx?.stanzaID || ctx?.StanzaID || ctx?.StanzaId || null);

  let quotedMessageId: string | null = null;
  if (type === 'reaction') {
    if (reactionTargetRemoteId) {
      const { data: alvo } = await supabase
        .from('crm_whatsapp_messages')
        .select('id')
        .eq('conversation_id', conversation.id)
        .or(`remote_id.eq.${reactionTargetRemoteId},whatsapp_message_id.eq.${reactionTargetRemoteId}`)
        .limit(1)
        .maybeSingle();
      quotedMessageId = alvo?.id || null;
    }
    if (quotedMessageId) {
      // uma reação por lado por mensagem: trocar ou remover apaga a anterior
      await supabase
        .from('crm_whatsapp_messages')
        .delete()
        .eq('conversation_id', conversation.id)
        .eq('type', 'reaction')
        .eq('direction', fromMe ? 'outbound' : 'inbound')
        .eq('quoted_message_id', quotedMessageId);
    }
    if (!content) return;
  }

  // Insert message
  const { error: msgError } = await supabase
    .from('crm_whatsapp_messages')
    .insert({
      conversation_id: conversation.id,
      remote_id: messageId,
      content: content,
      type: type,
      direction: fromMe ? 'outbound' : 'inbound',
      status: 'delivered',
      media_url: storedMediaUrl,
      media_mimetype: mediaMimetype,
      sender_phone: senderPhone,
      sender_name: senderName,
      quoted_message_id: quotedMessageId,
      quoted_remote_id: quotedRemoteId,
    });

  if (msgError) {
    console.error('Error inserting message:', msgError);
    return;
  }

  // Update conversation
  const updateData: any = {
    last_message: type === 'reaction' ? `Reagiu com ${content}` : content,
    last_message_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };

  // Respondeu pelo celular (ou pelo próprio Nexus): a conversa foi lida.
  if (fromMe && ((conversation.unread_count || 0) > 0 || conversation.unread_manual)) { updateData.unread_count = 0; updateData.unread_manual = false; }
  if (!fromMe && type !== 'reaction') {
    updateData.unread_count = (conversation.unread_count || 0) + 1;
    if (conversation.status === 'closed') {
      updateData.status = 'open';
    }
  }

  await supabase
    .from('crm_whatsapp_conversations')
    .update(updateData)
    .eq('id', conversation.id);

  console.log('Message processed successfully:', { phone, content: content.substring(0, 50), type, fromMe });

  // Detector de cancelamento: o filtro de palavras vem ANTES da IA — sem ele,
  // toda mensagem recebida (inclusive grupo e newsletter) virava uma chamada
  // paga. A IA só entra quando a mensagem tem cara de cancelamento; o veredito
  // continua com ela, então nada de funcionalidade se perde.
  const ehGrupoOuCanal = /@(g\.us|newsletter|broadcast)/.test(String(phone)) || String(phone).startsWith('1203');
  const temTermoCancel = /cancel|rescind|encerr|renovar|renova[cç]|desist|não quero mais|nao quero mais|suspender|parar o serv|sair do contrato|distrato/i.test(content);
  if (!fromMe && type === 'text' && content.length > 5 && !ehGrupoOuCanal && temTermoCancel) {
    detectCancellationIntent(supabase, content, phone).catch((err) =>
      console.error('[evolution-webhook] Cancellation detection error (non-blocking):', err)
    );
  }

  // Fire-and-forget: cancel pending CRM message queue items if lead replied
  if (!fromMe) {
    cancelPendingQueueOnReply(supabase, phone).catch((err) =>
      console.error('[evolution-webhook] Queue cancellation error (non-blocking):', err)
    );
  }
}

async function detectCancellationIntent(supabase: any, messageContent: string, phone: string) {
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';

    const response = await fetch(`${supabaseUrl}/functions/v1/detect-cancellation-intent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${serviceRoleKey}`,
      },
      body: JSON.stringify({ messageContent, phone }),
    });

    const result = await response.json();
    if (result.detected) {
      console.log('[evolution-webhook] Cancellation detected!', result);
    }
  } catch (err) {
    console.error('[evolution-webhook] Error calling cancellation detection:', err);
  }
}

async function cancelPendingQueueOnReply(supabase: any, phone: string) {
  try {
    // Normalize phone to match queue format
    let cleanPhone = phone.replace(/\D/g, '');
    
    // Find pending queue items for this phone where rule has stop_on_reply
    const { data: pendingItems } = await supabase
      .from('crm_notification_queue')
      .select('id, rule_id')
      .eq('phone', cleanPhone)
      .eq('status', 'pending');

    if (!pendingItems || pendingItems.length === 0) return;

    const ruleIds = [...new Set(pendingItems.map((p: any) => p.rule_id))];
    const { data: rules } = await supabase
      .from('crm_notification_rules')
      .select('id')
      .in('id', ruleIds)
      .eq('stop_on_reply', true);

    const stopRuleIds = new Set((rules || []).map((r: any) => r.id));
    const idsToCancel = pendingItems
      .filter((p: any) => stopRuleIds.has(p.rule_id))
      .map((p: any) => p.id);

    if (idsToCancel.length > 0) {
      await supabase
        .from('crm_notification_queue')
        .update({ status: 'cancelled', cancelled_reason: 'lead_replied' })
        .in('id', idsToCancel);

      console.log(`[evolution-webhook] Cancelled ${idsToCancel.length} queued messages for ${cleanPhone} (lead replied)`);
    }
  } catch (err) {
    console.error('[evolution-webhook] Error cancelling queue on reply:', err);
  }
}

async function zeraNaoLidas(supabase: any, instanceId: string | null, jid: string) {
  const digits = String(jid || '').split('@')[0].split(':')[0].replace(/\D/g, '');
  if (!digits || digits.length < 8) return;
  const { data: contacts } = await supabase.from('crm_whatsapp_contacts').select('id')
    .or(`phone.eq.${digits},phone.eq.${jid}`).limit(5);
  const ids = (contacts || []).map((c: any) => c.id);
  if (!ids.length) return;
  // 19/10/2026: marcação manual de "não lida" no Nexus (unread_manual) não é desfeita pelo celular
  let q = supabase.from('crm_whatsapp_conversations').update({ unread_count: 0 }).in('contact_id', ids).gt('unread_count', 0).eq('unread_manual', false);
  if (instanceId) q = q.eq('instance_id', instanceId);
  await q;
}

async function handleChatsRead(supabase: any, instanceId: string, data: any) {
  const list = Array.isArray(data) ? data : [data];
  for (const c of list) {
    const jid = c?.remoteJid || c?.id || '';
    if (typeof jid !== 'string' || !jid.includes('@')) continue;
    if (Number(c?.unreadCount ?? c?.unreadMessages ?? -1) === 0) await zeraNaoLidas(supabase, instanceId, jid);
  }
}

async function handleMessageStatusUpdate(supabase: any, dataIn: any) {
  // Evolution v1 manda { key, status: número }; a v2 manda { keyId, remoteJid, fromMe, status: "READ" }.
  const data = Array.isArray(dataIn) ? dataIn[0] : dataIn;
  if (!data) return;
  const key = data.key || (data.keyId ? { id: data.keyId, remoteJid: data.remoteJid, fromMe: data.fromMe } : null);
  const rawStatus = data.status ?? data.update?.status;
  const textMap: Record<string, number> = { PENDING: 0, SERVER_ACK: 1, DELIVERY_ACK: 2, READ: 3, PLAYED: 4 };
  const status = typeof rawStatus === 'string' ? (textMap[rawStatus.toUpperCase()] ?? Number(rawStatus)) : rawStatus;

  if (!key || status === undefined || status === null || Number.isNaN(status)) return;

  // Mensagem do CONTATO marcada como lida = alguém leu no celular. Zera o não lidas.
  if (key.fromMe === false && Number(status) >= 3) {
    const { data: m } = await supabase.from('crm_whatsapp_messages').select('conversation_id').eq('remote_id', key.id).maybeSingle();
    if (m?.conversation_id) await supabase.from('crm_whatsapp_conversations').update({ unread_count: 0 }).eq('id', m.conversation_id).gt('unread_count', 0).eq('unread_manual', false);
    return;
  }

  // Map Evolution API status to our status
  const statusMap: Record<number, string> = {
    0: 'pending',
    1: 'sent',
    2: 'delivered',
    3: 'read',
    4: 'read',
  };

  const mappedStatus = statusMap[status] || 'sent';

  await supabase
    .from('crm_whatsapp_messages')
    .update({ status: mappedStatus })
    .eq('remote_id', key.id);
}

async function handleConnectionUpdate(supabase: any, instanceId: string, instanceName: string, data: any) {
  console.log('Processing connection update:', JSON.stringify(data, null, 2));

  const state = String(data.state || '').toLowerCase();

  let status = 'disconnected';
  if (state === 'open' || state === 'connected') {
    status = 'connected';
  } else if (state === 'connecting') {
    status = 'connecting';
  }

  await supabase
    .from('whatsapp_instances')
    .update({ 
      status: status,
      updated_at: new Date().toISOString()
    })
    .eq('id', instanceId);

  console.log(`Instance ${instanceName} status updated to: ${status}`);
}

async function handleQRCodeUpdate(supabase: any, instanceId: string, data: any) {
  console.log('Processing QR code update');

  const qrCode = data.qrcode?.base64 || data.base64 || data.qr;

  if (qrCode) {
    await supabase
      .from('whatsapp_instances')
      .update({ 
        qr_code: qrCode,
        status: 'connecting',
        updated_at: new Date().toISOString()
      })
      .eq('id', instanceId);
  }
}

function isManagerV2ApiUrl(url: string | null): boolean {
  if (!url) return false;
  try {
    const hostname = new URL(url.replace(/\/+$/, '')).hostname.toLowerCase();
    return /^sm[v0-9-]/.test(hostname) && hostname.endsWith('.stevo.chat');
  } catch {
    return false;
  }
}

async function fetchGroupSubject(
  apiUrl: string | null,
  apiKey: string | null,
  instanceName: string,
  groupJid: string,
): Promise<string | null> {
  if (!apiUrl) return null;
  const base = apiUrl.replace(/\/$/, '');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey) headers['apikey'] = apiKey;

  const isManagerV2 = isManagerV2ApiUrl(apiUrl);

  if (isManagerV2) {
    // Manager V2: GET /group/list returns all groups; find the one matching groupJid
    try {
      const res = await fetch(`${base}/group/list`, { headers });
      if (res.ok) {
        const d = await res.json();
        const rawGroups = Array.isArray(d) ? d : Array.isArray(d?.data) ? d.data : [];
        const phone = groupJid.replace(/@g\.us$/, '');
        const found = rawGroups.find((g: any) => {
          const id = String(g.id || g.ID || g.jid || '').replace(/@g\.us$/, '');
          return id === phone;
        });
        const subject = found?.subject || found?.Subject || found?.name || found?.Name;
        if (subject && !subject.includes('@')) {
          console.log(`[webhook] fetchGroupSubject (mgr-v2) found: ${subject} for ${groupJid}`);
          return subject;
        }
      }
    } catch (e) {
      console.log('[webhook] fetchGroupSubject (mgr-v2) error:', e);
    }
    return null;
  }

  // Standard Evolution API: try findGroupInfos
  const endpoints = [
    `${base}/group/findGroupInfos/${encodeURIComponent(instanceName)}?groupJid=${encodeURIComponent(groupJid)}`,
    `${base}/group/findGroupInfos/${encodeURIComponent(instanceName)}?jid=${encodeURIComponent(groupJid)}`,
  ];

  for (const url of endpoints) {
    try {
      const res = await fetch(url, { headers });
      if (res.ok) {
        const d = await res.json();
        const subject = d?.subject || d?.groupName || d?.name || (Array.isArray(d) && d[0]?.subject);
        if (subject && subject !== groupJid && !subject.includes('@')) {
          console.log(`[webhook] fetchGroupSubject found: ${subject} for ${groupJid}`);
          return subject;
        }
      }
    } catch (e) {
      console.log('[webhook] fetchGroupSubject error:', e);
    }
  }
  return null;
}

const FOTO_REVALIDA_MS = 7 * 24 * 3600 * 1000;

async function atualizarFotoDoContato(
  supabase: any,
  apiUrl: string | null,
  apiKey: string | null,
  instanceName: string,
  contact: any,
  phone: string,
) {
  try {
    if (!apiUrl || !apiKey || !contact?.id) return;
    const checada = contact.profile_picture_checked_at ? new Date(contact.profile_picture_checked_at).getTime() : 0;
    if (contact.profile_picture_url && checada && Date.now() - checada < FOTO_REVALIDA_MS) return;
    if (!contact.profile_picture_url && checada && Date.now() - checada < FOTO_REVALIDA_MS) return;
    const base = String(apiUrl).replace(/\/+$/, '');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    let url: string | null = null;
    try {
      const r = await fetch(`${base}/chat/fetchProfilePictureUrl/${encodeURIComponent(instanceName)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', apikey: apiKey },
        body: JSON.stringify({ number: phone }),
        signal: controller.signal,
      });
      const txt = await r.text();
      if (r.ok) {
        try { url = JSON.parse(txt)?.profilePictureUrl || null; } catch { url = null; }
      } else {
        console.log(`[foto] ${phone}: HTTP ${r.status} ${txt.slice(0, 120)}`);
      }
    } finally { clearTimeout(timer); }
    await supabase.from('crm_whatsapp_contacts')
      .update({ profile_picture_url: url, profile_picture_checked_at: new Date().toISOString() })
      .eq('id', contact.id);
    contact.profile_picture_url = url;
    console.log(`[foto] ${phone}: ${url ? 'foto atualizada' : 'sem foto'}`);
  } catch (e) {
    console.log('[foto] falhou:', (e as Error)?.message || e);
  }
}

async function getOrCreateContact(supabase: any, phone: string, name?: string) {
  // Check if this is a group (18+ digit numbers are WhatsApp groups)
  const isGroup = phone.length >= 18;
  
  // Try to find existing contact
  const { data: existingContact } = await supabase
    .from('crm_whatsapp_contacts')
    .select('*')
    .eq('phone', phone)
    .maybeSingle();

  if (existingContact) {
    // Only update name if:
    // 1. A new name is provided (pushName)
    // 2. It's NOT a group (groups should not be renamed by pushName)
    // 3. The current name is still the default (same as phone number)
    // This preserves any manual renames done in the system
    // Nome de preenchimento ("Sem nome 3", "Lead 7", só dígitos) também conta como "ainda sem
    // nome": o disparo cria o contato com o nome do lead importado, e sem isso o perfil do
    // WhatsApp nunca entrava (caso Lukas, 09/10/2026). Nome digitado por gente continua intacto.
    const isPlaceholder = (v: string) => {
      const t = (v || '').trim();
      return t === '' || /^(sem nome|lead|contato|novo lead|cliente|desconhecido|unknown)( ?\d+)?$/i.test(t)
        || /^\+?[\d(][\d ()-]{6,}$/.test(t) || t === existingContact.phone;
    };
    const shouldUpdateName = name &&
                             !isGroup &&
                             isPlaceholder(existingContact.name) &&
                             !isPlaceholder(name);
    
    if (shouldUpdateName) {
      console.log(`Updating contact name from "${existingContact.name}" to "${name}"`);
      await supabase
        .from('crm_whatsapp_contacts')
        .update({ name: name })
        .eq('id', existingContact.id);
      existingContact.name = name;
    }
    return existingContact;
  }

  // Create new contact
  // For groups, use the phone as name (no pushName rename)
  // For individual contacts, use pushName if available
  const contactName = isGroup ? phone : (name || phone);
  
  const { data: newContact, error } = await supabase
    .from('crm_whatsapp_contacts')
    .insert({
      phone: phone,
      name: contactName,
    })
    .select()
    .single();

  if (error) {
    console.error('Error creating contact:', error);
    throw error;
  }

  console.log(`Created new contact: ${phone}, name: ${contactName}, isGroup: ${isGroup}`);
  return newContact;
}

async function getOrCreateConversation(supabase: any, instanceId: string, contactId: string) {
  // Try to find existing open conversation
  const { data: existingConversation } = await supabase
    .from('crm_whatsapp_conversations')
    .select('*')
    .eq('instance_id', instanceId)
    .eq('contact_id', contactId)
    .neq('status', 'closed')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (existingConversation) {
    return existingConversation;
  }

  const { data: inheritedConversation } = await supabase
    .from('crm_whatsapp_conversations')
    .select('lead_id')
    .eq('contact_id', contactId)
    .not('lead_id', 'is', null)
    .order('last_message_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  // Create new conversation
  const { data: newConversation, error } = await supabase
    .from('crm_whatsapp_conversations')
    .insert({
      instance_id: instanceId,
      contact_id: contactId,
      lead_id: inheritedConversation?.lead_id || null,
      status: 'open',
    })
    .select()
    .single();

  if (error) {
    console.error('Error creating conversation:', error);
    throw error;
  }

  return newConversation;
}