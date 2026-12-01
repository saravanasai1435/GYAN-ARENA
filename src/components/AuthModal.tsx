import React, { useState } from 'react';
import { X, KeyRound, Building2, GraduationCap, ArrowRight } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { BrandWordmark } from './BrandWordmark';

interface AuthModalProps {
  initialTab: 'student' | 'staff';
  initialStudentId?: string;
  onClose: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ initialTab, initialStudentId, onClose }) => {
  const {
    loginStudentWithPassword,
    loginStaffWithEmail,
    sendStaffPasswordReset,
    loginDemoUser,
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

  const handleDemoLogin = (uid: string) => {
    const res = loginDemoUser(uid);
    if (res.ok) {
      onClose();
    } else {
      setError(res.error || 'Unable to launch demo profile.');
    }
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
              Sign in with your KVSR college credentials or explore the pre-seeded B.Pharm portal.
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
                placeholder="e.g. 2612-001"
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
                placeholder="Enter issued or personal password"
                required
                className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#006a61]"
              />
            </div>
            <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
              No public student signup. Contact your KVSR faculty or college coordinator if you need your Student ID or password reset.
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
          <form onSubmit={handleStaffSubmit} className="space-y-4">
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
            <div>
              <label htmlFor="staff-email-input" className="block text-xs font-display font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1.5">
                Faculty Email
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
        )}

        {/* Instant Demo Access Panel */}
        <div className="pt-4 border-t border-[#e5eeff] dark:border-[#163645] space-y-2.5">
          <p className="text-xs font-display font-semibold text-[#41484a] dark:text-[#9eb5bd]">
            Instant Demo Explorer (K.V.S.R. Siddhartha College · 105 I B.Pharm Students)
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleDemoLogin('admin_kvsr_1')}
              className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] hover:bg-[#dce9ff] dark:hover:bg-[#163645] text-xs font-semibold text-left transition-colors"
            >
              <span className="flex items-center gap-1.5 text-[#00242b] dark:text-[#eaf1ff]">
                <Building2 className="w-3.5 h-3.5 text-[#00242b] dark:text-[#6bd8cb]" />
                College Admin (HOD)
              </span>
              <ArrowRight className="w-3 h-3 text-[#71787a]" />
            </button>
            <button
              type="button"
              onClick={() => handleDemoLogin('teacher_kvsr_1')}
              className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] hover:bg-[#dce9ff] dark:hover:bg-[#163645] text-xs font-semibold text-left transition-colors"
            >
              <span className="flex items-center gap-1.5 text-[#00242b] dark:text-[#eaf1ff]">
                <GraduationCap className="w-3.5 h-3.5 text-[#006a61] dark:text-[#6bd8cb]" />
                Faculty (I B.Pharm)
              </span>
              <ArrowRight className="w-3 h-3 text-[#71787a]" />
            </button>
            <button
              type="button"
              onClick={() => handleDemoLogin('student_1')}
              className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] hover:bg-[#dce9ff] dark:hover:bg-[#163645] text-xs font-semibold text-left transition-colors"
            >
              <span className="flex items-center gap-1.5 text-[#00242b] dark:text-[#eaf1ff]">
                <KeyRound className="w-3.5 h-3.5 text-[#db8c00]" />
                First Login (Allada)
              </span>
              <ArrowRight className="w-3 h-3 text-[#71787a]" />
            </button>
            <button
              type="button"
              onClick={() => handleDemoLogin('student_2')}
              className="flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg bg-[#eff4ff] dark:bg-[#102a36] hover:bg-[#dce9ff] dark:hover:bg-[#163645] text-xs font-semibold text-left transition-colors"
            >
              <span className="flex items-center gap-1.5 text-[#00242b] dark:text-[#eaf1ff]">
                <GraduationCap className="w-3.5 h-3.5 text-[#006a61] dark:text-[#6bd8cb]" />
                Student (Tejeswar)
              </span>
              <ArrowRight className="w-3 h-3 text-[#71787a]" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
