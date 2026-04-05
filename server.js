import { createServer as createHttpsServer } from 'https';
import { createServer as createHttpServer, request as httpRequest } from 'http';
import { connect as netConnect } from 'net';
import { readFile, writeFile, mkdir, unlink, access } from 'fs/promises';
import { readFileSync as readFileSyncSync } from 'fs';
import { join, extname } from 'path';
import { fileURLToPath } from 'url';
import { createHmac, createHash, randomBytes } from 'crypto';

const __dirname = fileURLToPath(new URL('.', import.meta.url));
const DIST = join(__dirname, 'dist');
const PORT = process.env.PORT || 5173;
const CERT_DIR = join(__dirname, 'cert');
const DATA_DIR = join(__dirname, 'data');
const USERS_FILE = join(DATA_DIR, 'users.json');
const JWT_SECRET = process.env.JWT_SECRET || 'meeting-minutes-secret-change-in-prod';

// Ensure base data dir exists
await mkdir(DATA_DIR, { recursive: true });

// --- JWT helpers (no external deps) ---
function b64url(buf) {
  return Buffer.from(buf).toString('base64url');
}
function signJWT(payload) {
  const header = b64url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const body = b64url(JSON.stringify(payload));
  const sig = createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest('base64url');
  return `${header}.${body}.${sig}`;
}
function verifyJWT(token) {
  try {
    const [header, body, sig] = token.split('.');
    const expected = createHmac('sha256', JWT_SECRET).update(`${header}.${body}`).digest('base64url');
    if (sig !== expected) return null;
    const payload = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (payload.exp && Date.now() / 1000 > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

// --- User storage ---
async function loadUsers() {
  try {
    return JSON.parse(await readFile(USERS_FILE, 'utf8'));
  } catch {
    return [];
  }
}
async function saveUsers(users) {
  await writeFile(USERS_FILE, JSON.stringify(users, null, 2));
}
function hashPassword(password, salt) {
  return createHash('sha256').update(salt + password).digest('hex');
}

// --- Auth middleware ---
function getUser(req) {
  const auth = req.headers['authorization'] || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : null;
  if (!token) return null;
  return verifyJWT(token);
}

// --- Per-user data helpers ---
function userDataDir(userId) {
  return join(DATA_DIR, 'users', userId);
}
async function ensureUserDirs(userId) {
  await mkdir(join(userDataDir(userId), 'audio'), { recursive: true });
}
async function loadMeetings(userId) {
  try {
    return JSON.parse(await readFile(join(userDataDir(userId), 'meetings.json'), 'utf8'));
  } catch {
    return [];
  }
}
async function saveMeetings(userId, list) {
  await writeFile(join(userDataDir(userId), 'meetings.json'), JSON.stringify(list, null, 2));
}
function audioPath(userId, id) {
  return join(userDataDir(userId), 'audio', `${id}.audio`);
}

// Load TLS cert if available, fall back to plain HTTP
let tlsOptions = null;
try {
  tlsOptions = {
    key: readFileSyncSync(join(CERT_DIR, 'key.pem')),
    cert: readFileSyncSync(join(CERT_DIR, 'cert.pem')),
  };
} catch {}

const QWEN_API = process.env.QWEN_API || 'http://192.168.1.23:30082';
const QWEN_MODEL = process.env.QWEN_MODEL || 'qwen3.5-35b-a3b';
const DIARIZE_API = process.env.DIARIZE_API || 'http://127.0.0.1:9876';

const SYSTEM_PROMPT = `你是一个专业的会议纪要助手。你的任务是从会议转录文本中实时提取结构化的大纲摘要。

要求：
1. 将内容按讨论主题分组，每个主题作为一个大类
2. 每个大类下提取关键要点，用简洁但完整的语句描述
3. 关键要点应该以"要点关键词: 具体描述"的格式呈现
4. 识别并标注行动项（待办事项）
5. 保持客观，准确反映讨论内容
6. 用中文输出

输出格式（JSON）：
{
  "sections": [
    {
      "title": "主题名称",
      "items": [
        "关键词: 具体描述内容"
      ]
    }
  ]
}

只输出JSON，不要输出任何其他内容。不要输出思考过程。`;

const TITLE_SYSTEM_PROMPT = `你是一个专业的会议标题生成助手。根据提供的会议纪要内容，生成一个简洁、准确的会议标题。

要求：
1. 标题长度：8-20个汉字
2. 准确反映会议的核心主题或最重要的议题
3. 直接输出标题文本，不要加引号、书名号或其他符号
4. 不要输出任何解释或前言
5. 不要输出思考过程`;

const SUMMARY_SYSTEM_PROMPT = `你是一个专业的会议纪要撰写专家。根据提供的会议录音文本，生成一份正式、详尽的会议纪要文档。

要求：
1. 用专业、简洁的中文书写
2. 包含以下结构（根据内容灵活调整）：
   - ## 会议概述（时间、参与方、主题，1-3句）
   - ## 主要议题（按讨论顺序分条，每条详述）
   - ## 达成共识（明确决定的事项）
   - ## 行动项目（具体任务、负责人、时限，如有）
   - ## 后续跟进（待解决问题或下次讨论事项，如有）
3. 内容客观、准确，忠实反映原文
4. 用 Markdown 格式输出（使用 ##、###、- 等）
5. 不要添加虚构信息，只提炼和整理原文内容

直接输出 Markdown 纪要，不要输出任何前言或解释。不要输出思考过程。`;

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString()));
    req.on('error', reject);
  });
}

function proxyToQwen(payload) {
  return new Promise((resolve, reject) => {
    const url = new URL(QWEN_API + '/v1/chat/completions');
    const data = JSON.stringify(payload);
    const opts = {
      hostname: url.hostname,
      port: url.port,
      path: url.pathname,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(data),
      },
      timeout: 120000,
    };
    const req = httpRequest(opts, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString() }));
    });
    req.on('error', reject);
    req.on('timeout', () => { req.destroy(); reject(new Error('timeout')); });
    req.write(data);
    req.end();
  });
}

function setCORS(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

const handler = async (req, res) => {
  const urlPath = req.url.split('?')[0];

  setCORS(res);
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  // ===================== AUTH ENDPOINTS (public) =====================

  if (req.method === 'POST' && urlPath === '/api/auth/register') {
    try {
      const { username, password } = JSON.parse(await readBody(req));
      if (!username || !password || username.length < 2 || password.length < 6) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: '用户名至少2位，密码至少6位' }));
        return;
      }
      const users = await loadUsers();
      if (users.find((u) => u.username === username)) {
        res.writeHead(409, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: '用户名已存在' }));
        return;
      }
      const salt = randomBytes(16).toString('hex');
      const passwordHash = hashPassword(password, salt);
      const userId = randomBytes(8).toString('hex');
      users.push({ id: userId, username, passwordHash, salt, createdAt: new Date().toISOString() });
      await saveUsers(users);
      await ensureUserDirs(userId);
      const token = signJWT({ userId, username, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 86400 * 30 });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ token, user: { id: userId, username } }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  if (req.method === 'POST' && urlPath === '/api/auth/login') {
    try {
      const { username, password } = JSON.parse(await readBody(req));
      const users = await loadUsers();
      const user = users.find((u) => u.username === username);
      if (!user || hashPassword(password, user.salt) !== user.passwordHash) {
        res.writeHead(401, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: '用户名或密码错误' }));
        return;
      }
      const token = signJWT({ userId: user.id, username: user.username, iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 86400 * 30 });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ token, user: { id: user.id, username: user.username } }));
    } catch (err) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: err.message }));
    }
    return;
  }

  // ===================== PROTECTED API (require auth) =====================

  // All /api/* routes below require valid JWT
  if (urlPath.startsWith('/api/')) {
    const user = getUser(req);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ error: 'unauthorized' }));
      return;
    }

    const userId = user.userId;

    // List meetings
    if (req.method === 'GET' && urlPath === '/api/meetings') {
      const meetings = await loadMeetings(userId);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(meetings));
      return;
    }

    // Save meeting
    if (req.method === 'POST' && urlPath === '/api/meetings') {
      try {
        const body = JSON.parse(await readBody(req));
        await ensureUserDirs(userId);
        const meetings = await loadMeetings(userId);
        meetings.unshift(body);
        if (meetings.length > 200) meetings.splice(200);
        await saveMeetings(userId, meetings);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    // Delete meeting
    const deleteMatch = urlPath.match(/^\/api\/meetings\/([^/]+)$/);
    if (req.method === 'DELETE' && deleteMatch) {
      const id = deleteMatch[1];
      try {
        const meetings = await loadMeetings(userId);
        await saveMeetings(userId, meetings.filter((m) => m.id !== id));
        try { await unlink(audioPath(userId, id)); } catch {}
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    // Upload audio
    const audioUploadMatch = urlPath.match(/^\/api\/meetings\/([^/]+)\/audio$/);
    if (req.method === 'POST' && audioUploadMatch) {
      const id = audioUploadMatch[1];
      try {
        const chunks = [];
        await new Promise((resolve, reject) => {
          req.on('data', (c) => chunks.push(c));
          req.on('end', resolve);
          req.on('error', reject);
        });
        await ensureUserDirs(userId);
        await writeFile(audioPath(userId, id), Buffer.concat(chunks));
        const meetings = await loadMeetings(userId);
        const m = meetings.find((x) => x.id === id);
        if (m) { m.hasAudio = true; await saveMeetings(userId, meetings); }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ ok: true }));
      } catch (err) {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    // Get audio
    const audioGetMatch = urlPath.match(/^\/api\/meetings\/([^/]+)\/audio$/);
    if ((req.method === 'GET' || req.method === 'HEAD') && audioGetMatch) {
      const id = audioGetMatch[1];
      try {
        if (req.method === 'HEAD') {
          await access(audioPath(userId, id));
          res.writeHead(200, { 'Content-Type': 'audio/webm' });
          res.end();
        } else {
          const data = await readFile(audioPath(userId, id));
          res.writeHead(200, { 'Content-Type': 'audio/webm' });
          res.end(data);
        }
      } catch {
        res.writeHead(404, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: 'not found' }));
      }
      return;
    }

    // Generate title
    if (req.method === 'POST' && urlPath === '/api/generate-title') {
      try {
        const body = JSON.parse(await readBody(req));
        const content = body.summary || body.transcript || '';
        if (!content) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'summary or transcript required' }));
          return;
        }
        const result = await proxyToQwen({
          model: QWEN_MODEL,
          messages: [
            { role: 'system', content: TITLE_SYSTEM_PROMPT },
            { role: 'user', content: `请根据以下会议纪要生成一个简洁的会议标题：\n\n${content.slice(0, 2000)}` },
          ],
          temperature: 0.3,
          max_tokens: 50,
          chat_template_kwargs: { enable_thinking: false },
        });
        const qwen = JSON.parse(result.body);
        const title = (qwen?.choices?.[0]?.message?.content || '').trim();
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ title }));
      } catch (err) {
        console.error('Title generation error:', err.message);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    // Generate summary
    if (req.method === 'POST' && urlPath === '/api/generate-summary') {
      try {
        const body = JSON.parse(await readBody(req));
        const { transcript } = body;
        if (!transcript) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'transcript required' }));
          return;
        }
        console.log(`[${new Date().toLocaleTimeString()}] [${user.username}] Generating summary (${transcript.length} chars)...`);
        const result = await proxyToQwen({
          model: QWEN_MODEL,
          messages: [
            { role: 'system', content: SUMMARY_SYSTEM_PROMPT },
            { role: 'user', content: `以下是完整的会议录音文本，请生成正式会议纪要：\n\n${transcript}` },
          ],
          temperature: 0.3,
          max_tokens: 4000,
          chat_template_kwargs: { enable_thinking: false },
        });
        const qwen = JSON.parse(result.body);
        const summaryText = qwen?.choices?.[0]?.message?.content || '';
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ summary: summaryText }));
      } catch (err) {
        console.error('Summary error:', err.message);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    // Extract outline
    if (req.method === 'POST' && urlPath === '/api/extract-outline') {
      try {
        const body = JSON.parse(await readBody(req));
        const { transcript } = body;
        if (!transcript) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'transcript required' }));
          return;
        }
        const result = await proxyToQwen({
          model: QWEN_MODEL,
          messages: [
            { role: 'system', content: SYSTEM_PROMPT },
            { role: 'user', content: `以下是会议的实时转录文本，请提取结构化大纲：\n\n${transcript}` },
          ],
          temperature: 0.3,
          max_tokens: 2000,
          chat_template_kwargs: { enable_thinking: false },
        });
        res.writeHead(result.status, { 'Content-Type': 'application/json' });
        res.end(result.body);
      } catch (err) {
        console.error('Outline error:', err.message);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

    // Diarize proxy
    if (req.method === 'POST' && urlPath === '/api/diarize') {
      try {
        const chunks = [];
        await new Promise((resolve, reject) => {
          req.on('data', (c) => chunks.push(c));
          req.on('end', resolve);
          req.on('error', reject);
        });
        const bodyBuf = Buffer.concat(chunks);
        const url = new URL(DIARIZE_API + '/diarize');
        const opts = {
          hostname: url.hostname,
          port: url.port || 80,
          path: url.pathname,
          method: 'POST',
          headers: {
            'Content-Type': req.headers['content-type'] || 'application/octet-stream',
            'Content-Length': bodyBuf.length,
          },
          timeout: 300000,
        };
        const result = await new Promise((resolve, reject) => {
          const preq = httpRequest(opts, (pres) => {
            const pc = [];
            pres.on('data', (c) => pc.push(c));
            pres.on('end', () => resolve({ status: pres.statusCode, body: Buffer.concat(pc).toString() }));
          });
          preq.on('error', reject);
          preq.on('timeout', () => { preq.destroy(); reject(new Error('diarize timeout')); });
          preq.write(bodyBuf);
          preq.end();
        });
        res.writeHead(result.status, { 'Content-Type': 'application/json' });
        res.end(result.body);
      } catch (err) {
        console.error('Diarize error:', err.message);
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ error: err.message }));
      }
      return;
    }

  }

  // Health check (public - no auth required)
  if (urlPath === '/api/health') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', qwen_api: QWEN_API, model: QWEN_MODEL }));
    return;
  }

  // Static files
  const filePath = join(DIST, urlPath === '/' ? 'index.html' : urlPath);
  try {
    const data = await readFile(filePath);
    const ext = extname(filePath);
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
    res.end(data);
  } catch {
    const html = await readFile(join(DIST, 'index.html'));
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(html);
  }
};

const server = tlsOptions
  ? createHttpsServer(tlsOptions, handler)
  : createHttpServer(handler);

// WebSocket proxy: /ws/asr → FunASR
const FUNASR_PORT = 10095;
server.on('upgrade', (req, socket, head) => {
  if (req.url !== '/ws/asr') {
    socket.write('HTTP/1.1 404 Not Found\r\n\r\n');
    socket.destroy();
    return;
  }
  const upstream = netConnect(FUNASR_PORT, '127.0.0.1', () => {
    let hdrs = `GET / HTTP/1.1\r\n`;
    hdrs += `Host: 127.0.0.1:${FUNASR_PORT}\r\n`;
    hdrs += `Upgrade: websocket\r\n`;
    hdrs += `Connection: Upgrade\r\n`;
    hdrs += `Sec-WebSocket-Key: ${req.headers['sec-websocket-key']}\r\n`;
    hdrs += `Sec-WebSocket-Version: ${req.headers['sec-websocket-version'] || '13'}\r\n`;
    if (req.headers['sec-websocket-protocol'])
      hdrs += `Sec-WebSocket-Protocol: ${req.headers['sec-websocket-protocol']}\r\n`;
    hdrs += '\r\n';
    upstream.write(hdrs);
    if (head && head.length > 0) upstream.write(head);
  });
  upstream.on('data', (d) => { if (!socket.destroyed) socket.write(d); });
  socket.on('data', (d) => { if (!upstream.destroyed) upstream.write(d); });
  upstream.on('error', (e) => { console.error('WS proxy err:', e.message); socket.destroy(); });
  socket.on('error', () => upstream.destroy());
  upstream.on('close', () => socket.destroy());
  socket.on('close', () => upstream.destroy());
});

const protocol = tlsOptions ? 'https' : 'http';
server.listen(PORT, '0.0.0.0', () => {
  console.log(`Meeting Minutes server running at ${protocol}://0.0.0.0:${PORT}`);
  console.log(`TLS: ${tlsOptions ? 'enabled (self-signed)' : 'disabled (plain HTTP)'}`);
  console.log(`Qwen API: ${QWEN_API} (model: ${QWEN_MODEL})`);
  console.log(`FunASR WS proxy: /ws/asr -> ws://localhost:${FUNASR_PORT}`);
});
