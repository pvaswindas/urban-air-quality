import {
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react';
import { getApps, initializeApp } from 'firebase/app';
import {
  type Auth,
  GoogleAuthProvider,
  type User,
  getAuth,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
} from 'firebase/auth';
import { fetchAuthConfig, migrateGuestToAccount } from './api';
import { getOrCreateUserId, rotateUserId } from './profile';

interface AuthContextValue {
  isAuthEnabled: boolean;
  isAuthenticated: boolean;
  isAuthLoading: boolean;
  authReady: boolean;
  contactEmail: string;
  userDisplayName: string | null;
  userPhotoUrl: string | null;
  activeUserId: string;
  guestId: string;
  authError: string;
  getAuthHeaders: () => Promise<Record<string, string>>;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

interface AuthProviderProps {
  children: ReactNode;
}

/**
 * Provides Firebase Google Sign-In, runtime public config, and Guest Mode identity.
 */
export function AuthProvider({ children }: AuthProviderProps): JSX.Element {
  const [guestId, setGuestId] = useState<string>(() => getOrCreateUserId());
  const [firebaseAuth, setFirebaseAuth] = useState<Auth | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [isAuthEnabled, setIsAuthEnabled] = useState<boolean>(false);
  const [isAuthLoading, setIsAuthLoading] = useState<boolean>(true);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [contactEmail, setContactEmail] = useState<string>('');
  const [authError, setAuthError] = useState<string>('');

  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;

    const init = async (): Promise<void> => {
      try {
        const cfg = await fetchAuthConfig(controller.signal);
        if (cancelled || controller.signal.aborted) {
          return;
        }
        setContactEmail((cfg.contact_email ?? '').trim());
        if (!cfg.enabled) {
          setIsAuthEnabled(false);
          setIsAuthLoading(false);
          setAuthReady(true);
          return;
        }

        const app =
          getApps().length > 0
            ? getApps()[0]
            : initializeApp({
                apiKey: cfg.api_key,
                authDomain: cfg.auth_domain,
                projectId: cfg.project_id,
                appId: cfg.app_id,
              });

        const auth = getAuth(app);
        if (cancelled) {
          return;
        }
        setFirebaseAuth(auth);
        setIsAuthEnabled(true);

        unsubscribe = onAuthStateChanged(auth, (user) => {
          if (cancelled) {
            return;
          }
          setFirebaseUser(user);
          setIsAuthLoading(false);
          setAuthReady(true);
        });
      } catch {
        if (!cancelled && !controller.signal.aborted) {
          setIsAuthEnabled(false);
          setIsAuthLoading(false);
          setAuthReady(true);
        }
      }
    };

    void init();

    return () => {
      cancelled = true;
      controller.abort();
      if (unsubscribe !== undefined) {
        unsubscribe();
      }
    };
  }, []);

  const getAuthHeaders = useCallback(async (): Promise<
    Record<string, string>
  > => {
    if (firebaseUser !== null) {
      const token = await firebaseUser.getIdToken();
      return { Authorization: `Bearer ${token}` };
    }
    return { 'X-Guest-ID': guestId };
  }, [firebaseUser, guestId]);

  const signInWithGoogle = useCallback(async (): Promise<void> => {
    if (firebaseAuth === null) {
      return;
    }
    setAuthError('');
    try {
      const provider = new GoogleAuthProvider();
      const credential = await signInWithPopup(firebaseAuth, provider);
      const token = await credential.user.getIdToken();
      await migrateGuestToAccount(token, guestId)
        .then(() => {
          setGuestId(rotateUserId());
        })
        .catch(() => {
          // Non-fatal if guest had no data yet.
        });
    } catch (err: unknown) {
      console.error('Google sign-in failed:', err);
      setAuthError(
        err instanceof Error
          ? err.message
          : 'Sign-in could not be completed. Please try again.',
      );
    }
  }, [firebaseAuth, guestId]);

  const signOutUser = useCallback(async (): Promise<void> => {
    if (firebaseAuth === null) {
      return;
    }
    setAuthError('');
    await signOut(firebaseAuth);
    setGuestId(rotateUserId());
  }, [firebaseAuth]);

  const activeUserId =
    firebaseUser !== null ? firebaseUser.uid : `guest_${guestId}`;

  return (
    <AuthContext.Provider
      value={{
        isAuthEnabled,
        isAuthenticated: firebaseUser !== null,
        isAuthLoading,
        authReady,
        contactEmail,
        userDisplayName: firebaseUser?.displayName ?? null,
        userPhotoUrl: firebaseUser?.photoURL ?? null,
        activeUserId,
        guestId,
        authError,
        getAuthHeaders,
        signInWithGoogle,
        signOutUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

/**
 * Hook to access Firebase Auth and Guest Mode state.
 */
export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (ctx === null) {
    throw new Error('useAuth must be used inside an AuthProvider.');
  }
  return ctx;
}
