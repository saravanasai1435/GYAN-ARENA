import React, { useState } from 'react';
import { Check, Lock, UserCheck, Palette } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { DEFAULT_STUDENT_PASSWORD, getPasswordStrength, validateDisplayName } from '../utils/idGenerator';

const AVATAR_COLORS = ['#00242b', '#006a61', '#db8c00', '#0e3a43', '#244c56', '#ba1a1a'];

export const OnboardingWizard: React.FC = () => {
  const { currentUser, institute, completeStudentOnboarding, logout } = useApp();
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [displayName, setDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [avatarColor, setAvatarColor] = useState(currentUser?.avatarColor || '#006a61');
  const [preferredLanguage, setPreferredLanguage] = useState('en');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  if (!currentUser) return null;

  const strength = getPasswordStrength(newPassword, currentUser.defaultPassword || DEFAULT_STUDENT_PASSWORD);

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
    <div className="min-h-screen bg-[#f8f9ff] dark:bg-[#07131a] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-xl rounded-2xl bg-white dark:bg-[#0d212b] shadow-lg p-6 sm:p-8 space-y-6">
        <div className="flex items-center justify-between gap-4 border-b border-[#e5eeff] dark:border-[#163645] pb-4">
          <div>
            <p className="text-xs font-display font-bold uppercase tracking-wider text-[#006a61] dark:text-[#6bd8cb]">
              {institute.name} · Student Onboarding
            </p>
            <h1 className="font-display text-xl sm:text-2xl font-bold text-[#00242b] dark:text-[#eaf1ff] mt-0.5">
              Complete your first-login setup
            </h1>
          </div>
          <button
            type="button"
            onClick={() => logout()}
            className="text-xs font-semibold text-[#41484a] dark:text-[#9eb5bd] hover:text-[#00242b] dark:hover:text-white"
          >
            Sign Out
          </button>
        </div>

        {/* Step Indicator */}
        <div className="grid grid-cols-3 gap-3 text-xs">
          <div className={`rounded-lg px-3 py-2.5 flex items-center gap-2 font-display font-semibold ${step >= 1 ? 'bg-[#00242b] text-white dark:bg-[#006a61]' : 'bg-[#eff4ff] dark:bg-[#102a36] text-[#41484a] dark:text-[#9eb5bd]'}`}>
            <UserCheck className="w-4 h-4 shrink-0" />
            <span>1. Display Name</span>
          </div>
          <div className={`rounded-lg px-3 py-2.5 flex items-center gap-2 font-display font-semibold ${step >= 2 ? 'bg-[#00242b] text-white dark:bg-[#006a61]' : 'bg-[#eff4ff] dark:bg-[#102a36] text-[#41484a] dark:text-[#9eb5bd]'}`}>
            <Lock className="w-4 h-4 shrink-0" />
            <span>2. New Password</span>
          </div>
          <div className={`rounded-lg px-3 py-2.5 flex items-center gap-2 font-display font-semibold ${step === 3 ? 'bg-[#00242b] text-white dark:bg-[#006a61]' : 'bg-[#eff4ff] dark:bg-[#102a36] text-[#41484a] dark:text-[#9eb5bd]'}`}>
            <Palette className="w-4 h-4 shrink-0" />
            <span>3. Preferences</span>
          </div>
        </div>

        {error && (
          <div role="alert" className="rounded-lg bg-[#ffdad6] dark:bg-[#4a1216] px-4 py-2.5 text-xs font-semibold text-[#93000a] dark:text-[#ffdad6]">
            {error}
          </div>
        )}

        {step === 1 && (
          <form onSubmit={handleNextStep1} className="space-y-4">
            <div>
              <p className="text-sm text-[#41484a] dark:text-[#9eb5bd] mb-3">
                Logged in as <span className="font-mono font-semibold text-[#00242b] dark:text-[#eaf1ff]">{currentUser.studentId}</span> ({currentUser.fullName}). Choose a display name shown on Battle Rooms and batch leaderboards.
              </p>
              <label htmlFor="onboard-display-name" className="block text-xs font-display font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1.5">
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
                className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#006a61]"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 px-4 rounded-lg bg-[#00242b] text-white text-sm font-semibold hover:bg-[#0e3a43] dark:bg-[#006a61] dark:hover:bg-[#005049] transition-colors"
            >
              Continue to Password Update
            </button>
          </form>
        )}

        {step === 2 && (
          <form onSubmit={handleNextStep2} className="space-y-4">
            <p className="text-sm text-[#41484a] dark:text-[#9eb5bd]">
              Replace your institute-issued default password. The default password stops working immediately once updated.
            </p>
            <div>
              <label htmlFor="onboard-new-pw" className="block text-xs font-display font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1.5">
                New Password (minimum 8 characters)
              </label>
              <input
                id="onboard-new-pw"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                required
                className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#006a61]"
              />
              <div className="mt-2 space-y-1">
                <div className="h-2 w-full rounded-full bg-[#e5eeff] dark:bg-[#163645] overflow-hidden">
                  <div
                    className={`h-full transition-all rounded-full ${
                      strength.score >= 4
                        ? 'bg-[#006a61] w-full'
                        : strength.score === 3
                          ? 'bg-[#0e3a43] w-3/4'
                          : strength.score === 2
                            ? 'bg-[#db8c00] w-1/2'
                            : 'bg-[#ba1a1a] w-1/4'
                    }`}
                  />
                </div>
                <p className="text-xs text-[#41484a] dark:text-[#9eb5bd]">
                  Strength: <span className="font-semibold text-[#00242b] dark:text-[#eaf1ff]">{strength.label}</span>
                </p>
              </div>
            </div>
            <div>
              <label htmlFor="onboard-confirm-pw" className="block text-xs font-display font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1.5">
                Confirm New Password
              </label>
              <input
                id="onboard-confirm-pw"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                required
                className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-[#006a61]"
              />
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-4 py-2.5 rounded-lg bg-[#e5eeff] dark:bg-[#163645] text-sm font-semibold text-[#00242b] dark:text-[#eaf1ff]"
              >
                Back
              </button>
              <button
                type="submit"
                className="flex-1 py-2.5 px-4 rounded-lg bg-[#00242b] text-white text-sm font-semibold hover:bg-[#0e3a43] dark:bg-[#006a61] dark:hover:bg-[#005049] transition-colors"
              >
                Continue to Preferences
              </button>
            </div>
          </form>
        )}

        {step === 3 && (
          <form onSubmit={handleFinish} className="space-y-5">
            <div>
              <p className="text-xs font-display font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-2">Pick your avatar color</p>
              <div className="flex items-center gap-3 flex-wrap">
                {AVATAR_COLORS.map((color) => (
                  <button
                    key={color}
                    type="button"
                    aria-label={`Select color ${color}`}
                    onClick={() => setAvatarColor(color)}
                    style={{ backgroundColor: color }}
                    className={`w-10 h-10 rounded-full flex items-center justify-center text-white border-2 transition-transform ${
                      avatarColor === color ? 'border-[#00242b] dark:border-white scale-105 ring-2 ring-[#006a61]/40' : 'border-transparent'
                    }`}
                  >
                    {avatarColor === color && <Check className="w-4 h-4" />}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label htmlFor="onboard-lang" className="block text-xs font-display font-semibold text-[#00242b] dark:text-[#eaf1ff] mb-1.5">
                Preferred Interface Language
              </label>
              <select
                id="onboard-lang"
                value={preferredLanguage}
                onChange={(e) => setPreferredLanguage(e.target.value)}
                className="w-full rounded-lg border border-[#c1c8ca] dark:border-[#1c4252] bg-[#f8f9ff] dark:bg-[#07131a] px-3.5 py-2.5 text-sm"
              >
                <option value="en">English</option>
                <option value="hi">Hindi (हिंदी)</option>
              </select>
            </div>

            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setStep(2)}
                className="px-4 py-2.5 rounded-lg bg-[#e5eeff] dark:bg-[#163645] text-sm font-semibold text-[#00242b] dark:text-[#eaf1ff]"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={busy}
                className="flex-1 py-2.5 px-4 rounded-lg bg-[#00242b] text-white text-sm font-semibold hover:bg-[#0e3a43] dark:bg-[#006a61] dark:hover:bg-[#005049] disabled:opacity-60 transition-colors"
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
