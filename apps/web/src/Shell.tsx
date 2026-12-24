import {
  Dropzone, fileType, isWordFile, LangContext, toolStorage, useLang, useMessages, usePastedFile,
  type Lang, type ToolManifest, type ToolProps,
} from '@handy/kit';
import { lazy, Suspense, useEffect, useState, type ComponentType, type CSSProperties } from 'react';
import { Link, Outlet, useNavigate } from 'react-router';
import { messages } from './messages.ts';
import { tools } from './registry.ts';

const storage = toolStorage('shell');

/**
 * A file on its way from the home page to a tool. Kept in memory on purpose:
 * router state would leave the user's document in the browser's history.
 */
let handoff: File | null = null;

function initialLang(): Lang {
  const saved = storage.get('lang');
  if (saved === 'bg' || saved === 'en') return saved;
  return navigator.language.toLowerCase().startsWith('bg') ? 'bg' : 'en';
}

export function Shell() {
  const [lang, setLang] = useState(initialLang);
  useEffect(() => {
    document.documentElement.lang = lang;
  }, [lang]);

  const other: Lang = lang === 'bg' ? 'en' : 'bg';
  return (
    <LangContext value={lang}>
      <header className="shell-header">
        <Link to="/" className="shell-logo">handythings</Link>
        <button
          type="button"
          className="shell-lang"
          lang={other}
          onClick={() => {
            storage.set('lang', other);
            setLang(other);
          }}
        >
          {other === 'en' ? 'English' : 'Български'}
        </button>
      </header>
      <Outlet />
    </LangContext>
  );
}

export function Home() {
  const lang = useLang();
  const t = useMessages(messages);
  const navigate = useNavigate();
  const [problem, setProblem] = useState<'word' | 'unsupported' | null>(null);
  useTitle('handythings');

  const open = (file: File) => {
    const tool = tools.find((candidate) => candidate.accepts.includes(fileType(file)));
    if (!tool) return setProblem(isWordFile(file) ? 'word' : 'unsupported');
    handoff = file;
    navigate(`/${tool.id}`);
  };

  usePastedFile(open);

  return (
    <main className="home">
      <h1>{t.headline}</h1>
      <p className="home-lead">{t.lead}</p>
      <Dropzone accept={[...new Set(tools.flatMap((tool) => tool.accepts))]} onFile={open} title={t.drop} action={t.choose}>
        {problem && <p className="error" role="alert">{t[problem]}</p>}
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
  if (!component) loaded.set(tool.id, (component = lazy(tool.load)));
  return component;
}

export function ToolPage({ tool }: { tool: ToolManifest }) {
  const lang = useLang();
  const t = useMessages(messages);
  const [file] = useState(() => handoff);
  useEffect(() => {
    handoff = null;
  }, []);
  const Tool = toolComponent(tool);
  useTitle(`${tool.name[lang]} · handythings`);

  return (
    <div className="tool" style={accent(tool)}>
      <Suspense fallback={<p className="shell-message">{t.loading}</p>}>
        <Tool initialFile={file} />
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

function accent(tool: ToolManifest) {
  return { '--accent': tool.accent } as CSSProperties;
}

function useTitle(title: string) {
  useEffect(() => {
    document.title = title;
  }, [title]);
}
