import {
  accentColors, bringIntoView, bringMissingIntoView, builtIn, Dropzone, isLang, kitMessages, LangContext, LANGS, LeftOutContext, loadLanguage,
  loadOnce, Notices, Sentence, setApart, TakenContext, toolStorage, Trouble, UnseenNotice, useLang, useMessages, useNames, usePageFiles, useSettled,
  useSlow, type Lang, type ToolManifest,
} from '@jackofsome/kit';
import {
  startTransition, Suspense, use, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type Dispatch, type SetStateAction,
} from 'react';
import { Link, Outlet, useLocation, useNavigate, useNavigationType } from 'react-router';
import { handOut, type Answer, type Given } from './handOut.ts';
import { InsideApp } from './InsideApp.tsx';
import { hearOfAll } from './keepChanges.ts';
import { keepKeyboard } from './keepKeyboard.ts';
import { keepSite } from './keepSite.ts';
import { setPageLang } from './keepWhole.ts';
import { messages } from './messages.ts';
import { tools } from './registry.ts';
import { Safe, TroublePage } from './Trouble.tsx';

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

/** Holds the language. It needs nothing that is still to be fetched, so it stands whatever happens to the rest. */
export function Shell() {
  const [lang, setLang] = useState(initialLang);
  useLayoutEffect(() => setPageLang(lang), [lang]);
  useEffect(ignoreStrayDrops, []);
  useEffect(keepKeyboard, []);

  const change = (next: Lang) => {
    storage.set('lang', next);
    setLang(next);
  };
  return (
    <LangContext value={lang}>
      <Safe
        header={(reset) => (
          <Header
            lang={lang}
            onChoose={(next) => {
              // There is nothing open that could be lost, and in another language the page may well be had.
              change(next);
              reset();
            }}
          />
        )}
      >
        <Page onChange={change} />
      </Safe>
    </LangContext>
  );
}

function Page({ onChange }: { onChange: (lang: Lang) => void }) {
  const lang = useLang();
  const t = useMessages(messages);
  const { pathname } = useLocation();
  const navigation = useNavigationType();
  // Another page begins at its top. The browser knows only the way back, to where one has been on that page.
  useLayoutEffect(() => {
    if (navigation === 'PUSH') window.scrollTo({ top: 0, behavior: 'instant' });
  }, [pathname]);
  const chosen = useRef(lang);
  /** The language that was chosen, until it is here. `error` says what keeps it. */
  const [awaited, setAwaited] = useState<{ lang: Lang; error?: unknown } | null>(null);
  const slow = useSlow(awaited !== null && awaited.error === undefined);

  const arrived = (next: Lang) => {
    // Another one may have been chosen in the meantime.
    if (chosen.current !== next) return;
    // The old texts stay on screen until the new ones are here.
    startTransition(() => {
      onChange(next);
      setAwaited(null);
    });
  };
  const choose = (next: Lang) => {
    chosen.current = next;
    setAwaited({ lang: next });
    // The texts come first. If they cannot be fetched, the page stays as it is, with the work in it.
    loadLanguage(next).then(() => arrived(next), (error: unknown) => {
      console.error(error);
      if (chosen.current === next) setAwaited({ lang: next, error });
    });
  };

  return (
    <>
      <Header lang={awaited?.lang ?? lang} onChoose={choose} isHome={pathname === '/'} />
      <UnseenNotice />
      <Notices>
        <InsideApp />
        {awaited && (slow || awaited.error !== undefined) && (
          <div className="notice shell-notice" ref={bringMissingIntoView}>
            {slow ? <p className="trouble" role="alert">{`${t.notYet} ${builtIn[lang].slow}`}</p> : (
              <Trouble
                key={awaited.lang} error={awaited.error} intro={t.notYet} caution={t.saveFirst} onArrived={() => arrived(awaited.lang)}
                reload={() => {
                  storage.set('lang', awaited.lang);
                  location.reload();
                }}
              />
            )}
          </div>
        )}
      </Notices>
      <Safe key={pathname}>
        <Suspense>
          <Outlet />
        </Suspense>
      </Safe>
    </>
  );
}

function Header({ lang, onChoose, isHome }: { lang: Lang; onChoose: (lang: Lang) => void; isHome?: boolean }) {
  const t = builtIn[useLang()];
  return (
    <header className="shell-header" data-home={isHome || undefined}>
      <Link to="/" className="shell-logo" translate="no">jackofsome</Link>
      <label className="shell-lang">
        <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18ZM3 12h18M12 3c5 5 5 13 0 18M12 3c-5 5-5 13 0 18" /></svg>
        <select aria-label={t.language} value={lang} onChange={(event) => onChoose(event.target.value as Lang)}>
          {Object.entries(LANGS).map(([code, name]) => <option key={code} value={code} lang={code} translate="no">{name}</option>)}
        </select>
      </label>
    </header>
  );
}

export function Home() {
  const lang = useLang();
  const t = useMessages(messages);
  const problems = { ...t, ...useMessages(kitMessages).fileFailures };
  const navigate = useNavigate();
  useTitle('jackofsome');
  useEffect(() => keepSite(lang), [lang]);

  const [dropped, setDropped] = useState<readonly Given[]>([]);
  /** Null as long as the dropped files are being looked into. */
  const [answer, setAnswer] = useState<Answer | null>(null);
  const looking = dropped.length > 0 && !answer;
  // It is over at once, unless a file has to come from iCloud or a network drive first.
  const slow = useSettled(looking, 400) && looking;
  /** The only one of them, if there are no others. */
  const [alone, setAlone] = useState<File | null>(null);

  const start = (tool: ToolManifest, files: File[]) => {
    handoff = files;
    navigate(`/${tool.id}`);
  };
  const open = (files: readonly Given[]) => {
    setAnswer(null);
    setAlone(null);
    setDropped(files);
  };
  // Those that the system opens the installed site with, see `file_handlers` in manifest.webmanifest. The browser keeps them until
  // somebody asks for them, and gives them once. Only Chromium does this so far.
  useEffect(() => {
    const { launchQueue } = window as Window & { launchQueue?: { setConsumer(take: (launch: { files: readonly Given[] }) => void): void } };
    launchQueue?.setConsumer(({ files }) => {
      if (files.length > 0) open(files);
    });
  }, []);
  useEffect(() => {
    if (dropped.length === 0) return;
    let stale = false;
    handOut(dropped, (file) => stale || setAlone(file)).then((next) => {
      // Other files may have been dropped in the meantime, or a tool opened from the list below.
      if (stale) return;
      if (next.tools.length === 1) start(next.tools[0]!, next.files);
      else setAnswer(next);
    });
    return () => {
      stale = true;
    };
  }, [dropped]);

  return (
    <main className="home">
      <h1>{t.headline}</h1>
      <p className="home-lead">{t.lead}</p>
      <Dropzone onFiles={open} opening={looking ? alone : null} title={slow ? t.loading : t.drop} action={t.choose}>
        {answer?.problem && (
          <p className="error" role="alert">
            {answer.problem.name && <strong translate="no">{`${answer.problem.name}: `}</strong>}
            <span>{problems[answer.problem.reason]}</span>
          </p>
        )}
        {answer && answer.tools.length > 0 && (
          <div className="home-choice" role="alert">
            <p><Sentence>{t.which(setApart(answer.files[0]!.name), answer.count ?? answer.files.length)}</Sentence></p>
            {answer.tools.map((tool) => (
              <button key={tool.id} type="button" className="btn btn-primary" style={accent(tool)} onClick={() => start(tool, answer.files)}>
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
      {/* The build writes this file, and the browser shows it by itself. It is not a page of the site. */}
      <p className="home-licenses"><a href={`${import.meta.env.BASE_URL}licenses.txt`}>{t.licenses}</a></p>
    </main>
  );
}

const codeOf = loadOnce((tool: ToolManifest) => tool.load());

/** How long the page waits for the tool once it could be drawn without it, in milliseconds. */
const A_MOMENT = 200;

/**
 * For the tool that the address names: asks for it and for its texts at once, so that they come together with the texts of
 * the shell and not after them. Over when the page can be drawn with the tool in it, or a moment after it could be drawn
 * without. Drawn at once it would say "Loading…" for a blink, and what React has put in the place of something stays for
 * 0.3 seconds, however soon the thing itself is here.
 */
export async function askAhead(tool: ToolManifest): Promise<void> {
  const lang = initialLang();
  const ofTool = codeOf(tool).then((code) => code.messages.get(lang));
  const ofShell = messages.get(lang).then(() => new Promise((resolve) => setTimeout(resolve, A_MOMENT)));
  // What goes wrong is said on the page, in the place of what did not come.
  await Promise.race([ofTool, ofShell]).catch(() => {});
}

export function ToolPage({ tool }: { tool: ToolManifest }) {
  const lang = useLang();
  const t = useMessages(messages);
  const { onlyTaken } = useMessages(kitMessages);
  const [files, setFiles] = useState(() => handoff);
  useEffect(() => {
    handoff = [];
  }, []);
  /** Those that the tool took, if it was given more than there was room for. */
  const [taken, setTaken] = useState<File[]>([]);
  /** What it did not take out of a folder, by name. */
  const [leftOut, setLeftOut] = useState<string[]>([]);
  const list = useNames();
  useTitle(`${tool.name[lang]} · jackofsome`);

  return (
    <div className="tool" style={accent(tool)} onInput={hearOfAll}>
      {/* The page shows by itself which tool it is. Who listens to it goes from one heading to the next to find out. */}
      <h1 className="said">{tool.name[lang]}</h1>
      <Notices>
        {taken.length > 0 && (
          <p className="notice shell-notice" role="alert" ref={bringIntoView}>
            <Sentence>{onlyTaken(list(taken.map(({ name }) => name)), taken.length)}</Sentence>
          </p>
        )}
        {leftOut.length > 0 && (
          <p className="notice shell-notice" role="alert" ref={bringIntoView}>
            <Sentence>{t.leftOut(list(leftOut), leftOut.length)}</Sentence>
          </p>
        )}
      </Notices>
      {/* In here, so that the files from the home page are still at hand if the tool arrives only at the second try. */}
      <Safe>
        <TakenContext
          value={(files) => {
            setTaken(files);
            setLeftOut([]);
          }}
        >
          <LeftOutContext value={(names) => setLeftOut((before) => [...before, ...names])}>
            <Suspense fallback={<Loading tool={tool} setFiles={setFiles} />}>
              <Tool tool={tool} files={files} />
            </Suspense>
          </LeftOutContext>
        </TakenContext>
      </Safe>
    </div>
  );
}

/** In place of a tool until its code is here. What is dropped or pasted in the meantime is for the tool as well. */
function Loading({ tool, setFiles }: { tool: ToolManifest; setFiles: Dispatch<SetStateAction<File[]>> }) {
  const t = useMessages(messages);
  const { slow } = builtIn[useLang()];
  const isSlow = useSlow();
  const atMost = tool.acceptsMany ? tool.atMost ?? Infinity : 1;
  // Where there is no room for all of them, those that came last are the ones that are meant.
  usePageFiles((files) => setFiles((before) => [...before, ...files].slice(-atMost)), { atMost });
  // The tool brings a `<main>` of its own.
  return (
    <div role="main" className="shell-message shell-loading">
      <p>{t.loading}</p>
      {isSlow && <p className="trouble" role="alert">{slow}</p>}
    </div>
  );
}

function Tool({ tool, files }: { tool: ToolManifest; files: File[] }) {
  const { default: Component } = use(codeOf(tool));
  const lang = useLang();
  useEffect(() => keepSite(lang), [lang]);
  return <Component initialFile={files[0] ?? null} initialFiles={files} />;
}

export function NotFound() {
  const t = useMessages(messages);
  return <main className="shell-message"><h1>{`${t.notFound} `}</h1><Link to="/">{t.home}</Link></main>;
}

/** For what goes wrong in `Shell` itself, where not even the language is known. */
export function LastResort() {
  return <LangContext value={initialLang()}><TroublePage error={null} onArrived={() => {}} /></LangContext>;
}

/**
 * Left to itself, a browser opens a file or a link that is dropped beside its target. If it does so in place
 * of the page, unsaved work is gone with it. So whatever no drop target claimed is turned away.
 */
function ignoreStrayDrops() {
  const ignore = (event: DragEvent) => {
    const { target, dataTransfer } = event;
    if (event.defaultPrevented || !dataTransfer) return;
    // A file picker takes dropped files by itself, and a text field takes text and links.
    const taker = dataTransfer.types.includes('Files') ? 'input[type=file]' : ':read-write';
    if (target instanceof Element && target.matches(taker)) return;
    event.preventDefault();
    dataTransfer.dropEffect = 'none';
  };
  window.addEventListener('dragover', ignore);
  window.addEventListener('drop', ignore);
  return () => {
    window.removeEventListener('dragover', ignore);
    window.removeEventListener('drop', ignore);
  };
}

function accent(tool: ToolManifest) {
  return accentColors(tool.accent) as CSSProperties;
}

function useTitle(title: string) {
  useEffect(() => {
    document.title = title;
  }, [title]);
}
