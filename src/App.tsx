import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';
import {
  User,
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signOut,
  updatePassword,
} from 'firebase/auth';
import {
  Timestamp,
  collection,
  deleteDoc,
  deleteField,
  doc,
  getDoc,
  getDocFromServer,
  limit,
  orderBy,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { Bell, BellOff, KeyRound, LogOut, Menu, Moon, Sun, UserCircle2, X } from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { CheckinAlerts, CheckinBoard, useCheckinBoard } from './components/CheckinBoard';
import { ClockView, HistoryView } from './components/ClockAndHistory';
import { GuardCheckin } from './components/GuardCheckin';
import { LoginGate } from './components/LoginGate';
import { PatrolView } from './components/PatrolView';
import { EmployeePayrollView, RequestsView } from './components/RequestsAndPayroll';
import {
  Announcement,
  AttendanceRecord,
  AuditEntry,
  COPY,
  Employee,
  INITIAL_LOCATIONS,
  INITIAL_ORG_SETTINGS,
  INITIAL_SHIFTS,
  Locale,
  OrgSettings,
  RequestType,
  WorkLocation,
  WorkRequest,
  downloadCsv,
  formatMnt,
  formatUbTime,
} from './data/timelyData';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  OperationType,
  auth,
  db,
  formatPhoneDisplay,
  getSecondaryAuth,
  handleFirestoreError,
  phoneToAuthEmail,
} from './lib/firebase';
import { usePatrol } from './hooks/usePatrol';
import { getScanQueue } from './lib/patrol';
import { SalaryImportRow } from './lib/payrollExcel';
import {
  BrowserNotifPermission,
  buildShiftReminderCopy,
  getBrowserNotificationPermission,
  getDueShiftReminder,
  loadNotificationsEnabled,
  markReminderFired,
  registerNotificationServiceWorker,
  requestBrowserNotificationPermission,
  saveNotificationsEnabled,
  shiftTimeOffsetLabel,
  showBrowserNotification,
} from './lib/shiftNotifications';
import {
  earlyLeaveMinutes,
  findShift,
  lateMinutes,
  scheduledWorkMinutes,
  shiftBounds,
  shiftWorkDate,
} from './lib/shifts';
import { GUARD_DEPARTMENT, MAX_SHIFT_MS } from './lib/checkins';

type MainView = 'clock' | 'patrol' | 'history' | 'requests' | 'payroll' | 'admin';

interface PendingOfflineClockIn {
  id: string;
  userId: string;
  employeeName: string;
  workDate: string;
  clockInIso: string;
  inLat: number;
  inLng: number;
  distanceMeters: number;
  locationId?: string;
  locationName?: string;
  insideGeofence: boolean;
  isRemote: boolean;
  isMockLocation: boolean;
  /** Missing on entries queued before lateness was calculated. */
  lateMinutes?: number;
}

const OFFLINE_QUEUE_KEY = 'bgc_time_offline_queue_v1';
const IDLE_TIMEOUT_MS = 3 * 60 * 1000;
const IDLE_WARNING_MS = 30 * 1000;
const SESSION_HEARTBEAT_MS = 20 * 1000;
const LIVE_DATA_RETRY_MS = 30 * 1000;
const LAST_ACTIVITY_KEY = 'bgc_time_last_activity';
const FRESH_LOGIN_KEY = 'bgc_time_fresh_login';
/** Holds the user id of a guard who is clocked in on this phone. */
const ON_SHIFT_KEY = 'bgc_time_on_shift';

function ubTodayDateStr(): string {
  return new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
}

function readOnShiftUser(): string | null {
  try {
    return localStorage.getItem(ON_SHIFT_KEY);
  } catch {
    return null;
  }
}

function writeOnShiftUser(uid: string | null): void {
  try {
    if (uid) localStorage.setItem(ON_SHIFT_KEY, uid);
    else localStorage.removeItem(ON_SHIFT_KEY);
  } catch {
    // Ignore storage errors
  }
}

function tsToIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string' && val.length > 0) return val;
  return new Date().toISOString();
}

function displayIdentifier(user: User | null, profilePhone?: string): string {
  if (profilePhone) return profilePhone;
  const email = user?.email ?? '';
  if (email.endsWith('@phone.bgctime.mn')) {
    return formatPhoneDisplay(email.split('@')[0]);
  }
  return email;
}

function loadOfflineQueue(): PendingOfflineClockIn[] {
  try {
    const raw = localStorage.getItem(OFFLINE_QUEUE_KEY);
    return raw ? (JSON.parse(raw) as PendingOfflineClockIn[]) : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [locale, setLocale] = useState<Locale>(() => {
    const saved = localStorage.getItem('bgc_time_locale');
    return saved === 'en' ? 'en' : 'mn';
  });
  const [dark, setDark] = useState<boolean>(() => localStorage.getItem('bgc_time_dark') === 'true');
  const [view, setView] = useState<MainView>(() =>
    getScanQueue().length > 0 ? 'patrol' : 'clock',
  );
  const [isOffline, setIsOffline] = useState(false);

  const [authReady, setAuthReady] = useState(false);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [userRole, setUserRole] = useState<'employee' | 'manager' | 'finance' | 'admin'>('employee');
  const isStaff = isAdmin || userRole === 'manager';
  const isFinance = !isAdmin && userRole === 'finance';
  const canViewDirectory = isStaff || isFinance;
  const [profileReady, setProfileReady] = useState(false);
  const [profileTrigger, setProfileTrigger] = useState(0);
  const [loginExternalError, setLoginExternalError] = useState<string | null>(null);
  const [dbBanner, setDbBanner] = useState<string | null>(null);
  const bootstrapInProgressRef = useRef(false);

  const [ownProfile, setOwnProfile] = useState<Employee | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [employeePhones, setEmployeePhones] = useState<Record<string, string>>({});
  const [locations, setLocations] = useState<WorkLocation[]>([]);
  const [remoteRecords, setRemoteRecords] = useState<AttendanceRecord[]>([]);
  const [offlineQueue, setOfflineQueue] = useState<PendingOfflineClockIn[]>(loadOfflineQueue);
  const [requests, setRequests] = useState<WorkRequest[]>([]);
  const [announcements, setAnnouncements] = useState<Announcement[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditEntry[]>([]);
  const [settings, setSettings] = useState<OrgSettings>(INITIAL_ORG_SETTINGS);

  const [showPassModal, setShowPassModal] = useState(false);
  const [showAccountModal, setShowAccountModal] = useState(false);
  const [showNotifModal, setShowNotifModal] = useState(false);
  const [showMenu, setShowMenu] = useState(false);
  const [idleWarningSec, setIdleWarningSec] = useState<number | null>(null);
  const [notifPermission, setNotifPermission] = useState<BrowserNotifPermission>(
    getBrowserNotificationPermission,
  );
  const [notifEnabled, setNotifEnabled] = useState<boolean>(loadNotificationsEnabled);
  const [notifBanner, setNotifBanner] = useState<{ title: string; body: string } | null>(null);
  const [notifFeedback, setNotifFeedback] = useState<{ text: string; error: boolean } | null>(null);
  const [notifBusy, setNotifBusy] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const localeRef = useRef<Locale>(locale);
  const lastActivityRef = useRef<number>(Date.now());
  const lastHeartbeatRef = useRef<number>(0);
  const sessionDirtyRef = useRef<boolean>(false);
  const signingOutRef = useRef<boolean>(false);
  /** Guards who are clocked in are not signed out for inactivity. */
  const staySignedInRef = useRef<boolean>(false);
  const [attendanceLoaded, setAttendanceLoaded] = useState(false);
  /** Increased to restart the live data after the sign-in was refreshed. */
  const [liveDataEpoch, setLiveDataEpoch] = useState(0);
  const recoveryRef = useRef({ epoch: -1, at: 0 });
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passBusy, setPassBusy] = useState(false);
  const [passFeedback, setPassFeedback] = useState<{ text: string; error: boolean } | null>(null);

  useEffect(() => {
    localeRef.current = locale;
  }, [locale]);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('bgc_time_dark', String(dark));
  }, [dark]);

  useEffect(() => {
    localStorage.setItem('bgc_time_locale', locale);
  }, [locale]);

  useEffect(() => {
    localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(offlineQueue));
  }, [offlineQueue]);

  useEffect(() => {
    if (!showMenu) return;
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setShowMenu(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowMenu(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [showMenu]);

  // 1. Auth listener (mandatory login gate)
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (!user) {
        setIsAdmin(false);
        setUserRole('employee');
        setProfileReady(false);
        setOwnProfile(null);
        setEmployees([]);
        setEmployeePhones({});
        setLocations([]);
        setRemoteRecords([]);
        setAttendanceLoaded(false);
        staySignedInRef.current = false;
        setRequests([]);
        setAnnouncements([]);
        setAuditLogs([]);
        setDbBanner(null);
        setShowPassModal(false);
        setShowAccountModal(false);
        setShowMenu(false);
        setIdleWarningSec(null);
        signingOutRef.current = false;
      }
    });
    return () => unsub();
  }, []);

  const endSessionAndSignOut = async (message?: string) => {
    if (signingOutRef.current) return;
    signingOutRef.current = true;
    const activeUid = auth.currentUser?.uid;
    try {
      localStorage.removeItem(LAST_ACTIVITY_KEY);
      sessionStorage.removeItem(FRESH_LOGIN_KEY);
    } catch {
      // Ignore storage errors
    }
    writeOnShiftUser(null);
    setIdleWarningSec(null);
    setDbBanner(null);
    if (message) {
      setLoginExternalError(message);
    }
    if (activeUid) {
      try {
        await deleteDoc(doc(db, 'sessions', activeUid));
      } catch {
        // Best-effort cleanup if offline or already expired
      }
    }
    try {
      await signOut(auth);
    } finally {
      signingOutRef.current = false;
    }
  };

  // 2. Verify signed-in user belongs to the company (created by admin or initial bootstrap)
  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    if (bootstrapInProgressRef.current) return;
    let cancelled = false;

    const loadUserProfile = async () => {
      setProfileReady(false);
      setDbBanner(null);
      const uid = firebaseUser.uid;
      const email = firebaseUser.email ?? '';

      let adminFlag = Boolean(firebaseUser.emailVerified && email === BOOTSTRAPPED_ADMIN_EMAIL);
      if (!adminFlag) {
        try {
          const adminSnap = await getDoc(doc(db, 'admins', uid));
          adminFlag = adminSnap.exists();
        } catch {
          adminFlag = false;
        }
      }

      try {
        const userSnap = await getDoc(doc(db, 'users', uid));
        if (!userSnap.exists()) {
          if (!cancelled) {
            await endSessionAndSignOut(
              localeRef.current === 'mn'
                ? 'Энэ бүртгэлийг компанийн админ идэвхжүүлээгүй байна. Админтай холбогдоно уу.'
                : 'This account has not been activated by your company admin.',
            );
          }
          return;
        }

        const isGuardRole = !['admin', 'manager', 'finance'].includes(String(userSnap.data().role));
        staySignedInRef.current = !adminFlag && isGuardRole && readOnShiftUser() === uid;

        const isFreshLogin = (() => {
          try {
            const flag = sessionStorage.getItem(FRESH_LOGIN_KEY) === '1';
            sessionStorage.removeItem(FRESH_LOGIN_KEY);
            return flag;
          } catch {
            return false;
          }
        })();

        // Validate or initialize backend /sessions/{uid} before reading protected company data
        const sessionRef = doc(db, 'sessions', uid);
        const nowMs = Date.now();
        if (isFreshLogin) {
          let existingSession = false;
          try {
            const snap = await getDocFromServer(sessionRef);
            existingSession = snap.exists();
          } catch {
            const snap = await getDoc(sessionRef).catch(() => null);
            existingSession = Boolean(snap?.exists());
          }
          if (existingSession) {
            await updateDoc(sessionRef, {
              lastActiveAt: serverTimestamp(),
            });
          } else {
            await setDoc(sessionRef, {
              userId: uid,
              createdAt: serverTimestamp(),
              lastActiveAt: serverTimestamp(),
            });
          }
          lastActivityRef.current = nowMs;
          lastHeartbeatRef.current = nowMs;
          sessionDirtyRef.current = false;
          try {
            localStorage.setItem(LAST_ACTIVITY_KEY, String(nowMs));
          } catch {
            // Ignore storage errors
          }
        } else {
          let localLastMs = 0;
          try {
            localLastMs = Number(localStorage.getItem(LAST_ACTIVITY_KEY) || 0);
          } catch {
            localLastMs = 0;
          }
          let sessionSnap;
          try {
            sessionSnap = await getDocFromServer(sessionRef);
          } catch {
            sessionSnap = await getDoc(sessionRef);
          }

          let expired = !sessionSnap.exists();
          if (sessionSnap.exists()) {
            const rawLast = sessionSnap.data().lastActiveAt;
            const serverLastMs = rawLast instanceof Timestamp ? rawLast.toMillis() : 0;
            const effectiveLastMs = Math.min(
              serverLastMs > 0 ? serverLastMs : localLastMs,
              localLastMs > 0 ? localLastMs : serverLastMs,
            );
            const onShift = !adminFlag && isGuardRole && readOnShiftUser() === uid;
            if (!onShift && (!effectiveLastMs || nowMs - effectiveLastMs >= IDLE_TIMEOUT_MS)) {
              expired = true;
            }
          }

          if (expired) {
            if (!cancelled) {
              await endSessionAndSignOut(
                localeRef.current === 'mn'
                  ? 'Та 3 минут идэвхгүй байсан тул системээс автоматаар гарлаа. Дахин нэвтэрнэ үү.'
                  : 'You were signed out after 3 minutes of inactivity. Please sign in again.',
              );
            }
            return;
          }

          await updateDoc(sessionRef, {
            lastActiveAt: serverTimestamp(),
          });
          lastActivityRef.current = nowMs;
          lastHeartbeatRef.current = nowMs;
          sessionDirtyRef.current = false;
          try {
            localStorage.setItem(LAST_ACTIVITY_KEY, String(nowMs));
          } catch {
            // Ignore storage errors
          }
        }

        let phoneVal = '';
        try {
          const privSnap = await getDoc(doc(db, 'users', uid, 'private', 'info'));
          if (privSnap.exists()) {
            phoneVal = String(privSnap.data().phone ?? '');
          }
        } catch {
          // Ignore optional private read issues
        }

        const d = userSnap.data();
        const isUserActive = d.active !== false;
        if (!isUserActive && !adminFlag) {
          if (!cancelled) {
            await endSessionAndSignOut(
              localeRef.current === 'mn'
                ? 'Таны бүртгэлийг түр хаасан байна.'
                : 'Your account has been deactivated by your company admin.',
            );
          }
          return;
        }

        if (!cancelled) {
          const resolvedRole: 'employee' | 'manager' | 'finance' | 'admin' = adminFlag
            ? 'admin'
            : d.role === 'manager'
            ? 'manager'
            : d.role === 'finance'
            ? 'finance'
            : 'employee';
          const canAccessAdmin =
            adminFlag || resolvedRole === 'manager' || resolvedRole === 'finance';
          setIsAdmin(adminFlag);
          setUserRole(resolvedRole);
          if (canAccessAdmin) {
            setView('admin');
          } else {
            setView((prev) => (prev === 'admin' ? 'clock' : prev));
          }
          setOwnProfile({
            id: userSnap.id,
            code: String(d.code ?? 'BGC-000'),
            fullName: String(d.displayName ?? displayIdentifier(firebaseUser, phoneVal)),
            email: email.endsWith('@phone.bgctime.mn') ? '' : email,
            phone: phoneVal || displayIdentifier(firebaseUser),
            position: String(d.position ?? 'Ажилтан'),
            department: String(d.department ?? 'Үйл ажиллагаа'),
            role: resolvedRole,
            baseSalary: Number(d.baseSalary ?? 2800000),
            allowances: Number(d.allowances ?? 0),
            remoteAllowed: Boolean(d.remoteAllowed),
            leaveBalance: Number(d.leaveBalance ?? 15),
            active: isUserActive,
            shiftId: typeof d.shiftId === 'string' ? d.shiftId : null,
            workLocationIds: Array.isArray(d.workLocationIds)
              ? d.workLocationIds.filter((x): x is string => typeof x === 'string' && x.length > 0)
              : [],
          });
          setLoginExternalError(null);
          setProfileReady(true);
        }
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.GET, `users/${uid}`);
        } catch (wrapped) {
          if (!cancelled) {
            setDbBanner(wrapped instanceof Error ? wrapped.message : String(wrapped));
            setProfileReady(true);
          }
        }
      }
    };

    void loadUserProfile();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, firebaseUser, profileTrigger]);

  // 2b. Backend-backed 3-minute inactivity timer + throttled session heartbeat + cross-tab sync
  useEffect(() => {
    if (!authReady || !firebaseUser || !profileReady) return;
    const uid = firebaseUser.uid;
    let lastLocalWrite = 0;

    const expiredMessage = () =>
      localeRef.current === 'mn'
        ? 'Та 3 минут идэвхгүй байсан тул системээс автоматаар гарлаа. Дахин нэвтэрнэ үү.'
        : 'You were signed out after 3 minutes of inactivity. Please sign in again.';

    const sendHeartbeat = () => {
      if (signingOutRef.current) return;
      const now = Date.now();
      sessionDirtyRef.current = false;
      lastHeartbeatRef.current = now;
      const sessionRef = doc(db, 'sessions', uid);
      void updateDoc(sessionRef, { lastActiveAt: serverTimestamp() }).catch(async (err) => {
        if (signingOutRef.current) return;
        const code =
          err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
        if (code === 'not-found') {
          try {
            await setDoc(sessionRef, {
              userId: uid,
              createdAt: serverTimestamp(),
              lastActiveAt: serverTimestamp(),
            });
          } catch {
            // Will expire naturally on next check
          }
        } else if (code === 'permission-denied') {
          void endSessionAndSignOut(expiredMessage());
        }
      });
    };

    const recordActivity = () => {
      const now = Date.now();
      if (!staySignedInRef.current && now - lastActivityRef.current >= IDLE_TIMEOUT_MS) {
        void endSessionAndSignOut(expiredMessage());
        return;
      }
      lastActivityRef.current = now;
      sessionDirtyRef.current = true;
      setIdleWarningSec((prev) => (prev !== null ? null : prev));
      if (now - lastLocalWrite >= 1000) {
        lastLocalWrite = now;
        try {
          localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
        } catch {
          // Ignore storage errors
        }
      }
      if (now - lastHeartbeatRef.current >= SESSION_HEARTBEAT_MS) {
        sendHeartbeat();
      }
    };

    const onVisibility = () => {
      if (document.visibilityState !== 'visible' || signingOutRef.current) return;
      const now = Date.now();
      if (!staySignedInRef.current && now - lastActivityRef.current >= IDLE_TIMEOUT_MS) {
        void endSessionAndSignOut(expiredMessage());
        return;
      }
      sendHeartbeat();
    };

    const onStorage = (e: StorageEvent) => {
      if (e.key === LAST_ACTIVITY_KEY && e.newValue) {
        const remoteMs = Number(e.newValue);
        if (remoteMs > lastActivityRef.current) {
          lastActivityRef.current = remoteMs;
          setIdleWarningSec(null);
        }
      } else if (e.key === LAST_ACTIVITY_KEY && e.newValue === null) {
        void endSessionAndSignOut();
      }
    };

    const events: (keyof WindowEventMap)[] = [
      'pointerdown',
      'keydown',
      'mousemove',
      'scroll',
      'touchstart',
    ];
    events.forEach((evt) => window.addEventListener(evt, recordActivity, { passive: true }));
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('storage', onStorage);

    const intervalId = window.setInterval(() => {
      if (signingOutRef.current) return;
      const now = Date.now();
      if (staySignedInRef.current) {
        lastActivityRef.current = now;
        sessionDirtyRef.current = true;
      }
      const idleMs = now - lastActivityRef.current;

      if (idleMs >= IDLE_TIMEOUT_MS) {
        void endSessionAndSignOut(expiredMessage());
        return;
      }

      const remainingMs = IDLE_TIMEOUT_MS - idleMs;
      if (remainingMs <= IDLE_WARNING_MS) {
        setIdleWarningSec(Math.ceil(remainingMs / 1000));
      } else {
        setIdleWarningSec((prev) => (prev !== null ? null : prev));
      }

      if (sessionDirtyRef.current && now - lastHeartbeatRef.current >= SESSION_HEARTBEAT_MS) {
        sendHeartbeat();
      }
    }, 1000);

    return () => {
      events.forEach((evt) => window.removeEventListener(evt, recordActivity));
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('storage', onStorage);
      window.clearInterval(intervalId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, firebaseUser, profileReady]);

  const keepSignedIn = async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    lastActivityRef.current = Date.now();
    lastHeartbeatRef.current = Date.now();
    await updateDoc(doc(db, 'sessions', uid), { lastActiveAt: serverTimestamp() });
  };

  /**
   * A phone that slept past the session limit has its live lists refused when it wakes. For someone
   * who stays signed in, renews the session and reopens every list. Returns false when the error is
   * not of that kind, or when the lists were refused again right after a renewal.
   */
  const recoverLiveData = (err: unknown, epoch: number): boolean => {
    const code = err && typeof err === 'object' && 'code' in err ? err.code : '';
    if (code !== 'permission-denied' || !staySignedInRef.current || signingOutRef.current) {
      return false;
    }
    if (recoveryRef.current.epoch >= epoch) return true;
    if (Date.now() - recoveryRef.current.at < LIVE_DATA_RETRY_MS) return false;
    recoveryRef.current = { epoch, at: Date.now() };
    void keepSignedIn()
      .then(() => {
        recoveryRef.current.at = Date.now();
        setLiveDataEpoch((n) => n + 1);
      })
      .catch(() =>
        // The session is gone, for example because this person signed out on another phone.
        endSessionAndSignOut(
          localeRef.current === 'mn'
            ? 'Таны сессийн хугацаа дууссан байна. Дахин нэвтэрнэ үү.'
            : 'Your session has expired. Please sign in again.',
        ),
      );
    return true;
  };

  // 3. Real-time Firestore subscriptions (strictly gated on authReady && firebaseUser && profileReady)
  useEffect(() => {
    if (!authReady || !firebaseUser || !profileReady) return;
    const uid = firebaseUser.uid;
    const unsubs: (() => void)[] = [];

    const onSubError = (err: unknown, path: string) => {
      if (signingOutRef.current) return;
      if (recoverLiveData(err, liveDataEpoch)) return;
      const code =
        err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
      const rawMsg = err instanceof Error ? err.message : String(err);
      const isPermErr = code === 'permission-denied' || rawMsg.includes('Missing or insufficient permissions');

      if (isPermErr) {
        void (async () => {
          try {
            const sessionSnap = await getDocFromServer(doc(db, 'sessions', uid));
            if (!sessionSnap.exists()) {
              await endSessionAndSignOut(
                localeRef.current === 'mn'
                  ? 'Таны сессийн хугацаа дууссан байна. Дахин нэвтэрнэ үү.'
                  : 'Your session has expired. Please sign in again.',
              );
              return;
            }
            const rawLast = sessionSnap.data().lastActiveAt;
            const serverLastMs = rawLast instanceof Timestamp ? rawLast.toMillis() : 0;
            if (!serverLastMs || Date.now() - serverLastMs >= IDLE_TIMEOUT_MS) {
              await endSessionAndSignOut(
                localeRef.current === 'mn'
                  ? 'Та 3 минут идэвхгүй байсан тул системээс автоматаар гарлаа. Дахин нэвтэрнэ үү.'
                  : 'You were signed out after 3 minutes of inactivity. Please sign in again.',
              );
              return;
            }
          } catch {
            // Fall through to report actual Firestore error
          }
          if (signingOutRef.current) return;
          try {
            handleFirestoreError(err, OperationType.LIST, path);
          } catch (wrapped) {
            if (!signingOutRef.current) {
              setDbBanner(wrapped instanceof Error ? wrapped.message : String(wrapped));
            }
          }
        })();
        return;
      }

      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch (wrapped) {
        if (!signingOutRef.current) {
          setDbBanner(wrapped instanceof Error ? wrapped.message : String(wrapped));
        }
      }
    };

    const locQuery = canViewDirectory
      ? query(collection(db, 'locations'), limit(100))
      : query(collection(db, 'locations'), where('active', '==', true), limit(100));
    unsubs.push(
      onSnapshot(
        locQuery,
        (snap) => {
          setLocations(
            snap.docs.map((docSnap) => {
              const d = docSnap.data();
              return {
                id: docSnap.id,
                name: String(d.name ?? ''),
                address: String(d.address ?? ''),
                lat: Number(d.lat ?? 47.9185),
                lng: Number(d.lng ?? 106.9176),
                radiusMeters: Number(d.radiusMeters ?? 100),
              };
            }),
          );
        },
        (err) => onSubError(err, 'locations'),
      ),
    );

    const attQuery = canViewDirectory
      ? query(collection(db, 'attendance'), orderBy('createdAt', 'desc'), limit(200))
      : query(collection(db, 'attendance'), where('userId', '==', uid), limit(200));
    unsubs.push(
      onSnapshot(
        attQuery,
        (snap) => {
          if (!snap.metadata.fromCache) setAttendanceLoaded(true);
          setRemoteRecords(
            snap.docs.map((docSnap) => {
              const d = docSnap.data();
              const rawSrc = String(d.source ?? 'web');
              const source: AttendanceRecord['source'] =
                rawSrc === 'offline_sync' ||
                rawSrc === 'admin_manual' ||
                rawSrc === 'request_correction'
                  ? rawSrc
                  : 'mobile';
              return {
                id: docSnap.id,
                clientUuid: docSnap.id,
                userId: String(d.userId ?? ''),
                workDate: String(d.workDate ?? ubTodayDateStr()),
                clockInUtc: String(d.clockInIso ?? new Date().toISOString()),
                clockOutUtc: typeof d.clockOutIso === 'string' ? d.clockOutIso : null,
                inLat: Number(d.inLat ?? 47.9185),
                inLng: Number(d.inLng ?? 106.9176),
                insideGeofence: Boolean(d.insideGeofence),
                isRemote: Boolean(d.isRemote),
                isMockLocation: Boolean(d.isMockLocation),
                lateMinutes: Number(d.lateMinutes ?? 0),
                earlyLeaveMinutes: Number(d.earlyLeaveMinutes ?? 0),
                workedMinutes: Number(d.workedMinutes ?? 0),
                overtimeMinutes: Number(d.overtimeMinutes ?? 0),
                source,
                notes: typeof d.notes === 'string' ? d.notes : undefined,
                pendingSync: false,
              };
            }),
          );
        },
        (err) => onSubError(err, 'attendance'),
      ),
    );

    const reqQuery = canViewDirectory
      ? query(collection(db, 'requests'), limit(200))
      : query(collection(db, 'requests'), where('userId', '==', uid), limit(200));
    unsubs.push(
      onSnapshot(
        reqQuery,
        (snap) => {
          setRequests(
            snap.docs.map((docSnap) => {
              const d = docSnap.data();
              return {
                id: docSnap.id,
                userId: String(d.userId ?? ''),
                type: d.type as RequestType,
                status: d.status as WorkRequest['status'],
                startDate: String(d.startDate ?? ''),
                endDate: String(d.endDate ?? ''),
                reason: String(d.reason ?? ''),
                approverComment:
                  typeof d.approverComment === 'string' ? d.approverComment : undefined,
                createdAt: tsToIso(d.createdAt),
              };
            }),
          );
        },
        (err) => onSubError(err, 'requests'),
      ),
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'announcements'), limit(50)),
        (snap) => {
          setAnnouncements(
            snap.docs.map((docSnap) => {
              const d = docSnap.data();
              return {
                id: docSnap.id,
                title: String(d.title ?? ''),
                body: String(d.body ?? ''),
                department: typeof d.department === 'string' ? d.department : null,
                createdAt: tsToIso(d.createdAt),
              };
            }),
          );
        },
        (err) => onSubError(err, 'announcements'),
      ),
    );

    void (async () => {
      try {
        const sSnap = await getDoc(doc(db, 'settings', 'org'));
        if (sSnap.exists()) {
          const d = sSnap.data();
          setSettings({
            orgName: String(d.orgName ?? INITIAL_ORG_SETTINGS.orgName),
            timezone: String(d.timezone ?? INITIAL_ORG_SETTINGS.timezone),
            graceMinutes: Number(d.graceMinutes ?? INITIAL_ORG_SETTINGS.graceMinutes),
            overtimeMultiplier: Number(d.overtimeMultiplier ?? INITIAL_ORG_SETTINGS.overtimeMultiplier),
            selfieRequired: Boolean(d.selfieRequired),
            geofenceStrict: d.geofenceStrict !== false,
            lateDeductPerMin: Number(d.lateDeductPerMin ?? INITIAL_ORG_SETTINGS.lateDeductPerMin),
            standardMonthlyHours: Number(d.standardMonthlyHours ?? INITIAL_ORG_SETTINGS.standardMonthlyHours),
            socialInsuranceRate: Number(d.socialInsuranceRate ?? INITIAL_ORG_SETTINGS.socialInsuranceRate),
            incomeTaxRate: Number(d.incomeTaxRate ?? INITIAL_ORG_SETTINGS.incomeTaxRate),
            personalTaxCredit: Number(d.personalTaxCredit ?? INITIAL_ORG_SETTINGS.personalTaxCredit),
          });
        }
      } catch (err) {
        onSubError(err, 'settings/org');
      }
    })();

    if (canViewDirectory) {
      unsubs.push(
        onSnapshot(
          query(collection(db, 'users'), limit(200)),
          (snap) => {
            setEmployees(
              snap.docs.map((docSnap) => {
                const d = docSnap.data();
                const empRole: 'employee' | 'manager' | 'finance' | 'admin' =
                  d.role === 'admin'
                    ? 'admin'
                    : d.role === 'manager'
                    ? 'manager'
                    : d.role === 'finance'
                    ? 'finance'
                    : 'employee';
                return {
                  id: docSnap.id,
                  code: String(d.code ?? 'BGC-000'),
                  fullName: String(d.displayName ?? 'Employee'),
                  email: '',
                  phone: '',
                  position: String(d.position ?? 'Ажилтан'),
                  department: String(d.department ?? 'Үйл ажиллагаа'),
                  role: empRole,
                  baseSalary: Number(d.baseSalary ?? 2800000),
                  allowances: Number(d.allowances ?? 0),
                  remoteAllowed: Boolean(d.remoteAllowed),
                  leaveBalance: Number(d.leaveBalance ?? 15),
                  active: d.active !== false,
                  shiftId: typeof d.shiftId === 'string' ? d.shiftId : null,
                  workLocationIds: Array.isArray(d.workLocationIds)
                    ? d.workLocationIds.filter((x): x is string => typeof x === 'string' && x.length > 0)
                    : [],
                };
              }),
            );
          },
          (err) => onSubError(err, 'users'),
        ),
      );

      unsubs.push(
        onSnapshot(
          query(collection(db, 'auditLogs'), limit(100)),
          (snap) => {
            const list = snap.docs.map((docSnap) => {
              const d = docSnap.data();
              return {
                id: docSnap.id,
                actor: String(d.actorName ?? ''),
                entity: String(d.entity ?? ''),
                action: String(d.action ?? ''),
                detail: String(d.detail ?? ''),
                timestamp: tsToIso(d.createdAt),
              };
            });
            list.sort((a, b) => b.timestamp.localeCompare(a.timestamp));
            setAuditLogs(list);
          },
          (err) => onSubError(err, 'auditLogs'),
        ),
      );
    }

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [authReady, firebaseUser, profileReady, canViewDirectory, liveDataEpoch]);

  // Hydrate admin-only employee phone numbers from isolated private/info subcollection
  const employeeIdsKey = useMemo(
    () => employees.map((e) => e.id).sort().join(','),
    [employees],
  );
  useEffect(() => {
    if (!canViewDirectory || !profileReady || !employeeIdsKey) return;
    let cancelled = false;
    const missing = employees
      .map((e) => e.id)
      .filter((id) => employeePhones[id] === undefined);
    if (missing.length === 0) return;

    void (async () => {
      const updates: Record<string, string> = {};
      await Promise.all(
        missing.map(async (id) => {
          try {
            const snap = await getDoc(doc(db, 'users', id, 'private', 'info'));
            updates[id] = snap.exists() ? String(snap.data().phone ?? '') : '';
          } catch {
            updates[id] = '';
          }
        }),
      );
      if (!cancelled && Object.keys(updates).length > 0) {
        setEmployeePhones((prev) => ({ ...prev, ...updates }));
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canViewDirectory, profileReady, employeeIdsKey]);

  const records = useMemo<AttendanceRecord[]>(() => {
    const queuedMapped: AttendanceRecord[] = offlineQueue.map((q) => ({
      id: q.id,
      clientUuid: q.id,
      userId: q.userId,
      workDate: q.workDate,
      clockInUtc: q.clockInIso,
      clockOutUtc: null,
      inLat: q.inLat,
      inLng: q.inLng,
      insideGeofence: q.insideGeofence,
      isRemote: q.isRemote,
      isMockLocation: q.isMockLocation,
      lateMinutes: q.lateMinutes ?? 0,
      earlyLeaveMinutes: 0,
      workedMinutes: 0,
      overtimeMinutes: 0,
      source: 'offline_sync',
      pendingSync: true,
    }));
    return [...queuedMapped, ...remoteRecords];
  }, [offlineQueue, remoteRecords]);

  const currentEmployee: Employee = useMemo(() => {
    if (ownProfile) return ownProfile;
    const fromList = firebaseUser ? employees.find((e) => e.id === firebaseUser.uid) : undefined;
    if (fromList) return fromList;
    return {
      id: firebaseUser?.uid ?? 'me',
      code: 'BGC-ME',
      fullName: firebaseUser?.displayName || displayIdentifier(firebaseUser) || 'Employee',
      email: '',
      phone: displayIdentifier(firebaseUser),
      position: isAdmin
        ? 'Системийн админ'
        : userRole === 'manager'
        ? 'Менежер'
        : userRole === 'finance'
        ? 'Санхүүгийн ажилтан'
        : 'Ажилтан',
      department: 'Үйл ажиллагаа',
      role: userRole,
      baseSalary: 2800000,
      allowances: 200000,
      remoteAllowed: isAdmin,
      leaveBalance: 15,
      active: true,
      shiftId: null,
    };
  }, [ownProfile, employees, firebaseUser, isAdmin, userRole]);

  const patrol = usePatrol(
    authReady && profileReady && firebaseUser ? firebaseUser.uid : null,
    currentEmployee.fullName,
    liveDataEpoch,
    recoverLiveData,
  );

  const employeeDirectory = useMemo<Employee[]>(() => {
    const list = employees.length > 0 ? employees : [currentEmployee];
    return list.map((e) => ({
      ...e,
      phone: employeePhones[e.id] || e.phone || '',
    }));
  }, [employees, currentEmployee, employeePhones]);

  const t = COPY[locale];
  const assignedShift = findShift(INITIAL_SHIFTS, currentEmployee.shiftId);
  const activeShift = assignedShift ?? INITIAL_SHIFTS[0];

  const openShift =
    records.find(
      (r) =>
        r.userId === currentEmployee.id &&
        r.clockOutUtc === null &&
        Date.now() - Date.parse(r.clockInUtc) < MAX_SHIFT_MS,
    ) ?? null;
  const isOnShift = openShift !== null;
  const isGuard = currentEmployee.department === GUARD_DEPARTMENT;

  // Guards stay signed in while clocked in. Managers, finance and admins keep the 3-minute limit.
  useEffect(() => {
    if (!firebaseUser || !profileReady) return;
    // Until the records have loaded, trust what this phone remembered.
    if (!attendanceLoaded && !isOnShift) return;
    const stay = isOnShift && userRole === 'employee' && !isAdmin;
    staySignedInRef.current = stay;
    writeOnShiftUser(stay ? firebaseUser.uid : null);
  }, [firebaseUser, profileReady, attendanceLoaded, isOnShift, userRole, isAdmin]);

  const checkinBoard = useCheckinBoard({
    enabled: authReady && Boolean(firebaseUser) && profileReady && isStaff,
    employees: employeeDirectory,
    requests,
    shifts: INITIAL_SHIFTS,
    graceMinutes: settings.graceMinutes,
  });

  const clockedInTodayRef = useRef(false);
  useEffect(() => {
    const today = ubTodayDateStr();
    clockedInTodayRef.current = records.some(
      (r) => r.userId === currentEmployee.id && r.workDate === today,
    );
  }, [records, currentEmployee.id]);

  // Register service worker & schedule 5-min before / 5-min after work-start browser notifications
  useEffect(() => {
    if (!authReady || !firebaseUser || !profileReady) return;
    if (getBrowserNotificationPermission() === 'granted') {
      void registerNotificationServiceWorker();
    }
    if (!notifEnabled) return;

    const uid = firebaseUser.uid;
    const shiftStart = activeShift.startTime;

    const checkReminders = () => {
      const today = ubTodayDateStr();
      const due = getDueShiftReminder({
        nowMs: Date.now(),
        userId: uid,
        workDate: today,
        shiftStart,
        alreadyClockedIn: clockedInTodayRef.current,
      });
      if (!due) return;

      markReminderFired(uid, today, shiftStart, due);
      const copy = buildShiftReminderCopy(due, shiftStart, localeRef.current);
      setNotifBanner(copy);
      void showBrowserNotification(
        copy.title,
        copy.body,
        `bgc-time-${today}-${due}`,
      );
    };

    checkReminders();
    const timerId = window.setInterval(checkReminders, 15 * 1000);
    const onFocus = () => checkReminders();
    window.addEventListener('focus', onFocus);

    return () => {
      window.clearInterval(timerId);
      window.removeEventListener('focus', onFocus);
    };
  }, [authReady, firebaseUser, profileReady, notifEnabled, activeShift.startTime]);

  const handleToggleNotifications = async () => {
    setNotifFeedback(null);
    if (notifEnabled && notifPermission === 'granted') {
      saveNotificationsEnabled(false);
      setNotifEnabled(false);
      setNotifFeedback({
        text:
          locale === 'mn'
            ? 'Ажлын цагийн мэдэгдлийг түр унтраалаа.'
            : 'Work start notifications turned off.',
        error: false,
      });
      return;
    }

    setNotifBusy(true);
    try {
      const perm = await requestBrowserNotificationPermission();
      setNotifPermission(perm);
      if (perm === 'granted') {
        saveNotificationsEnabled(true);
        setNotifEnabled(true);
        setNotifFeedback({
          text:
            locale === 'mn'
              ? `Идэвхжлээ: ${shiftTimeOffsetLabel(activeShift.startTime, -5)} болон ${shiftTimeOffsetLabel(activeShift.startTime, 5)}-д мэдэгдэнэ.`
              : `Enabled: reminders at ${shiftTimeOffsetLabel(activeShift.startTime, -5)} and ${shiftTimeOffsetLabel(activeShift.startTime, 5)} (UB time).`,
          error: false,
        });
      } else if (perm === 'denied') {
        saveNotificationsEnabled(false);
        setNotifEnabled(false);
        setNotifFeedback({
          text:
            locale === 'mn'
              ? 'Хөтөч мэдэгдлийг блоклосон байна. Хөтчийн тохиргооноос зөвшөөрнө үү.'
              : 'Notifications are blocked by your browser. Allow them in site settings.',
          error: true,
        });
      } else {
        setNotifFeedback({
          text:
            locale === 'mn'
              ? 'Энэ хөтөч мэдэгдэл дэмжихгүй байна. Апп доторх сануулга ажиллана.'
              : 'Browser notifications are not supported here. In-app reminders remain active.',
          error: true,
        });
      }
    } finally {
      setNotifBusy(false);
    }
  };

  const handleTestNotification = async () => {
    setNotifFeedback(null);
    const copy = buildShiftReminderCopy('test', activeShift.startTime, locale);
    setNotifBanner(copy);
    if (notifPermission === 'granted') {
      const ok = await showBrowserNotification(copy.title, copy.body, 'bgc-time-test');
      setNotifFeedback({
        text: ok
          ? locale === 'mn'
            ? 'Туршилтын мэдэгдэл илгээлээ.'
            : 'Test notification sent.'
          : locale === 'mn'
          ? 'Апп доторх сануулга харууллаа (хөтөч мэдэгдэл илгээж чадсангүй).'
          : 'Displayed in-app alert (browser notification was blocked).',
        error: !ok,
      });
    } else {
      setNotifFeedback({
        text:
          locale === 'mn'
            ? 'Апп доторх сануулга харууллаа. Хөтчийн мэдэгдэл авахын тулд эхлээд идэвхжүүлнэ үү.'
            : 'Displayed in-app preview. Enable notifications first for browser push alerts.',
        error: false,
      });
    }
  };

  const writeAuditLog = async (entity: string, action: string, detail: string) => {
    if (!canViewDirectory || !firebaseUser) return;
    const id = `aud-${Date.now()}`;
    try {
      await setDoc(doc(db, 'auditLogs', id), {
        actorId: firebaseUser.uid,
        actorName: currentEmployee.fullName.slice(0, 100),
        entity: entity.slice(0, 60),
        action: action.slice(0, 40),
        detail: detail.slice(0, 500),
        createdAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `auditLogs/${id}`);
    }
  };

  const syncOfflineQueue = async () => {
    if (!firebaseUser || offlineQueue.length === 0) return;
    const remaining: PendingOfflineClockIn[] = [];
    for (const item of offlineQueue) {
      try {
        const payload: Record<string, unknown> = {
          userId: item.userId,
          employeeName: item.employeeName.slice(0, 100),
          workDate: item.workDate,
          clockInIso: item.clockInIso,
          inLat: item.inLat,
          inLng: item.inLng,
          distanceMeters: item.distanceMeters,
          insideGeofence: item.insideGeofence,
          isRemote: item.isRemote,
          isMockLocation: item.isMockLocation,
          lateMinutes: item.lateMinutes ?? 0,
          earlyLeaveMinutes: 0,
          workedMinutes: 0,
          overtimeMinutes: 0,
          source: 'offline_sync',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        };
        if (item.locationId) payload.locationId = item.locationId.slice(0, 128);
        if (item.locationName) payload.locationName = item.locationName.slice(0, 120);
        await setDoc(doc(db, 'attendance', item.id), payload);
      } catch {
        remaining.push(item);
      }
    }
    setOfflineQueue(remaining);
  };

  const handleClockIn = async (params: {
    lat: number;
    lng: number;
    insideGeofence: boolean;
    isRemote: boolean;
    isMockLocation: boolean;
    distanceMeters: number;
    locationId?: string;
    locationName?: string;
  }) => {
    if (!firebaseUser) return { ok: false, message: 'Sign in required.' };
    if (locations.length === 0 && !currentEmployee.remoteAllowed && settings.geofenceStrict) {
      return {
        ok: false,
        message:
          locale === 'mn'
            ? 'Админ эхлээд газрын зураг дээр ажлын байршил нэмэх шаардлагатай.'
            : 'An admin must add at least one job location on the map first.',
      };
    }
    if (settings.geofenceStrict && !params.insideGeofence && !currentEmployee.remoteAllowed) {
      return {
        ok: false,
        message: `${t.outsideBlocked} (${Math.round(params.distanceMeters)}m)`,
      };
    }

    const id = `att-${Date.now()}`;
    const nowMs = Date.now();
    const nowUtc = new Date(nowMs).toISOString();
    const workDate = shiftWorkDate(nowMs, assignedShift);
    // Coming back after a clock-out on the same shift is not a late arrival.
    const isReturning = records.some(
      (r) => r.userId === currentEmployee.id && r.workDate === workDate,
    );
    const late = isReturning
      ? 0
      : lateMinutes(nowMs, workDate, assignedShift, settings.graceMinutes);

    if (isOffline) {
      setOfflineQueue((prev) => [
        {
          id,
          userId: firebaseUser.uid,
          employeeName: currentEmployee.fullName,
          workDate,
          clockInIso: nowUtc,
          inLat: params.lat,
          inLng: params.lng,
          distanceMeters: Math.max(0, Math.round(params.distanceMeters)),
          locationId: params.locationId,
          locationName: params.locationName,
          insideGeofence: params.insideGeofence,
          isRemote: params.isRemote,
          isMockLocation: params.isMockLocation,
          lateMinutes: late,
        },
        ...prev,
      ]);
      return { ok: true, message: t.offlineSaved };
    }

    const payload: Record<string, unknown> = {
      userId: firebaseUser.uid,
      employeeName: currentEmployee.fullName.slice(0, 100),
      workDate,
      clockInIso: nowUtc,
      inLat: params.lat,
      inLng: params.lng,
      distanceMeters: Math.max(0, Math.round(params.distanceMeters)),
      insideGeofence: params.insideGeofence,
      isRemote: params.isRemote,
      isMockLocation: params.isMockLocation,
      lateMinutes: late,
      earlyLeaveMinutes: 0,
      workedMinutes: 0,
      overtimeMinutes: 0,
      source: 'web',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (params.locationId) payload.locationId = params.locationId.slice(0, 128);
    if (params.locationName) payload.locationName = params.locationName.slice(0, 120);

    try {
      await setDoc(doc(db, 'attendance', id), payload);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `attendance/${id}`);
      } catch (wrapped) {
        return { ok: false, message: wrapped instanceof Error ? wrapped.message : String(wrapped) };
      }
    }

    if (params.isMockLocation) return { ok: true, message: t.mockWarning };
    if (params.isRemote) return { ok: true, message: t.remoteRecorded };
    return { ok: true, message: t.insideGeofence };
  };

  const handleClockOut = async (recordId: string) => {
    const target = records.find((r) => r.id === recordId);
    if (!target) return { ok: false, message: 'Attendance record not found.' };
    if (target.pendingSync) {
      return {
        ok: false,
        message:
          locale === 'mn'
            ? 'Эхлээд онлайн горимд шилжиж синк хийнэ үү.'
            : 'Switch online and sync pending clock-in before clocking out.',
      };
    }
    const nowUtc = new Date().toISOString();
    const mins = Math.max(
      1,
      Math.min(1440, Math.round((new Date(nowUtc).getTime() - new Date(target.clockInUtc).getTime()) / 60000)),
    );
    try {
      await updateDoc(doc(db, 'attendance', recordId), {
        clockOutIso: nowUtc,
        workedMinutes: mins,
        earlyLeaveMinutes: earlyLeaveMinutes(
          Date.parse(target.clockInUtc),
          Date.parse(nowUtc),
          target.workDate,
          assignedShift,
        ),
        overtimeMinutes: Math.max(0, mins - 480),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `attendance/${recordId}`);
      } catch (wrapped) {
        return { ok: false, message: wrapped instanceof Error ? wrapped.message : String(wrapped) };
      }
    }
    return {
      ok: true,
      message:
        locale === 'mn' ? 'Ажлын цаг амжилттай хаагдлаа.' : 'Clocked out successfully.',
    };
  };

  const handleToggleOffline = () => {
    setIsOffline((prev) => {
      const next = !prev;
      if (!next) {
        void syncOfflineQueue();
      }
      return next;
    });
  };

  const handleSubmitRequest = async (req: {
    type: RequestType;
    startDate: string;
    endDate: string;
    reason: string;
  }) => {
    if (!firebaseUser) return;
    const id = `req-${Date.now()}`;
    try {
      await setDoc(doc(db, 'requests', id), {
        userId: firebaseUser.uid,
        employeeName: currentEmployee.fullName.slice(0, 100),
        type: req.type,
        status: 'pending',
        startDate: req.startDate,
        endDate: req.endDate,
        reason: req.reason.slice(0, 500),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `requests/${id}`);
      } catch (wrapped) {
        setDbBanner(wrapped instanceof Error ? wrapped.message : String(wrapped));
      }
    }
  };

  const handleCancelRequest = async (id: string) => {
    try {
      await updateDoc(doc(db, 'requests', id), {
        status: 'cancelled',
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `requests/${id}`);
      } catch (wrapped) {
        setDbBanner(wrapped instanceof Error ? wrapped.message : String(wrapped));
      }
    }
  };

  const handleDecideRequest = async (
    id: string,
    status: 'approved' | 'rejected',
    comment: string,
  ) => {
    if (!isStaff || !firebaseUser) return;
    const target = requests.find((r) => r.id === id);
    try {
      await updateDoc(doc(db, 'requests', id), {
        status,
        approverComment: comment.slice(0, 300),
        updatedAt: serverTimestamp(),
      });
      if (status === 'approved' && target) {
        if (target.type === 'forgot_clock') {
          const emp = employeeDirectory.find((e) => e.id === target.userId);
          const attId = `att-corr-${Date.now()}`;
          const baseLoc = locations[0];
          const shift = findShift(INITIAL_SHIFTS, emp?.shiftId) ?? INITIAL_SHIFTS[0];
          const { startMs, endMs } = shiftBounds(target.startDate, shift);
          await setDoc(doc(db, 'attendance', attId), {
            userId: target.userId,
            employeeName: (emp?.fullName ?? 'Employee').slice(0, 100),
            workDate: target.startDate,
            clockInIso: new Date(startMs).toISOString(),
            clockOutIso: new Date(endMs).toISOString(),
            inLat: baseLoc?.lat ?? 47.9185,
            inLng: baseLoc?.lng ?? 106.9176,
            distanceMeters: 0,
            insideGeofence: true,
            isRemote: false,
            isMockLocation: false,
            lateMinutes: 0,
            earlyLeaveMinutes: 0,
            workedMinutes: scheduledWorkMinutes(shift),
            overtimeMinutes: 0,
            source: 'request_correction',
            notes: target.reason.slice(0, 400),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } else if (target.type === 'leave_annual' && isAdmin) {
          const empSnap = await getDoc(doc(db, 'users', target.userId));
          if (empSnap.exists()) {
            const curBal = Number(empSnap.data().leaveBalance ?? 15);
            await updateDoc(doc(db, 'users', target.userId), {
              leaveBalance: Math.max(0, curBal - 1),
              updatedAt: serverTimestamp(),
            });
          }
        }
        await writeAuditLog('requests', status, `${target.type} (${target.startDate}) -> ${status}`);
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `requests/${id}`);
      } catch (wrapped) {
        setDbBanner(wrapped instanceof Error ? wrapped.message : String(wrapped));
      }
    }
  };

  const handleBulkApprove = () => {
    requests
      .filter((r) => r.status === 'pending')
      .forEach((r) => {
        void handleDecideRequest(
          r.id,
          'approved',
          locale === 'mn' ? 'Бөөнөөр зөвшөөрсөн' : 'Bulk approved',
        );
      });
  };

  const handleAddLocation = async (loc: {
    name: string;
    address: string;
    lat: number;
    lng: number;
    radiusMeters: number;
  }) => {
    if (!isStaff || !firebaseUser) return;
    const id = `loc-${Date.now()}`;
    try {
      await setDoc(doc(db, 'locations', id), {
        name: loc.name.slice(0, 120),
        address: loc.address.slice(0, 240),
        lat: loc.lat,
        lng: loc.lng,
        radiusMeters: Math.max(20, Math.min(5000, Math.round(loc.radiusMeters))),
        active: true,
        createdBy: firebaseUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog('locations', 'create', `${loc.name} (${loc.radiusMeters}m)`);
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, `locations/${id}`);
    }
  };

  const handleDeleteLocation = async (id: string) => {
    if (!isStaff || !firebaseUser) return;
    try {
      await deleteDoc(doc(db, 'locations', id));
      await writeAuditLog('locations', 'delete', `Removed location ${id}`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, `locations/${id}`);
      } catch (wrapped) {
        setDbBanner(wrapped instanceof Error ? wrapped.message : String(wrapped));
      }
    }
  };

  const handleSeedDefaultLocations = async () => {
    if (!isStaff || !firebaseUser) return;
    for (const loc of INITIAL_LOCATIONS) {
      await handleAddLocation({
        name: loc.name,
        address: loc.address,
        lat: loc.lat,
        lng: loc.lng,
        radiusMeters: 100,
      });
    }
  };

  const handleAddEmployee = async (
    emp: Omit<Employee, 'id'> & { initialPassword: string },
  ): Promise<{ ok: boolean; message?: string; phone?: string }> => {
    if (!isStaff) return { ok: false, message: 'Admin or manager access required.' };
    // Enforce server rule on client too: managers can strictly create employee accounts only.
    const targetRole: 'employee' | 'manager' | 'finance' | 'admin' = isAdmin
      ? emp.role === 'admin'
        ? 'admin'
        : emp.role === 'manager'
        ? 'manager'
        : emp.role === 'finance'
        ? 'finance'
        : 'employee'
      : 'employee';
    const formattedPhone = formatPhoneDisplay(emp.phone);
    let newUid = '';

    try {
      const secondaryAuth = getSecondaryAuth();
      const cred = await createUserWithEmailAndPassword(
        secondaryAuth,
        phoneToAuthEmail(emp.phone),
        emp.initialPassword,
      );
      newUid = cred.user.uid;
      await signOut(secondaryAuth);
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
      if (code === 'auth/operation-not-allowed') {
        return {
          ok: false,
          message:
            locale === 'mn'
              ? 'Firebase Console -> Authentication -> Sign-in method хэсэгт "Email/Password" идэвхжүүлнэ үү.'
              : 'Enable "Email/Password" in Firebase Console -> Authentication -> Sign-in method first.',
        };
      }
      if (code === 'auth/email-already-in-use') {
        return {
          ok: false,
          message:
            locale === 'mn'
              ? 'Энэ утасны дугаар аль хэдийн бүртгэгдсэн байна.'
              : 'This phone number already has a login account.',
        };
      }
      return { ok: false, message: err instanceof Error ? err.message : String(err) };
    }

    try {
      // Single atomic writeBatch so manager rules (existsAfter + getAfter role == 'employee') succeed.
      const batch = writeBatch(db);
      batch.set(doc(db, 'users', newUid), {
        uid: newUid,
        displayName: emp.fullName.slice(0, 100),
        code: emp.code.slice(0, 32),
        role: targetRole,
        department: emp.department.slice(0, 80),
        position: emp.position.slice(0, 80),
        baseSalary: Math.max(0, Math.min(100000000, emp.baseSalary)),
        allowances: Math.max(0, Math.min(50000000, emp.allowances)),
        remoteAllowed: emp.remoteAllowed,
        leaveBalance: Math.max(0, Math.min(120, emp.leaveBalance)),
        active: emp.active,
        workLocationIds: Array.isArray(emp.workLocationIds)
          ? emp.workLocationIds.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, 30)
          : [],
        ...(emp.shiftId ? { shiftId: emp.shiftId } : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      batch.set(doc(db, 'users', newUid, 'private', 'info'), {
        ownerId: newUid,
        email: '',
        phone: formattedPhone.slice(0, 40),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      if (isAdmin && targetRole === 'admin') {
        batch.set(doc(db, 'admins', newUid), {
          uid: newUid,
          grantedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setEmployeePhones((prev) => ({ ...prev, [newUid]: formattedPhone }));
      await writeAuditLog(
        'users',
        'create',
        `Created ${targetRole} login ${emp.fullName} (${formattedPhone})`,
      );
      return { ok: true, phone: formattedPhone };
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `users/${newUid}`);
      } catch (wrapped) {
        return { ok: false, message: wrapped instanceof Error ? wrapped.message : String(wrapped) };
      }
    }
  };

  const handleUpdateEmployee = async (
    empId: string,
    updates: {
      fullName: string;
      department: string;
      position: string;
      role: 'employee' | 'manager' | 'finance' | 'admin';
      baseSalary: number;
      allowances: number;
      leaveBalance: number;
      remoteAllowed: boolean;
      active: boolean;
      phone: string;
      workLocationIds: string[];
      shiftId: string | null;
    },
  ): Promise<{ ok: boolean; message?: string }> => {
    if (!isAdmin || !firebaseUser) {
      return { ok: false, message: 'Admin access required.' };
    }
    const isSelf = empId === firebaseUser.uid;
    const nextRole: 'employee' | 'manager' | 'finance' | 'admin' = isSelf ? 'admin' : updates.role;
    const nextActive = isSelf ? true : updates.active;
    const nextLocationIds = Array.isArray(updates.workLocationIds)
      ? updates.workLocationIds.filter((x): x is string => typeof x === 'string' && x.length > 0).slice(0, 30)
      : [];
    const formattedPhone = updates.phone.trim() ? formatPhoneDisplay(updates.phone) : '';
    const trimmedName = updates.fullName.trim();
    if (!trimmedName) {
      return {
        ok: false,
        message: locale === 'mn' ? 'Овог, нэрээ оруулна уу.' : 'Full name is required.',
      };
    }

    try {
      const existingTarget = employeeDirectory.find((e) => e.id === empId);
      const userRef = doc(db, 'users', empId);
      // Salaries (baseSalary & allowances) are strictly edited by Finance per Firestore rules.
      await updateDoc(userRef, {
        displayName: trimmedName.slice(0, 100),
        department: updates.department.trim().slice(0, 80),
        position: updates.position.trim().slice(0, 80),
        role: nextRole,
        leaveBalance: Math.max(0, Math.min(120, Number(updates.leaveBalance) || 0)),
        remoteAllowed: Boolean(updates.remoteAllowed),
        active: Boolean(nextActive),
        workLocationIds: nextLocationIds,
        ...(updates.shiftId !== (existingTarget?.shiftId ?? null)
          ? { shiftId: updates.shiftId ?? deleteField() }
          : {}),
        updatedAt: serverTimestamp(),
      });

      const privRef = doc(db, 'users', empId, 'private', 'info');
      const privSnap = await getDoc(privRef);
      if (privSnap.exists()) {
        const curPhone = String(privSnap.data().phone ?? '');
        if (formattedPhone !== curPhone) {
          await updateDoc(privRef, {
            phone: formattedPhone.slice(0, 40),
            updatedAt: serverTimestamp(),
          });
        }
      } else if (formattedPhone) {
        await setDoc(privRef, {
          ownerId: empId,
          email: '',
          phone: formattedPhone.slice(0, 40),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      // Sync /admins/{empId} marker for authoritative role checks
      const adminRef = doc(db, 'admins', empId);
      const adminSnap = await getDoc(adminRef);
      if (nextRole === 'admin' && !adminSnap.exists()) {
        await setDoc(adminRef, {
          uid: empId,
          grantedAt: serverTimestamp(),
        });
      } else if (nextRole !== 'admin' && adminSnap.exists() && !isSelf) {
        await deleteDoc(adminRef);
      }

      if (formattedPhone) {
        setEmployeePhones((prev) => ({ ...prev, [empId]: formattedPhone }));
      }
      if (isSelf) {
        setOwnProfile((prev) =>
          prev
            ? {
                ...prev,
                fullName: trimmedName.slice(0, 100),
                department: updates.department.trim().slice(0, 80),
                position: updates.position.trim().slice(0, 80),
                phone: formattedPhone || prev.phone,
                baseSalary: Math.max(0, Math.min(100000000, Number(updates.baseSalary) || 0)),
                allowances: Math.max(0, Math.min(50000000, Number(updates.allowances) || 0)),
                leaveBalance: Math.max(0, Math.min(120, Number(updates.leaveBalance) || 0)),
                remoteAllowed: Boolean(updates.remoteAllowed),
                workLocationIds: nextLocationIds,
                shiftId: updates.shiftId,
              }
            : prev,
        );
      }
      await writeAuditLog(
        'users',
        'update',
        `Updated ${trimmedName} (role: ${existingTarget?.role ?? '?'} -> ${nextRole}, active: ${nextActive})`,
      );
      return { ok: true };
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `users/${empId}`);
      } catch (wrapped) {
        return { ok: false, message: wrapped instanceof Error ? wrapped.message : String(wrapped) };
      }
    }
  };

  const handleImportSalaries = async (
    updates: SalaryImportRow[],
  ): Promise<{ ok: boolean; updated: number; message?: string }> => {
    if (!isFinance || !firebaseUser) {
      return {
        ok: false,
        updated: 0,
        message:
          locale === 'mn'
            ? 'Зөвхөн Санхүүгийн эрхтэй хэрэглэгч цалин шинэчлэх боломжтой.'
            : 'Only Finance accounts can modify salary values.',
      };
    }
    const valid = updates.filter((u) => u.changed && u.empId);
    if (valid.length === 0) return { ok: true, updated: 0 };

    try {
      const chunkSize = 400;
      for (let i = 0; i < valid.length; i += chunkSize) {
        const batch = writeBatch(db);
        for (const item of valid.slice(i, i + chunkSize)) {
          batch.update(doc(db, 'users', item.empId), {
            baseSalary: Math.max(0, Math.min(100000000, Math.round(item.newBaseSalary))),
            allowances: Math.max(0, Math.min(50000000, Math.round(item.newAllowances))),
            updatedAt: serverTimestamp(),
          });
        }
        await batch.commit();
      }
      const selfUpdate = valid.find((u) => u.empId === firebaseUser.uid);
      if (selfUpdate) {
        setOwnProfile((prev) =>
          prev
            ? {
                ...prev,
                baseSalary: Math.max(0, Math.min(100000000, Math.round(selfUpdate.newBaseSalary))),
                allowances: Math.max(0, Math.min(50000000, Math.round(selfUpdate.newAllowances))),
              }
            : prev,
        );
      }
      await writeAuditLog(
        'payroll',
        'import',
        `Imported Excel salary updates for ${valid.length} employee(s)`,
      );
      return { ok: true, updated: valid.length };
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, 'users (salary import)');
      } catch (wrapped) {
        return {
          ok: false,
          updated: 0,
          message: wrapped instanceof Error ? wrapped.message : String(wrapped),
        };
      }
    }
  };

  const handleToggleRemote = async (empId: string) => {
    if (!isAdmin) return;
    const target = employeeDirectory.find((e) => e.id === empId);
    if (!target) return;
    try {
      await updateDoc(doc(db, 'users', empId), {
        remoteAllowed: !target.remoteAllowed,
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog(
        'users',
        'update',
        `${target.fullName}: remoteAllowed -> ${!target.remoteAllowed}`,
      );
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.UPDATE, `users/${empId}`);
      } catch (wrapped) {
        setDbBanner(wrapped instanceof Error ? wrapped.message : String(wrapped));
      }
    }
  };

  const handlePostAnnouncement = async (title: string, body: string) => {
    if (!isStaff || !firebaseUser) return;
    const id = `ann-${Date.now()}`;
    try {
      await setDoc(doc(db, 'announcements', id), {
        title: title.slice(0, 120),
        body: body.slice(0, 1000),
        authorId: firebaseUser.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `announcements/${id}`);
      } catch (wrapped) {
        setDbBanner(wrapped instanceof Error ? wrapped.message : String(wrapped));
      }
    }
  };

  const handleUpdateSettings = async (next: OrgSettings) => {
    setSettings(next);
    if (!isAdmin) return;
    try {
      await setDoc(doc(db, 'settings', 'org'), {
        orgName: next.orgName.slice(0, 120),
        timezone: next.timezone.slice(0, 64),
        graceMinutes: Math.max(0, Math.min(180, next.graceMinutes)),
        overtimeMultiplier: Math.max(1, Math.min(5, next.overtimeMultiplier)),
        selfieRequired: next.selfieRequired,
        geofenceStrict: next.geofenceStrict,
        lateDeductPerMin: Math.max(0, Math.min(100000, next.lateDeductPerMin)),
        standardMonthlyHours: Math.max(1, Math.min(300, next.standardMonthlyHours)),
        socialInsuranceRate: Math.max(0, Math.min(0.5, next.socialInsuranceRate)),
        incomeTaxRate: Math.max(0, Math.min(0.5, next.incomeTaxRate)),
        personalTaxCredit: Math.max(0, Math.min(1000000, next.personalTaxCredit)),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, 'settings/org');
      } catch (wrapped) {
        setDbBanner(wrapped instanceof Error ? wrapped.message : String(wrapped));
      }
    }
  };

  const handleManualAddRecord = async (userId: string, workDate: string, note: string) => {
    if (!isStaff || !firebaseUser || !workDate) return;
    const emp = employeeDirectory.find((e) => e.id === userId);
    const id = `att-man-${Date.now()}`;
    const baseLoc = locations[0];
    const shift = findShift(INITIAL_SHIFTS, emp?.shiftId) ?? INITIAL_SHIFTS[0];
    const { startMs, endMs } = shiftBounds(workDate, shift);
    try {
      await setDoc(doc(db, 'attendance', id), {
        userId,
        employeeName: (emp?.fullName ?? userId).slice(0, 100),
        workDate,
        clockInIso: new Date(startMs).toISOString(),
        clockOutIso: new Date(endMs).toISOString(),
        inLat: baseLoc?.lat ?? 47.9185,
        inLng: baseLoc?.lng ?? 106.9176,
        distanceMeters: 0,
        insideGeofence: true,
        isRemote: false,
        isMockLocation: false,
        lateMinutes: 0,
        earlyLeaveMinutes: 0,
        workedMinutes: scheduledWorkMinutes(shift),
        overtimeMinutes: 0,
        source: 'admin_manual',
        notes: note.slice(0, 400),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
      await writeAuditLog('attendance', 'insert', `${emp?.fullName ?? userId} (${workDate}): ${note}`);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, `attendance/${id}`);
      } catch (wrapped) {
        setDbBanner(wrapped instanceof Error ? wrapped.message : String(wrapped));
      }
    }
  };

  const handleChangeOwnPassword = async (e: FormEvent) => {
    e.preventDefault();
    if (!firebaseUser) return;
    setPassFeedback(null);
    if (newPassword.length < 6) {
      setPassFeedback({
        text: locale === 'mn' ? 'Нууц үг дор хаяж 6 тэмдэгт байх ёстой.' : 'Password must be at least 6 characters.',
        error: true,
      });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPassFeedback({
        text: locale === 'mn' ? 'Нууц үг таарахгүй байна.' : 'Passwords do not match.',
        error: true,
      });
      return;
    }
    setPassBusy(true);
    try {
      await updatePassword(firebaseUser, newPassword);
      setNewPassword('');
      setConfirmPassword('');
      setPassFeedback({
        text: locale === 'mn' ? 'Нууц үг амжилттай солигдлоо.' : 'Password updated successfully.',
        error: false,
      });
    } catch (err) {
      const code =
        err && typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code) : '';
      setPassFeedback({
        text:
          code === 'auth/requires-recent-login'
            ? locale === 'mn'
              ? 'Гарч дахин нэвтэрсний дараа нууц үгээ солино уу.'
              : 'Please sign out and sign in again before changing your password.'
            : err instanceof Error
            ? err.message
            : 'Could not update password.',
        error: true,
      });
    } finally {
      setPassBusy(false);
    }
  };

  const handleQuickExportCsv = () => {
    downloadCsv('bgc_time_attendance.csv', [
      ['Date', 'Code', 'Employee', 'Department', 'Clock In', 'Clock Out', 'Worked Hours', 'Late Mins', 'Remote', 'Source'],
      ...records.map((r) => {
        const emp = employeeDirectory.find((e) => e.id === r.userId);
        return [
          r.workDate,
          emp?.code ?? '',
          emp?.fullName ?? r.userId,
          emp?.department ?? '',
          formatUbTime(r.clockInUtc),
          r.clockOutUtc ? formatUbTime(r.clockOutUtc) : 'Open',
          (r.workedMinutes / 60).toFixed(2),
          r.lateMinutes,
          r.isRemote ? 'Yes' : 'No',
          r.source,
        ];
      }),
    ]);
  };

  if (!authReady) {
    return (
      <div className="large-text min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
        {locale === 'mn' ? 'Ачаалж байна...' : 'Loading BGC Time...'}
      </div>
    );
  }

  if (!firebaseUser || bootstrapInProgressRef.current) {
    return (
      <>
        {patrol.unclaimed && (
          <div role="status" className="px-5 py-4 bg-blue-700 text-white text-lg font-medium text-center">
            {locale === 'mn'
              ? 'Шалгах цэг уншигдлаа. Бүртгэхийн тулд 10 минутын дотор нэвтэрнэ үү.'
              : 'Checkpoint read. Sign in within 10 minutes to register it.'}
          </div>
        )}
        <LoginGate
          locale={locale}
          dark={dark}
          externalError={loginExternalError}
          onClearExternalError={() => setLoginExternalError(null)}
          onToggleLocale={setLocale}
          onToggleDark={() => setDark((d) => !d)}
          onBootstrapStart={() => {
            bootstrapInProgressRef.current = true;
          }}
          onBootstrapComplete={(ok) => {
            bootstrapInProgressRef.current = false;
            if (ok) {
              setProfileTrigger((n) => n + 1);
            }
          }}
        />
      </>
    );
  }

  const roleLabel =
    userRole === 'admin'
      ? locale === 'mn' ? 'Админ' : 'Admin'
      : userRole === 'manager'
      ? locale === 'mn' ? 'Менежер' : 'Manager'
      : userRole === 'finance'
      ? locale === 'mn' ? 'Санхүү' : 'Finance'
      : locale === 'mn' ? 'Ажилтан' : 'Employee';

  const navLinks: { id: MainView; label: string }[] = [
    { id: 'clock', label: t.navClock },
    { id: 'patrol', label: t.navPatrol },
    { id: 'history', label: t.navHistory },
    { id: 'requests', label: t.navRequests },
    { id: 'payroll', label: t.navPayroll },
    ...(canViewDirectory
      ? [
          {
            id: 'admin' as const,
            label: isFinance ? (locale === 'mn' ? 'Цалин / Санхүү' : 'Finance') : t.navAdmin,
          },
        ]
      : []),
  ];

  const activeView: MainView = view === 'admin' && !canViewDirectory ? 'clock' : view;

  return (
    <div
      className={`min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 ${
        activeView === 'admin' ? '' : 'large-text'
      }`}
    >
      {/* Strict 3-zone Top Bar Contract */}
      <header className="sticky top-0 z-30 bg-white/90 dark:bg-slate-900/90 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 no-print">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <button
            onClick={() => setView(canViewDirectory ? 'admin' : 'clock')}
            className="text-xl font-bold tracking-tight text-blue-600 dark:text-blue-400 whitespace-nowrap shrink-0"
          >
            {t.brand}
          </button>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {navLinks.map((link) => (
              <button
                key={link.id}
                onClick={() => setView(link.id)}
                className={`whitespace-nowrap shrink-0 transition-colors border-b-2 py-5 -mb-[1px] ${
                  activeView === link.id
                    ? 'border-blue-600 text-slate-900 dark:text-white'
                    : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {link.label}
              </button>
            ))}
          </nav>

          <button
            onClick={handleQuickExportCsv}
            className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            {t.exportCsv}
          </button>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-8 space-y-6 pb-24 md:pb-12">
        {/* Workspace Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-4 no-print">
          <div className="md:flex-1 min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
              {settings.orgName}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono-num">
              {currentEmployee.fullName} · {roleLabel} · {displayIdentifier(firebaseUser, ownProfile?.phone)}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => setShowMenu((prev) => !prev)}
                aria-label={locale === 'mn' ? 'Цэс' : 'Menu'}
                aria-haspopup="menu"
                aria-expanded={showMenu}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <Menu className="w-4 h-4" />
              </button>

              {showMenu && (
                <div
                  role="menu"
                  className="absolute left-0 md:left-auto md:right-0 mt-2 w-60 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shadow-lg py-1.5 z-40"
                >
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowMenu(false);
                      setShowAccountModal(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors text-left"
                  >
                    <UserCircle2 className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                    {locale === 'mn' ? 'Миний бүртгэл' : 'Account'}
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowMenu(false);
                      setPassFeedback(null);
                      setShowPassModal(true);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors text-left"
                  >
                    <KeyRound className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                    {locale === 'mn' ? 'Нууц үг' : 'Password'}
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowMenu(false);
                      setNotifPermission(getBrowserNotificationPermission());
                      setNotifFeedback(null);
                      setShowNotifModal(true);
                    }}
                    className="w-full flex items-center justify-between gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors text-left"
                  >
                    <span className="flex items-center gap-2.5">
                      {notifEnabled && notifPermission === 'granted' ? (
                        <Bell className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <BellOff className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                      )}
                      {locale === 'mn' ? 'Мэдэгдэл' : 'Notifications'}
                    </span>
                    {notifEnabled && notifPermission === 'granted' && (
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                    )}
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setDark((d) => !d);
                      setShowMenu(false);
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors text-left"
                  >
                    {dark ? (
                      <Sun className="w-4 h-4 text-amber-500" />
                    ) : (
                      <Moon className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                    )}
                    {dark ? t.light : t.dark}
                  </button>

                  <div className="my-1 border-t border-slate-100 dark:border-slate-800" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setShowMenu(false);
                      void endSessionAndSignOut();
                    }}
                    className="w-full flex items-center gap-2.5 px-3.5 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors text-left"
                  >
                    <LogOut className="w-4 h-4" />
                    {locale === 'mn' ? 'Гарах' : 'Sign out'}
                  </button>
                </div>
              )}
            </div>

            <div className="flex items-center p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg">
              {(['mn', 'en'] as const).map((code) => (
                <button
                  key={code}
                  onClick={() => setLocale(code)}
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
          </div>
        </div>

        {idleWarningSec !== null && (
          <div className="px-4 py-3 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-xs text-amber-800 dark:text-amber-200 flex items-center justify-between gap-3">
            <span>
              {locale === 'mn'
                ? `Идэвхгүй байгаа тул ${idleWarningSec} секундийн дараа автоматаар гарна.`
                : `You will be signed out in ${idleWarningSec}s due to inactivity.`}
            </span>
            <button
              type="button"
              onClick={() => {
                const now = Date.now();
                lastActivityRef.current = now;
                sessionDirtyRef.current = true;
                setIdleWarningSec(null);
                try {
                  localStorage.setItem(LAST_ACTIVITY_KEY, String(now));
                } catch {
                  // Ignore storage errors
                }
              }}
              className="underline shrink-0 font-semibold"
            >
              {locale === 'mn' ? 'Үргэлжлүүлэх' : 'Stay signed in'}
            </button>
          </div>
        )}

        {notifBanner && (
          <div className="px-4 py-3 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-xs text-blue-900 dark:text-blue-100 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Bell className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0 mt-0.5" />
              <div>
                <div className="font-semibold">{notifBanner.title}</div>
                <div className="text-blue-800/80 dark:text-blue-200/80">{notifBanner.body}</div>
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => {
                  setView('clock');
                  setNotifBanner(null);
                }}
                className="px-3 py-1 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-semibold"
              >
                {locale === 'mn' ? 'Ирц бүртгэх' : 'Clock in'}
              </button>
              <button
                type="button"
                onClick={() => setNotifBanner(null)}
                className="underline font-medium"
              >
                {locale === 'mn' ? 'Хаах' : 'Dismiss'}
              </button>
            </div>
          </div>
        )}

        {patrol.pending > 0 && (
          <div role="status" className="px-5 py-4 rounded-xl bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 text-lg text-blue-900 dark:text-blue-100">
            {locale === 'mn'
              ? `Шалгах цэгийн бүртгэл илгээж байна: ${patrol.pending}. Интернетгүй бол утсанд хадгалагдана.`
              : `Sending checkpoint scans: ${patrol.pending}. They stay on this phone until there is a connection.`}
          </div>
        )}

        {patrol.notice && (
          <div
            role="status"
            className={`px-5 py-4 rounded-xl border text-lg font-medium flex items-center justify-between gap-3 ${
              patrol.notice.kind === 'saved'
                ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-100'
                : 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-900 dark:text-rose-100'
            }`}
          >
            <span>
              {patrol.notice.kind === 'saved'
                ? `${locale === 'mn' ? 'Бүртгэгдлээ' : 'Checkpoint registered'}: ${patrol.notice.checkpointName}`
                : patrol.notice.kind === 'expired'
                ? locale === 'mn'
                  ? 'Нэвтрэхээс өмнөх уншилт хүчингүй болсон. Шошгыг дахин уншуулна уу.'
                  : 'The tag was read too long before sign-in. Please scan it again.'
                : locale === 'mn'
                ? 'Энэ шошго бүртгэлгүй эсвэл хаагдсан байна. Менежертээ хэлнэ үү.'
                : 'This tag is not registered or was switched off. Tell your manager.'}
            </span>
            <button onClick={patrol.clearNotice} className="underline shrink-0">
              {locale === 'mn' ? 'Хаах' : 'Dismiss'}
            </button>
          </div>
        )}

        {dbBanner && (
          <div className="px-4 py-3 rounded-xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs text-rose-800 dark:text-rose-200 break-words flex items-center justify-between gap-3">
            <span>{dbBanner}</span>
            <button
              onClick={() => setDbBanner(null)}
              className="underline shrink-0 font-medium"
            >
              {locale === 'mn' ? 'Хаах' : 'Dismiss'}
            </button>
          </div>
        )}

        {isStaff && (
          <CheckinAlerts
            locale={locale}
            board={checkinBoard}
            onHandle={(id) =>
              checkinBoard.handle(id, firebaseUser.uid, currentEmployee.fullName)
            }
          />
        )}

        {!profileReady ? (
          <div className="py-12 text-center text-sm text-slate-500 dark:text-slate-400">
            {locale === 'mn' ? 'Мэдээлэл ачаалж байна...' : 'Loading your workspace...'}
          </div>
        ) : (
          <>
            {activeView === 'clock' &&
              openShift &&
              !openShift.pendingSync &&
              isGuard && (
                <GuardCheckin
                  key={`${openShift.id}-${liveDataEpoch}`}
                  locale={locale}
                  userId={firebaseUser.uid}
                  employeeName={currentEmployee.fullName}
                  orgName={settings.orgName}
                  record={openShift}
                  shift={assignedShift}
                  keepSignedIn={keepSignedIn}
                  onLoadError={(err) => {
                    if (!recoverLiveData(err, liveDataEpoch)) console.error('Check-ins:', err);
                  }}
                />
              )}

            {activeView === 'clock' && (
              <ClockView
                locale={locale}
                employee={currentEmployee}
                shift={activeShift}
                locations={locations}
                settings={settings}
                records={records}
                isOffline={isOffline}
                onToggleOffline={handleToggleOffline}
                onSyncNow={() => void syncOfflineQueue()}
                onClockIn={handleClockIn}
                onClockOut={handleClockOut}
              />
            )}

            {activeView === 'patrol' && (
              <PatrolView
                locale={locale}
                employee={currentEmployee}
                userId={firebaseUser.uid}
                locations={locations}
                patrol={patrol}
                liveDataEpoch={liveDataEpoch}
                recoverLiveData={recoverLiveData}
              />
            )}

            {activeView === 'history' && (
              <HistoryView locale={locale} employee={currentEmployee} records={records} />
            )}

            {activeView === 'requests' && (
              <RequestsView
                locale={locale}
                employee={currentEmployee}
                requests={requests}
                announcements={announcements}
                onSubmitRequest={(r) => void handleSubmitRequest(r)}
                onCancelRequest={(id) => void handleCancelRequest(id)}
              />
            )}

            {activeView === 'payroll' && (
              <EmployeePayrollView
                locale={locale}
                employee={currentEmployee}
                records={records}
                settings={settings}
              />
            )}

            {activeView === 'admin' && canViewDirectory && (
              <AdminDashboard
                checkinBoard={
                  isStaff ? <CheckinBoard locale={locale} board={checkinBoard} /> : undefined
                }
                locale={locale}
                isAdmin={isAdmin}
                userRole={userRole}
                currentUserId={firebaseUser.uid}
                employees={employeeDirectory}
                records={records}
                requests={requests}
                locations={locations}
                shifts={INITIAL_SHIFTS}
                announcements={announcements}
                auditLogs={auditLogs}
                settings={settings}
                onAddEmployee={handleAddEmployee}
                onUpdateEmployee={handleUpdateEmployee}
                onImportSalaries={handleImportSalaries}
                onToggleRemote={(empId) => void handleToggleRemote(empId)}
                onDecideRequest={(id, status, comment) =>
                  void handleDecideRequest(id, status, comment)
                }
                onBulkApprove={handleBulkApprove}
                onPostAnnouncement={(title, body) => void handlePostAnnouncement(title, body)}
                onUpdateSettings={(next) => void handleUpdateSettings(next)}
                onManualAddRecord={(userId, workDate, note) =>
                  void handleManualAddRecord(userId, workDate, note)
                }
                onAddLocation={handleAddLocation}
                onDeleteLocation={handleDeleteLocation}
                onSeedDefaultLocations={handleSeedDefaultLocations}
                onAudit={writeAuditLog}
              />
            )}
          </>
        )}
      </main>

      {/* Account Information Modal */}
      {showAccountModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4 no-print"
          onClick={() => setShowAccountModal(false)}
        >
          <div
            className="w-full max-w-md max-h-full overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-5 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-full bg-blue-600/10 dark:bg-blue-500/20 text-blue-600 dark:text-blue-400 flex items-center justify-center shrink-0">
                  <UserCircle2 className="w-6 h-6" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-base font-semibold text-slate-900 dark:text-white truncate">
                    {currentEmployee.fullName}
                  </h2>
                  <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                    {displayIdentifier(firebaseUser, ownProfile?.phone)}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setShowAccountModal(false)}
                aria-label="Close"
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {[
                {
                  label: locale === 'mn' ? 'Эрхийн түвшин' : 'Role',
                  value: roleLabel,
                },
                {
                  label: locale === 'mn' ? 'Ажилтны код' : 'Employee code',
                  value: currentEmployee.code,
                  mono: true,
                },
                {
                  label: locale === 'mn' ? 'Утасны дугаар' : 'Login phone',
                  value: displayIdentifier(firebaseUser, ownProfile?.phone),
                  mono: true,
                },
                {
                  label: locale === 'mn' ? 'Хэлтэс' : 'Department',
                  value: currentEmployee.department,
                },
                {
                  label: locale === 'mn' ? 'Албан тушаал' : 'Position',
                  value: currentEmployee.position,
                },
                {
                  label: locale === 'mn' ? 'Ажиллах байршил' : 'Work locations',
                  value: (() => {
                    const ids = currentEmployee.workLocationIds;
                    if (!ids || ids.length === 0) {
                      return locale === 'mn' ? 'Бүх байршил' : 'All locations';
                    }
                    const names = locations.filter((l) => ids.includes(l.id)).map((l) => l.name);
                    return names.length > 0
                      ? names.join(', ')
                      : locale === 'mn' ? 'Бүх байршил' : 'All locations';
                  })(),
                },
                {
                  label: locale === 'mn' ? 'Үндсэн цалин' : 'Base salary',
                  value: formatMnt(currentEmployee.baseSalary),
                  mono: true,
                },
                {
                  label: locale === 'mn' ? 'Нэмэгдэл' : 'Allowances',
                  value: formatMnt(currentEmployee.allowances),
                  mono: true,
                },
                {
                  label: locale === 'mn' ? 'Ээлжийн амралтын үлдэгдэл' : 'Leave balance',
                  value: `${currentEmployee.leaveBalance} ${locale === 'mn' ? 'өдөр' : 'days'}`,
                  mono: true,
                },
                {
                  label: locale === 'mn' ? 'Зайнаас бүртгүүлэх' : 'Remote clock-in',
                  value: currentEmployee.remoteAllowed
                    ? locale === 'mn' ? 'Зөвшөөрсөн' : 'Allowed'
                    : locale === 'mn' ? 'Зөвхөн оффис' : 'Office only',
                },
                {
                  label: locale === 'mn' ? 'Төлөв' : 'Status',
                  value: currentEmployee.active
                    ? locale === 'mn' ? 'Идэвхтэй' : 'Active'
                    : locale === 'mn' ? 'Идэвхгүй' : 'Inactive',
                },
              ].map((row) => (
                <div key={row.label} className="flex items-center justify-between gap-4 px-3.5 py-2.5">
                  <span className="text-slate-500 dark:text-slate-400">{row.label}</span>
                  <span
                    className={`font-medium text-slate-900 dark:text-white text-right ${
                      row.mono ? 'font-mono-num' : ''
                    }`}
                  >
                    {row.value}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                onClick={() => {
                  setShowAccountModal(false);
                  setPassFeedback(null);
                  setShowPassModal(true);
                }}
                className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-10 py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
              >
                <KeyRound className="w-3.5 h-3.5 shrink-0" />
                {locale === 'mn' ? 'Нууц үг солих' : 'Change password'}
              </button>
              <button
                onClick={() => {
                  setShowAccountModal(false);
                  void endSessionAndSignOut();
                }}
                className="flex-1 inline-flex items-center justify-center gap-1.5 min-h-10 py-2 px-3 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-semibold transition-colors"
              >
                <LogOut className="w-3.5 h-3.5 shrink-0" />
                {locale === 'mn' ? 'Гарах / Өөр эрхээр' : 'Sign out / Switch'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Change Password Modal */}
      {showPassModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4 no-print">
          <div className="w-full max-w-sm max-h-full overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                {locale === 'mn' ? 'Нууц үг солих' : 'Change password'}
              </h2>
              <button
                onClick={() => setShowPassModal(false)}
                aria-label="Close"
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {passFeedback && (
              <div
                className={`px-3 py-2 rounded-xl text-xs border ${
                  passFeedback.error
                    ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200'
                    : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-200'
                }`}
              >
                {passFeedback.text}
              </div>
            )}
            <form onSubmit={handleChangeOwnPassword} className="space-y-3">
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  {locale === 'mn' ? 'Шинэ нууц үг' : 'New password'}
                </label>
                <input
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  required
                  minLength={6}
                  className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-500 mb-1">
                  {locale === 'mn' ? 'Нууц үг давтах' : 'Confirm password'}
                </label>
                <input
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  required
                  minLength={6}
                  className="w-full h-10 rounded-xl border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-sm"
                />
              </div>
              <button
                type="submit"
                disabled={passBusy}
                className="w-full h-10 rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white text-sm font-semibold"
              >
                {passBusy
                  ? locale === 'mn' ? 'Хадгалж байна...' : 'Updating...'
                  : locale === 'mn' ? 'Хадгалах' : 'Update password'}
              </button>
            </form>
          </div>
        </div>
      )}

      {showNotifModal && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm flex items-center justify-center p-4 no-print"
          onClick={() => setShowNotifModal(false)}
        >
          <div
            className="w-full max-w-sm max-h-full overflow-y-auto bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                <Bell className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                {locale === 'mn' ? 'Ажлын цагийн мэдэгдэл' : 'Work Start Notifications'}
              </h2>
              <button
                onClick={() => setShowNotifModal(false)}
                aria-label="Close"
                className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2 text-xs">
              <div className="flex justify-between">
                <span className="text-slate-500">{locale === 'mn' ? 'Төлөв' : 'Status'}</span>
                <span
                  className={`font-semibold ${
                    notifEnabled && notifPermission === 'granted'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : notifPermission === 'denied'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {notifPermission === 'unsupported'
                    ? locale === 'mn' ? 'Дэмжихгүй' : 'Unsupported'
                    : notifPermission === 'denied'
                    ? locale === 'mn' ? 'Блоклогдсон' : 'Blocked'
                    : notifEnabled && notifPermission === 'granted'
                    ? locale === 'mn' ? 'Идэвхтэй' : 'Enabled'
                    : locale === 'mn' ? 'Идэвхгүй' : 'Off'}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{locale === 'mn' ? 'Ээлж эхлэх' : 'Shift starts'}</span>
                <span className="font-mono-num font-semibold text-slate-900 dark:text-white">
                  {activeShift.startTime} (UB)
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{locale === 'mn' ? '5 мин өмнө' : '5 min before'}</span>
                <span className="font-mono-num text-blue-600 dark:text-blue-400 font-semibold">
                  {shiftTimeOffsetLabel(activeShift.startTime, -5)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">{locale === 'mn' ? '5 мин дараа' : '5 min after'}</span>
                <span className="font-mono-num text-amber-600 dark:text-amber-400 font-semibold">
                  {shiftTimeOffsetLabel(activeShift.startTime, 5)}
                </span>
              </div>
            </div>

            {notifFeedback && (
              <div
                className={`px-3 py-2 rounded-xl text-xs border ${
                  notifFeedback.error
                    ? 'bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-200'
                    : 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-200'
                }`}
              >
                {notifFeedback.text}
              </div>
            )}

            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {locale === 'mn'
                ? 'Өдөр бүрийн ирц бүртгүүлээгүй үед дээрх цагуудад хөтчийн мэдэгдэл илгээнэ. Цагийн мэдэгдлийг авахын тулд хөтчийн цонх нээлттэй байх шаардлагатай.'
                : 'Reminders fire on the times above only if you have not clocked in yet that day. Keep the browser tab open for scheduled client-side notifications.'}
            </p>

            <div className="flex flex-col gap-2">
              <button
                type="button"
                disabled={notifBusy}
                onClick={() => void handleToggleNotifications()}
                className={`w-full h-10 rounded-xl text-sm font-semibold transition-colors disabled:opacity-60 ${
                  notifEnabled && notifPermission === 'granted'
                    ? 'border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800'
                    : 'bg-blue-600 hover:bg-blue-700 text-white'
                }`}
              >
                {notifBusy
                  ? locale === 'mn' ? 'Түр хүлээнэ үү...' : 'Please wait...'
                  : notifEnabled && notifPermission === 'granted'
                  ? locale === 'mn' ? 'Мэдэгдэл унтраах' : 'Disable Notifications'
                  : locale === 'mn' ? 'Мэдэгдэл идэвхжүүлэх' : 'Enable Browser Notifications'}
              </button>
              <button
                type="button"
                onClick={() => void handleTestNotification()}
                className="w-full h-10 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 dark:hover:bg-blue-900/50 text-blue-700 dark:text-blue-300 text-xs font-semibold transition-colors"
              >
                {locale === 'mn' ? 'Туршилтын мэдэгдэл илгээх' : 'Send Test Notification'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Mobile Bottom Tab Bar */}
      <nav
        className={`md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 grid ${
          canViewDirectory ? 'grid-cols-6' : 'grid-cols-5'
        } h-16 no-print`}
      >
        {navLinks.map((link) => (
          <button
            key={link.id}
            onClick={() => setView(link.id)}
            className={`flex items-center justify-center px-1 text-[15px] leading-tight font-semibold transition-colors ${
              activeView === link.id
                ? 'text-blue-600 dark:text-blue-400'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {link.label}
          </button>
        ))}
      </nav>
    </div>
  );
}
