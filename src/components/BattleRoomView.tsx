import React, { useEffect, useRef, useState } from 'react';
import { Crown, Play, Shield, Swords, Users, Zap } from 'lucide-react';
import { useApp } from '../context/AppContext';
import type { Attempt, BattleRoom } from '../types';
import { computeAttemptXpGain } from '../utils/leveling';
import { scoreQuizAttempt } from '../utils/quizScoring';
import { safeFetchJson } from '../utils/safeJson';
import { QRCodeBox } from './QRCodeBox';

interface LiveRoomState {
  id: string;
  code: string;
  instituteId: string;
  hostId: string;
  quizId: string;
  quizTitle: string;
  maxPlayers: number;
  isClassBattle: boolean;
  batchId?: string;
  status: 'lobby' | 'active' | 'finished';
  currentQuestionIndex: number;
  totalQuestions: number;
  questionStartedAt: number;
  questionTimeLimitSec: number;
  questionClosed: boolean;
  question: {
    id: string;
    question: string;
    type: string;
    options: string[];
    difficulty: string;
    bloomLevel: string;
    subject: string;
    chapter: string;
    topic: string;
    correctAnswer?: string;
    explanation?: string;
  } | null;
  players: Array<{
    userId: string;
    displayName: string;
    avatarColor: string;
    score: number;
    connected: boolean;
    answeredCurrent: boolean;
    lastAnswerCorrect: boolean | null;
    lastPointsEarned: number;
  }>;
}

export const BattleRoomView: React.FC = () => {
  const { currentUser, institute, quizzes, batches, recordAttempt, addToast } = useApp();

  const [selectedQuizId, setSelectedQuizId] = useState(quizzes[0]?.id || '');
  const [maxPlayers, setMaxPlayers] = useState(20);
  const [questionLimitSec, setQuestionLimitSec] = useState(20);
  const [isClassBattle, setIsClassBattle] = useState(currentUser?.role !== 'student');
  const [batchId, setBatchId] = useState(batches[0]?.id || '');
  const [joinCode, setJoinCode] = useState('');
  const [activeRooms, setActiveRooms] = useState<BattleRoom[]>([]);

  const [roomState, setRoomState] = useState<LiveRoomState | null>(null);
  const [selectedAnswer, setSelectedAnswer] = useState<string>('');
  const [eliminatedOptions, setEliminatedOptions] = useState<string[]>([]);
  const [used5050, setUsed5050] = useState(false);
  const [doubleNext, setDoubleNext] = useState(false);
  const [usedDouble, setUsedDouble] = useState(false);
  const [timeLeftSec, setTimeLeftSec] = useState(20);
  const recordedBattleRef = useRef<string | null>(null);
  const battleAnswersRef = useRef<Record<string, { answer: string; timeSpentSec: number }>>({});
  const wsRef = useRef<WebSocket | null>(null);

  const loadActiveRooms = async () => {
    const res = await safeFetchJson<{ rooms?: BattleRoom[] }>(
      `/api/battle/rooms?instituteId=${encodeURIComponent(institute.id)}`
    );
    if (res.ok && Array.isArray(res.data?.rooms)) {
      setActiveRooms(res.data.rooms);
    }
  };

  useEffect(() => {
    loadActiveRooms();
    return () => {
      wsRef.current?.close();
    };
  }, []);

  useEffect(() => {
    if (!roomState || roomState.status !== 'active' || roomState.questionClosed) return;
    const interval = setInterval(() => {
      const elapsed = Math.floor((Date.now() - roomState.questionStartedAt) / 1000);
      setTimeLeftSec(Math.max(0, roomState.questionTimeLimitSec - elapsed));
    }, 250);
    return () => clearInterval(interval);
  }, [roomState]);

  useEffect(() => {
    if (!roomState || roomState.status !== 'finished' || !currentUser) return;
    if (recordedBattleRef.current === roomState.id) return;
    recordedBattleRef.current = roomState.id;

    const myIndex = roomState.players.findIndex((p) => p.userId === currentUser.uid);
    const myEntry = myIndex >= 0 ? roomState.players[myIndex] : undefined;
    const myRank = myIndex >= 0 ? myIndex + 1 : undefined;
    const playersCount = roomState.players.length;
    const topScore = roomState.players[0]?.score ?? 0;
    const battleWon = Boolean(
      playersCount >= 2 && myEntry && myEntry.score > 0 && myEntry.score === topScore
    );
    const quiz = quizzes.find((q) => q.id === roomState.quizId) || quizzes[0];
    if (!quiz) return;

    const scored = scoreQuizAttempt(quiz, battleAnswersRef.current);
    const totalTimeSec = Math.max(
      1,
      scored.answers.reduce((sum, a) => sum + a.timeSpentSec, 0)
    );
    const baseAttempt: Attempt = {
      id: `att_battle_${roomState.id}_${currentUser.uid}`,
      instituteId: institute.id,
      instituteAdminUid: institute.adminUid,
      userId: currentUser.uid,
      teacherIds: currentUser.teacherIds || [],
      quizId: quiz.id,
      quizTitle: `${roomState.quizTitle} (Battle #${roomState.code})`,
      source: 'battle',
      mode: 'battle',
      params: quiz.params,
      score: myEntry?.score || scored.score,
      maxScore: roomState.totalQuestions * 150,
      accuracy: scored.accuracy,
      timeTakenSec: totalTimeSec,
      answers: scored.answers,
      ...(myRank ? { battleRank: myRank } : {}),
      battlePlayersCount: playersCount,
      battleWon,
      createdAt: new Date().toISOString(),
    };
    const attempt: Attempt = {
      ...baseAttempt,
      xpEarned: computeAttemptXpGain(baseAttempt),
    };
    recordAttempt(attempt);
  }, [roomState?.status]);

  const connectToRoomSocket = (code: string) => {
    if (!currentUser) return;
    wsRef.current?.close();
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const displayName = encodeURIComponent(currentUser.displayName || currentUser.fullName);
    const avatar = encodeURIComponent(currentUser.avatarColor || '#006a61');
    const ws = new WebSocket(
      `${proto}//${window.location.host}/ws/battle?code=${code}&userId=${encodeURIComponent(currentUser.uid)}&displayName=${displayName}&avatarColor=${avatar}`
    );
    wsRef.current = ws;

    ws.onmessage = (evt) => {
      try {
        const msg = JSON.parse(evt.data);
        if (msg.type === 'error') {
          addToast('error', msg.message);
          return;
        }
        if (msg.type === 'battle:5050_result') {
          setEliminatedOptions(msg.eliminated || []);
          return;
        }
        if (msg.room) {
          setRoomState((prev) => {
            if (!prev || prev.currentQuestionIndex !== msg.room.currentQuestionIndex) {
              setSelectedAnswer('');
              setEliminatedOptions([]);
              setDoubleNext(false);
            }
            return msg.room;
          });
        }
      } catch {
        // ignore
      }
    };
  };

  const handleCreateRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    const quiz = quizzes.find((q) => q.id === selectedQuizId);
    if (!quiz || !currentUser) return;

    const res = await safeFetchJson<{ room?: LiveRoomState; error?: string }>('/api/battle/rooms', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        quiz,
        hostId: currentUser.uid,
        hostName: currentUser.displayName || currentUser.fullName,
        hostAvatar: currentUser.avatarColor || '#006a61',
        instituteId: institute.id,
        maxPlayers,
        isClassBattle,
        batchId: isClassBattle ? batchId : undefined,
        questionTimeLimitSec: questionLimitSec,
      }),
    });
    if (!res.ok || !res.data?.room) {
      addToast('error', res.error || 'Could not create battle room.');
      return;
    }
    const createdRoom = res.data.room;
    battleAnswersRef.current = {};
    recordedBattleRef.current = null;
    setRoomState(createdRoom);
    connectToRoomSocket(createdRoom.code);
    loadActiveRooms();
  };

  const handleJoinRoom = async (codeToJoin: string) => {
    const clean = codeToJoin.trim().toUpperCase();
    if (clean.length !== 6) {
      addToast('error', 'Enter a 6-character room code.');
      return;
    }
    const res = await safeFetchJson<{ room?: LiveRoomState; error?: string }>(
      `/api/battle/rooms/${clean}`
    );
    if (!res.ok || !res.data?.room) {
      addToast('error', res.error || 'Room not found.');
      return;
    }
    battleAnswersRef.current = {};
    recordedBattleRef.current = null;
    setRoomState(res.data.room);
    connectToRoomSocket(clean);
  };

  const sendWs = (payload: Record<string, unknown>) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify(payload));
    }
  };

  if (roomState && currentUser) {
    const isHost = roomState.hostId === currentUser.uid;
    const me = roomState.players.find((p) => p.userId === currentUser.uid);

    if (roomState.status === 'finished') {
      const podium = roomState.players.slice(0, 3);
      const myRank = roomState.players.findIndex((p) => p.userId === currentUser.uid) + 1;
      const topScore = roomState.players[0]?.score ?? 0;
      const didWin = roomState.players.length >= 2 && Boolean(me && me.score > 0 && me.score === topScore);
      const quizForXp = quizzes.find((q) => q.id === roomState.quizId) || quizzes[0];
      const battleAccuracy = quizForXp ? scoreQuizAttempt(quizForXp, battleAnswersRef.current).accuracy : 0;
      const battleXpEarned = computeAttemptXpGain({
        source: 'battle',
        accuracy: battleAccuracy,
        score: me?.score || 0,
        answers: quizForXp?.questions.map((q) => ({
          questionId: q.id,
          selectedAnswer: '',
          correct: false,
          timeSpentSec: 0,
          subject: q.subject,
          chapter: q.chapter,
          topic: q.topic,
          difficulty: q.difficulty,
          bloomLevel: q.bloomLevel,
          type: q.type,
        })) || [],
        battleRank: myRank > 0 ? myRank : undefined,
        battlePlayersCount: roomState.players.length,
        battleWon: didWin,
      });

      return (
        <div className="space-y-6">
          <div className="rounded-xl bg-white dark:bg-[#0d212b] p-5 sm:p-6 shadow-[0_1px_8px_rgba(0,0,0,0.04)] flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="font-display text-xs font-bold uppercase tracking-wider text-[#db8c00]">
                Battle Complete · Room {roomState.code} · {didWin ? 'Victory (+150 Win Bonus)' : `Rank #${myRank || 1}`} · +{battleXpEarned} XP
              </p>
              <h1 className="font-display text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff] mt-0.5">
                Final Podium — {roomState.quizTitle}
              </h1>
            </div>
            <button
              type="button"
              onClick={() => {
                wsRef.current?.close();
                setRoomState(null);
              }}
              className="px-4 py-2 rounded-lg bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#001f26] text-xs font-semibold"
            >
              Exit Arena
            </button>
          </div>

          <div className="grid sm:grid-cols-3 gap-4 items-end">
            {podium.map((player, idx) => (
              <div
                key={player.userId}
                className={`rounded-2xl p-6 text-center space-y-2 shadow-[0_1px_8px_rgba(0,0,0,0.04)] ${
                  idx === 0
                    ? 'bg-[#ffddb8]/45 dark:bg-[#4d2e00]/35 ring-1 ring-[#db8c00]/40 sm:order-2'
                    : idx === 1
                      ? 'bg-white dark:bg-[#0d212b] sm:order-1'
                      : 'bg-white dark:bg-[#0d212b] sm:order-3'
                }`}
              >
                <Crown className={`w-6 h-6 mx-auto ${idx === 0 ? 'text-[#db8c00]' : 'text-[#71787a]'}`} />
                <p className="text-xs font-mono uppercase text-[#41484a] dark:text-[#9eb5bd]">Rank #{idx + 1}</p>
                <p className="font-display text-lg font-bold text-[#00242b] dark:text-[#eaf1ff]">{player.displayName}</p>
                <p className="font-mono text-2xl font-bold text-[#006a61] dark:text-[#6bd8cb] tabular-nums">
                  {player.score} pts
                </p>
              </div>
            ))}
          </div>

          <div className="rounded-xl bg-white dark:bg-[#0d212b] p-6 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
            <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff] mb-3">
              Full Standings (Saved to Analytics)
            </h2>
            <div className="divide-y divide-[#eff4ff] dark:divide-[#102a36]">
              {roomState.players.map((p, idx) => (
                <div key={p.userId} className="py-2.5 flex items-center justify-between text-sm">
                  <span className="text-[#00242b] dark:text-[#eaf1ff]">
                    <strong className="font-mono mr-2">#{idx + 1}</strong>
                    {p.displayName} {!p.connected && <span className="text-xs text-[#71787a]">(left)</span>}
                  </span>
                  <span className="font-mono font-bold text-[#006a61] dark:text-[#6bd8cb] tabular-nums">
                    {p.score} pts
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      );
    }

    if (roomState.status === 'lobby') {
      return (
        <div className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="font-display text-xs font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb]">
                {roomState.isClassBattle ? 'Official Class Battle Lobby' : 'Peer Battle Lobby'}
              </p>
              <h1 className="font-display text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff]">{roomState.quizTitle}</h1>
            </div>
            <button
              type="button"
              onClick={() => {
                wsRef.current?.close();
                setRoomState(null);
              }}
              className="px-3.5 py-2 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] text-xs font-semibold"
            >
              Leave Lobby
            </button>
          </div>

          <div className="grid lg:grid-cols-12 gap-6">
            <div className="lg:col-span-5 rounded-xl bg-white dark:bg-[#0d212b] p-6 flex items-center gap-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
              <QRCodeBox
                value={`${window.location.origin}/?battle=${roomState.code}`}
                size={110}
                label={`Battle Room ${roomState.code}`}
              />
              <div className="space-y-2">
                <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">Room Code</p>
                <p className="font-mono text-3xl font-bold tracking-widest text-[#00242b] dark:text-[#eaf1ff]">{roomState.code}</p>
                <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
                  {roomState.players.length} / {roomState.maxPlayers} players · {roomState.totalQuestions} questions
                </p>
                {isHost && (
                  <button
                    type="button"
                    onClick={() => sendWs({ type: 'battle:start' })}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-[#006a61] text-white text-xs font-semibold hover:bg-[#005049]"
                  >
                    <Play className="w-4 h-4" />
                    Start Battle Now
                  </button>
                )}
              </div>
            </div>

            <div className="lg:col-span-7 rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-3 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
              <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff] flex items-center gap-2">
                <Users className="w-4 h-4 text-[#006a61] dark:text-[#6bd8cb]" />
                Live Players ({roomState.players.length})
              </h2>
              <div className="grid sm:grid-cols-2 gap-2.5">
                {roomState.players.map((p) => (
                  <div key={p.userId} className="flex items-center gap-3 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2">
                    <div
                      style={{ backgroundColor: p.avatarColor }}
                      className="w-7 h-7 rounded-full flex items-center justify-center text-white text-[11px] font-bold"
                    >
                      {p.displayName.slice(0, 2).toUpperCase()}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] truncate">{p.displayName}</p>
                      <p className="text-[10px] text-[#41484a] dark:text-[#9eb5bd]">
                        {p.userId === roomState.hostId ? 'Host' : p.connected ? 'Ready' : 'Disconnected'}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      );
    }

    // Active Question Screen
    const q = roomState.question;
    const hasAnswered = Boolean(me?.answeredCurrent);

    return (
      <div className="space-y-6">
        <div className="rounded-xl bg-white dark:bg-[#0d212b] p-4 sm:p-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)] flex flex-wrap items-center justify-between gap-4">
          <div>
            <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
              Room {roomState.code} · Question {roomState.currentQuestionIndex + 1} of {roomState.totalQuestions}
            </p>
            <h1 className="font-display text-xl font-bold text-[#00242b] dark:text-[#eaf1ff]">{roomState.quizTitle}</h1>
          </div>
          <div className="flex items-center gap-3">
            <span className="font-mono text-lg font-bold px-3.5 py-1.5 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] tabular-nums">
              {roomState.questionClosed ? 'Closed' : `${timeLeftSec}s`}
            </span>
            {isHost && (
              <button
                type="button"
                onClick={() => sendWs({ type: 'battle:next' })}
                className="px-4 py-2 rounded-lg bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#001f26] text-xs font-semibold"
              >
                {roomState.questionClosed ? 'Next Question' : 'Close Question Now'}
              </button>
            )}
          </div>
        </div>

        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-5 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
            {q && (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#41484a] dark:text-[#9eb5bd]">
                    {q.subject} · {q.chapter} · {q.difficulty}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={used5050 || hasAnswered || roomState.questionClosed || q.options.length < 4}
                      onClick={() => {
                        setUsed5050(true);
                        sendWs({ type: 'battle:use_5050' });
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff] text-xs font-semibold disabled:opacity-40"
                    >
                      <Shield className="w-3.5 h-3.5 text-[#006a61] dark:text-[#6bd8cb]" /> 50/50
                    </button>
                    <button
                      type="button"
                      disabled={usedDouble || hasAnswered || roomState.questionClosed}
                      onClick={() => {
                        setUsedDouble(true);
                        setDoubleNext(true);
                        addToast('info', '2x Double Points armed for this question!');
                      }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-xs font-semibold disabled:opacity-40 ${
                        doubleNext ? 'bg-[#ffddb8] text-[#653e00]' : 'bg-[#eff4ff] dark:bg-[#102a36] text-[#00242b] dark:text-[#eaf1ff]'
                      }`}
                    >
                      <Zap className="w-3.5 h-3.5 text-[#db8c00]" /> 2x Points
                    </button>
                  </div>
                </div>

                <h2 className="font-display text-lg font-bold text-[#00242b] dark:text-[#eaf1ff]">{q.question}</h2>

                {q.options.length > 0 ? (
                  <div className="grid sm:grid-cols-2 gap-3">
                    {q.options.map((opt) => {
                      const eliminated = eliminatedOptions.includes(opt);
                      const isChosen = selectedAnswer === opt;
                      const isCorrectOpt = roomState.questionClosed && q.correctAnswer === opt;
                      return (
                        <button
                          key={opt}
                          type="button"
                          disabled={eliminated || hasAnswered || roomState.questionClosed}
                          onClick={() => {
                            setSelectedAnswer(opt);
                            battleAnswersRef.current[q.id] = {
                              answer: opt,
                              timeSpentSec: Math.max(1, Math.round((Date.now() - roomState.questionStartedAt) / 1000)),
                            };
                            sendWs({ type: 'battle:answer', answer: opt, doublePoints: doubleNext });
                          }}
                          className={`text-left px-4 py-3.5 rounded-xl text-sm transition-all ${
                            eliminated
                              ? 'opacity-25 line-through bg-[#eff4ff] dark:bg-[#102a36]'
                              : isCorrectOpt
                                ? 'bg-[#86f2e4]/45 dark:bg-[#005049]/60 font-semibold text-[#005049] dark:text-[#86f2e4]'
                                : isChosen
                                  ? 'bg-[#e5eeff] dark:bg-[#163645] ring-2 ring-[#006a61] font-semibold text-[#00242b] dark:text-[#eaf1ff]'
                                  : 'bg-[#eff4ff] dark:bg-[#102a36] hover:bg-[#e5eeff] dark:hover:bg-[#163645]'
                          }`}
                        >
                          {opt}
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <input
                      type="text"
                      disabled={hasAnswered || roomState.questionClosed}
                      value={selectedAnswer}
                      onChange={(e) => setSelectedAnswer(e.target.value)}
                      placeholder="Type your answer..."
                      className="flex-1 rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm"
                    />
                    <button
                      type="button"
                      disabled={hasAnswered || roomState.questionClosed || !selectedAnswer.trim()}
                      onClick={() => {
                        battleAnswersRef.current[q.id] = {
                          answer: selectedAnswer,
                          timeSpentSec: Math.max(1, Math.round((Date.now() - roomState.questionStartedAt) / 1000)),
                        };
                        sendWs({ type: 'battle:answer', answer: selectedAnswer, doublePoints: doubleNext });
                      }}
                      className="px-4 py-2 rounded-lg bg-[#00242b] text-white text-xs font-semibold disabled:opacity-50"
                    >
                      Lock In
                    </button>
                  </div>
                )}

                {roomState.questionClosed && q.correctAnswer && (
                  <div className="rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-4 text-xs space-y-1">
                    <p className="font-semibold text-[#006a61] dark:text-[#6bd8cb]">
                      Correct Answer: {q.correctAnswer}
                    </p>
                    <p className="text-[#41484a] dark:text-[#9eb5bd]">{q.explanation}</p>
                  </div>
                )}
              </>
            )}
          </div>

          <aside className="lg:col-span-4 rounded-xl bg-white dark:bg-[#0d212b] p-5 space-y-3 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
            <h3 className="font-display text-sm font-bold text-[#00242b] dark:text-[#eaf1ff]">Live Leaderboard</h3>
            <div className="divide-y divide-[#eff4ff] dark:divide-[#102a36]">
              {roomState.players.map((p, idx) => (
                <div key={p.userId} className="py-2 flex items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="font-mono font-bold w-5 text-[#00242b] dark:text-[#eaf1ff]">#{idx + 1}</span>
                    <span className="truncate font-semibold text-[#00242b] dark:text-[#eaf1ff]">{p.displayName}</span>
                    {!p.connected && <span className="text-[10px] text-[#71787a]">(left)</span>}
                  </div>
                  <div className="font-mono font-bold text-[#006a61] dark:text-[#6bd8cb] tabular-nums shrink-0">
                    {p.score}
                    {roomState.questionClosed && p.lastPointsEarned > 0 && (
                      <span className="text-emerald-600 ml-1">+{p.lastPointsEarned}</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </aside>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <p className="font-display text-[11px] font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb]">
          Multiplayer Assessment Arena
        </p>
        <h1 className="font-display text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff]">Live Battle Rooms</h1>
        <p className="text-sm text-[#41484a] dark:text-[#9eb5bd]">
          Compete in real-time synchronized quizzes with speed-bonus scoring, 50/50 &amp; 2x power-ups, and live podiums.
        </p>
      </div>

      <div className="grid lg:grid-cols-12 gap-6">
        <form onSubmit={handleCreateRoom} className="lg:col-span-7 rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
          <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff] flex items-center gap-2">
            <Swords className="w-4 h-4 text-[#006a61] dark:text-[#6bd8cb]" />
            Host a New Battle Room
          </h2>
          <div>
            <label htmlFor="br-quiz" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">
              Select Quiz
            </label>
            <select
              id="br-quiz"
              value={selectedQuizId}
              onChange={(e) => setSelectedQuizId(e.target.value)}
              className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm text-[#00242b] dark:text-[#eaf1ff]"
            >
              {quizzes.map((q) => (
                <option key={q.id} value={q.id}>{q.title} ({q.questions.length} Qs)</option>
              ))}
            </select>
          </div>
          <div className="grid sm:grid-cols-3 gap-3">
            <div>
              <label htmlFor="br-max" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">
                Max Players (2–20)
              </label>
              <input
                id="br-max"
                type="number"
                min={2}
                max={20}
                value={maxPlayers}
                onChange={(e) => setMaxPlayers(Number(e.target.value))}
                className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-xs font-mono text-[#00242b] dark:text-[#eaf1ff]"
              />
            </div>
            <div>
              <label htmlFor="br-sec" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">
                Seconds / Question
              </label>
              <input
                id="br-sec"
                type="number"
                min={10}
                max={60}
                value={questionLimitSec}
                onChange={(e) => setQuestionLimitSec(Number(e.target.value))}
                className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-xs font-mono text-[#00242b] dark:text-[#eaf1ff]"
              />
            </div>
            {currentUser?.role !== 'student' && (
              <div>
                <label htmlFor="br-batch" className="block font-display text-xs font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1">
                  Class Battle Batch
                </label>
                <select
                  id="br-batch"
                  value={batchId}
                  onChange={(e) => setBatchId(e.target.value)}
                  className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-xs text-[#00242b] dark:text-[#eaf1ff]"
                >
                  {batches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </div>
            )}
          </div>
          {currentUser?.role !== 'student' && (
            <label className="inline-flex items-center gap-2 text-xs font-medium text-[#00242b] dark:text-[#eaf1ff]">
              <input type="checkbox" checked={isClassBattle} onChange={(e) => setIsClassBattle(e.target.checked)} />
              Official Class Battle for batch
            </label>
          )}
          <button
            type="submit"
            className="px-5 py-2.5 rounded-lg bg-[#00242b] dark:bg-[#6bd8cb] text-white dark:text-[#001f26] text-sm font-display font-semibold hover:bg-[#0e3a43] dark:hover:bg-[#86f2e4] transition-colors"
          >
            Create Battle Room &amp; Get 6-Char Code
          </button>
        </form>

        <div className="lg:col-span-5 rounded-xl bg-white dark:bg-[#0d212b] p-6 space-y-4 shadow-[0_1px_8px_rgba(0,0,0,0.04)]">
          <h2 className="font-display text-base font-bold text-[#00242b] dark:text-[#eaf1ff]">Join Existing Room</h2>
          <div className="flex gap-2">
            <input
              type="text"
              aria-label="6-character battle room code"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
              maxLength={6}
              placeholder="e.g. K7M9P2"
              className="flex-1 rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#eff4ff] dark:bg-[#102a36] px-3 py-2 text-sm font-mono uppercase text-[#00242b] dark:text-[#eaf1ff]"
            />
            <button
              type="button"
              onClick={() => handleJoinRoom(joinCode)}
              className="px-4 py-2 rounded-lg bg-[#006a61] text-white text-xs font-semibold hover:bg-[#005049]"
            >
              Join
            </button>
          </div>

          <div className="pt-2 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-[#41484a] dark:text-[#9eb5bd]">Active Institute Rooms</span>
              <button type="button" onClick={loadActiveRooms} className="text-xs font-semibold text-[#006a61] dark:text-[#6bd8cb] hover:underline">
                Refresh
              </button>
            </div>
            {activeRooms.length === 0 ? (
              <p className="text-xs text-[#41484a] dark:text-[#9eb5bd] py-3">No active battle rooms right now. Host one to begin.</p>
            ) : (
              activeRooms.map((rm) => (
                <div key={rm.id} className="flex items-center justify-between rounded-lg bg-[#eff4ff] dark:bg-[#102a36] p-3 text-xs">
                  <div>
                    <p className="font-semibold text-[#00242b] dark:text-[#eaf1ff]">{rm.quizTitle}</p>
                    <p className="font-mono text-[#41484a] dark:text-[#9eb5bd]">Code: {rm.code} · {rm.status}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleJoinRoom(rm.code)}
                    className="px-3 py-1.5 rounded bg-[#00242b] text-white font-semibold"
                  >
                    Enter
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
