import {
  createContext,
  lazy,
  Suspense,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import { useAuthContext } from '../../contexts/AuthContext.jsx';
import { useTenant } from '../../hooks/useTenant.js';
import { useToast } from '../../components/ToastProvider.jsx';
import {
  clearTourState,
  resolveTourSteps,
  saveTourState,
  tourCompletionMessage,
  TOUR_VERSION,
} from '../onboarding/tour.js';

const GuidedTour = lazy(() => import('../onboarding/GuidedTour.jsx'));
const HelpCentre = lazy(() => import('../help/HelpCentre.jsx'));
const PreferencesCentre = lazy(() => import('../preferences/PreferencesCentre.jsx'));

const AssistContext = createContext({
  startTour: () => {},
  restartTour: () => {},
  openHelp: () => {},
  closeHelp: () => {},
  openPreferences: () => {},
  closePreferences: () => {},
  helpOpen: false,
  preferencesOpen: false,
  tourActive: false,
});

function targetIsVisible(selector) {
  if (typeof document === 'undefined') return false;
  const element = document.querySelector(selector);
  if (!element) return false;
  const style = getComputedStyle(element);
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const rect = element.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0;
}

/**
 * Coordinates the guided tour, help centre and preferences centre. Dialogs
 * are loaded lazily so they stay out of the initial bundle.
 */
export function AssistProvider({ children }) {
  const { can, user } = useAuthContext();
  const { slug, usingMocks } = useTenant();
  const toast = useToast();
  const mode = usingMocks ? 'demo' : 'live';
  const userKey = user?.id || user?.email || 'anonymous';
  const scope = useMemo(() => ({ tenantSlug: slug, userKey, mode }), [slug, userKey, mode]);

  const [tour, setTour] = useState(null);
  const [helpOpen, setHelpOpen] = useState(false);
  const [preferencesOpen, setPreferencesOpen] = useState(false);

  // Drop unauthorized tour steps immediately if user or permissions change mid-tour.
  useEffect(() => {
    setTour((current) => {
      if (!current) return null;
      const permitted = current.steps.filter((step) => !step.permission || can(step.permission));
      if (!permitted.length) return null;
      return permitted.length === current.steps.length ? current : { steps: permitted };
    });
  }, [can, user]);

  const startTour = useCallback(() => {
    const steps = resolveTourSteps({ can, targetExists: targetIsVisible });
    setTour({ steps });
  }, [can]);

  const restartTour = useCallback(() => {
    clearTourState(scope);
    setHelpOpen(false);
    setPreferencesOpen(false);
    startTour();
  }, [scope, startTour]);

  const saveStep = useCallback(
    (step) => {
      saveTourState({
        ...scope,
        state: { version: TOUR_VERSION, status: 'in-progress', step },
      });
    },
    [scope]
  );

  const finishTour = useCallback(
    (status) => {
      if (status === 'completed') {
        saveTourState({
          ...scope,
          state: { version: TOUR_VERSION, status: 'completed', step: 0 },
        });
        toast.notify(tourCompletionMessage(), { tone: 'success' });
      } else if (status === 'dismissed') {
        saveTourState({
          ...scope,
          state: { version: TOUR_VERSION, status: 'dismissed', step: 0 },
        });
      }
      setTour(null);
    },
    [scope, toast]
  );

  const openHelp = useCallback(() => {
    setPreferencesOpen(false);
    setHelpOpen(true);
  }, []);

  const closeHelp = useCallback(() => setHelpOpen(false), []);

  const openPreferences = useCallback(() => {
    setHelpOpen(false);
    setPreferencesOpen(true);
  }, []);

  const closePreferences = useCallback(() => setPreferencesOpen(false), []);

  const value = useMemo(
    () => ({
      startTour,
      restartTour,
      openHelp,
      closeHelp,
      openPreferences,
      closePreferences,
      helpOpen,
      preferencesOpen,
      tourActive: Boolean(tour),
    }),
    [
      startTour,
      restartTour,
      openHelp,
      closeHelp,
      openPreferences,
      closePreferences,
      helpOpen,
      preferencesOpen,
      tour,
    ]
  );

  return (
    <AssistContext.Provider value={value}>
      {children}
      <Suspense fallback={null}>
        {tour ? (
          <GuidedTour
            steps={tour.steps}
            scope={scope}
            onStep={saveStep}
            onFinish={finishTour}
          />
        ) : null}
        {helpOpen ? <HelpCentre onClose={closeHelp} /> : null}
        {preferencesOpen ? <PreferencesCentre onClose={closePreferences} /> : null}
      </Suspense>
    </AssistContext.Provider>
  );
}

export function useAssist() {
  return useContext(AssistContext);
}
