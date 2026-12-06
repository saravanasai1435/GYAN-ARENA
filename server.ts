import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { WebSocketServer, WebSocket } from 'ws';
import type { Quiz } from './src/types';
import { normalizeIntegerAnswer } from './src/utils/quizScoring';
import {
  getConfiguredProviderStatus,
  handleAnalyticsInsight,
  handleExplain,
  handleGenerateQuiz,
  handleGradeShortAnswer,
  handleParseDocTopics,
  handleSummarize,
  handleTestAllProviders,
  handleTestNvidiaModels,
} from './src/server/aiService';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;

// --- Real-Time Battle Room Server State ---
interface ServerBattlePlayer {
  userId: string;
  displayName: string;
  avatarColor: string;
  score: number;
  connected: boolean;
  answeredIndices: Set<number>;
  lastAnswerCorrect: boolean | null;
  lastPointsEarned: number;
}

interface ServerBattleRoom {
  id: string;
  code: string;
  instituteId: string;
  hostId: string;
  quiz: Quiz;
  maxPlayers: number;
  isClassBattle: boolean;
  batchId?: string;
  status: 'lobby' | 'active' | 'finished';
  currentQuestionIndex: number;
  questionStartedAt: number;
  questionTimeLimitSec: number;
  questionClosed: boolean;
  players: Map<string, ServerBattlePlayer>;
  sockets: Map<string, WebSocket>;
  timerHandle?: NodeJS.Timeout;
}

const battleRoomsByCode = new Map<string, ServerBattleRoom>();

function serializeRoomForClient(room: ServerBattleRoom) {
  const currentQ =
    room.status === 'active' || room.status === 'finished'
      ? room.quiz.questions[room.currentQuestionIndex]
      : undefined;

  const sanitizedQuestion = currentQ
    ? {
        id: currentQ.id,
        question: currentQ.question,
        type: currentQ.type,
        options: currentQ.options,
        matchPairs: currentQ.matchPairs,
        difficulty: currentQ.difficulty,
        bloomLevel: currentQ.bloomLevel,
        subject: currentQ.subject,
        chapter: currentQ.chapter,
        topic: currentQ.topic,
        // Never send correctAnswer before the question closes!
        ...(room.questionClosed
          ? { correctAnswer: currentQ.correctAnswer, explanation: currentQ.explanation }
          : {}),
      }
    : null;

  const leaderboard = Array.from(room.players.values())
    .map((p) => ({
      userId: p.userId,
      displayName: p.displayName,
      avatarColor: p.avatarColor,
      score: p.score,
      connected: p.connected,
      answeredCurrent: p.answeredIndices.has(room.currentQuestionIndex),
      lastAnswerCorrect: room.questionClosed ? p.lastAnswerCorrect : null,
      lastPointsEarned: room.questionClosed ? p.lastPointsEarned : 0,
    }))
    .sort((a, b) => b.score - a.score);

  return {
    id: room.id,
    code: room.code,
    instituteId: room.instituteId,
    hostId: room.hostId,
    quizId: room.quiz.id,
    quizTitle: room.quiz.title,
    maxPlayers: room.maxPlayers,
    isClassBattle: room.isClassBattle,
    batchId: room.batchId,
    status: room.status,
    currentQuestionIndex: room.currentQuestionIndex,
    totalQuestions: room.quiz.questions.length,
    questionStartedAt: room.questionStartedAt,
    questionTimeLimitSec: room.questionTimeLimitSec,
    questionClosed: room.questionClosed,
    question: sanitizedQuestion,
    players: leaderboard,
  };
}

function broadcastRoomState(room: ServerBattleRoom, eventType = 'room:state') {
  const payload = JSON.stringify({ type: eventType, room: serializeRoomForClient(room) });
  for (const ws of room.sockets.values()) {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(payload);
    }
  }
}

function closeCurrentQuestion(room: ServerBattleRoom) {
  if (room.timerHandle) {
    clearTimeout(room.timerHandle);
    room.timerHandle = undefined;
  }
  if (room.status !== 'active' || room.questionClosed) return;
  room.questionClosed = true;
  broadcastRoomState(room, 'battle:question_closed');
}

function startQuestionAt(room: ServerBattleRoom, index: number) {
  if (room.timerHandle) {
    clearTimeout(room.timerHandle);
    room.timerHandle = undefined;
  }
  if (index >= room.quiz.questions.length) {
    room.status = 'finished';
    room.questionClosed = true;
    broadcastRoomState(room, 'battle:finished');
    return;
  }
  room.status = 'active';
  room.currentQuestionIndex = index;
  room.questionStartedAt = Date.now();
  room.questionClosed = false;
  for (const p of room.players.values()) {
    p.lastAnswerCorrect = null;
    p.lastPointsEarned = 0;
  }
  broadcastRoomState(room, 'battle:question');
  room.timerHandle = setTimeout(() => {
    closeCurrentQuestion(room);
  }, room.questionTimeLimitSec * 1000);
}

async function createServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      providers: getConfiguredProviderStatus(),
      time: new Date().toISOString(),
    });
  });

  app.get('/api/ai/test-nvidia', async (req, res) => {
    try {
      const limit = Number(req.query.limit) || 10;
      const result = await handleTestNvidiaModels(limit);
      return res.status(result.status).json(result.body);
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'NVIDIA key test failed.' });
    }
  });

  app.get('/api/ai/test-providers', async (_req, res) => {
    try {
      const result = await handleTestAllProviders();
      return res.status(result.status).json(result.body);
    } catch (err) {
      return res.status(500).json({ ok: false, error: err instanceof Error ? err.message : 'Provider test failed.' });
    }
  });

  // --- AI Quiz Generator (Google Gemini -> OpenRouter -> NVIDIA NIM backup) ---
  app.post('/api/ai/generate-quiz', async (req, res) => {
    try {
      const result = await handleGenerateQuiz(req.body);
      return res.status(result.status).json(result.body);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Quiz generation failed.' });
    }
  });

  // --- AI Teacher Document Parser (Arrange Uploaded Doc Topic-Wise) ---
  app.post('/api/ai/parse-doc-topics', async (req, res) => {
    try {
      const result = await handleParseDocTopics(req.body);
      return res.status(result.status).json(result.body);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Document parsing failed.' });
    }
  });

  // --- AI Tutor ("Explain this to me") ---
  app.post('/api/ai/explain', async (req, res) => {
    try {
      const result = await handleExplain(req.body);
      return res.status(result.status).json(result.body);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Explanation failed.' });
    }
  });

  // --- AI Summary & Key Points ---
  app.post('/api/ai/summarize', async (req, res) => {
    try {
      const result = await handleSummarize(req.body);
      return res.status(result.status).json(result.body);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Summarization failed.' });
    }
  });

  // --- AI Short-Answer Grading Suggestion ---
  app.post('/api/ai/grade-short-answer', async (req, res) => {
    try {
      const result = await handleGradeShortAnswer(req.body);
      return res.status(result.status).json(result.body);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Grading suggestion failed.' });
    }
  });

  // --- AI Analytics Insight Summary ---
  app.post('/api/ai/analytics-insight', async (req, res) => {
    try {
      const result = await handleAnalyticsInsight(req.body);
      return res.status(result.status).json(result.body);
    } catch (err) {
      return res.status(500).json({ error: err instanceof Error ? err.message : 'Analytics insight failed.' });
    }
  });

  // --- Battle Room REST Endpoints ---
  app.post('/api/battle/rooms', (req, res) => {
    const { quiz, hostId, hostName, hostAvatar, instituteId, maxPlayers, isClassBattle, batchId, questionTimeLimitSec } = req.body as {
      quiz: Quiz;
      hostId: string;
      hostName: string;
      hostAvatar?: string;
      instituteId: string;
      maxPlayers?: number;
      isClassBattle?: boolean;
      batchId?: string;
      questionTimeLimitSec?: number;
    };

    if (!quiz || !quiz.questions?.length || !hostId) {
      return res.status(400).json({ error: 'Valid quiz and hostId are required.' });
    }

    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code = '';
    for (let i = 0; i < 6; i++) code += chars[Math.floor(Math.random() * chars.length)];

    const room: ServerBattleRoom = {
      id: `room_${Date.now()}`,
      code,
      instituteId: instituteId || 'inst_kvsr_main',
      hostId,
      quiz,
      maxPlayers: Math.max(2, Math.min(50, Number(maxPlayers) || 20)),
      isClassBattle: Boolean(isClassBattle),
      batchId,
      status: 'lobby',
      currentQuestionIndex: 0,
      questionStartedAt: 0,
      questionTimeLimitSec: Math.max(10, Math.min(60, Number(questionTimeLimitSec) || 20)),
      questionClosed: false,
      players: new Map([
        [
          hostId,
          {
            userId: hostId,
            displayName: hostName || 'Host',
            avatarColor: hostAvatar || '#1E40AF',
            score: 0,
            connected: true,
            answeredIndices: new Set(),
            lastAnswerCorrect: null,
            lastPointsEarned: 0,
          },
        ],
      ]),
      sockets: new Map(),
    };
    battleRoomsByCode.set(code, room);
    return res.json({ room: serializeRoomForClient(room) });
  });

  app.get('/api/battle/rooms', (req, res) => {
    const instituteId = String(req.query.instituteId || '');
    const list = Array.from(battleRoomsByCode.values())
      .filter((r) => !instituteId || r.instituteId === instituteId)
      .map(serializeRoomForClient);
    return res.json({ rooms: list });
  });

  app.get('/api/battle/rooms/:code', (req, res) => {
    const code = String(req.params.code || '').toUpperCase();
    const room = battleRoomsByCode.get(code);
    if (!room) {
      return res.status(404).json({ error: 'Battle room not found.' });
    }
    return res.json({ room: serializeRoomForClient(room) });
  });

  // Ensure unmatched /api/* routes and malformed JSON bodies ALWAYS return JSON, never SPA HTML
  app.all('/api/*', (req, res) => {
    return res.status(404).json({ error: `API endpoint not found: ${req.method} ${req.path}` });
  });

  app.use((err: unknown, req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (req.path.startsWith('/api/')) {
      const status = typeof (err as { status?: number })?.status === 'number' ? (err as { status: number }).status : 400;
      const message = err instanceof Error ? err.message : 'API request error.';
      return res.status(status).json({ error: message });
    }
    return next(err);
  });

  const server = http.createServer(app);

  // --- Vite / Static Frontend Serving ---
  const isProd = process.env.NODE_ENV === 'production' && fs.existsSync(path.join(__dirname, 'dist', 'index.html'));
  if (isProd) {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  } else {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
        watch: null,
      },
      appType: 'spa',
    });
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const result = await vite.transformRequest('/@vite/client');
        if (!result?.code) {
          next();
          return;
        }
        const patchedCode = result.code.replace(
          'const createWebSocketModuleRunnerTransport = (options) => {',
          'const createWebSocketModuleRunnerTransport = () => ({ async connect({ onMessage }) { onMessage({ type: "connected" }); }, disconnect() {}, send() {} });\nconst _unusedCreateWebSocketModuleRunnerTransport = (options) => {',
        );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        res.status(200).send(patchedCode);
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  }

  // --- WebSocket Server for Real-Time Battle Rooms ---
  const wss = new WebSocketServer({ noServer: true });

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url || '/', `http://${request.headers.host || 'localhost'}`);
    if (url.pathname === '/ws/battle') {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request, url);
      });
    }
  });

  wss.on('connection', (ws: WebSocket, _req: http.IncomingMessage, url: URL) => {
    const code = (url.searchParams.get('code') || '').toUpperCase();
    const userId = url.searchParams.get('userId') || '';
    const displayName = (url.searchParams.get('displayName') || 'Player').slice(0, 30);
    const avatarColor = url.searchParams.get('avatarColor') || '#1E40AF';

    const room = battleRoomsByCode.get(code);
    if (!room || !userId) {
      ws.send(JSON.stringify({ type: 'error', message: 'Battle room not found.' }));
      ws.close();
      return;
    }

    if (!room.players.has(userId) && room.players.size >= room.maxPlayers) {
      ws.send(JSON.stringify({ type: 'error', message: 'Battle room is full.' }));
      ws.close();
      return;
    }

    const existingPlayer = room.players.get(userId);
    if (existingPlayer) {
      existingPlayer.connected = true;
      existingPlayer.displayName = displayName;
    } else {
      room.players.set(userId, {
        userId,
        displayName,
        avatarColor,
        score: 0,
        connected: true,
        answeredIndices: new Set(),
        lastAnswerCorrect: null,
        lastPointsEarned: 0,
      });
    }
    room.sockets.set(userId, ws);
    broadcastRoomState(room, 'room:state');

    ws.on('message', (rawMsg) => {
      try {
        const msg = JSON.parse(String(rawMsg)) as {
          type: string;
          answer?: string;
          doublePoints?: boolean;
        };
        const player = room.players.get(userId);
        if (!player) return;

        if (msg.type === 'battle:start' && userId === room.hostId && room.status === 'lobby') {
          startQuestionAt(room, 0);
        } else if (msg.type === 'battle:next' && userId === room.hostId && room.status === 'active') {
          if (!room.questionClosed) {
            closeCurrentQuestion(room);
          } else {
            startQuestionAt(room, room.currentQuestionIndex + 1);
          }
        } else if (msg.type === 'battle:use_5050' && room.status === 'active' && !room.questionClosed) {
          const q = room.quiz.questions[room.currentQuestionIndex];
          if (q && q.options.length >= 4) {
            const wrong = q.options.filter((o) => o !== q.correctAnswer);
            const eliminated = wrong.slice(0, 2);
            ws.send(JSON.stringify({ type: 'battle:5050_result', eliminated }));
          }
        } else if (msg.type === 'battle:answer' && room.status === 'active' && !room.questionClosed) {
          // Block changing answer after submission
          if (player.answeredIndices.has(room.currentQuestionIndex)) {
            return;
          }
          player.answeredIndices.add(room.currentQuestionIndex);
          const q = room.quiz.questions[room.currentQuestionIndex];
          let isCorrect = false;
          if (q?.type === 'Integers') {
            const subInt = normalizeIntegerAnswer(msg.answer || '');
            const expInt = normalizeIntegerAnswer(q.correctAnswer || '');
            isCorrect = subInt !== null && expInt !== null && subInt === expInt;
          } else {
            const submitted = (msg.answer || '').trim().toLowerCase();
            const expected = (q?.correctAnswer || '').trim().toLowerCase();
            isCorrect = submitted.length > 0 && submitted === expected;
          }
          const elapsedMs = Date.now() - room.questionStartedAt;
          const limitMs = room.questionTimeLimitSec * 1000;
          const speedRatio = Math.max(0, Math.min(1, 1 - elapsedMs / Math.max(1000, limitMs)));
          let points = isCorrect ? 100 + Math.round(speedRatio * 50) : 0;
          if (isCorrect && msg.doublePoints) {
            points *= 2;
          }
          player.score += points;
          player.lastAnswerCorrect = isCorrect;
          player.lastPointsEarned = points;

          const allConnectedAnswered = Array.from(room.players.values())
            .filter((p) => p.connected)
            .every((p) => p.answeredIndices.has(room.currentQuestionIndex));

          if (allConnectedAnswered) {
            closeCurrentQuestion(room);
          } else {
            broadcastRoomState(room, 'room:state');
          }
        }
      } catch {
        // ignore malformed ws message
      }
    });

    ws.on('close', () => {
      const player = room.players.get(userId);
      if (player) {
        player.connected = false;
      }
      room.sockets.delete(userId);
      broadcastRoomState(room, 'room:state');
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`KVSR HAPpy LEARN server listening on http://0.0.0.0:${PORT}`);
  });
}

createServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
