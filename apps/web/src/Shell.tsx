import {
  direction, Dropzone, fileType, isLang, isWordFile, LangContext, LANGS, loadLanguage, pickerAccept, toolStorage, useLang, useMessages,
  usePastedFile,
  type Lang, type ToolManifest, type ToolProps,
} from '@jackofsome/kit';
import { lazy, Suspense, use, useEffect, useLayoutEffect, useState, useTransition, type ComponentType, type CSSProperties } from 'react';
import { Link, Outlet, useNavigate } from 'react-router';
import { messages } from './messages.ts';
import { tools } from './registry.ts';

const storage = toolStorage('shell');

/**
 * Files on their way from the home page to a tool. Kept in memory on purpose:
 * router state would leave the user's document in the browser's history.
 */
let handoff: File[] = [];

function initialLang(): Lang {
  const saved = storage.get('lang');
  if (isLang(saved)) return saved;
  return navigator.languages.map((tag) => tag.toLowerCase().split('-')[0]).find(isLang) ?? 'en';
}

export function Shell() {
  const [lang, setLang] = useState(initialLang);
  const t = use(messages.get(lang));
  // The old texts stay on screen until the new ones are here.
  const [, startTransition] = useTransition();
  useLayoutEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = direction(lang);
  }, [lang]);
  useEffect(ignoreStrayFiles, []);

  return (
    <LangContext value={lang}>
      <header className="shell-header">
        <Link to="/" className="shell-logo">jackofsome</Link>
        <label className="shell-lang">
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18" /></svg>
          <select
            aria-label={t.language} value={lang}
            onChange={(event) => {
              const next = event.target.value as Lang;
              // The texts come first. If they cannot be fetched, the page stays as it is, with the work in it.
              loadLanguage(next).then(() => {
                storage.set('lang', next);
                startTransition(() => setLang(next));
              }, console.error);
            }}
          >
            {Object.entries(LANGS).map(([code, name]) => <option key={code} value={code} lang={code}>{name}</option>)}
          </select>
        </label>
      </header>
      <Suspense>
        <Outlet />
      </Suspense>
    </LangContext>
  );
}

export function Home() {
  const lang = useLang();
  const t = useMessages(messages);
  const navigate = useNavigate();
  const [problem, setProblem] = useState<'word' | 'unsupported' | 'unsupportedTogether' | null>(null);
  useTitle('jackofsome');

  /** Files that more than one tool can open: the user decides. */
  const [choice, setChoice] = useState<{ files: File[]; tools: ToolManifest[] } | null>(null);

  const start = (tool: ToolManifest, files: File[]) => {
    handoff = files;
    navigate(`/${tool.id}`);
  };
  const open = (files: File[]) => {
    setChoice(null);
    setProblem(null);
    const list = files.length > 1 ? 'acceptsMany' : 'accepts';
    const able = tools.filter((tool) => files.every((file) => tool[list]?.includes(fileType(file))));
    if (able.length === 1) start(able[0]!, files);
    else if (able.length > 1) setChoice({ files, tools: able });
    else setProblem(files.some(isWordFile) ? 'word' : files.length > 1 ? 'unsupportedTogether' : 'unsupported');
  };

  usePastedFile((file) => open([file]));

  return (
    <main className="home">
      <h1>{t.headline}</h1>
      <p className="home-lead">{t.lead}</p>
      <Dropzone accept={pickerAccept([...new Set(tools.flatMap((tool) => tool.accepts))])} onFiles={open} title={t.drop} action={t.choose}>
        {problem && <p className="error" role="alert">{t[problem]}</p>}
        {choice && (
          <div className="home-choice" role="alert">
            <p>{t.which(choice.files[0]!.name, choice.files.length)}</p>
            {choice.tools.map((tool) => (
              <button key={tool.id} type="button" className="btn btn-primary" style={accent(tool)} onClick={() => start(tool, choice.files)}>
                {tool.name[lang]}
              </button>
            ))}
          </div>
        )}
      </Dropzone>
      <h2>{t.tools}</h2>
      <ul className="home-tools">
        {tools.map((tool) => (
          <li key={tool.id}>
            <Link to={`/${tool.id}`} style={accent(tool)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d={tool.icon} /></svg>
              <span>
                <strong>{tool.name[lang]}</strong>
                <span>{tool.description[lang]}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}

const loaded = new Map<string, ComponentType<ToolProps>>();
function toolComponent(tool: ToolManifest): ComponentType<ToolProps> {
  let component = loaded.get(tool.id);
  if (!component) {
    const load = tool.load();
    // A load that failed is forgotten, so that the next visit to the tool tries again.
    load.catch(() => setTimeout(() => loaded.delete(tool.id), 3000));
    loaded.set(tool.id, (component = lazy(() => load)));
  }
  return component;
}

export function ToolPage({ tool }: { tool: ToolManifest }) {
  const lang = useLang();
  const t = useMessages(messages);
  const [files] = useState(() => handoff);
  useEffect(() => {
    handoff = [];
  }, []);
  const Tool = toolComponent(tool);
  useTitle(`${tool.name[lang]} · jackofsome`);

  return (
    <div className="tool" style={accent(tool)}>
      <Suspense fallback={<p className="shell-message">{t.loading}</p>}>
        <Tool initialFile={files[0] ?? null} initialFiles={files} />
      </Suspense>
    </div>
  );
}

export function NotFound() {
  const t = useMessages(messages);
  return <p className="shell-message">{t.notFound} <Link to="/">{t.home}</Link></p>;
}

export function Crash() {
  const t = useMessages(messages);
  return <p className="shell-message error" role="alert">{t.crashed}</p>;
}

/**
 * A file dropped beside its target would replace the page with itself, and
 * take unsaved work with it. Whatever no drop target claimed is turned away.
 */
function ignoreStrayFiles() {
  const ignore = (event: DragEvent) => {
    if (event.defaultPrevented || !event.dataTransfer?.types.includes('Files')) return;
    // A file picker takes dropped files by itself.
    if (event.target instanceof HTMLInputElement && event.target.type === 'file') return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'none';
  };
  window.addEventListener('dragover', ignore);
  window.addEventListener('drop', ignore);
  return () => {
    window.removeEventListener('dragover', ignore);
    window.removeEventListener('drop', ignore);
  };
}

function accent(tool: ToolManifest) {
  return { '--accent': tool.accent } as CSSProperties;
}

function useTitle(title: string) {
  useEffect(() => {
    document.title = title;
  }, [title]);
}
