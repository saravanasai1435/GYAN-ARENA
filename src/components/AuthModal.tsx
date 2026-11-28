import React, { useState } from 'react';
import { X, KeyRound, Building2, GraduationCap, ArrowRight } from 'lucide-react';
import { useApp } from '../context/AppContext';

interface AuthModalProps {
  initialTab: 'student' | 'institute' | 'register';
  initialStudentId?: string;
  onClose: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ initialTab, initialStudentId, onClose }) => {
  const {
    loginStudentWithPassword,
    loginStaffWithEmail,
    sendStaffPasswordReset,
    registerInstitute,
    loginDemoUser,
    addToast,
  } = useApp();

  const [tab, setTab] = useState<'student' | 'institute' | 'register'>(initialTab);
  const [staffRole, setStaffRole] = useState<'admin' | 'teacher'>('admin');
  const [studentId, setStudentId] = useState(initialStudentId || '');
  const [studentPassword, setStudentPassword] = useState('');

  const [staffEmail, setStaffEmail] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [forgotMode, setForgotMode] = useState(false);

  const [instName, setInstName] = useState('');
  const [instCode, setInstCode] = useState('');
  const [adminName, setAdminName] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [brandColor, setBrandColor] = useState('#1E40AF');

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

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setBusy(true);
    const res = await registerInstitute({
      instituteName: instName,
      instituteCode: instCode,
      adminName,
      email: regEmail,
      password: regPassword,
      primaryColor: brandColor,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Registration failed.');
      return;
    }
    addToast('success', 'Institute workspace created.');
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6 my-8"
      >
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 id="auth-modal-title" className="font-display text-xl font-bold text-slate-900 dark:text-slate-100">
              Access Gyan Arena
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Sign in with your institute-issued credentials or explore the pre-seeded demo institute.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close sign in dialog"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Segmented Auth Mode Selector */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-800">
          <button
            type="button"
            onClick={() => { setTab('student'); setError(''); setInfo(''); }}
            className={`py-2 px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'student'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Student Login
          </button>
          <button
            type="button"
            onClick={() => { setTab('institute'); setError(''); setInfo(''); }}
            className={`py-2 px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'institute'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Institute / Staff
          </button>
          <button
            type="button"
            onClick={() => { setTab('register'); setError(''); setInfo(''); }}
            className={`py-2 px-3 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'register'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            Register Institute
          </button>
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-3.5 py-2.5 text-xs text-red-800 dark:text-red-200">
            {error}
          </div>
        )}
        {info && (
          <div role="status" className="rounded-lg border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 px-3.5 py-2.5 text-xs text-emerald-800 dark:text-emerald-200">
            {info}
          </div>
        )}

        {tab === 'student' && (
          <form onSubmit={handleStudentSubmit} className="space-y-4">
            <div>
              <label htmlFor="student-id-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Student ID
              </label>
              <input
                id="student-id-input"
                type="text"
                value={studentId}
                onChange={(e) => setStudentId(e.target.value)}
                placeholder="e.g. KVSR-2026-0001"
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm font-mono focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>
            <div>
              <label htmlFor="student-password-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Password
              </label>
              <input
                id="student-password-input"
                type="password"
                value={studentPassword}
                onChange={(e) => setStudentPassword(e.target.value)}
                placeholder="Enter issued or personal password"
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No public student signup. Contact your institute administrator if you need your Student ID or password reset.
            </p>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 px-4 rounded-lg bg-blue-800 text-white text-sm font-semibold hover:bg-blue-900 disabled:opacity-60 transition-colors"
            >
              {busy ? 'Signing in...' : 'Sign In as Student'}
            </button>
          </form>
        )}

        {tab === 'institute' && (
          <form onSubmit={handleStaffSubmit} className="space-y-4">
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setStaffRole('admin')}
                className={`flex-1 py-2 rounded-lg border text-xs font-medium transition-colors ${
                  staffRole === 'admin'
                    ? 'border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-900 dark:text-blue-200'
                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                Admin
              </button>
              <button
                type="button"
                onClick={() => setStaffRole('teacher')}
                className={`flex-1 py-2 rounded-lg border text-xs font-medium transition-colors ${
                  staffRole === 'teacher'
                    ? 'border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-900 dark:text-blue-200'
                    : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                Teacher
              </button>
            </div>
            <div>
              <label htmlFor="staff-email-input" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Institute Email
              </label>
              <input
                id="staff-email-input"
                type="email"
                value={staffEmail}
                onChange={(e) => setStaffEmail(e.target.value)}
                placeholder="admin@kvsrpharma.edu"
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>
            {!forgotMode && (
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="staff-password-input" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => setForgotMode(true)}
                    className="text-xs text-blue-800 dark:text-blue-400 hover:underline"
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
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700"
                />
              </div>
            )}
            <div className="flex items-center gap-3">
              <button
                type="submit"
                disabled={busy}
                className="flex-1 py-2.5 px-4 rounded-lg bg-blue-800 text-white text-sm font-semibold hover:bg-blue-900 disabled:opacity-60 transition-colors"
              >
                {forgotMode ? 'Send Password Reset Email' : `Sign In as ${staffRole === 'admin' ? 'Admin' : 'Teacher'}`}
              </button>
              {forgotMode && (
                <button
                  type="button"
                  onClick={() => setForgotMode(false)}
                  className="py-2.5 px-4 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium"
                >
                  Back
                </button>
              )}
            </div>
          </form>
        )}

        {tab === 'register' && (
          <form onSubmit={handleRegisterSubmit} className="space-y-3.5">
            <div className="grid grid-cols-3 gap-3">
              <div className="col-span-2">
                <label htmlFor="reg-inst-name" className="block text-xs font-medium mb-1">Institute Name</label>
                <input
                  id="reg-inst-name"
                  type="text"
                  value={instName}
                  onChange={(e) => setInstName(e.target.value)}
                  placeholder="Apex Science Academy"
                  required
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="reg-inst-code" className="block text-xs font-medium mb-1">Code</label>
                <input
                  id="reg-inst-code"
                  type="text"
                  value={instCode}
                  onChange={(e) => setInstCode(e.target.value.toUpperCase())}
                  placeholder="ASA"
                  maxLength={10}
                  required
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm font-mono uppercase"
                />
              </div>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label htmlFor="reg-admin-name" className="block text-xs font-medium mb-1">Admin Full Name</label>
                <input
                  id="reg-admin-name"
                  type="text"
                  value={adminName}
                  onChange={(e) => setAdminName(e.target.value)}
                  placeholder="Dr. Sanjay Kulkarni"
                  required
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
                />
              </div>
              <div>
                <label htmlFor="reg-color" className="block text-xs font-medium mb-1">Brand Color</label>
                <input
                  id="reg-color"
                  type="color"
                  value={brandColor}
                  onChange={(e) => setBrandColor(e.target.value)}
                  className="w-full h-9 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 p-1"
                />
              </div>
            </div>
            <div>
              <label htmlFor="reg-email" className="block text-xs font-medium mb-1">Admin Email</label>
              <input
                id="reg-email"
                type="email"
                value={regEmail}
                onChange={(e) => setRegEmail(e.target.value)}
                placeholder="principal@academy.edu"
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label htmlFor="reg-password" className="block text-xs font-medium mb-1">Password (min 8 chars)</label>
              <input
                id="reg-password"
                type="password"
                value={regPassword}
                onChange={(e) => setRegPassword(e.target.value)}
                minLength={8}
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 text-sm"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full py-2.5 px-4 rounded-lg bg-blue-800 text-white text-sm font-semibold hover:bg-blue-900 disabled:opacity-60 transition-colors"
            >
              {busy ? 'Creating institute...' : 'Create Institute Account'}
            </button>
          </form>
        )}

        {/* Instant Demo Access Panel */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
          <p className="text-xs font-medium text-slate-600 dark:text-slate-400">
            Instant Demo Explorer (K.V.S.R. Siddhartha College · 105 I B.Pharm Students)
          </p>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => handleDemoLogin('admin_kvsr_1')}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-left"
            >
              <span className="flex items-center gap-1.5">
                <Building2 className="w-3.5 h-3.5 text-blue-700" />
                Institute Admin
              </span>
              <ArrowRight className="w-3 h-3 text-slate-400" />
            </button>
            <button
              type="button"
              onClick={() => handleDemoLogin('teacher_kvsr_1')}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-left"
            >
              <span className="flex items-center gap-1.5">
                <GraduationCap className="w-3.5 h-3.5 text-teal-700" />
                Faculty (I B.Pharm)
              </span>
              <ArrowRight className="w-3 h-3 text-slate-400" />
            </button>
            <button
              type="button"
              onClick={() => handleDemoLogin('student_1')}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-left"
            >
              <span className="flex items-center gap-1.5">
                <KeyRound className="w-3.5 h-3.5 text-amber-600" />
                First Login (Allada)
              </span>
              <ArrowRight className="w-3 h-3 text-slate-400" />
            </button>
            <button
              type="button"
              onClick={() => handleDemoLogin('student_2')}
              className="flex items-center justify-between gap-2 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-left"
            >
              <span className="flex items-center gap-1.5">
                <GraduationCap className="w-3.5 h-3.5 text-blue-700" />
                Student (Tejeswar)
              </span>
              <ArrowRight className="w-3 h-3 text-slate-400" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
