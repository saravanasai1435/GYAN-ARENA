import React, { useState } from 'react';
import { X } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BrandWordmark } from './BrandWordmark';

interface AuthModalProps {
  initialTab: 'student' | 'staff';
  initialStudentId?: string;
  onClose: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ initialTab, initialStudentId, onClose }) => {
  const {
    loginWithGoogle,
    loginStudentWithPassword,
    loginStaffWithEmail,
    sendStaffPasswordReset,
  } = useApp();

  const [tab, setTab] = useState<'student' | 'staff'>(initialTab);
  const [staffRole, setStaffRole] = useState<'admin' | 'teacher'>('teacher');
  const [studentId, setStudentId] = useState(initialStudentId || '');
  const [studentPassword, setStudentPassword] = useState('');

  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [forgotMode, setForgotMode] = useState(false);

  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);

  const handleStudentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setBusy(true);
    const res = await loginStudentWithPassword(studentId, studentPassword);
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Login failed.');
      return;
    }
    onClose();
  };

  const handleStaffSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfo('');
    setBusy(true);
    if (forgotMode) {
      const res = await sendStaffPasswordReset(staffEmail);
      setBusy(false);
      if (!res.ok) {
        setError(res.error || 'Could not send reset email.');
        return;
      }
      setInfo('Password reset email dispatched. Check your inbox.');
      return;
    }
    const res = await loginStaffWithEmail(staffEmail, staffPassword, staffRole);
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Staff sign-in failed.');
      return;
    }
    onClose();
  };

  const handleGoogleSignIn = async () => {
    setError('');
    setInfo('');
    setBusy(true);
    const res = await loginWithGoogle(staffRole);
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Google sign-in failed.');
      return;
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#00242b]/65 backdrop-blur-xs p-4 overflow-y-auto">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        className="w-full max-w-lg rounded-2xl bg-white dark:bg-[#0d212b] shadow-2xl p-6 sm:p-8 space-y-6 my-8"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="auth-modal-title" className="text-xl text-[#00242b] dark:text-[#eaf1ff]">
              <span className="font-display font-bold mr-1.5">Access</span>
              <BrandWordmark />
            </h2>
            <p className="text-xs text-[#41484a] dark:text-[#9eb5bd] mt-1">
              Sign in with your verified KVSR college account.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close sign in dialog"
            onClick={onClose}
            className="p-1.5 rounded-lg text-[#41484a] dark:text-[#9eb5bd] hover:bg-[#eff4ff] dark:hover:bg-[#163645]"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Single-College 2-Mode Auth Selector */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#e5eeff] dark:bg-[#163645]">
          <button
            type="button"
            onClick={() => { setTab('student'); setError(''); setInfo(''); }}
            className={`py-2 px-3 rounded-lg text-xs font-display font-semibold transition-all whitespace-nowrap ${
              tab === 'student'
                ? 'bg-white dark:bg-[#0d212b] text-[#00242b] dark:text-[#eaf1ff] shadow-xs'
                : 'text-[#41484a] dark:text-[#9eb5bd]'
            }`}
          >
            Student Login
          </button>
          <button
            type="button"
            onClick={() => { setTab('staff'); setError(''); setInfo(''); }}
            className={`py-2 px-3 rounded-lg text-xs font-display font-semibold transition-all whitespace-nowrap ${
              tab === 'staff'
                ? 'bg-white dark:bg-[#0d212b] text-[#00242b] dark:text-[#eaf1ff] shadow-xs'
                : 'text-[#41484a] dark:text-[#9eb5bd]'
            }`}
          >
            Faculty / Staff Login
          </button>
        </div>

        {error && (
          <div role="alert" className="rounded-lg bg-[#ffdad6] dark:bg-[#4a1216] px-3.5 py-2.5 text-xs font-semibold text-[#93000a] dark:text-[#ffdad6]">
            {error}
          </div>
        )}
        {info && (
          <div role="status" className="rounded-lg bg-[#86f2e4]/40 dark:bg-[#005049]/50 px-3.5 py-2.5 text-xs font-semibold text-[#005049] dark:text-[#86f2e4]">
            {info}
          </div>
        )}

        {tab === 'student' && (
          <form onSubmit={handleStudentSubmit} className="space-y-4">
            <div>
              <label htmlFor="student-id-input" className="block text-xs font-display font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1.5">
                Student ID
              </label>
              <input
                id="student-id-input"
                type="text"
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                placeholder="e.g. KVSR-2026-0001"
                required
                className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-[#006a61]"
              />
            </div>
            <div>
              <label htmlFor="student-password-input" className="block text-xs font-display font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1.5">
                Password
              </label>
              <input
                id="student-password-input"
                type="password"
                value={studentPassword}
                onChange={(e) => setStudentPassword(e.target.value)}
                placeholder="Enter password (first login: WELCOME123)"
                required
                className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#006a61]"
              />
            </div>
            <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
              First-time students log in with their Student ID and default password <span className="font-mono font-semibold">WELCOME123</span>. Contact KVSR faculty if you need a password reset.
            </p>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 px-4 rounded-lg bg-[#00242b] text-white text-sm font-semibold hover:bg-[#0e3a43] dark:bg-[#006a61] dark:hover:bg-[#005049] disabled:opacity-60 transition-colors"
            >
              {busy ? 'Signing in...' : 'Sign In as Student'}
            </button>
          </form>
        )}

        {tab === 'staff' && (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStaffRole('teacher')}
                className={`flex-1 py-2 rounded-lg text-xs font-display font-semibold transition-colors ${
                  staffRole === 'teacher'
                    ? 'bg-[#00242b] text-white dark:bg-[#006a61]'
                    : 'bg-[#eff4ff] dark:bg-[#102a36] text-[#41484a] dark:text-[#9eb5bd]'
                }`}
              >
                Faculty / Teacher
              </button>
              <button
                type="button"
                onClick={() => setStaffRole('admin')}
                className={`flex-1 py-2 rounded-lg text-xs font-display font-semibold transition-colors ${
                  staffRole === 'admin'
                    ? 'bg-[#00242b] text-white dark:bg-[#006a61]'
                    : 'bg-[#eff4ff] dark:bg-[#102a36] text-[#41484a] dark:text-[#9eb5bd]'
                }`}
              >
                College Admin / HOD
              </button>
            </div>

            <button
              type="button"
              disabled={busy}
              onClick={handleGoogleSignIn}
              className="w-full py-2.5 px-4 rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] hover:bg-[#eff4ff] dark:hover:bg-[#102a36] text-sm font-semibold text-[#00242b] dark:text-[#eaf1ff] flex items-center justify-center gap-2.5 disabled:opacity-60 transition-colors"
            >
              <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z" />
                <path fill="#34A853" d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z" />
                <path fill="#FBBC05" d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z" />
                <path fill="#EA4335" d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z" />
              </svg>
              <span>
                {busy
                  ? 'Connecting...'
                  : `Continue with Google (${staffRole === 'admin' ? 'College Admin' : 'Faculty / Teacher'})`}
              </span>
            </button>
            {staffRole === 'teacher' && (
              <p className="text-[11px] text-[#41484a] dark:text-[#9eb5bd] leading-snug">
                Pre-authorized &amp; invited KVSR faculty sign in directly using Google Auth above.
              </p>
            )}

            <div className="relative flex items-center py-1">
              <div className="flex-grow border-t border-[#e5eeff] dark:border-[#163645]" />
              <span className="px-3 text-[11px] font-display font-semibold uppercase tracking-wider text-[#71787a]">
                or email &amp; password
              </span>
              <div className="flex-grow border-t border-[#e5eeff] dark:border-[#163645]" />
            </div>

            <form onSubmit={handleStaffSubmit} className="space-y-4">
              <div>
                <label htmlFor="staff-email-input" className="block text-xs font-display font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1.5">
                  Faculty / Admin Email
                </label>
                <input
                  id="staff-email-input"
                  type="email"
                  value={staffEmail}
                  onChange={(e) => setStaffEmail(e.target.value)}
                  placeholder="faculty@kvsrpharma.edu"
                  required
                  className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#006a61]"
                />
              </div>
              {!forgotMode && (
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label htmlFor="staff-password-input" className="text-xs font-display font-semibold text-[#00242b] dark:text-[#eaf1ff]">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => setForgotMode(true)}
                      className="text-xs font-semibold text-[#006a61] dark:text-[#6bd8cb] hover:underline"
                    >
                      Forgot password?
                    </button>
                  </div>
                  <input
                    id="staff-password-input"
                    type="password"
                    value={staffPassword}
                    onChange={(e) => setStaffPassword(e.target.value)}
                    placeholder="Enter your password"
                    required
                    className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#006a61]"
                  />
                </div>
              )}
              <div className="flex items-center gap-3">
                <button
                  type="submit"
                  disabled={busy}
                  className="flex-1 py-2.5 px-4 rounded-lg bg-[#00242b] text-white text-sm font-semibold hover:bg-[#0e3a43] dark:bg-[#006a61] dark:hover:bg-[#005049] disabled:opacity-60 transition-colors"
                >
                  {forgotMode
                    ? 'Send Password Reset Email'
                    : `Sign In as ${staffRole === 'admin' ? 'College Admin' : 'Faculty'}`}
                </button>
                {forgotMode && (
                  <button
                    type="button"
                    onClick={() => setForgotMode(false)}
                    className="py-2.5 px-4 rounded-lg bg-[#e5eeff] dark:bg-[#163645] text-xs font-semibold"
                  >
                    Back
                  </button>
                )}
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  );
};
