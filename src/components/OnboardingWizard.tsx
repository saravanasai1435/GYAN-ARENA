import React, { useState } from 'react';
import { Check, Lock, UserCheck, Palette } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { getPasswordStrength, validateDisplayName } from '../utils/idGenerator';

const AVATAR_COLORS = ['#1E40AF', '#0F766E', '#B45309', '#4338CA', '#0369A1', '#BE123C'];

export const OnboardingWizard: React.FC = () => {
  const { currentUser, institute, completeStudentOnboarding, logout } = useApp();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [displayName, setDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [avatarColor, setAvatarColor] = useState(currentUser?.avatarColor || '#1E40AF');
  const [preferredLanguage, setPreferredLanguage] = useState('en');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!currentUser) return null;

  const strength = getPasswordStrength(newPassword, currentUser.defaultPassword);

  const handleNextStep1 = (e: React.FormEvent) => {
    e.preventDefault();
    const check = validateDisplayName(displayName);
    if (!check.valid) {
      setError(check.reason || 'Invalid display name.');
      return;
    }
    setError('');
    setStep(2);
  };

  const handleNextStep2 = (e: React.FormEvent) => {
    e.preventDefault();
    if (!strength.valid) {
      setError(strength.errors.join('. '));
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setError('');
    setStep(3);
  };

  const handleFinish = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const res = await completeStudentOnboarding({
      displayName,
      newPassword,
      avatarColor,
      preferredLanguage,
    });
    setBusy(false);
    if (!res.ok) {
      setError(res.error || 'Could not complete onboarding.');
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-xl rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 sm:p-8 space-y-6">
        <div className="flex items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div>
            <p className="text-xs font-medium text-blue-800 dark:text-blue-400">
              {institute.name} · Student Onboarding
            </p>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-slate-100 mt-0.5">
              Complete your first-login setup
            </h1>
          </div>
          <button
            type="button"
            onClick={() => logout()}
            className="text-xs font-medium text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
          >
            Sign Out
          </button>
        </div>

        {/* Step Indicator */}
        <div className="grid grid-cols-3 gap-3 text-xs">
          <div className={`rounded-lg border px-3 py-2 flex items-center gap-2 ${step >= 1 ? 'border-blue-800 bg-blue-50 dark:bg-blue-950/30 text-blue-900 dark:text-blue-200' : 'border-slate-200 dark:border-slate-800 text-slate-500'}`}>
            <UserCheck className="w-4 h-4 shrink-0" />
            <span>1. Display Name</span>
          </div>
          <div className={`rounded-lg border px-3 py-2 flex items-center gap-2 ${step >= 2 ? 'border-blue-800 bg-blue-50 dark:bg-blue-950/30 text-blue-900 dark:text-blue-200' : 'border-slate-200 dark:border-slate-800 text-slate-500'}`}>
            <Lock className="w-4 h-4 shrink-0" />
            <span>2. New Password</span>
          </div>
          <div className={`rounded-lg border px-3 py-2 flex items-center gap-2 ${step === 3 ? 'border-blue-800 bg-blue-50 dark:bg-blue-950/30 text-blue-900 dark:text-blue-200' : 'border-slate-200 dark:border-slate-800 text-slate-500'}`}>
            <Palette className="w-4 h-4 shrink-0" />
            <span>3. Preferences</span>
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 px-4 py-2.5 text-xs text-red-800 dark:text-red-200">
            {error}
          </div>
        )}

        {step === 1 && (
          <form onSubmit={handleNextStep1} className="space-y-4">
            <div>
              <p className="text-sm text-slate-600 dark:text-slate-300 mb-3">
                Logged in as <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">{currentUser.studentId}</span> ({currentUser.fullName}). Choose a display name shown on Battle Rooms and batch leaderboards.
              </p>
              <label htmlFor="onboard-display-name" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Display Name (2–30 characters)
              </label>
              <input
                id="onboard-display-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="e.g. Kranti_BPharm"
                maxLength={30}
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 px-4 rounded-lg bg-blue-800 text-white text-sm font-semibold hover:bg-blue-900 transition-colors"
            >
              Continue to Password Update
            </button>
          </form>
        )}

        {step === 2 && (
          <form onSubmit={handleNextStep2} className="space-y-4">
            <p className="text-sm text-slate-600 dark:text-slate-300">
              Replace your institute-issued default password. The default password stops working immediately once updated.
            </p>
            <div>
              <label htmlFor="onboard-new-pw" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                New Password (minimum 8 characters)
              </label>
              <input
                id="onboard-new-pw"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
              <div className="mt-2 space-y-1">
                <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      strength.score >= 4
                        ? 'bg-emerald-600 w-full'
                        : strength.score === 3
                          ? 'bg-blue-700 w-3/4'
                          : strength.score === 2
                            ? 'bg-amber-600 w-1/2'
                            : 'bg-red-600 w-1/4'
                    }`}
                  />
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Strength: <span className="font-medium text-slate-800 dark:text-slate-200">{strength.label}</span>
                </p>
              </div>
            </div>
            <div>
              <label htmlFor="onboard-confirm-pw" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Confirm New Password
              </label>
              <input
                id="onboard-confirm-pw"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-700"
              />
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium"
              >
                Back
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 px-4 rounded-lg bg-blue-800 text-white text-sm font-semibold hover:bg-blue-900 transition-colors"
              >
                Continue to Preferences
              </button>
            </div>
          </form>
        )}

        {step === 3 && (
          <form onSubmit={handleFinish} className="space-y-5">
            <div>
              <p className="text-xs font-medium text-slate-700 dark:text-slate-300 mb-2">Pick your avatar color</p>
              <div className="flex items-center gap-3 flex-wrap">
                {AVATAR_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Select color ${color}`}
                    onClick={() => setAvatarColor(color)}
                    style={{ backgroundColor: color }}
                    className={`w-10 h-10 rounded-full flex items-center justify-center text-white border-2 transition-transform ${
                      avatarColor === color ? 'border-slate-900 dark:border-white scale-105' : 'border-transparent'
                    }`}
                  >
                    {avatarColor === color && <Check className="w-4 h-4" />}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="onboard-lang" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Preferred Interface Language
              </label>
              <select
                id="onboard-lang"
                value={preferredLanguage}
                onChange={(e) => setPreferredLanguage(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 py-2.5 text-sm"
              >
                <option value="en">English</option>
                <option value="hi">Hindi (हिंदी)</option>
              </select>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="px-4 py-2.5 rounded-lg border border-slate-300 dark:border-slate-700 text-sm font-medium"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex-1 py-2.5 px-4 rounded-lg bg-blue-800 text-white text-sm font-semibold hover:bg-blue-900 disabled:opacity-60 transition-colors"
              >
                {busy ? 'Activating Account...' : 'Finish & Open Dashboard'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
