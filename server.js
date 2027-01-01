// server.js — Treasure Bakery & Cafe Messenger assistant (demo)
// Node 18+. Deploy on Render free tier.

import express from 'express';
import crypto from 'crypto';

const app = express();

const {
  VERIFY_TOKEN = 'treasure-verify-token',
  PAGE_ACCESS_TOKEN,
  APP_SECRET,
  GEMINI_API_KEY,
  GEMINI_MODEL = 'gemini-2.5-flash',
  PORT = 3000,
} = process.env;

// ---------- Business facts (edit when owner confirms) ----------
const BUSINESS = {
  name: 'Treasure Bakery & Cafe',
  branches: {
    htaukkyant: {
      label: 'Htaukkyant',
      address: 'No. 50, Pyay Road, in front of Htauk Kyant War Cemetery, Mingalardon',
      phone: '09259616994',
      viber: '09882529966',
      delivery: false,
    },
    bago: {
      label: 'Bago',
      address: 'No. 913, Yangon–Mandalay Highway, Kyun Tharyar Ward, Bago',
      phone: '09259616994',
      viber: '09882529966',
      delivery: true,
    },
  },
  designs: 'Superhero, cartoon, and custom designs available for children’s birthday cakes.',
  leadTime: null, // set once owner confirms, e.g. '3–4 days'
};

// ---------- Menu image URLs (host as static files on this service) ----------
const MENU_ASSETS = {
  cakes: null,   // e.g. 'https://your-service.onrender.com/assets/cake-menu.jpg'
  bakery: null,  // daily bakery
  drinks: null,  // cafe drinks
};

// ---------- FAQ fallback (prices only if owner confirms) ----------
const FAQ = [
  { q: 'branch location address where', a: 'We have two branches: Htaukkyant (Mingalardon) and Bago. Which one is nearest to you?' },
  { q: 'opening hours open time', a: 'Please message the team for current opening hours at each branch.' },
  { q: 'delivery deliver', a: 'Delivery is available within Bago city. Htaukkyant is pickup unless arranged separately.' },
  { q: 'custom design superhero cartoon', a: 'Yes — superhero, cartoon, and custom designs are available for children’s birthday cakes. Send us the theme or a photo.' },
  { q: 'cake message write name', a: 'Yes, we can add a message to the cake. Tell us the exact text.' },
  { q: 'payment kbzpay cash', a: 'Please confirm payment method with the team when they reply.' },
];

// ---------- Handoff triggers ----------
const HANDOFF_PATTERNS = [
  /\b(talk|speak)\s+to\s+(a\s+)?(person|human|staff|someone)\b/i,
  /လူနှင့်ပြောချင်တယ်|လူနဲ့ပြောချင်တယ်|ဝန်ထမ်းနှင့်ပြောချင်တယ်/i,
  /\b(refund|complaint|complain|terrible|worst|angry|scam)\b/i,
];
const DESIGN_PATTERNS = [/\b(superhero|cartoon|princess|elsa|spider|batman|custom design)\b/i, /ဒီဇိုင်း/i];
const DATE_PATTERNS = [/\b(saturday|sunday|monday|tuesday|wednesday|thursday|friday|tomorrow|today|next week|\d{1,2}[\/\-]\d{1,2})\b/i, /မနက်ဖြန်|ဒီနေ့/i];

function hasPhone(text) {
  return /(?:\+?95|0)9\d{7,9}\b/.test(text.replace(/[\s-]/g, ''));
}
function wantsHandoff(text) {
  if (hasPhone(text)) return true;
  if (HANDOFF_PATTERNS.some((r) => r.test(text))) return true;
  if (DESIGN_PATTERNS.some((r) => r.test(text))) return true;
  if (DATE_PATTERNS.some((r) => r.test(text))) return true;
  return false;
}

// ---------- In-memory sessions (demo only; lost on Render sleep) ----------
const sessions = new Map(); // senderId -> { step, data }
function getSession(id) {
  if (!sessions.has(id)) sessions.set(id, { step: 'idle', data: {} });
  return sessions.get(id);
}

// ---------- Captured leads (demo only; view via /leads) ----------
const leads = [];

// ---------- Messenger send helpers ----------
async function sendText(recipientId, text) {
  if (!PAGE_ACCESS_TOKEN) {
    console.log('[demo] would send:', recipientId, '|', text);
    return;
  }
  const res = await fetch(
    `https://graph.facebook.com/v21.0/me/messages?access_token=${PAGE_ACCESS_TOKEN}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipient: { id: recipientId },
        messaging_type: 'RESPONSE',
        message: { text },
      }),
    }
  );
  if (!res.ok) console.error('sendText error', res.status, await res.text());
}

async function sendQuickReplies(recipientId, text, replies) {
  if (!PAGE_ACCESS_TOKEN) {
    console.log('[demo] would send quick replies:', recipientId, text, replies);
    return;
  }
  const res = await fetch(
    `https://graph.facebook.com/v21.0/me/messages?access_token=${PAGE_ACCESS_TOKEN}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipient: { id: recipientId },
        messaging_type: 'RESPONSE',
        message: {
          text,
          quick_replies: replies.map((r) => ({
            content_type: 'text',
            title: r.title,
            payload: r.payload,
          })),
        },
      }),
    }
  );
  if (!res.ok) console.error('sendQuickReplies error', res.status, await res.text());
}

async function sendImage(recipientId, url) {
  if (!PAGE_ACCESS_TOKEN) {
    console.log('[demo] would send image:', recipientId, url);
    return;
  }
  const res = await fetch(
    `https://graph.facebook.com/v21.0/me/messages?access_token=${PAGE_ACCESS_TOKEN}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        recipient: { id: recipientId },
        messaging_type: 'RESPONSE',
        message: {
          attachment: { type: 'image', payload: { url, is_reusable: true } },
        },
      }),
    }
  );
  if (!res.ok) console.error('sendImage error', res.status, await res.text());
}

// ---------- Menu intent ----------
async function handleMenuIntent(recipientId) {
  await sendQuickReplies(
    recipientId,
    'Happy to help — which menu are you asking about?',
    [
      { title: 'Cakes & custom', payload: 'MENU_CAKES' },
      { title: 'Bakery & pastries', payload: 'MENU_BAKERY' },
      { title: 'Drinks / café', payload: 'MENU_DRINKS' },
    ]
  );
}

async function handleMenuQuickReply(recipientId, payload) {
  const map = {
    MENU_CAKES: { url: MENU_ASSETS.cakes, label: 'cake' },
    MENU_BAKERY: { url: MENU_ASSETS.bakery, label: 'bakery' },
    MENU_DRINKS: { url: MENU_ASSETS.drinks, label: 'drinks' },
  };
  const choice = map[payload];
  if (!choice) return;

  if (choice.url) {
    await sendImage(recipientId, choice.url);
    await sendText(
      recipientId,
      'That is our current menu. Which branch are you ordering from — Htaukkyant or Bago?'
    );
    const s = getSession(recipientId);
    s.step = 'awaiting_branch';
    s.data.intent = 'menu';
  } else {
    await sendText(
      recipientId,
      `I'll ask the team to send you the ${choice.label} menu here shortly.`
    );
    console.log('[HANDOFF:menu]', recipientId, payload);
  }
}

// ---------- Order flow ----------
async function handleOrderIntent(recipientId) {
  await sendQuickReplies(
    recipientId,
    'Great — are you ordering from our Htaukkyant branch or Bago?',
    [
      { title: 'Htaukkyant', payload: 'BRANCH_HTAUKKYANT' },
      { title: 'Bago', payload: 'BRANCH_BAGO' },
    ]
  );
  const s = getSession(recipientId);
  s.step = 'awaiting_branch';
  s.data.intent = 'order';
}

async function askCakeSize(recipientId) {
  await sendText(
    recipientId,
    'What size are you looking for? Prices depend on size, flavour, and design.'
  );
  getSession(recipientId).step = 'awaiting_size';
}

async function askFlavour(recipientId) {
  await sendText(recipientId, 'What flavour would you like — chocolate, vanilla, strawberry, or something else?');
  getSession(recipientId).step = 'awaiting_flavour';
}

async function askDesign(recipientId) {
  await sendText(
    recipientId,
    `Do you want a theme or design? ${BUSINESS.designs}`
  );
  getSession(recipientId).step = 'awaiting_design';
}

async function askDate(recipientId) {
  await sendText(recipientId, 'What date do you need the cake?');
  getSession(recipientId).step = 'awaiting_date';
}

async function askContact(recipientId) {
  await sendText(
    recipientId,
    'Can I have your name and phone number so the cake team can confirm on Viber?'
  );
  getSession(recipientId).step = 'awaiting_contact';
}

async function captureOrder(recipientId, text) {
  const s = getSession(recipientId);
  const d = s.data;
  d.contactRaw = text;
  if (hasPhone(text)) d.phone = text.match(/(?:\+?95|0)9\d{7,9}/)[0];
  d.name = text.replace(/(?:\+?95|0)9\d{7,9}/, '').replace(/[,;]/g, ' ').trim() || null;

  const lead = { ts: new Date().toISOString(), senderId: recipientId, ...d };
  leads.push(lead);
  console.log('[LEAD]', JSON.stringify(lead));

  await sendText(
    recipientId,
    'Thank you — I have passed this to the cake team. They will confirm the design, price, and pickup time on Viber shortly.'
  );
  s.step = 'idle';
  s.data = {};
}

// ---------- Quick reply handler ----------
async function handleQuickReply(recipientId, payload) {
  if (payload.startsWith('MENU_')) return handleMenuQuickReply(recipientId, payload);

  if (payload === 'BRANCH_HTAUKKYANT' || payload === 'BRANCH_BAGO') {
    const key = payload === 'BRANCH_HTAUKKYANT' ? 'htaukkyant' : 'bago';
    const s = getSession(recipientId);
    s.data.branch = BUSINESS.branches[key].label;
    s.data.branchKey = key;

    if (s.data.intent === 'menu') {
      await sendText(
        recipientId,
        `Got it — ${BUSINESS.branches[key].label}. What would you like to ask about the menu?`
      );
      s.step = 'idle';
      s.data = {};
      return;
    }
    await askCakeSize(recipientId);
    return;
  }
}

// ---------- Plain-text order flow continuation ----------
async function continueOrderFlow(recipientId, text) {
  const s = getSession(recipientId);
  if (s.step === 'awaiting_size') {
    s.data.cakeSize = text;
    await askFlavour(recipientId);
    return true;
  }
  if (s.step === 'awaiting_flavour') {
    s.data.flavour = text;
    await askDesign(recipientId);
    return true;
  }
  if (s.step === 'awaiting_design') {
    s.data.designTheme = text;
    await askDate(recipientId);
    return true;
  }
  if (s.step === 'awaiting_date') {
    s.data.pickupDate = text;
    await askContact(recipientId);
    return true;
  }
  if (s.step === 'awaiting_contact') {
    await captureOrder(recipientId, text);
    return true;
  }
  return false;
}

// ---------- Gemini for general Q&A ----------
async function askGemini(text) {
  if (!GEMINI_API_KEY) return null;

  const t = text.toLowerCase();
  const matches = FAQ.map((e) => {
    const kws = e.q.split(/\s+/);
    const score = kws.reduce((n, k) => (t.includes(k) ? n + 1 : n), 0);
    return { ...e, score };
  })
    .filter((e) => e.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);

  const context = matches.length
    ? matches.map((m) => `Q: ${m.q}\nA: ${m.a}`).join('\n\n')
    : '(no matching FAQ entry)';

  const prompt = `You are the assistant for ${BUSINESS.name} in Yangon.
Reply in the SAME language the customer used (Burmese or English).
Keep every reply under two sentences.
Only use the facts below. If the answer is not here, say you will check with the team — do not guess.
Never invent prices, dates, or flavours.
Never promise delivery from Htaukkyant. Delivery is Bago-only unless arranged separately.

Branches:
- Htaukkyant: ${BUSINESS.branches.htaukkyant.address} (pickup only)
- Bago: ${BUSINESS.branches.bago.address} (delivery within Bago city)

FAQ:
${context}

Customer: ${text}
Assistant:`;

  const url = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${GEMINI_API_KEY}`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: { temperature: 0.3, maxOutputTokens: 150 },
    }),
  });
  if (!res.ok) {
    console.error('Gemini error', res.status, await res.text());
    return null;
  }
  const data = await res.json();
  return data?.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || null;
}

// ---------- Main message handler ----------
async function handleMessage(senderId, text, quickReplyPayload) {
  if (quickReplyPayload) {
    await handleQuickReply(senderId, quickReplyPayload);
    return;
  }

  if (wantsHandoff(text)) {
    // If we're mid-capture, still try to finish capturing before handing off
    const s = getSession(senderId);
    if (s.step !== 'idle') {
      const handled = await continueOrderFlow(senderId, text);
      if (handled) return;
    }
    await sendText(
      senderId,
      'Thank you — I have passed this to the team. They will reply here shortly.'
    );
    console.log('[HANDOFF]', senderId, '|', text);
    return;
  }

  const s = getSession(senderId);
  if (s.step !== 'idle') {
    const handled = await continueOrderFlow(senderId, text);
    if (handled) return;
  }

  const lower = text.toLowerCase();
  if (/(menu|price list|what do you have|မီနူး)/i.test(lower)) {
    await handleMenuIntent(senderId);
    return;
  }
  if (/(order|birthday|cake|book|custom)/i.test(lower)) {
    await handleOrderIntent(senderId);
    return;
  }

  const reply = await askGemini(text);
  await sendText(
    senderId,
    reply || 'I will check with the team and get back to you shortly.'
  );
}

// ---------- Webhook ----------
const seen = new Set();

app.get('/webhook', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];
  if (mode === 'subscribe' && token === VERIFY_TOKEN) {
    return res.status(200).send(challenge);
  }
  return res.sendStatus(403);
});

app.post('/webhook', express.raw({ type: '*/*' }), async (req, res) => {
  const signature = req.headers['x-hub-signature-256'];
  if (APP_SECRET && signature) {
    const expected =
      'sha256=' +
      crypto.createHmac('sha256', APP_SECRET).update(req.body).digest('hex');
    const a = Buffer.from(signature);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
      console.warn('Invalid signature');
      return res.sendStatus(403);
    }
  }

  res.sendStatus(200);

  let payload;
  try {
    payload = JSON.parse(req.body.toString('utf8'));
  } catch {
    return;
  }

  for (const entry of payload.entry || []) {
    for (const event of entry.messaging || []) {
      const msg = event.message;
      if (!msg || msg.is_echo || !msg.text) continue;
      if (seen.has(msg.mid)) continue;
      seen.add(msg.mid);
      if (seen.size > 500) seen.clear();

      const quickReplyPayload = msg.quick_reply?.payload || null;
      try {
        await handleMessage(event.sender.id, msg.text.trim(), quickReplyPayload);
      } catch (err) {
        console.error('Handler error', err);
      }
    }
  }
});

// ---------- Demo-only inspection endpoints ----------
app.get('/', (_req, res) => res.send('Treasure Bakery Messenger demo is running'));
app.get('/leads', (_req, res) => res.json(leads));

app.listen(PORT, () => console.log(`Listening on ${PORT}`));
