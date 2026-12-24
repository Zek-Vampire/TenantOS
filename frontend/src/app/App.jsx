import { BrowserRouter } from 'react-router-dom';
import RootProviders from './providers.jsx';
import AppRoutes from './router.jsx';

export default function App() {
  return (
    <RootProviders>
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <AppRoutes />
      </BrowserRouter>
    </RootProviders>
  );
}
