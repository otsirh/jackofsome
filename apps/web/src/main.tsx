import '@fontsource-variable/golos-text';
import '@jackofsome/kit/tokens.css';
import './shell.css';
import { clearAside, ignoreSecondPress, saveWithKey, stayWhenPrinted, watchHands } from '@jackofsome/kit';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, RouterProvider } from 'react-router';
import { askAhead, Home, LastResort, NotFound, Shell, ToolPage } from './Shell.tsx';
import { keepChanges } from './keepChanges.ts';
import { keepWhole } from './keepWhole.ts';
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

// Phones share the address that a page gives for itself, not the one it is at. It came with the first page, so without
// this whoever has gone from the home page to a tool would send the home page.
const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
router.subscribe(({ location }) => {
  if (canonical) canonical.href = new URL(location.pathname, canonical.href).href;
});

keepChanges();
keepWhole();
watchHands();
ignoreSecondPress();
saveWithKey();
stayWhenPrinted();
void clearAside();

const draw = () => createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
const addressed = tools.find(({ id }) => router.state.matches.at(-1)?.route.path === `/${id}`);
if (addressed) void askAhead(addressed).then(draw);
else draw();
