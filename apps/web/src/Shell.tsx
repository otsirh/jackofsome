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
 * Files on their way from the home page to a tool. Kept in memory on purpose:
 * router state would leave the user's document in the browser's history.
 */
let handoff: File[] = [];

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
  const [problem, setProblem] = useState<'word' | 'unsupported' | 'unsupportedTogether' | null>(null);
  useTitle('handythings');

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
      <Dropzone accept={[...new Set(tools.flatMap((tool) => tool.accepts))]} onFiles={open} title={t.drop} action={t.choose}>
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
  if (!component) loaded.set(tool.id, (component = lazy(tool.load)));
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
  useTitle(`${tool.name[lang]} · handythings`);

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

function accent(tool: ToolManifest) {
  return { '--accent': tool.accent } as CSSProperties;
}

function useTitle(title: string) {
  useEffect(() => {
    document.title = title;
  }, [title]);
}
