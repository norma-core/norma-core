import { lazy, Suspense } from 'react';
import { BrowserRouter, HashRouter, Routes, Route } from 'react-router-dom';
import MainLayout from './components/MainLayout';
import { cloudViewerBase, isElectron } from '@/utils/platform';

const cloudViewer = Boolean(cloudViewerBase());
const Router = isElectron() || cloudViewer ? HashRouter : BrowserRouter;

const HomePage = lazy(() => import('./pages/HomePage'));
const CloudSetupPage = lazy(() => import('./pages/CloudSetupPage'));
const HistoryPage = lazy(() => import('./pages/HistoryPage'));
const ConnectionsPage = lazy(() => import('./pages/ConnectionsPage'));
const St3215MotorConfigPage = lazy(() => import('./pages/St3215MotorConfigPage'));
const St3215BusCalibrationPage = lazy(() => import('./pages/St3215BusCalibrationPage'));
const ThermalHudPreviewPage = lazy(() => import('./devices/hikmicro-thermal/hud/ThermalHudPreviewPage'));

function App() {
  return (
    <Router>
      <Suspense fallback={<div className="min-h-dvh bg-surface-base flex items-center justify-center text-accent-data font-mono">Loading...</div>}>
        <Routes>
          <Route element={<MainLayout />}>
            <Route path="/" element={<HomePage />} />
            {!cloudViewer && !isElectron() && (
              <>
                <Route path="/cloud" element={<CloudSetupPage />} />
                <Route path="/cloud-setup" element={<CloudSetupPage />} />
              </>
            )}
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/connections" element={<ConnectionsPage />} />
          </Route>
          <Route path="/st3215-bus-calibration" element={<St3215BusCalibrationPage />} />
          <Route path="/st3215-bind-motors" element={<St3215MotorConfigPage />} />
          <Route path="/thermal-hud" element={<ThermalHudPreviewPage />} />
        </Routes>
      </Suspense>
    </Router>
  );
}

export default App;
