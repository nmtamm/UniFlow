import { createBrowserRouter, createHashRouter, RouterProvider } from 'react-router-dom';
import { AppProviders } from './providers/AppProviders';
import { routes } from './router/routes';

const isHash =
  typeof window !== 'undefined' &&
  (window.location.protocol === 'file:' ||
    import.meta.env.VITE_ROUTER_MODE === 'hash' ||
    Boolean((window as unknown as { __UNIFLOW_HASH_ROUTER__?: boolean }).__UNIFLOW_HASH_ROUTER__));

const router = isHash ? createHashRouter(routes) : createBrowserRouter(routes);

export function App() {
  return (
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>
  );
}
