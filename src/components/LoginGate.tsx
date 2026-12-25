import { FormEvent, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  setDoc,
  writeBatch,
} from 'firebase/firestore';
import { Eye, EyeOff, Lock, Moon, Phone, ShieldCheck, Sun } from 'lucide-react';
import {
  auth,
  db,
  formatPhoneDisplay,
  isValidPhoneInput,
  phoneToAuthEmail,
} from '../lib/firebase';
import { Locale } from '../data/timelyData';

interface LoginGateProps {
  locale: Locale;
  dark: boolean;
  externalError?: string | null;
  onClearExternalError?: () => void;
  onToggleLocale: (code: Locale) => void;
  onToggleDark: () => void;
  onBootstrapStart: () => void;
  onBootstrapComplete: (ok: boolean) => void;
}

function mapAuthError(err: unknown, locale: Locale): string {
  const code =
    err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
  if (code === 'auth/operation-not-allowed') {
    return locale === 'mn'
      ? 'Firebase Console -> Authentication -> Sign-in method хэсэгт "Email/Password" идэвхжүүлнэ үү.'
      : 'Enable "Email/Password" in Firebase Console -> Authentication -> Sign-in method to use phone + password login.';
  }
  if (
    code === 'auth/invalid-credential' ||
    code === 'auth/wrong-password' ||
    code === 'auth/user-not-found'
  ) {
    return locale === 'mn'
      ? 'Утасны дугаар эсвэл нууц үг буруу байна.'
      : 'Invalid phone number or password.';
  }
  if (code === 'auth/too-many-requests') {
    return locale === 'mn'
      ? 'Хэт олон удаа оролдлоо. Түр хүлээгээд дахин оролдоно уу.'
      : 'Too many attempts. Please wait a moment and try again.';
  }
  if (code === 'auth/email-already-in-use') {
    return locale === 'mn'
      ? 'Энэ утасны дугаар аль хэдийн бүртгэгдсэн байна. Нэвтрэх хэсгээс орно уу.'
      : 'This phone number is already registered. Please sign in instead.';
  }
  if (code === 'auth/weak-password') {
    return locale === 'mn'
      ? 'Нууц үг дор хаяж 6 тэмдэгт байх ёстой.'
      : 'Password must be at least 6 characters.';
  }
  return err instanceof Error
    ? err.message
    : locale === 'mn'
    ? 'Нэвтрэх үед алдаа гарлаа.'
    : 'Sign-in failed. Please try again.';
}

export function LoginGate({
  locale,
  dark,
  externalError,
  onClearExternalError,
  onToggleLocale,
  onToggleDark,
  onBootstrapStart,
  onBootstrapComplete,
}: LoginGateProps) {
  const [mode, setMode] = useState<'login' | 'setup'>('login');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [providerDisabled, setProviderDisabled] = useState(false);

  const visibleError = error || externalError || null;
  const authProvidersUrl = `https://console.firebase.google.com/project/${auth.app.options.projectId}/authentication/providers`;

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setProviderDisabled(false);
    onClearExternalError?.();
    if (!isValidPhoneInput(phone)) {
      setError(
        locale === 'mn'
          ? 'Зөв утасны дугаар оруулна уу (жнь: 99112233).'
          : 'Enter a valid phone number (e.g. 99112233 or +976 99112233).',
      );
      return;
    }
    if (!password) {
      setError(locale === 'mn' ? 'Нууц үгээ оруулна уу.' : 'Enter your password.');
      return;
    }
    setBusy(true);
    try {
      sessionStorage.setItem('bgc_time_fresh_login', '1');
      await signInWithEmailAndPassword(auth, phoneToAuthEmail(phone), password);
    } catch (err) {
      sessionStorage.removeItem('bgc_time_fresh_login');
      const code =
        err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === 'auth/operation-not-allowed') setProviderDisabled(true);
      setError(mapAuthError(err, locale));
    } finally {
      setBusy(false);
    }
  };

  const handleInitialAdminSetup = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setProviderDisabled(false);
    onClearExternalError?.();
    if (!fullName.trim()) {
      setError(locale === 'mn' ? 'Админы овог нэрээ оруулна уу.' : 'Enter the admin full name.');
      return;
    }
    if (!isValidPhoneInput(phone)) {
      setError(
        locale === 'mn'
          ? 'Зөв утасны дугаар оруулна уу (жнь: 99112233).'
          : 'Enter a valid phone number (e.g. 99112233 or +976 99112233).',
      );
      return;
    }
    if (password.length < 8) {
      setError(
        locale === 'mn'
          ? 'Админ нууц үг дор хаяж 8 тэмдэгт байх ёстой.'
          : 'Admin password must be at least 8 characters.',
      );
      return;
    }

    setBusy(true);
    onBootstrapStart();
    let createdAuth = false;
    try {
      const cred = await createUserWithEmailAndPassword(auth, phoneToAuthEmail(phone), password);
      createdAuth = true;
      const uid = cred.user.uid;

      const claimSnap = await getDoc(doc(db, 'settings', 'bootstrap'));
      if (claimSnap.exists()) {
        await signOut(auth);
        onBootstrapComplete(false);
        setError(
          locale === 'mn'
            ? 'Байгууллагын админ аль хэдийн үүссэн байна. Админаас нэвтрэх дугаар, нууц үгээ авна уу.'
            : 'Company admin is already set up. Ask your admin for your phone number and password.',
        );
        setMode('login');
        return;
      }

      // Atomically claim bootstrap lock, mark this UID as admin, and open initial session
      const batch = writeBatch(db);
      batch.set(doc(db, 'settings', 'bootstrap'), {
        claimedBy: uid,
        claimedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'admins', uid), {
        uid,
        grantedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'sessions', uid), {
        userId: uid,
        createdAt: serverTimestamp(),
        lastActiveAt: serverTimestamp(),
      });
      await batch.commit();

      // Create the admin's directory profile and private phone doc
      await setDoc(doc(db, 'users', uid), {
        uid,
        displayName: fullName.trim().slice(0, 100),
        code: 'BGC-001',
        role: 'admin',
        department: 'Удирдлага',
        position: locale === 'mn' ? 'Системийн админ' : 'Company Admin',
        baseSalary: 3500000,
        allowances: 300000,
        remoteAllowed: true,
        leaveBalance: 15,
        active: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'users', uid, 'private', 'info'), {
        ownerId: uid,
        email: '',
        phone: formatPhoneDisplay(phone).slice(0, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      sessionStorage.setItem('bgc_time_fresh_login', '1');
      onBootstrapComplete(true);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === 'auth/operation-not-allowed') setProviderDisabled(true);
      if (createdAuth) {
        await signOut(auth).catch(() => {});
      }
      onBootstrapComplete(false);
      setError(mapAuthError(err, locale));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="large-text min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col">
      <div className="max-w-7xl w-full mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
        <span className="text-xl font-bold tracking-tight text-blue-600 dark:text-blue-400">
          BGC Time
        </span>
        <div className="flex items-center gap-2">
          <div className="flex items-center p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
            {(['mn', 'en'] as const).map((code) => (
              <button
                key={code}
                onClick={() => onToggleLocale(code)}
                className={`px-2.5 py-1 text-xs font-semibold rounded-md transition-colors ${
                  locale === code
                    ? 'bg-white dark:bg-slate-950 text-slate-900 dark:text-white shadow-sm'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                {code === 'mn' ? 'МН' : 'EN'}
              </button>
            ))}
          </div>
          <button
            onClick={onToggleDark}
            aria-label={dark ? 'Light' : 'Dark'}
            className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200"
          >
            {dark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>
        </div>
      </div>

      <div className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 sm:p-8 space-y-6">
          <div className="space-y-2">
            <div className="w-11 h-11 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              {mode === 'login'
                ? 'BGC Defence'
                : locale === 'mn'
                ? 'Анхны админ тохиргоо'
                : 'First-time admin setup'}
            </h1>
            <p className="text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              {mode === 'login'
                ? locale === 'mn'
                  ? 'Байгууллагаас олгосон утасны дугаар болон нууц үгээрээ нэвтэрнэ үү.'
                  : 'Sign in with the phone number and password issued by your company.'
                : locale === 'mn'
                ? 'Байгууллагын анхны админ бүртгэлийг нэг удаа үүсгэнэ. Үүний дараа ажилчдын бүртгэлийг Админ хэсгээс олгоно.'
                : 'Create the single initial company admin account. Afterward, issue employee logins from Admin -> Employees.'}
            </p>
          </div>

          {visibleError && (
            <div className="px-4 py-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-700 dark:text-rose-200 break-words space-y-2">
              <p>{visibleError}</p>
              {providerDisabled && (
                <a
                  href={authProvidersUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-block font-semibold underline text-rose-800 dark:text-rose-100"
                >
                  {locale === 'mn'
                    ? 'Firebase Console нээх (Sign-in method) ->'
                    : 'Open Firebase Console (Sign-in method) ->'}
                </a>
              )}
            </div>
          )}

          <form
            onSubmit={mode === 'login' ? handleLogin : handleInitialAdminSetup}
            className="space-y-4"
          >
            {mode === 'setup' && (
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                  {locale === 'mn' ? 'Админы овог нэр' : 'Admin full name'}
                </label>
                <input
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  required
                  placeholder={locale === 'mn' ? 'Жнь: Тэнгис Гантулга' : 'e.g. Tengis Gantulga'}
                  className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3.5 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {locale === 'mn' ? 'Утасны дугаар' : 'Phone number'}
              </label>
              <div className="relative">
                <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="tel"
                  inputMode="tel"
                  autoComplete="username"
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  required
                  placeholder="99112233"
                  className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-10 pr-3.5 text-sm font-mono-num focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-600 dark:text-slate-300 mb-1">
                {locale === 'mn' ? 'Нууц үг' : 'Password'}
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type={showPass ? 'text' : 'password'}
                  autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  placeholder={mode === 'setup' ? (locale === 'mn' ? 'Дор хаяж 8 тэмдэгт' : 'Minimum 8 characters') : '••••••••'}
                  className="w-full h-11 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-10 pr-10 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/40"
                />
                <button
                  type="button"
                  onClick={() => setShowPass((s) => !s)}
                  aria-label={showPass ? 'Hide password' : 'Show password'}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  {showPass ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full h-12 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold transition-colors"
            >
              {busy
                ? locale === 'mn'
                  ? 'Шалгаж байна...'
                  : 'Please wait...'
                : mode === 'login'
                ? locale === 'mn'
                  ? 'Нэвтрэх'
                  : 'Sign In'
                : locale === 'mn'
                ? 'Админ бүртгэл үүсгэх'
                : 'Create Company Admin'}
            </button>
          </form>

          <div className="pt-2 border-t border-slate-100 dark:border-slate-800 text-center space-y-2">
            {mode === 'login' ? (
              <>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {locale === 'mn'
                    ? 'Бүртгэл байхгүй бол компанийн админаас утасны дугаар, нууц үгээ авна уу.'
                    : 'Accounts are created by your company administrator.'}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setError(null);
                    setProviderDisabled(false);
                    onClearExternalError?.();
                    setMode('setup');
                  }}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                >
                  {locale === 'mn' ? 'Анхны админ тохиргоо' : 'First-time admin setup'}
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setError(null);
                  setProviderDisabled(false);
                  onClearExternalError?.();
                  setMode('login');
                }}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                {locale === 'mn' ? 'Нэвтрэх хэсэг рүү буцах' : 'Back to sign in'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
