import '@fontsource-variable/golos-text';
import '@jackofsome/kit/tokens.css';
import './shell.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { Home, LastResort, NotFound, Shell, ToolPage } from './Shell.tsx';
import { tools } from './registry.ts';

const router = createBrowserRouter(
  [
    {
      element: <Shell />,
      // Without it the router has a page of its own for errors, in English and with a stack trace.
      errorElement: <LastResort />,
      children: [
        { path: '/', element: <Home /> },
        ...tools.map((tool) => ({ path: `/${tool.id}`, element: <ToolPage key={tool.id} tool={tool} /> })),
        { path: '*', element: <NotFound /> },
      ],
    },
  ],
  { basename: import.meta.env.BASE_URL },
);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
