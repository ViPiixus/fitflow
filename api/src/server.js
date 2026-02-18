import http from 'http';
import crypto from 'crypto';
import { URL } from 'url';

const port = Number(process.env.PORT || 3000);

const db = {
  users: [],
  relationships: [],
  invites: []
};

const json = (res, code, payload) => {
  res.writeHead(code, {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type'
  });
  res.end(JSON.stringify(payload));
};

const sanitizeUser = (user) => ({ id: user.id, email: user.email, role: user.role });

const readBody = async (req) => {
  let data = '';
  for await (const chunk of req) data += chunk;
  if (!data) return {};
  try {
    return JSON.parse(data);
  } catch {
    return null;
  }
};

const server = http.createServer(async (req, res) => {
  const requestUrl = new URL(req.url, `http://${req.headers.host}`);
  const { method } = req;

  if (method === 'OPTIONS') return json(res, 200, { ok: true });

  if (method === 'GET' && requestUrl.pathname === '/health') {
    return json(res, 200, { status: 'ok', service: 'fitflow-api' });
  }

  if (method === 'POST' && requestUrl.pathname === '/auth/signup') {
    const body = await readBody(req);
    if (!body) return json(res, 400, { error: 'JSON inválido.' });

    const { email, password, role } = body;
    if (!email || !password || !role) {
      return json(res, 400, { error: 'email, password e role são obrigatórios.' });
    }
    if (!['coach', 'student'].includes(role)) {
      return json(res, 400, { error: 'role inválido. Use coach ou student.' });
    }
    const existing = db.users.find((u) => u.email.toLowerCase() === String(email).toLowerCase());
    if (existing) return json(res, 409, { error: 'Já existe utilizador com este email.' });

    const user = { id: crypto.randomUUID(), email, password, role };
    db.users.push(user);
    return json(res, 201, { user: sanitizeUser(user) });
  }

  if (method === 'POST' && requestUrl.pathname === '/auth/signin') {
    const body = await readBody(req);
    if (!body) return json(res, 400, { error: 'JSON inválido.' });

    const { email, password } = body;
    const user = db.users.find((u) => u.email.toLowerCase() === String(email).toLowerCase());
    if (!user || user.password !== password) return json(res, 401, { error: 'Credenciais inválidas.' });

    const token = Buffer.from(`${user.id}:${user.role}`).toString('base64url');
    return json(res, 200, { token, user: sanitizeUser(user) });
  }

  if (method === 'POST' && requestUrl.pathname === '/relationships/invite') {
    const body = await readBody(req);
    if (!body) return json(res, 400, { error: 'JSON inválido.' });

    const { coachId, studentEmail } = body;
    const coach = db.users.find((u) => u.id === coachId && u.role === 'coach');
    if (!coach) return json(res, 404, { error: 'PT não encontrado.' });
    if (!studentEmail) return json(res, 400, { error: 'studentEmail é obrigatório.' });

    const code = crypto.randomBytes(4).toString('hex').toUpperCase();
    const invite = { code, coachId, studentEmail, status: 'pending', createdAt: new Date().toISOString() };
    db.invites.push(invite);
    return json(res, 201, { invite });
  }

  if (method === 'POST' && requestUrl.pathname === '/relationships/accept') {
    const body = await readBody(req);
    if (!body) return json(res, 400, { error: 'JSON inválido.' });

    const { code, studentId } = body;
    const invite = db.invites.find((i) => i.code === code && i.status === 'pending');
    if (!invite) return json(res, 404, { error: 'Convite inválido ou expirado.' });

    const student = db.users.find((u) => u.id === studentId && u.role === 'student');
    if (!student) return json(res, 404, { error: 'Aluno não encontrado.' });
    if (student.email.toLowerCase() !== invite.studentEmail.toLowerCase()) {
      return json(res, 400, { error: 'Email do aluno não corresponde ao convite.' });
    }

    const exists = db.relationships.find((r) => r.coachId === invite.coachId && r.studentId === student.id);
    if (!exists) {
      db.relationships.push({ id: crypto.randomUUID(), coachId: invite.coachId, studentId: student.id, createdAt: new Date().toISOString() });
    }

    invite.status = 'accepted';
    return json(res, 200, { message: 'Aluno associado ao PT com sucesso.' });
  }

  if (method === 'GET' && requestUrl.pathname.startsWith('/coaches/')) {
    const parts = requestUrl.pathname.split('/').filter(Boolean);
    if (parts.length === 3 && parts[0] === 'coaches' && parts[2] === 'students') {
      const coachId = parts[1];
      const relationships = db.relationships.filter((r) => r.coachId === coachId);
      const students = relationships
        .map((r) => db.users.find((u) => u.id === r.studentId))
        .filter(Boolean)
        .map(sanitizeUser);
      return json(res, 200, { students });
    }
  }

  return json(res, 404, { error: 'Rota não encontrada.' });
});

server.listen(port, () => {
  console.log(`FitFlow API a correr em http://localhost:${port}`);
});
